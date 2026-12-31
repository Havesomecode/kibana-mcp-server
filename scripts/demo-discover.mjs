// Run after npm run build; uses only the bundled example catalog and a synthetic connection.
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";

const home = resolve("node_modules/.demo-home");
await mkdir(home, { recursive: true });
const child = spawn(process.execPath, ["dist/src/bin/kibana-mcp-server.js", "serve"], {
  env: {
    PATH: process.env.PATH,
    HOME: home,
    KIBANA_STATE_DIR: `${home}/state`,
    KIBANA_BASE_URL: "http://127.0.0.1:1",
    KIBANA_USERNAME: "demo",
    KIBANA_PASSWORD: "demo",
    KIBANA_SOURCE_CATALOG_PATH: resolve("config/sources.example.json"),
  },
  stdio: ["pipe", "pipe", "inherit"],
});
const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
const timer = setTimeout(() => {
  console.error("MCP response timed out");
  child.kill();
  process.exitCode = 1;
}, 10000);
async function request(id, method, params) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  const line = await lines.next();
  if (line.done) throw new Error("MCP server exited before responding");
  const response = JSON.parse(line.value);
  if (response.error || response.id !== id) throw new Error(JSON.stringify(response));
  return response.result;
}
try {
  await request(1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "demo", version: "1.0.0" },
  });
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const result = await request(2, "tools/call", { name: "discover", arguments: {} });
  if (result.isError) throw new Error(JSON.stringify(result));
  const payload = result.structuredContent ?? JSON.parse(result.content[0].text);
  console.log("MCP tool: discover (response summary)\n");
  console.log(`Configured sources: ${payload.configured_total}\n`);
  for (const source of payload.sources) {
    console.log(`  ${source.id.padEnd(20)} ${source.name}`);
    console.log(`  ${"".padEnd(20)} ${source.description}\n`);
  }
} finally {
  clearTimeout(timer);
  child.stdin.end();
  child.kill();
}
