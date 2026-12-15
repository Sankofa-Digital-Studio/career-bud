"use strict";

const CACHE_VERSION = "careerbud-v2";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const APP_SHELL_ASSETS = [
  "/",
  "/index.html",
  "/offline.html",
  "/manifest.json",
  "/favicon.svg",
  "/favicon.ico",
  "/favicon-16x16.png",
  "/favicon-32x32.png",
  "/apple-touch-icon.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/workspace.css",
  "/workspace.js",
  "/company-research.css",
  "/company-research.js",
  "/career-entry.css",
  "/evidence-library.css",
  "/evidence-library.js",
  "/cv-workflow.css",
  "/cv-import.js",
  "/pwa.css",
  "/pwa.js",
  "/intro-guide.css",
  "/intro-guide.js",
  "/google-workspace-bridge.js",
  "/career-ai-coach.js",
  "/media/careerbud-intro-poster.png",
  "/media/careerbud-intro.vtt",
  "/vendor/cv-import/jszip.min.js",
  "/vendor/cv-import/pdf.min.mjs",
  "/vendor/cv-import/pdf.worker.min.mjs"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function shouldBypassRequest(request, url) {
  if (request.method !== "GET") return true;
  if (request.headers.has("range")) return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  if (url.origin !== self.location.origin) return true;
  if (url.hostname.endsWith("supabase.co")) return true;
  if (url.pathname === "/sw.js" || url.pathname.startsWith("/api/")) return true;
  return false;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (shouldBypassRequest(request, url)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(
              caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy))
            );
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          if (url.pathname === "/" || url.pathname === "/index.html") {
            const rootShell =
              (await caches.match("/index.html")) || (await caches.match("/"));
            if (rootShell) return rootShell;
          }
          const offlinePage = await caches.match("/offline.html");
          if (offlinePage) return offlinePage;
          return new Response("Offline. Please reconnect and try again.", {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.status === 200 && response.type === "basic") {
          const copy = response.clone();
          event.waitUntil(
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy))
          );
        }
        return response;
      });
    })
  );
});
