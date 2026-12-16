import {
  DEFAULT_ADMINS,
  DEFAULT_CFG,
  DEFAULT_PLATFORMS,
  DEFAULT_PROFIT_RATIO,
  DEFAULT_RESERVE_TARGET,
  EMPTY_BANK,
} from "../config.js";
import { deepClone } from "../utils.js";

const DB_KEY = "cg_db";
const BANK_KEY = "cg_bank";

function createSeedData() {
  const sampleCust = [
    { id: 1, n: "Khách lẻ", p: "", a: "", addrs: [] },
    { id: 2, n: "Lan Anh", p: "0901234567", a: "123 Nguyễn Trãi, Quận 1, TP.HCM", addrs: ["123 Nguyễn Trãi, Quận 1, TP.HCM"] },
    { id: 3, n: "Minh Châu", p: "0912345678", a: "45 Lê Lợi, Vũng Tàu", addrs: ["45 Lê Lợi, Vũng Tàu"] },
  ];
  const sampleProd = [
    { id: 1, n: "Túi mini", sku: "TM-01", cost: 76000, p: 110000, stock: 3, min: 2 },
    { id: 2, n: "Ví da nhỏ", sku: "VD-02", cost: 128000, p: 185000, stock: 0, min: 1 },
    { id: 3, n: "Kẹp tóc (set 3)", sku: "KT-03", cost: 28000, p: 45000, stock: 12, min: 5 },
    { id: 4, n: "Áo khoác gió", sku: "AK-04", cost: 230000, p: 320000, stock: 1, min: 2 },
    { id: 5, n: "Ốp lưng điện thoại", sku: "OL-05", cost: 36000, p: 60000, stock: 8, min: 3 },
  ];
  const sampleTime = Date.parse("2026-11-22T14:13:00+07:00");
  return {
    cust: sampleCust,
    prod: sampleProd,
    inv: [
      {
        id: "261122-19RJ-002",
        at: sampleTime,
        cust: sampleCust[0],
        items: [{ pid: 1, n: "Túi mini", p: 110000, q: 1, cost: 76000 }],
        pct: 0,
        disc: 0,
        ship: 25000,
        chg: [],
        costs: [],
        note: "",
        dep: 50,
        stockDeducted: { "1": 1 },
        pays: [{ id: 1, at: sampleTime, a: 67500, m: "bank", st: "ok", by: "Duy An" }],
        refunds: [],
        tb: [],
        st: "saved",
        by: "Duy An",
        ord: "Chưa đặt hàng",
        log: [{ at: sampleTime, by: "Duy An", t: "Tạo hóa đơn (mẫu)" }],
      },
    ],
    mv: [],
    calc: [],
    seq: 3,
    cfg: deepClone(DEFAULT_CFG),
    audit: [],
    acc: [
      { id: "bank", n: "Ngân hàng", open: 0 },
      { id: "cash", n: "Tiền mặt", open: 0 },
    ],
    ft: [],
    cap: [],
    dist: [],
    ratio: [...DEFAULT_PROFIT_RATIO],
    target: DEFAULT_RESERVE_TARGET,
    adm: deepClone(DEFAULT_ADMINS),
    resetRequests: [],
    trackNotes: [],
    personalNotes: [],
    reqSlips: [],
    notifications: [],
  };
}

/**
 * Chuẩn hóa & di trú an toàn dữ liệu cũ từ `cg_db` (không làm mất hóa đơn hay số dư).
 */
