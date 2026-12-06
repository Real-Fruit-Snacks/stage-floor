#!/usr/bin/env node
/**
 * Applies Stage-Floor Android patches after `tauri android init`:
 * 1. Enables android:usesCleartextTraffic="true" for NetBird/LAN ws:// T3 Code connections.
 * 2. Configures WindowInsetsCompat safe-area padding (status bar, 3-button/gesture nav, cutout & IME).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "src-tauri", "gen", "android", "app", "src", "main", "AndroidManifest.xml");
const mainActPath = path.join(
  root,
  "src-tauri",
  "gen",
  "android",
  "app",
  "src",
  "main",
  "java",
  "tools",
  "rfs",
  "stagefloor",
  "MainActivity.kt"
);

if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, "utf8");
  if (!xml.includes("usesCleartextTraffic")) {
    xml = xml.replace(/<application\b/, '<application android:usesCleartextTraffic="true"');
    fs.writeFileSync(manifestPath, xml, "utf8");
  }
}

if (fs.existsSync(mainActPath)) {
  fs.writeFileSync(
    mainActPath,
    `package tools.rfs.stagefloor

import android.graphics.Color
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.parseColor("#050507")),
      navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#050507"))
    )
    super.onCreate(savedInstanceState)

    val root = findViewById<View>(android.R.id.content)
    root.setBackgroundColor(Color.parseColor("#050507"))
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, windowInsets ->
      val insets = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      v.setPadding(insets.left, insets.top, insets.right, insets.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(root)
  }
}
`,
    "utf8"
  );
}
console.log("[android] Applied cleartext NetBird WS + WindowInsetsCompat safe-area patches.");
