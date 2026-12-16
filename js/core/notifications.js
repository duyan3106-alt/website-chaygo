import { db } from "../db/database.js";
import { state } from "../state.js";
import { genId } from "../utils.js";
import { toast } from "../ui/overlay.js";

const SEEN_ALERT_PREFIX = "cg_seen_notifs_";
const VAPID_CACHE_KEY = "cg_vapid_pub_v1";

let _pendingBackgroundPushes = [];

function getSeenAlertSet(userId) {
  try {
    const raw = JSON.parse(localStorage.getItem(`${SEEN_ALERT_PREFIX}${userId}`) || "[]");
    return new Set(Array.isArray(raw) ? raw.map(String) : []);
  } catch (_) {
    return new Set();
  }
}

function saveSeenAlertSet(userId, set) {
  try {
    const arr = [...set].slice(-200);
    localStorage.setItem(`${SEEN_ALERT_PREFIX}${userId}`, JSON.stringify(arr));
  } catch (_) {}
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArrayToBase64Url(buf) {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function getEffectiveVapidPublicKey() {
  const fromEnv = String(
    (typeof window !== "undefined" && window.__CHAYGO_ENV__?.VAPID_PUBLIC_KEY) || ""
  ).trim();
  if (fromEnv) return fromEnv;
  const fromState = String(state.pushConfig?.vapidPublicKey || "").trim();
  if (fromState) return fromState;
  try {
    return String(localStorage.getItem(VAPID_CACHE_KEY) || "").trim();
  } catch (_) {
    return "";
  }
}

export function isWebPushSupported() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    "serviceWorker" in navigator &&
    "PushManager" in window
  );
}

export function isIOSDevice() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalonePWA() {
  try {
    return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  } catch (_) {
    return false;
  }
}

/**
 * Tạo thông báo đẩy / nội bộ với danh sách người nhận chính xác (`recipientIds`).
 * Đồng thời xếp vào hàng đợi đẩy nền (Web Push Banner) ngay sau khi `db.persist()` thành công.
 */
export function pushNotification(dbData, {
  type = "info",
  title = "",
  body = "",
  route = "tong-quan",
  refId = "",
  senderId = null,
  senderName = "",
  recipientIds = [],
}) {
  if (!dbData) return null;
  dbData.notifications = Array.isArray(dbData.notifications) ? dbData.notifications : [];

  const cleanRecipients = [...new Set((recipientIds || []).map((id) => Number(id)).filter((id) => id > 0))];
  if (!cleanRecipients.length) return null;

  const item = {
    id: genId("NTF"),
    type,
    title: String(title || "Thông báo mới"),
    body: String(body || ""),
    route: String(route || "tong-quan"),
    refId: String(refId || ""),
    senderId: senderId != null ? Number(senderId) : null,
    senderName: String(senderName || ""),
    recipientIds: cleanRecipients,
    readBy: [],
    at: Date.now(),
  };

  dbData.notifications.unshift(item);
  dbData.notifications = dbData.notifications.slice(0, 200);
  _pendingBackgroundPushes.push(item);
  return item;
}

/**
 * Gọi tự động sau khi `db.persist()` lưu thành công lên Supabase để gửi Web Push Banner
 * tới các điện thoại đang khóa màn hình / thoát app.
 */
export async function flushPendingBackgroundPushes() {
  if (!_pendingBackgroundPushes.length) return;
  const batch = _pendingBackgroundPushes.splice(0, _pendingBackgroundPushes.length);
  if (!db.isSupabase || typeof db.adapter?.invokeSendPush !== "function") return;

  for (const item of batch) {
    db.adapter
      .invokeSendPush({
        notifId: item.id,
        title: item.title,
        body: item.body,
        route: item.route,
        refId: item.refId,
        recipientIds: item.recipientIds,
      })
      .catch(() => {});
  }
}

export function getNotificationsForUser(dbData, userId) {
  const uid = Number(userId);
  if (!uid || !dbData) return [];
  return (dbData.notifications || []).filter((n) =>
    Array.isArray(n.recipientIds) && n.recipientIds.map(Number).includes(uid)
  );
}

export function getUnreadNotificationCount(dbData, userId) {
  const uid = Number(userId);
  if (!uid) return 0;
  return getNotificationsForUser(dbData, uid).filter(
    (n) => !(Array.isArray(n.readBy) && n.readBy.map(Number).includes(uid))
  ).length;
}

