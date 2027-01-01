import { describe, expect, it } from "vitest";

import { compileQueryPlan } from "../src/query/compiler.js";
import { encodeQueryCursor } from "../src/query/cursor.js";
import type { QueryRequest, SourceDefinition, SourceFieldDescriptor } from "../src/types.js";

const source: SourceDefinition = {
  id: "app-logs",
  name: "Application logs",
  tags: ["application"],
  timeField: "@timestamp",
  backend: {
    kind: "kibana_internal_search_es",
    path: "/internal/search/es",
    index: "app-logs-*",
  },
  fieldHints: [
    {
      name: "traceId",
      aliases: ["trace_id"],
    },
  ],
  defaultTextFields: ["message"],
  evidenceFields: ["traceId"],
};

const sourceSchema: SourceFieldDescriptor[] = [
  {
    name: "event",
    type: "text",
    searchable: true,
    aggregatable: false,
    subfields: ["event.keyword"],
    preferred_exact_field: "event.keyword",
  },
  {
    name: "event.keyword",
    type: "keyword",
    searchable: true,
    aggregatable: true,
    multi_field_parent: "event",
    subfields: [],
  },
];

describe("compileQueryPlan", () => {
  it("compiles a hits query with resolved field aliases", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        text: "workflow",
        filters: [{ field: "trace_id", value: "trace-123" }],
        mode: "hits",
        sort_by: "trace_id",
        limit: 25,
      },
      [source],
    );

    expect(plan.mode).toBe("hits");
    expect(plan.sourceQueries[0]?.resolvedFilters[0]?.resolved_field).toBe("traceId");
    expect(plan.sourceQueries[0]?.resolvedSortBy).toBe("traceId");
    expect(plan.sourceQueries[0]?.request.body).toMatchObject({
      size: 25,
      sort: [{ traceId: { order: "desc" } }],
    });
  });

  it("compiles terms aggregations", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        mode: "terms",
        group_by: "trace_id",
        limit: 5,
      },
      [source],
    );

    expect(plan.sourceQueries[0]?.request.body).toMatchObject({
      aggs: {
        groups: {
          terms: {
            field: "traceId",
            size: 5,
          },
        },
      },
    });
  });

  it.each(["terms", "grouped_top_hits", "stats"] as const)(
    "reports the actual grouping field once for each rewritten source in %s mode",
    (mode) => {
      const otherSource = { ...source, id: "other-logs" };
      const plan = compileQueryPlan(
        {
          source_ids: [source.id, otherSource.id],
          start_time: "2026-04-02T12:00:00Z",
          end_time: "2026-04-02T12:05:00Z",
          mode,
          group_by: "event",
          ...(mode === "stats" ? { stats_field: "duration" } : {}),
          ...(mode === "grouped_top_hits" ? { sort_by: "trace_id" } : {}),
          filters: [{ field: "event", value: "CACHE_REFRESH_PHASES" }],
        },
        [source, otherSource],
        { sourceSchemas: new Map([[source.id, sourceSchema]]) },
      );

      const [rewritten, unchanged] = plan.sourceQueries;
      expect(rewritten?.request.body).toMatchObject({
        aggs: { groups: { terms: { field: "event.keyword" } } },
      });
      expect(rewritten?.advisories).toMatchObject([
        { kind: "preferred_exact_field", purpose: "filter" },
        {
          kind: "preferred_exact_field",
          purpose: "group_by",
          source_id: source.id,
          requested_field: "event",
          resolved_field: "event.keyword",
        },
      ]);
      expect(unchanged?.request.body).toMatchObject({
        aggs: { groups: { terms: { field: "event" } } },
      });
      expect(unchanged?.advisories).toEqual([]);
    },
  );

  it("preserves exact field names when alias resolution is disabled", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        filters: [{ field: "trace_id", value: "trace-123" }],
        mode: "hits",
        limit: 25,
      },
      [source],
      {
        resolveFieldAliases: false,
      },
    );

    expect(plan.sourceQueries[0]?.resolvedFilters[0]?.resolved_field).toBe("trace_id");
    expect(plan.sourceQueries[0]?.resolvedSortBy).toBe("@timestamp");
  });

  it("prefers keyword-safe exact fields in query mode when schema metadata is available", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        filters: [{ field: "event", value: "CACHE_REFRESH_PHASES" }],
        mode: "hits",
        limit: 25,
      },
      [source],
      {
        sourceSchemas: new Map([["app-logs", sourceSchema]]),
      },
    );

    expect(plan.sourceQueries[0]?.resolvedFilters[0]?.resolved_field).toBe("event.keyword");
    expect(plan.sourceQueries[0]?.advisories[0]?.requested_field).toBe("event");
    expect(plan.sourceQueries[0]?.advisories[0]?.resolved_field).toBe("event.keyword");
  });

  it("keeps an already aggregatable field instead of rewriting to a partial .keyword subfield", () => {
    const schema: SourceFieldDescriptor[] = [
      {
        name: "request_id",
        type: "string",
        searchable: true,
        aggregatable: true,
        subfields: ["request_id.keyword"],
      },
      {
        name: "request_id.keyword",
        type: "string",
        searchable: true,
        aggregatable: true,
        multi_field_parent: "request_id",
        subfields: [],
      },
    ];
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2023-05-03T00:00:00Z",
        end_time: "2023-05-04T00:00:00Z",
        filters: [{ field: "request_id", value: "ebeae138b4fb3105273db8ab83ad177b" }],
        mode: "hits",
        limit: 25,
      },
      [source],
      { sourceSchemas: new Map([["app-logs", schema]]) },
    );

    expect(plan.sourceQueries[0]?.resolvedFilters[0]?.resolved_field).toBe("request_id");
    expect(plan.sourceQueries[0]?.advisories).toHaveLength(0);
  });

  it("warns when schema-backed exact-field resolution is unavailable", () => {
    const plan = compileQueryPlan(
      {
        source_ids: ["app-logs"],
        start_time: "2026-04-02T12:00:00Z",
        end_time: "2026-04-02T12:05:00Z",
        filters: [{ field: "event", value: "CACHE_REFRESH_PHASES" }],
        mode: "hits",
        limit: 25,
      },
      [source],
      {
        sourceSchemaErrors: new Map([["app-logs", "schema backend returned 404 Not Found"]]),
      },
    );

    expect(plan.sourceQueries[0]?.resolvedFilters[0]?.resolved_field).toBe("event");
    expect(plan.sourceQueries[0]?.advisories[0]?.kind).toBe("schema_unavailable");
  });

  describe("hits pagination", () => {
    const request: QueryRequest = {
      source_ids: [source.id],
      start_time: "2026-04-02T12:00:00Z",
      end_time: "2026-04-02T12:05:00Z",
      mode: "hits",
      sort_by: "trace_id",
    };
    const payload = {
      source_id: source.id,
      sort: "desc" as const,
      sort_by: "traceId",
      values: ["trace-123"],
    };

    it("applies search_after when the cursor matches the resolved sort field", () => {
      const plan = compileQueryPlan({ ...request, cursor: encodeQueryCursor(payload) }, [source]);

      expect(plan.sourceQueries[0]?.request.body).toMatchObject({
        search_after: ["trace-123"],
      });
    });

    it.each([
      { field: "source_id", cursor: encodeQueryCursor({ ...payload, source_id: "other-logs" }) },
      { field: "sort", cursor: encodeQueryCursor({ ...payload, sort: "asc" }) },
      { field: "sort_by", cursor: encodeQueryCursor({ ...payload, sort_by: "@timestamp" }) },
    ])("rejects a cursor with a mismatched $field", ({ cursor }) => {
      expect(() => compileQueryPlan({ ...request, cursor }, [source])).toThrow(/without a cursor/i);
    });

    it.each([
      { shape: "null payload", data: null },
      { shape: "missing values", data: { ...payload, values: undefined } },
      { shape: "non-array values", data: { ...payload, values: "trace-123" } },
      { shape: "empty values", data: { ...payload, values: [] } },
    ])("rejects a decoded cursor with $shape", ({ data }) => {
      const cursor = Buffer.from(JSON.stringify(data)).toString("base64url");

      expect(() => compileQueryPlan({ ...request, cursor }, [source])).toThrow(/without a cursor/i);
    });

    it("rejects an invalid character appended to an otherwise valid cursor", () => {
      const cursor = `${encodeQueryCursor(payload)}!`;

      expect(() => compileQueryPlan({ ...request, cursor }, [source])).toThrow(/without a cursor/i);
    });

    it("tells the caller how to restart after receiving a truncated cursor", () => {
      const cursor = encodeQueryCursor(payload).slice(0, -4);

      expect(() => compileQueryPlan({ ...request, cursor }, [source])).toThrow(/without a cursor/i);
    });
  });
});
