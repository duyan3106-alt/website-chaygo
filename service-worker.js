const CACHE_NAME = "chaygo-order-v2.5.0";

const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/images/logo.jpg",
  "./assets/icons/favicon-32.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/default-avatar.svg",
  "./css/tokens.css",
  "./css/style.css",
  "./css/components.css",
  "./css/responsive.css",
  "./js/app.js",
  "./js/auth.js",
  "./js/config.js",
  "./js/navigation.js",
  "./js/state.js",
  "./js/utils.js",
  "./js/core/address-parser.js",
  "./js/core/calculations.js",
  "./js/core/inventory.js",
  "./js/core/ledger.js",
  "./js/core/notifications.js",
  "./js/core/password-policy.js",
  "./js/core/receipt.js",
  "./js/core/reset-service.js",
  "./js/core/vietqr.js",
  "./js/db/database.js",
  "./js/db/local-adapter.js",
  "./js/db/supabase-adapter.js",
  "./js/ui/avatar.js",
  "./js/ui/charts.js",
  "./js/ui/icons.js",
  "./js/ui/overlay.js",
  "./js/modules/capital.js",
  "./js/modules/cash-funds.js",
  "./js/modules/customers.js",
  "./js/modules/dashboard.js",
  "./js/modules/design-system.js",
  "./js/modules/finance.js",
  "./js/modules/invoices.js",
  "./js/modules/orders.js",
  "./js/modules/tracking.js",
  "./js/modules/notes.js",
  "./js/modules/requests.js",
  "./js/modules/pos.js",
  "./js/modules/pricing.js",
  "./js/modules/products.js",
  "./js/modules/profit-distribution.js",
  "./js/modules/settings.js",
  "./js/modules/transactions.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Không bao giờ cache API Supabase, Auth hoặc Realtime
  if (url.hostname.endsWith(".supabase.co") || url.pathname.includes("/auth/v1/") || url.pathname.includes("/rest/v1/")) {
    return;
  }

  // Không cache env.js để luôn nhận cấu hình môi trường mới nhất
  if (url.pathname.endsWith("/env.js")) {
    event.respondWith(fetch(req).catch(() => new Response("window.__CHAYGO_ENV__=window.__CHAYGO_ENV__||{};", { headers: { "Content-Type": "application/javascript" } })));
    return;
  }

  // Điều hướng trang HTML: Network-first, fallback cache khi mất mạng
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Tài nguyên cùng nguồn: Network-first để cập nhật code JS/CSS luôn có hiệu lực ngay lập tức, fallback cache khi mất mạng
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = {
      title: "CHAYGO.ORDER",
      body: event.data ? event.data.text() : "Bạn có thông báo mới",
    };
  }

  const title = String(payload.title || "CHAYGO.ORDER");
  const options = {
    body: String(payload.body || ""),
    icon: "./assets/icons/icon-192.png",
    badge: "./assets/icons/favicon-32.png",
    tag: String(payload.id || `chaygo-${Date.now()}`),
    renotify: true,
    data: {
      id: String(payload.id || ""),
      route: String(payload.route || "tong-quan"),
      refId: String(payload.refId || ""),
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const route = event.notification?.data?.route || "tong-quan";
  const targetUrl = new URL(`./index.html#${route}`, self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          return client.focus().then(() => {
            if ("navigate" in client) {
              return client.navigate(targetUrl).catch(() => {});
            }
          });
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
