#!/usr/bin/env node
/** Brand only generated Android resources. Run via pnpm tauri:android. */
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const main = path.join(root, "src-tauri/gen/android/app/src/main");
const res = path.join(main, "res");
const cache = path.join(root, ".vite/android-icons");
const put = (name, body) => {
  const dest = path.join(res, name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, body);
};

if (!fs.existsSync(path.join(main, "AndroidManifest.xml"))) {
  throw new Error("Run pnpm tauri android init first.");
}

// Produce the five launcher densities from the same assets as the PWA.
// The inset in the maskable image keeps the headset inside the adaptive mask.
fs.mkdirSync(cache, { recursive: true });
const config = path.join(cache, "source.json");
fs.writeFileSync(config, JSON.stringify({
  default: path.join(root, "docs/icon.svg"),
  android_fg: path.join(root, "docs/icon-maskable-512.png"),
  android_fg_scale: 100,
  bg_color: "#050507"
}));
const cli = fileURLToPath(import.meta.resolve("@tauri-apps/cli/tauri.js"));
execFileSync(process.execPath, [cli, "icon", config, "--output", cache], { cwd: root });
fs.cpSync(path.join(cache, "android"), res, { recursive: true, force: true });
const adaptive = fs.readFileSync(path.join(res, "mipmap-anydpi-v26/ic_launcher.xml"), "utf8");
put("mipmap-anydpi-v26/ic_launcher_round.xml", adaptive);
for (const shape of ["ic_launcher", "ic_launcher_round"]) {
  put(`mipmap-anydpi-v33/${shape}.xml`, adaptive.replace("</adaptive-icon>",
    '  <monochrome android:drawable="@drawable/ic_launcher_foreground"/>\n</adaptive-icon>'));
}

// Single-color stencil for notification masks and Android's themed icons.
const paths = `<path android:fillColor="#FFFFFFFF" android:fillType="evenOdd"
    android:pathData="M12 30V19H16V14H21V10H43V14H48V19H52V30H55V42H51V48H46V52H30V47H44V43H47V27H46V20H41V16H23V20H18V27H17V42H9V30Z M23 22H41V26H44V38H40V42H24V38H20V26H23Z M25 28V36H30V28Z M34 28V36H39V28Z"/>`;
const vector = (size, inset) => `<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="${size}dp" android:height="${size}dp"
  android:viewportWidth="${64 + inset * 2}" android:viewportHeight="${64 + inset * 2}">
  <group android:translateX="${inset}" android:translateY="${inset}">${paths}</group>
</vector>\n`;
put("drawable/ic_studio.xml", vector(24, 0));
put("drawable-v24/ic_launcher_foreground.xml", vector(108, 10));
put("drawable/ic_launcher_background.xml", '<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="#050507"/></shape>\n');
put("values/strings.xml", `<resources>
  <string name="app_name">Stage Floor</string>
  <string name="main_activity_title">Stage Floor</string>
</resources>\n`);
for (const dir of ["values", "values-night"]) {
  put(`${dir}/themes.xml`, `<resources>
  <style name="Theme.stage_floor" parent="Theme.Material3.DayNight.NoActionBar">
    <item name="android:windowBackground">#050507</item>
    <item name="android:statusBarColor">#050507</item>
    <item name="android:navigationBarColor">#050507</item>
    <item name="android:colorAccent">#F06E2B</item>
    <item name="colorPrimary">#1F547A</item>
  </style>
</resources>\n`);
}
put("layout/activity_main.xml", `<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
  android:layout_width="match_parent" android:layout_height="match_parent" android:background="#050507"/>\n`);
const manifest = path.join(main, "AndroidManifest.xml");
const xml = fs.readFileSync(manifest, "utf8");
if (!xml.includes("android:roundIcon")) {
  fs.writeFileSync(manifest, xml.replace('android:icon="@mipmap/ic_launcher"',
    'android:icon="@mipmap/ic_launcher" android:roundIcon="@mipmap/ic_launcher_round"'));
}

fs.writeFileSync(path.join(main, "java/tools/rfs/stagefloor/MainActivity.kt"), `package tools.rfs.stagefloor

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
`);
console.log("[ok] Applied Stage Floor launcher, notifications, splash and safe area insets.");
