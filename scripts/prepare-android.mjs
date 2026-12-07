#!/usr/bin/env node
/**
 * Idempotent Android release preparation hook for Stage-Floor.
 * Runs before `tauri android build` to ensure:
 * 1. `usesCleartextTraffic = "true"` in build.gradle.kts so Android release APKs can pair
 *    and connect to local/LAN/WireGuard/NetBird/Tailscale `http://` & `ws://` T3 Code servers.
 * 2. `CAMERA` and `POST_NOTIFICATIONS` permissions are declared in AndroidManifest.xml
 *    for QR pairing code scanning and local gate/turn notifications.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const gradlePath = path.join(root, "src-tauri", "gen", "android", "app", "build.gradle.kts");
const manifestPath = path.join(root, "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml");

if (fs.existsSync(gradlePath)) {
  const src = fs.readFileSync(gradlePath, "utf8");
  const patched = src.replace(
    /manifestPlaceholders\["usesCleartextTraffic"\]\s*=\s*"false"/g,
    'manifestPlaceholders["usesCleartextTraffic"] = "true"'
  );
  if (patched !== src) {
    fs.writeFileSync(gradlePath, patched, "utf8");
    console.log("[prepare-android] enabled usesCleartextTraffic=true in build.gradle.kts");
  }
}

if (fs.existsSync(manifestPath)) {
  let src = fs.readFileSync(manifestPath, "utf8");
  const perms = [
    "android.permission.CAMERA",
    "android.permission.POST_NOTIFICATIONS"
  ];
  let changed = false;
  for (const perm of perms) {
    if (!src.includes(perm)) {
      src = src.replace(
        /<uses-permission android:name="android\.permission\.INTERNET"\s*\/>/,
        `$&\n    <uses-permission android:name="${perm}" />`
      );
      changed = true;
    }
  }
  if (changed) {
    fs.writeFileSync(manifestPath, src, "utf8");
    console.log("[prepare-android] ensured CAMERA + POST_NOTIFICATIONS permissions in AndroidManifest.xml");
  }
}