export function markNotificationRead(dbData, notifId, userId) {
  const uid = Number(userId);
  if (!uid || !dbData) return false;
  const n = (dbData.notifications || []).find((x) => String(x.id) === String(notifId));
  if (!n) return false;
  n.readBy = Array.isArray(n.readBy) ? n.readBy.map(Number) : [];
  if (!n.readBy.includes(uid)) {
    n.readBy.push(uid);
    return true;
  }
  return false;
}

export function markAllNotificationsRead(dbData, userId) {
  const uid = Number(userId);
  if (!uid || !dbData) return 0;
  let count = 0;
  for (const n of getNotificationsForUser(dbData, uid)) {
    n.readBy = Array.isArray(n.readBy) ? n.readBy.map(Number) : [];
    if (!n.readBy.includes(uid)) {
      n.readBy.push(uid);
      count++;
    }
  }
  return count;
}

export function getPushPermissionStatus() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission; // "default" | "granted" | "denied"
}

export async function loadWebPushConfig() {
  if (db.isSupabase && typeof db.adapter?.getWebPushConfig === "function") {
    try {
      const cfg = await db.adapter.getWebPushConfig();
      if (cfg && typeof cfg === "object") {
        state.pushConfig = {
          vapidPublicKey: String(cfg.vapidPublicKey || "").trim(),
          myDevices: Number(cfg.myDevices) || 0,
          totalDevices: Number(cfg.totalDevices) || 0,
          subscribedAdmins: Array.isArray(cfg.subscribedAdmins) ? cfg.subscribedAdmins : [],
        };
        if (state.pushConfig.vapidPublicKey) {
          try {
            localStorage.setItem(VAPID_CACHE_KEY, state.pushConfig.vapidPublicKey);
          } catch (_) {}
        }
      }
    } catch (_) {}
  }

  state.devicePushSubscribed = false;
  if (isWebPushSupported()) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.pushManager) {
        const sub = await reg.pushManager.getSubscription();
        state.devicePushSubscribed = Boolean(sub);
      }
    } catch (_) {}
  }
  return state.pushConfig;
}

export async function saveVapidPublicKey(key) {
  const clean = String(key || "").trim();
  if (clean && !/^[A-Za-z0-9_-]{60,140}$/.test(clean)) {
    throw new Error("VAPID Public Key không hợp lệ (kiểm tra lại chuỗi copy từ web-push).");
  }
  if (db.isSupabase && typeof db.adapter?.setVapidPublicKey === "function") {
    await db.adapter.setVapidPublicKey(clean);
  }
  try {
    if (clean) localStorage.setItem(VAPID_CACHE_KEY, clean);
    else localStorage.removeItem(VAPID_CACHE_KEY);
  } catch (_) {}
  state.pushConfig = { ...(state.pushConfig || {}), vapidPublicKey: clean };
  await loadWebPushConfig();
  return clean;
}

async function ensurePushManagerSubscription(vapidPublicKey) {
  const reg = await navigator.serviceWorker.ready;
  if (!reg?.pushManager) {
    throw new Error("Trình duyệt không hỗ trợ PushManager nền.");
  }

  const desiredAppKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();

  if (sub && sub.options?.applicationServerKey) {
    const existingKey = uint8ArrayToBase64Url(sub.options.applicationServerKey);
    if (existingKey && existingKey !== vapidPublicKey) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
  }

  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: desiredAppKey,
    });
  }

  const json = sub.toJSON ? sub.toJSON() : {};
  const endpoint = sub.endpoint || json.endpoint || "";
  const p256dh = json.keys?.p256dh || uint8ArrayToBase64Url(sub.getKey?.("p256dh"));
  const auth = json.keys?.auth || uint8ArrayToBase64Url(sub.getKey?.("auth"));

  if (!endpoint || !p256dh || !auth) {
    throw new Error("Không lấy được khóa mã hóa PushSubscription từ thiết bị.");
  }

  if (db.isSupabase && typeof db.adapter?.upsertPushSubscription === "function") {
    await db.adapter.upsertPushSubscription({
      endpoint,
      p256dh,
      auth,
      userAgent: navigator.userAgent || "",
    });
  }

  state.devicePushSubscribed = true;
  await loadWebPushConfig();
  return sub;
}

