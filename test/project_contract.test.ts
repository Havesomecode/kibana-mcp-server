import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();

describe("project contract", () => {
  it("launches the bundled MCP from the installed plugin root", () => {
    const mcpRaw = readFileSync(
      resolve(repoRoot, "plugins/kibana-log-investigation/.mcp.json"),
      "utf8",
    );
    const mcp = JSON.parse(mcpRaw) as {
      mcpServers?: Record<string, { command?: string; cwd?: string; args?: string[] }>;
    };
    const server = mcp.mcpServers?.["kibana-log-investigation"];
    expect(server?.command).toBe("node");
    expect(server?.cwd).toBe(".");
    expect(server?.args).toEqual(["./mcp-launcher.mjs"]);
  });

  it("lets the plugin launcher sanitize asynchronous startup failures", () => {
    const entrypoint = readFileSync(resolve(repoRoot, "src/mcp_entry.ts"), "utf8");

    expect(entrypoint).toContain("await startMcpServer();");
    expect(entrypoint).not.toContain("console.error(error)");
  });

  it("keeps GitHub Pages deployment aligned with the built documentation site", () => {
    const workflow = readFileSync(resolve(repoRoot, ".github/workflows/pages.yml"), "utf8");

    expect(workflow).toMatch(/actions\/configure-pages@[0-9a-f]{40} # v5\./);
    expect(workflow).toMatch(/actions\/upload-pages-artifact@[0-9a-f]{40} # v3\./);
    expect(workflow).toMatch(/actions\/deploy-pages@[0-9a-f]{40} # v4\./);
    expect(workflow).toContain("npm run docs:build");
    expect(workflow).toContain("path: website/.vitepress/dist");
    expect(workflow).toContain("pages: write");
    expect(workflow).toContain("id-token: write");
    expect(workflow).toContain("name: github-pages");
  });

  it("keeps the Codex plugin handoff connection-only", () => {
    const plugin = readFileSync(
      resolve(repoRoot, "plugins/kibana-log-investigation/.codex-plugin/plugin.json"),
      "utf8",
    );

    expect(plugin).toContain("connection-only bootstrap");
    expect(plugin).toContain("ask me which exact index or pattern to configure");
    expect(plugin).not.toContain("bootstrap from my Elasticsearch index");
    expect(plugin).not.toContain("profile from an Elasticsearch index");
  });
});
