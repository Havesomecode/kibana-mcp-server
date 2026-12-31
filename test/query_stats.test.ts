import { describe, expect, it } from "vitest";

import { compileQueryPlan } from "../src/query/compiler.js";
import { normalizeQueryResponse } from "../src/query/normalize.js";
import { formatQueryResult, queryOutputSchema } from "../src/tools/query.js";
import type { KibanaSearchExecutionResult, SourceDefinition } from "../src/types.js";

const source: SourceDefinition = {
  id: "reload-metrics",
  name: "Reload metrics",
  tags: ["metrics"],
  timeField: "@timestamp",
  backend: {
    kind: "elasticsearch_search",
    path: "/metrics/_search",
  },
  fieldHints: [],
  defaultTextFields: ["message"],
  evidenceFields: ["request_id"],
};

describe("query stats mode", () => {
  it("compiles numeric stats aggregations with percentiles", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["reload-metrics"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        mode: "stats",
        stats_field: "total_duration_ms",
      },
      [source],
    );

    expect(plan.sourceQueries[0]?.request.body).toMatchObject({
      aggs: {
        stats_summary: {
          stats: {
            field: "total_duration_ms",
          },
        },
        stats_percentiles: {
          percentiles: {
            field: "total_duration_ms",
            percents: [50, 95, 99],
          },
        },
      },
    });
  });

  it("normalizes stats responses", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["reload-metrics"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        mode: "stats",
        stats_field: "total_duration_ms",
      },
      [source],
    );

    const execution: KibanaSearchExecutionResult = {
      source,
      rawResponse: {
        aggregations: {
          stats_summary: {
            count: 3,
            min: 10,
            max: 40,
            avg: 20,
            sum: 60,
          },
          stats_percentiles: {
            values: {
              "50.0": 20,
              "95.0": 39,
              "99.0": 40,
            },
          },
        },
      },
    };

    const result = normalizeQueryResponse(plan, [execution]);

    expect(result.stats?.[0]).toMatchObject({
      source_id: "reload-metrics",
      field: "total_duration_ms",
      summary: {
        count: 3,
        min: 10,
        max: 40,
        avg: 20,
        sum: 60,
        p50: 20,
        p95: 39,
        p99: 40,
      },
    });
  });

  describe("with group_by", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["reload-metrics"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        mode: "stats",
        stats_field: "total_duration_ms",
        group_by: "trace_id",
      },
      [source],
    );
    const normalize = (rawResponse: unknown) =>
      normalizeQueryResponse(plan, [{ source, rawResponse } as KibanaSearchExecutionResult]);
    const bucket = (key: unknown, count: number, p95: number) => ({
      key,
      doc_count: count,
      stats_summary: { count, min: 5, max: 30, avg: 17.5, sum: 17.5 * count },
      stats_percentiles: { values: { "50.0": 17, "95.0": p95, "99.0": 30 } },
    });

    it("returns one summary per bucket and names the groups in the text", () => {
      const result = normalize({
        aggregations: { groups: { buckets: [bucket("trace-a", 2, 29), bucket("trace-b", 1, 10)] } },
      });

      expect(result.total).toBe(3);
      expect(result.stats).toEqual([
        {
          source_id: "reload-metrics",
          field: "total_duration_ms",
          key: "trace-a",
          summary: { count: 2, min: 5, max: 30, avg: 17.5, sum: 35, p50: 17, p95: 29, p99: 30 },
        },
        {
          source_id: "reload-metrics",
          field: "total_duration_ms",
          key: "trace-b",
          summary: { count: 1, min: 5, max: 30, avg: 17.5, sum: 17.5, p50: 17, p95: 10, p99: 30 },
        },
      ]);
      expect(queryOutputSchema.parse(result).stats).toEqual(result.stats);
      expect(formatQueryResult(result)).toBe(
        "reload-metrics total_duration_ms [trace-a]: p95=29\n" +
          "reload-metrics total_duration_ms [trace-b]: p95=10",
      );
    });

    it("prefers the readable form of a key", () => {
      const result = normalize({
        aggs: {
          groups: { buckets: [{ ...bucket(1, 1, 10), key_as_string: "true" }, bucket(42, 1, 10)] },
        },
      });

      expect(result.stats?.map((entry) => entry.key)).toEqual(["true", "42"]);
    });

    it("returns no entries when there are no buckets", () => {
      const result = normalize({ aggregations: { groups: { buckets: [] } } });

      expect(result.stats).toEqual([]);
      expect(result.total).toBe(0);
    });
  });
});
