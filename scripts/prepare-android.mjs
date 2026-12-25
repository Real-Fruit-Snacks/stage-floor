#!/usr/bin/env node
/**
 * Idempotent Android release preparation hook for Stage Floor.
 * Runs before `tauri android build` to ensure:
 * 1. `usesCleartextTraffic = "true"` in build.gradle.kts so Android release APKs can pair
 *    and connect to local/LAN/WireGuard/NetBird/Tailscale `http://` & `ws://` T3 Code servers.
 * 2. `CAMERA` (+ optional camera hardware feature) and `POST_NOTIFICATIONS` permissions are
 *    declared in AndroidManifest.xml for QR pairing code scanning and local notifications.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function prepareAndroid({
  root = process.cwd(),
  gradlePath = path.join(root, "src-tauri", "gen", "android", "app", "build.gradle.kts"),
  manifestPath = path.join(root, "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml"),
  log = console.log
} = {}) {
  const result = {
    gradleExists: fs.existsSync(gradlePath),
    gradlePatched: false,
    manifestExists: fs.existsSync(manifestPath),
    manifestPatched: false,
    addedEntries: []
  };

  if (result.gradleExists) {
    const src = fs.readFileSync(gradlePath, "utf8");
    const patched = src.replace(
      /manifestPlaceholders\["usesCleartextTraffic"\]\s*=\s*"false"/g,
      'manifestPlaceholders["usesCleartextTraffic"] = "true"'
    );
    if (patched !== src) {
      fs.writeFileSync(gradlePath, patched, "utf8");
      result.gradlePatched = true;
      log("[ok] Enabled HTTP and WebSocket connections in the Android build.");
    }
  } else {
    log(`[!] ${gradlePath} not found (run \`tauri android init\` first)`);
  }

  if (result.manifestExists) {
    const orig = fs.readFileSync(manifestPath, "utf8");
    let src = orig;
    const entries = [
      { key: "android.permission.CAMERA", xml: '<uses-permission android:name="android.permission.CAMERA" />' },
      { key: "android.hardware.camera", xml: '<uses-feature android:name="android.hardware.camera" android:required="false" />' },
      { key: "android.permission.POST_NOTIFICATIONS", xml: '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />' }
    ];

    const internetRegex = /<uses-permission\b[^>]*android:name="android\.permission\.INTERNET"[^>]*\/>/;
    const appTagRegex = /<application\b/;

    for (const entry of entries) {
      if (src.includes(entry.key)) continue;
      let next = src;
      if (internetRegex.test(src)) {
        next = src.replace(internetRegex, (match) => `${match}\n    ${entry.xml}`);
      } else if (appTagRegex.test(src)) {
        next = src.replace(appTagRegex, (match) => `    ${entry.xml}\n    ${match}`);
      }
      if (next !== src && next.includes(entry.key)) {
        src = next;
        result.addedEntries.push(entry.key);
      } else {
        throw new Error(`[prepare-android] failed to insert ${entry.key} into ${manifestPath}`);
      }
    }

    if (src !== orig) {
      fs.writeFileSync(manifestPath, src, "utf8");
      result.manifestPatched = true;
      log(`[ok] Added ${result.addedEntries.join(", ")} in AndroidManifest.xml`);
    }
  } else {
    log(`[!] ${manifestPath} not found (run \`tauri android init\` first)`);
  }

  return result;
}

// Node resolves links in the module address, so resolve them in the command as well.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareAndroid();
  await import("./patch-android-gen.mjs");
}
