#!/usr/bin/env node
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { openHiveDb, resolveDefaultDbPath } from "./db.mjs";
import { buildCliRegistrationConfigs, handleMcpMessage } from "./mcp-protocol.mjs";
import { createHiveHttpServer, hiveBindProblem } from "./http-api.mjs";

const entryScriptPath = fileURLToPath(import.meta.url);
const args = process.argv.slice(2).filter(arg => arg !== "--");
const modes = ["--http", "--stdio", "--print-configs"];
const usage = "Usage: node server/hive-mcp/index.mjs [--http | --stdio | --print-configs]";
if (args.includes("-h") || args.includes("--help")) {
  console.log(`[i] ${usage}\nThe default is MCP over standard input and output. Use --http for local sync or --print-configs for setup snippets.`);
  process.exit(0);
}
if (args.length > 1 || args.length && !modes.includes(args[0])) {
  console.error(`[x] ${usage}`);
  process.exit(2);
}
const modeHttp = args.includes("--http");
const modeConfigs = args.includes("--print-configs");
const dbPath = resolveDefaultDbPath();
const rawPort = process.env.STAGEFLOOR_HIVE_PORT || "3774";
if (modeHttp && (!/^\d+$/.test(rawPort) || +rawPort > 65535)) {
  console.error("[x] STAGEFLOOR_HIVE_PORT must be an integer from 0 to 65535.");
  process.exit(2);
}
const host = process.env.STAGEFLOOR_HIVE_HOST || "127.0.0.1";
const bindProblem = modeHttp ? hiveBindProblem(host, process.env.STAGEFLOOR_HIVE_TOKEN || "") : null;
if (bindProblem) {
  console.error(`[x] ${bindProblem}`);
  process.exit(2);
}

if (modeConfigs) {
  const configs = buildCliRegistrationConfigs(entryScriptPath, dbPath);
  for (const cfg of configs) {
    console.log(`\n[i] ${cfg.label} · ${cfg.file}`);
    console.log(cfg.snippet);
  }
  process.exit(0);
}

let hive;
try {
  hive = openHiveDb(dbPath);
} catch (err) {
  console.error(`[x] Could not open the Hive database. ${err.message}`);
  process.exit(1);
}

if (modeHttp) {
  const port = Number(rawPort);
  const srv = createHiveHttpServer(hive, {
    entryScriptPath,
    host,
    port,
    onRefusedOrigin: (origin) => {
      // Name the page only when the browser sent a plain web origin.
      if (!URL.canParse(origin) || new URL(origin).origin !== origin) return;
      process.stderr.write(`[!] Refused a page at ${origin}. If this is your Stage Floor, add it to STAGEFLOOR_HIVE_ALLOWED_ORIGINS and restart Hive.\n`);
    }
  });
  try {
    const { url } = await srv.listen();
    process.stderr.write(`[ok] Hive is listening at ${url}\n[i] Database · ${dbPath}\n`);
  } catch (err) {
    console.error(`[x] Could not start Hive. ${err.message}`);
    await srv.close();
    hive.close();
    process.exit(1);
  }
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
