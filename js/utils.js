import { TIMEZONE, TZ_OFFSET_MS } from "./config.js";

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const esc = (value) =>
  String(value ?? "").replace(/[&<>"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  }[ch]));

export const fm = (amount) => Math.round(Number(amount) || 0).toLocaleString("en-US");

export const num = (value) => parseInt(String(value ?? "").replace(/\D/g, ""), 10) || 0;

export const signedNum = (value) => {
  const s = String(value ?? "").trim();
  const neg = s.startsWith("-");
  const digits = s.replace(/\D/g, "");
  if (!digits) return 0;
  const n = parseInt(digits, 10) || 0;
  return neg ? -n : n;
};

export const dec = (value) => parseFloat(String(value ?? "").replace(",", ".")) || 0;

export const sA = (arr, fn) => arr.reduce((sum, item) => sum + fn(item), 0);

export const deepClone = (obj) =>
  typeof structuredClone === "function" ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));

export const fmtT = (timestamp) =>
  new Date(timestamp).toLocaleString("en-GB", {
    timeZone: TIMEZONE,
    hour12: false,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export const todayISO = () =>
  new Date(Date.now() + TZ_OFFSET_MS).toISOString().slice(0, 10);

export const ym = (timestamp) =>
  new Date(timestamp + TZ_OFFSET_MS).toISOString().slice(0, 7);

export const dateKeyVN = (timestamp) =>
  new Date(timestamp + TZ_OFFSET_MS).toISOString().slice(0, 10);

export const parseVNDateNoon = (isoDate) =>
  isoDate ? Date.parse(`${isoDate}T12:00:00+07:00`) : NaN;

let _idCounter = 0;
export function genId(prefix = "") {
  _idCounter = (_idCounter + 1) % 10000;
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  const seq = String(_idCounter).padStart(4, "0");
  return `${prefix}${ts}${rand}${seq}`;
}

export function newInvoiceCode(seqNumber) {
  const d = new Date(Date.now() + TZ_OFFSET_MS);
  const pad2 = (n) => String(n).padStart(2, "0");
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let rand = "";
  for (let i = 0; i < 4; i++) {
    rand += chars[(Math.random() * chars.length) | 0];
  }
  return (
    String(d.getUTCFullYear()).slice(2) +
    pad2(d.getUTCMonth() + 1) +
    pad2(d.getUTCDate()) +
    "-" +
    rand +
    "-" +
    String(seqNumber).padStart(3, "0")
  );
}

export const noVN = (str) =>
  String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .replace(/[^A-Za-z0-9 \-]/g, "");

/**
 * Tải Blob chuẩn trình duyệt (không phụ thuộc window.claude.use).
 * Hỗ trợ Desktop Chrome/Edge/Firefox và iOS Safari.
 */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  if (!ok) throw new Error("Clipboard unavailable");
  return true;
}

export async function copyImageBlob(blob) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("Trình duyệt không hỗ trợ sao chép ảnh trực tiếp.");
  }
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}

export function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result || "")));
      } catch (err) {
        reject(new Error("Tệp JSON không hợp lệ."));
      }
    };
    reader.onerror = () => reject(new Error("Không thể đọc tệp."));
    reader.readAsText(file, "utf-8");
  });
}
