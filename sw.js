const CACHE = "ez-swing-phone-v12";
const FILES = [
  "./",
  "./index.html",
  "./phone.html",
  "./phone.js",
  "./swing-math.js",
  "./coach.js",
  "./faces.js",
  "./library.js",
  "./compare.js",
  "./grok.js",
  "./app.css",
  "./app.css?v=16",
  "./manifest.webmanifest",
  "./vendor/vision_bundle.js",
  "./vendor/vision_wasm_internal.js",
  "./vendor/vision_wasm_internal.wasm",
  "./vendor/vision_wasm_nosimd_internal.js",
  "./vendor/vision_wasm_nosimd_internal.wasm",
  "./vendor/pose_landmarker_lite.task",
  "./vendor/face_landmarker.task",
  "./vendor/blaze_face_short_range.tflite",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
      return response;
    }).catch(() => caches.match(event.request)),
  );
});
