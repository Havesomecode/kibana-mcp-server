import { afterEach, describe, expect, it, vi } from "vitest";
import loadPlugins from "../node_modules/semantic-release/lib/plugins/index.js";
import { generateNotes } from "../scripts/github-release-notes.mjs";

const env = { GITHUB_TOKEN: "test-secret", GITHUB_REPOSITORY: "owner/repo" };
const context = {
  env,
  nextRelease: { gitTag: "v2.0.0", gitHead: "abc123" },
  lastRelease: { gitTag: "v1.0.0" },
};

afterEach(() => vi.unstubAllGlobals());

describe("GitHub generated release notes", () => {
  it("appends once through the semantic-release plugin pipeline, including on retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({ body: "GitHub notes" }) }),
    );
    const logger = {
      log() {},
      success() {},
      warn() {},
      error() {},
      scope() {
        return this;
      },
    };
    const input = {
      ...context,
      cwd: process.cwd(),
      options: {
        plugins: [
          { analyzeCommits: () => "patch", generateNotes: () => "Semantic notes" },
          "./scripts/github-release-notes.mjs",
        ],
      },
      logger,
      stdout: process.stdout,
      stderr: process.stderr,
    };
    const plugins = await loadPlugins(input, {});
    expect(await plugins.generateNotes(input)).toBe("Semantic notes\n\nGitHub notes");
    input.nextRelease = { ...input.nextRelease, notes: "Semantic notes\n\nGitHub notes" };
    expect(await plugins.generateNotes(input)).toBe("Semantic notes\n\nGitHub notes");
  });
  it("generates notes for the exact new release and previous tag, without editing releases", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ body: "## Contributors\n@alice" }) });
    vi.stubGlobal("fetch", fetch);
    expect(await generateNotes({}, context)).toBe("## Contributors\n@alice");
    expect(fetch).toHaveBeenCalledOnce();
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/owner/repo/releases/generate-notes");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      tag_name: "v2.0.0",
      target_commitish: "abc123",
      previous_tag_name: "v1.0.0",
    });
    expect(await generateNotes({}, context)).toBe("## Contributors\n@alice");
  });

  it("omits previous tag for the first release", async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ body: "notes" }) });
    vi.stubGlobal("fetch", fetch);
    await generateNotes({}, { ...context, lastRelease: {} });
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      tag_name: "v2.0.0",
      target_commitish: "abc123",
    });
  });

  it("fails closed without leaking token or response details", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("test-secret"));
    vi.stubGlobal("fetch", fetch);
    await expect(generateNotes({}, context)).rejects.toThrow(
      "GitHub release notes request failed.",
    );
    fetch.mockResolvedValueOnce({ ok: false, status: 403 });
    await expect(generateNotes({}, context)).rejects.toThrow("HTTP 403");
    fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ body: "" }) });
    await expect(generateNotes({}, context)).rejects.toThrow("empty or invalid");
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => {
        throw new Error("test-secret");
      },
    });
    await expect(generateNotes({}, context)).rejects.toThrow("response was invalid");
    await expect(generateNotes({}, { ...context, env: {} })).rejects.toThrow(
      "require GITHUB_TOKEN",
    );
  });
});
