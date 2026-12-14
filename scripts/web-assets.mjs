import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const icons = [
  "icon.svg", "favicon.ico", "favicon-16.png", "favicon-32.png", "favicon-48.png",
  "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"
];

// Pages and the client use the same product drawings at every size.
export function stagePublic(dir = path.join(root, ".vite", "stage-floor")) {
  mkdirSync(dir, { recursive: true });
  for (const file of icons) copyFileSync(path.join(root, "docs", file), path.join(dir, file));
  copyFileSync(path.join(root, "public/manifest.webmanifest"), path.join(dir, "manifest.webmanifest"));
  copyFileSync(path.join(root, "docs/assets/rfs-icons.svg"), path.join(dir, "rfs-icons.svg"));
  return dir;
}

// Vite assigns content hashes to split JS, CSS, artwork and font files.
// Include those exact names. Never search outside the built static site.
export function writeWorker(dist) {
  const chunks = readdirSync(path.join(dist, "assets")).filter(file => /\.(js|css|woff2|png|svg|webp)$/.test(file));
  const files = ["index.html", "manifest.webmanifest", "rfs-icons.svg", ...icons,
    ...chunks.map(file => "assets/" + file)].sort();
  const code = readFileSync(path.join(root, "public/sw.js"), "utf8");
  const hash = createHash("sha256").update(code);
  for (const file of files) hash.update(file).update(readFileSync(path.join(dist, file)));
  const revision = hash.digest("hex").slice(0, 20);
  writeFileSync(path.join(dist, "sw.js"),
    "const revision = " + JSON.stringify(revision) + ";\nconst files = " + JSON.stringify(files) + ";\n" + code);
  return { files, revision };
}
