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
const lanMode = process.argv.includes("--lan");
const T3_PORT = Number(process.env.T3CODE_PORT) || 3773;
const HIVE_PORT = Number(process.env.STAGEFLOOR_HIVE_PORT) || 3774;
const UI_PORT = Number(process.env.STAGEFLOOR_UI_PORT) || 5174;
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
  const cleanup = () => {
    for (const c of children) {
      try {
        c.kill();
      } catch {
        /* ignore */
      }
    }
  };
  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    cleanup();
    process.exit(0);
  });

  try {
    // 1. Headless T3 Code (:3773 or $T3CODE_PORT)
    if (await isPortOpen(T3_PORT)) {
      console.log(`[studio] T3 Code already listening on :${T3_PORT} (attaching)`);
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
        children.push(child);
        console.log(`[studio] launched headless T3 Code on :${T3_PORT}${lanMode ? " (--lan)" : ""}`);
      } else {
        console.log("[studio] T3 Code not found (set T3CODE_INSTALL_DIR or install T3 Code) — continuing in Sandbox / remote mode");
      }
    }

    // 2. stagefloor-hive SQLite FTS5 HTTP API (:3774 or $STAGEFLOOR_HIVE_PORT)
    if (await isPortOpen(HIVE_PORT)) {
      console.log(`[studio] stagefloor-hive already listening on :${HIVE_PORT}`);
    } else {
      const hiveChild = spawn(process.execPath, [path.join(rootDir, "server", "hive-mcp", "index.mjs"), "--http"], {
        env: { ...process.env, STAGEFLOOR_HIVE_PORT: String(HIVE_PORT) },
        stdio: "inherit",
        windowsHide: true
      });
      children.push(hiveChild);
    }

    // 3. Vite UI (:5174 or $STAGEFLOOR_UI_PORT)
    if (await isPortOpen(UI_PORT)) {
      console.log(`[studio] Stage-Floor UI already running at http://127.0.0.1:${UI_PORT}/`);
    } else {
      const viteChild = spawn(
        process.platform === "win32" ? "pnpm.cmd" : "pnpm",
        ["dev", "--port", String(UI_PORT), ...(lanMode ? ["--host", "0.0.0.0"] : [])],
        {
          cwd: rootDir,
          stdio: "inherit",
          shell: process.platform === "win32"
        }
      );
      children.push(viteChild);
    }
  } catch (err) {
    cleanup();
    throw err;
  }
}

main();
