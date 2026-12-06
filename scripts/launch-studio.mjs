#!/usr/bin/env node
/**
 * One-command studio launcher (`pnpm studio`):
 * Ensures headless T3 Code (:3773), stagefloor-hive SQLite FTS5 (:3774), and Vite UI (:5174) are up.
 * Cleans up ONLY the child processes this launcher spawned on Ctrl+C / exit.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lanMode = process.argv.includes("--lan");
const children = [];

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

function findInstalledT3() {
  const localApp = process.env.LOCALAPPDATA || "";
  const root = process.env.T3CODE_INSTALL_DIR || path.join(localApp, "Programs", "t3code");
  const binMjs = path.join(root, "resources", "server.asar", "apps", "server", "dist", "bin.mjs");
  if (!fs.existsSync(binMjs)) return null;
  for (const name of ["T3 Code (Nightly).exe", "T3 Code.exe"]) {
    const exe = path.join(root, name);
    if (fs.existsSync(exe)) return { exe, binMjs };
  }
  return null;
}

async function main() {
  // 1. Headless T3 Code (:3773)
  if (await isPortOpen(3773)) {
    console.log("[studio] T3 Code already listening on :3773 (attaching)");
  } else {
    const t3 = findInstalledT3();
    if (t3) {
      const args = [t3.binMjs, "--port", "3773", "--no-browser", ...(lanMode ? ["--lan"] : ["--host", "127.0.0.1"])];
      const child = spawn(t3.exe, args, {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
        stdio: "ignore",
        windowsHide: true
      });
      children.push(child);
      console.log(`[studio] launched headless T3 Code on :3773${lanMode ? " (--lan)" : ""}`);
    } else {
      console.log("[studio] T3 Code not found in %LOCALAPPDATA%\\Programs\\t3code — continuing in Demo / remote mode");
    }
  }

  // 2. stagefloor-hive SQLite FTS5 HTTP API (:3774)
  if (await isPortOpen(3774)) {
    console.log("[studio] stagefloor-hive already listening on :3774");
  } else {
    const hiveChild = spawn("node", [path.join(rootDir, "server", "hive-mcp", "index.mjs"), "--http"], {
      stdio: "inherit",
      windowsHide: true
    });
    children.push(hiveChild);
  }

  // 3. Vite UI (:5174)
  if (await isPortOpen(5174)) {
    console.log("[studio] Stage-Floor UI already running at http://127.0.0.1:5174/");
  } else {
    const viteChild = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["dev"], {
      cwd: rootDir,
      stdio: "inherit"
    });
    children.push(viteChild);
  }

  const cleanup = () => {
    for (const c of children) {
      try {
        c.kill();
      } catch {
        /* ignore */
      }
    }
    process.exit(0);
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
}

main();