export async function requestDevicePushPermission() {
  if (isIOSDevice() && !isStandalonePWA()) {
    throw new Error(
      "Trên iPhone, bạn phải bấm Chia sẻ → Thêm vào Màn hình chính, rồi mở CHAYGO từ biểu tượng ngoài Màn hình chính thì mới bật được thông báo đẩy dạng Banner."
    );
  }
  if (typeof window === "undefined" || !("Notification" in window)) {
    throw new Error("Trình duyệt này chưa hỗ trợ thông báo đẩy hệ thống.");
  }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    throw new Error("Bạn chưa cấp quyền hiển thị thông báo trên thiết bị này.");
  }

  await loadWebPushConfig();
  const vapidKey = getEffectiveVapidPublicKey();

  if (db.isSupabase && vapidKey && isWebPushSupported()) {
    await ensurePushManagerSubscription(vapidKey);
    return { permission: perm, backgroundPush: true };
  }

  await showNativePushBanner(
    "Đã bật thông báo trong app CHAYGO.ORDER",
    "Để nhận Banner khi đã thoát app, hãy nhập VAPID Public Key trong Cài đặt → Dữ liệu.",
    { route: "cai-dat" }
  );
  return { permission: perm, backgroundPush: false };
}

export async function syncPushSubscriptionIfGranted() {
  if (!state.user || state.mustChangePassword) return;
  await loadWebPushConfig();
  if (getPushPermissionStatus() !== "granted") return;
  const vapidKey = getEffectiveVapidPublicKey();
  if (!db.isSupabase || !vapidKey || !isWebPushSupported()) return;

  try {
    await ensurePushManagerSubscription(vapidKey);
  } catch (_) {}
}

export async function unregisterDevicePushSubscription() {
  if (!isWebPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub?.endpoint && db.isSupabase && typeof db.adapter?.deletePushSubscription === "function") {
      await db.adapter.deletePushSubscription(sub.endpoint);
    }
    state.devicePushSubscribed = false;
  } catch (_) {}
}

export async function sendTestBackgroundPush() {
  if (!state.user) throw new Error("Chưa đăng nhập.");
  if (!db.isSupabase) throw new Error("Cần kết nối Supabase để gửi thông báo đẩy nền.");
  const vapidKey = getEffectiveVapidPublicKey();
  if (!vapidKey) {
    throw new Error("Chưa cấu hình VAPID Public Key. Hãy bấm Cấu hình khóa VAPID trước.");
  }
  if (getPushPermissionStatus() !== "granted" || !state.devicePushSubscribed) {
    await requestDevicePushPermission();
  }
  const res = await db.adapter.invokeSendPush({
    notifId: `test-${Date.now()}`,
    title: `CHAYGO.ORDER · Thử thông báo đẩy`,
    body: `Xin chào ${state.user.n}! Thông báo đẩy nền dạng Banner đã hoạt động trên thiết bị này.`,
    route: "tong-quan",
    refId: "",
    recipientIds: [Number(state.user.id)],
  });
  return res || { sent: 0 };
}

export async function showNativePushBanner(title, body, data = {}, tag = "") {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  const opts = {
    body: String(body || ""),
    icon: "./assets/icons/icon-192.png",
    badge: "./assets/icons/favicon-32.png",
    tag: tag || `chaygo-${Date.now()}`,
    renotify: true,
    data,
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, opts);
        return true;
      }
    }
  } catch (_) {}

  try {
    const n = new Notification(title, opts);
    n.onclick = () => {
      window.focus();
      if (data?.route) location.hash = data.route;
      n.close();
    };
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Kiểm tra thông báo mới dành cho Admin hiện tại và đẩy toast (+ banner fallback nếu chưa bật Web Push nền).
 */
export async function checkAndTriggerPushAlerts(isInitialBoot = false) {
  const me = state.user;
  if (!me || !db.data) return;
  const uid = Number(me.id);
  const seen = getSeenAlertSet(uid);
  const mine = getNotificationsForUser(db.data, uid);

  const cutoff = isInitialBoot ? Date.now() - 5 * 60 * 1000 : 0;
  const freshUnread = [];

  for (const n of mine) {
    const idStr = String(n.id);
    const isRead = Array.isArray(n.readBy) && n.readBy.map(Number).includes(uid);
    if (seen.has(idStr)) continue;
    if (isRead) {
      seen.add(idStr);
      continue;
    }
    if (isInitialBoot && (Number(n.at) || 0) < cutoff) {
      seen.add(idStr);
      continue;
    }
    seen.add(idStr);
    freshUnread.push(n);
  }

  saveSeenAlertSet(uid, seen);

  if (!freshUnread.length) return;
  const latest = freshUnread[0];
  const extraCount = freshUnread.length > 1 ? ` (+${freshUnread.length - 1} thông báo khác)` : "";
  toast(`${latest.title}: ${latest.body}${extraCount}`, "ok");

  // Nếu máy chưa đăng ký Web Push nền thì hiển thị thông báo trình duyệt tại chỗ
  if (!state.devicePushSubscribed) {
    await showNativePushBanner(
      latest.title,
      `${latest.body}${extraCount}`,
      { route: latest.route, refId: latest.refId },
      latest.id
    );
  }
}
