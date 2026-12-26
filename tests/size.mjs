// Run after pnpm build. Fails when the web build grows past a limit, so a large file cannot slip in unseen.
// Raise a limit only on purpose, in the change that needs the room.
import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const dist = path.resolve(import.meta.dirname, "../dist");
if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("[x] There is no build in dist. Run pnpm build first.");
  process.exit(2);
}
const page = fs.readFileSync(path.join(dist, "index.html"), "utf8");
const start = [...page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map(match => match[1]);
const all = fs.readdirSync(dist, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile());
const sum = sizes => sizes.reduce((total, size) => total + size, 0) / 1000;

const checks = [
  ["Scripts and styles at start, gzip", sum(start.map(file => gzipSync(fs.readFileSync(path.join(dist, file))).length)), 315],
  ["Whole build", sum(all.map(entry => fs.statSync(path.join(entry.parentPath, entry.name)).size)), 2700]
];
for (const [label, size, limit] of checks) {
  const ok = start.length > 1 && size <= limit;
  console[ok ? "log" : "error"](`${ok ? "[ok]" : "[x]"} ${label}: ${size.toFixed(1)} kB of ${limit} kB`);
  if (!ok) process.exitCode = 1;
}
