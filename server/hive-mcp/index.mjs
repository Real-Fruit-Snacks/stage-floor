#!/usr/bin/env node
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { openHiveDb, resolveDefaultDbPath } from "./db.mjs";
import { buildCliRegistrationConfigs, handleMcpMessage } from "./mcp-protocol.mjs";
import { createHiveHttpServer } from "./http-api.mjs";

const entryScriptPath = fileURLToPath(import.meta.url);
const args = process.argv.slice(2);
const modeHttp = args.includes("--http");
const modeConfigs = args.includes("--print-configs");
const dbPath = resolveDefaultDbPath();

if (modeConfigs) {
  const configs = buildCliRegistrationConfigs(entryScriptPath, dbPath);
  for (const cfg of configs) {
    console.log(`\n=== ${cfg.label} (${cfg.file}) ===`);
    console.log(cfg.snippet);
  }
  process.exit(0);
}

const hive = openHiveDb(dbPath);

if (modeHttp) {
  const port = Number(process.env.STAGEFLOOR_HIVE_PORT || 3774);
  const host = process.env.STAGEFLOOR_HIVE_HOST || "127.0.0.1";
  const srv = createHiveHttpServer(hive, { entryScriptPath, host, port });
  srv.listen().then(({ url }) => {
    process.stderr.write(`[stagefloor-hive] HTTP API listening at ${url} (SQLite FTS5 WAL: ${dbPath})\n`);
  });
  const shutdown = async () => {
    await srv.close();
    hive.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} else {
  // Default: Stdio MCP server (newline-delimited JSON-RPC 2.0 on stdin/stdout; logs strictly on stderr)
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const reply = handleMcpMessage(hive, req);
      if (reply !== null) {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`
      );
    }
  });
  rl.on("close", () => {
    hive.close();
    process.exit(0);
  });
}
