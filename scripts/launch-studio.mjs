#!/usr/bin/env node
/**
 * One-command studio launcher (`pnpm studio`):
 * Ensures headless T3 Code (:3773), stagefloor-hive SQLite FTS5 (:3774), and Vite UI (:5174) are up.
 * Cleans up ONLY the child processes this launcher spawned on Ctrl+C / exit.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter(flag => flag !== "--");
const usage = "Usage: pnpm studio [--lan]";
if (args.includes("--help") || args.includes("-h")) {
  console.log(`[i] ${usage}\nStart Stage Floor and local Hive. Use an installed T3 Code server when available.\n--lan makes the studio and a new T3 Code server reachable from the network.`);
  process.exit(0);
}
if (args.some(flag => flag !== "--lan")) {
  console.error(`[x] ${usage}`);
  process.exit(2);
}
const lanMode = args.includes("--lan");
function portValue(key, fallback) {
  const input = process.env[key] || String(fallback);
  if (!/^\d+$/.test(input) || +input < 1 || +input > 65535) {
    console.error(`[x] ${key} must be a port between 1 and 65535.`);
    process.exit(2);
  }
  return Number(input);
}
const T3_PORT = portValue("T3CODE_PORT", 3773);
const HIVE_PORT = portValue("STAGEFLOOR_HIVE_PORT", 3774);
const UI_PORT = portValue("STAGEFLOOR_UI_PORT", 5174);
if (new Set([T3_PORT, HIVE_PORT, UI_PORT]).size !== 3) {
  console.error("[x] Choose different ports for T3 Code, Hive and Stage Floor.");
  process.exit(2);
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port });
    sock.setTimeout(250);
    sock.once("connect", () => {
      sock.destroy();
      resolve(true);
    });
    sock.once("error", () => resolve(false));
    sock.once("timeout", () => {
      sock.destroy();
      resolve(false);
    });
  });
}

function findInPath(names) {
  const sep = process.platform === "win32" ? ";" : ":";
  const dirs = (process.env.PATH || "").split(sep).filter(Boolean);
  if (process.platform !== "win32") {
    dirs.push("/opt/homebrew/bin", "/usr/local/bin", path.join(os.homedir(), ".local", "bin"));
  }
  for (const dir of dirs) {
    for (const name of names) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

function findInstalledT3() {
  const roots = [];
  if (process.env.T3CODE_INSTALL_DIR) roots.push(process.env.T3CODE_INSTALL_DIR);
  if (process.platform === "win32") {
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, "Programs", "t3code"));
    if (process.env.PROGRAMFILES) {
      roots.push(path.join(process.env.PROGRAMFILES, "t3code"));
      roots.push(path.join(process.env.PROGRAMFILES, "T3 Code"));
    }
  } else if (process.platform === "darwin") {
    roots.push(
      "/Applications/T3 Code (Nightly).app",
      "/Applications/T3 Code.app",
      path.join(os.homedir(), "Applications", "T3 Code (Nightly).app"),
      path.join(os.homedir(), "Applications", "T3 Code.app")
    );
  } else {
    roots.push("/opt/T3 Code", "/opt/t3code", "/usr/lib/t3code", path.join(os.homedir(), ".local", "share", "t3code"));
  }

  for (const root of roots) {
    const binMjs = [
      path.join(root, "resources", "server.asar", "apps", "server", "dist", "bin.mjs"),
      path.join(root, "Contents", "Resources", "server.asar", "apps", "server", "dist", "bin.mjs")
    ].find((p) => fs.existsSync(p));
    if (!binMjs) continue;
    const exe = [
      path.join(root, "T3 Code (Nightly).exe"),
      path.join(root, "T3 Code.exe"),
      path.join(root, "Contents", "MacOS", "T3 Code (Nightly)"),
      path.join(root, "Contents", "MacOS", "T3 Code"),
      path.join(root, "t3code"),
      path.join(root, "t3-code"),
      path.join(root, "T3 Code (Nightly)"),
      path.join(root, "T3 Code")
    ].find((p) => fs.existsSync(p));
    if (exe) return { kind: "electron", exe, binMjs };
  }

  const cli = findInPath(process.platform === "win32" ? ["t3code.exe", "t3code.cmd", "t3.exe", "t3.cmd"] : ["t3code", "t3"]);
  if (cli) return { kind: "cli", exe: cli };
  return null;
}

async function main() {
  const children = new Set();
  let closing = false;
  const finish = code => {
    if (closing) return;
    closing = true;
    process.exitCode = code;
    for (const child of children) {
      if (child.exitCode === null && !child.killed) child.kill();
    }
  };
  const watch = (name, child, required = true) => {
    children.add(child);
    child.once("error", err => {
      children.delete(child);
      if (closing) return;
      console.error(`${required ? "[x]" : "[!]"} Could not start ${name}. ${err.message}`);
      if (required) finish(1);
    });
    child.once("exit", code => {
      children.delete(child);
      if (closing) return;
      if (code !== 0) console.error(`${required ? "[x]" : "[!]"} ${name} stopped unexpectedly.`);
      if (required) finish(code === 0 ? 0 : 1);
    });
  };
  process.once("SIGINT", () => finish(0));
  process.once("SIGTERM", () => finish(0));
  console.log("[i] Stage Floor");
  if (lanMode) console.warn("[!] Network access is on. Only use this on a trusted network.");

  try {
    // 1. Headless T3 Code (:3773 or $T3CODE_PORT)
    const existingT3 = await isPortOpen(T3_PORT);
    if (closing) return;
    if (existingT3) {
      console.log(`[i] Port ${T3_PORT} is in use. Skipping T3 Code startup.`);
    } else {
      const t3 = findInstalledT3();
      if (t3) {
        const commonArgs = ["--port", String(T3_PORT), "--no-browser", ...(lanMode ? ["--lan"] : ["--host", "127.0.0.1"])];
        const args = t3.kind === "electron" ? [t3.binMjs, ...commonArgs] : commonArgs;
        const needsShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(t3.exe);
        const child = spawn(t3.exe, args, {
          env: t3.kind === "electron" ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
          stdio: "ignore",
          windowsHide: true,
          shell: needsShell
        });
        watch("T3 Code", child, false);
        console.log(`[i] Starting T3 Code on port ${T3_PORT}${lanMode ? " (--lan)" : ""}`);
      } else {
        console.log("[i] T3 Code is unavailable. Use the sandbox or pair a remote server.");
      }
    }

    // 2. stagefloor-hive SQLite FTS5 HTTP API (:3774 or $STAGEFLOOR_HIVE_PORT)
    const existingHive = await isPortOpen(HIVE_PORT);
    if (closing) return;
    if (existingHive) {
      console.log(`[i] Port ${HIVE_PORT} is in use. Skipping Hive startup.`);
    } else {
      const hiveChild = spawn(process.execPath, [path.join(rootDir, "server", "hive-mcp", "index.mjs"), "--http"], {
        env: { ...process.env, STAGEFLOOR_HIVE_PORT: String(HIVE_PORT), STAGEFLOOR_UI_PORT: String(UI_PORT) },
        stdio: "inherit",
        windowsHide: true
      });
      watch("Hive", hiveChild);
    }

    // 3. Vite UI (:5174 or $STAGEFLOOR_UI_PORT)
    const existingUi = await isPortOpen(UI_PORT);
    if (closing) return;
    if (existingUi) {
      console.log(`[!] Port ${UI_PORT} is in use. Check http://127.0.0.1:${UI_PORT}/ or set STAGEFLOOR_UI_PORT.`);
    } else {
      // Start Vite directly so shutdown reaches it, including on Windows.
      const viteChild = spawn(
        process.execPath,
        [path.join(rootDir, "node_modules", "vite", "bin", "vite.js"),
          "--host", lanMode ? "0.0.0.0" : "127.0.0.1", "--port", String(UI_PORT), "--strictPort"],
        {
          cwd: rootDir,
          env: {
            ...process.env,
            ...(!process.stdout.isTTY || "NO_COLOR" in process.env ? { NO_COLOR: "1", FORCE_COLOR: undefined } : {}),
            VITE_STAGEFLOOR_LOCAL_SESSION: "1",
            VITE_STAGEFLOOR_T3_PORT: String(T3_PORT),
            VITE_STAGEFLOOR_HIVE_PORT: String(HIVE_PORT)
          },
          stdio: "inherit",
          windowsHide: true
        }
      );
      watch("Stage Floor", viteChild);
    }
  } catch (err) {
    console.error(`[x] Could not start Stage Floor. ${err.message}`);
    finish(1);
  }
}

main();
