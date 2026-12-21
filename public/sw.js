// The production build prepends the revision and a list of static files.
const scope = self.registration.scope;
const prefix = "stage-floor:" + scope + ":";
const name = prefix + revision;
const urls = new Set(files.map(file => new URL(file, scope).href));
const index = new URL("index.html", scope).href;

self.addEventListener("install", event => {
  // A failed download must leave the previous complete cache in service.
  event.waitUntil(caches.open(name).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, { cache: "reload" })))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== name)
      .map(key => caches.delete(key)));
    if (keys.includes("stage-floor-shell-v1")) {
      const old = await caches.open("stage-floor-shell-v1");
      await Promise.all(["", "index.html", "icon.svg", "manifest.webmanifest"]
        .map(file => old.delete(new URL(file, scope).href)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // SVG symbols share one cached sprite. Keep query parameters intact.
  url.hash = "";
  const entry = request.mode === "navigate" && (url.origin + url.pathname === scope || url.origin + url.pathname === index);
  // Do not persist host replies, pairing parameters, credentials or user data.
  if (!entry && !urls.has(url.href)) return;
  const key = entry ? index : url.href;
  event.respondWith((async () => {
    const cache = await caches.open(name);
    return (await cache.match(key)) || fetch(request);
  })());
});