export function normalizeDatabase(raw) {
  const base = createSeedData();
  if (!raw || !Array.isArray(raw.inv)) {
    return base;
  }

  const normalized = {
    ...base,
    inv: raw.inv.map((v) => ({
      disc: 0,
      refunds: [],
      tb: [],
      stockDeducted: v.stockDeducted && typeof v.stockDeducted === "object" ? v.stockDeducted : {},
      ...v,
      tb: (v.tb || []).map((t) => ({
        platform: t.platform || "Taobao",
        ...t,
        tracks: (t.tracks || []).map((k) => ({
          platform: k.platform || t.platform || "Taobao",
          ...k,
        })),
      })),
    })),
    seq: Number(raw.seq) || base.seq,
    cust: (raw.cust || base.cust).map((c) => ({
      deleted: false,
      ...c,
      addrs: Array.isArray(c.addrs) ? c.addrs : c.a ? [c.a] : [],
    })),
    prod: (raw.prod || base.prod).map((p) => ({
      deleted: false,
      ...p,
    })),
    mv: raw.mv || [],
    calc: raw.calc || [],
    acc: raw.acc || base.acc,
    ft: raw.ft || [],
    cap: raw.cap || [],
    dist: raw.dist || [],
    ratio: Array.isArray(raw.ratio) && raw.ratio.length === 3 ? raw.ratio : base.ratio,
    target: raw.target != null ? Number(raw.target) : base.target,
    audit: raw.audit || [],
    resetRequests: Array.isArray(raw.resetRequests) ? raw.resetRequests : [],
    trackNotes: Array.isArray(raw.trackNotes) ? raw.trackNotes : [],
    personalNotes: Array.isArray(raw.personalNotes) ? raw.personalNotes : [],
    reqSlips: Array.isArray(raw.reqSlips) ? raw.reqSlips : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    cfg: {
      ...deepClone(DEFAULT_CFG),
      ...(raw.cfg || {}),
      // Di trú an toàn từ công thức cũ (chưa có cnAdd) sang thông số mới 4,100 / +1 CNY / 12,000
      cny: raw.cfg && raw.cfg.cnAdd == null && raw.cfg.cny === 4200 ? 4100 : (raw.cfg?.cny ?? DEFAULT_CFG.cny),
      cnAdd: raw.cfg?.cnAdd ?? DEFAULT_CFG.cnAdd,
      cnFixedFee: raw.cfg?.cnFixedFee ?? DEFAULT_CFG.cnFixedFee,
      platforms:
        Array.isArray(raw.cfg?.platforms) && raw.cfg.platforms.length
          ? raw.cfg.platforms
          : [...DEFAULT_PLATFORMS],
    },
    adm:
      Array.isArray(raw.adm) && raw.adm.length
        ? DEFAULT_ADMINS.map((def, idx) => {
            const existing = raw.adm.find((x) => Number(x.id) === def.id) || raw.adm[idx] || {};
            const isPlaceholder = !existing.e || /@chaygo\.example$/i.test(existing.e);
            return {
              ...def,
              ...existing,
              n: isPlaceholder ? def.n : existing.n || def.n,
              e: isPlaceholder ? def.e : existing.e,
              avatar: typeof existing.avatar === "string" ? existing.avatar : "",
              mustChangePassword:
                existing.mustChangePassword != null ? Boolean(existing.mustChangePassword) : true,
            };
          })
        : deepClone(DEFAULT_ADMINS),
  };
  return normalized;
}

export class LocalStorageAdapter {
  constructor() {
    this.mode = "local";
    this.label = "Chế độ cục bộ (chưa đồng bộ)";
  }

  async load() {
    let rawDb = null;
    let rawBank = null;
    try {
      rawDb = JSON.parse(localStorage.getItem(DB_KEY) || "null");
      rawBank = JSON.parse(localStorage.getItem(BANK_KEY) || "null");
    } catch (_) {
      rawDb = null;
      rawBank = null;
    }

    const data = normalizeDatabase(rawDb);
    const bank = {
      ...deepClone(EMPTY_BANK),
      ...(rawBank && typeof rawBank === "object" ? rawBank : {}),
    };
    return { data, bank };
  }

  async save(data, bank) {
    try {
      localStorage.setItem(DB_KEY, JSON.stringify(data));
      if (bank) {
        localStorage.setItem(BANK_KEY, JSON.stringify(bank));
      }
      return true;
    } catch (err) {
      throw new Error("Không thể lưu dữ liệu vào trình duyệt (có thể bộ nhớ đầy).");
    }
  }

  async reset() {
    try {
      localStorage.removeItem(DB_KEY);
      localStorage.removeItem(BANK_KEY);
    } catch (_) {}
    return this.load();
  }
}
