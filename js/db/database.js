import { getRuntimeEnv } from "../config.js";
import { genId, deepClone } from "../utils.js";
import { buildLedger } from "../core/ledger.js";
import {
  expireOverdueResetRequests,
  getActivePendingResetRequest,
  createLocalResetRequest,
  approveLocalResetRequest,
  rejectLocalResetRequest,
  cancelLocalResetRequest,
} from "../core/reset-service.js";
import { LocalStorageAdapter, normalizeDatabase } from "./local-adapter.js";
import { SupabaseAdapter } from "./supabase-adapter.js";

/**
 * Facade tầng dữ liệu duy nhất của ứng dụng.
 * Mọi module UI chỉ đọc/ghi qua `db`, không gọi trực tiếp localStorage hay Supabase.
 */
class DatabaseService {
  constructor() {
    this.adapter = new LocalStorageAdapter();
    this.data = null;
    this.bank = null;
    this._version = 0;
    this._ledgerCache = null;
    this._ledgerVersion = -1;
    this._listeners = new Set();
    this.syncStatus = "local"; // "local" | "synced" | "syncing" | "offline" | "error"
    this.lastSyncAt = null;
    this.lastSyncError = "";
  }

  get users() {
    return this.data?.adm || [];
  }

  get cfg() {
    return this.data?.cfg || {};
  }

  get isSupabase() {
    return this.adapter.mode === "supabase";
  }

  getModeInfo() {
    const env = getRuntimeEnv();
    return {
      mode: this.adapter.mode,
      label: this.adapter.label,
      synced: this.adapter.mode === "supabase",
      hasSupabaseConfig: env.hasSupabase,
      configSource: env.source,
      syncStatus: this.syncStatus,
      lastSyncAt: this.lastSyncAt,
      lastSyncError: this.lastSyncError,
    };
  }

  async init() {
    const env = getRuntimeEnv();
    if (env.hasSupabase) {
      this.adapter = new SupabaseAdapter(env.supabaseUrl, env.supabaseAnonKey);
      this.syncStatus = navigator.onLine === false ? "offline" : "syncing";
    } else {
      this.adapter = new LocalStorageAdapter();
      this.syncStatus = "local";
    }

    const loaded = await this.adapter.load();
    this.data = loaded.data;
    this.bank = loaded.bank;
    this._bumpVersion();

    if (this.isSupabase) {
      if (loaded.unauthenticated) {
        this.syncStatus = "synced";
      } else if (loaded.fromCache) {
        this.syncStatus = "offline";
      } else {
        this.syncStatus = "synced";
        this.lastSyncAt = Date.now();
      }
    }
    return this;
  }

  async reloadFromServer() {
    if (!this.isSupabase) return this;
    this.syncStatus = "syncing";
    this.lastSyncError = "";
    try {
      const loaded = await this.adapter.load();
      this.data = loaded.data;
      this.bank = loaded.bank;
      this._bumpVersion();
      this.syncStatus = loaded.fromCache ? "offline" : "synced";
      this.lastSyncAt = Date.now();
      this._notify();
      return this;
    } catch (err) {
      this.syncStatus = navigator.onLine === false ? "offline" : "error";
      this.lastSyncError = err.message || "Lỗi đồng bộ dữ liệu.";
      this._notify();
      throw err;
    }
  }

  async startRealtimeSync(onSyncedToast) {
    if (!this.isSupabase) return;
    await this.adapter.subscribeRealtime(async (newVersion, actorEmail) => {
      try {
        await this.reloadFromServer();
        if (typeof onSyncedToast === "function") {
          onSyncedToast(newVersion, actorEmail);
        }
      } catch (_) {}
    });
  }

  async stopRealtimeSync() {
    if (this.isSupabase && typeof this.adapter.unsubscribeRealtime === "function") {
      await this.adapter.unsubscribeRealtime();
    }
  }

  _bumpVersion() {
    this._version++;
    this._ledgerCache = null;
    this._ledgerVersion = -1;
  }

  async persist() {
    this._bumpVersion();
    if (this.isSupabase) {
      this.syncStatus = "syncing";
      this.lastSyncError = "";
    }
    try {
      await this.adapter.save(this.data, this.bank);
      if (this.isSupabase) {
        this.syncStatus = "synced";
        this.lastSyncAt = Date.now();
      }
      this._notify();
    } catch (err) {
      if (err?.code === "SYNC_CONFLICT") {
        this.syncStatus = "error";
        this.lastSyncError = err.message;
        await this.reloadFromServer();
        throw err;
      }
      this.syncStatus = navigator.onLine === false ? "offline" : "error";
      this.lastSyncError = err?.message || "Lỗi lưu dữ liệu.";
      this._notify();
      throw err;
    }
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _notify() {
    this._listeners.forEach((fn) => {
      try {
        fn();
      } catch (_) {}
    });
  }

  getLedger() {
    if (this._ledgerVersion !== this._version || !this._ledgerCache) {
      this._ledgerCache = buildLedger(this.data, this.users);
      this._ledgerVersion = this._version;
    }
    return this._ledgerCache;
  }

  findInvoice(code) {
    return (this.data.inv || []).find((i) => i.id === code) || null;
  }

  findProduct(id) {
    return (this.data.prod || []).find((p) => String(p.id) === String(id)) || null;
  }

  findCustomer(id) {
    return (this.data.cust || []).find((c) => String(c.id) === String(id)) || null;
  }

  logAudit(by, act, ent, prev = null, next = null) {
    this.data.audit = this.data.audit || [];
    this.data.audit.unshift({
      id: genId("A"),
      at: Date.now(),
      by: by || "Hệ thống",
      act,
      ent,
      prev: prev == null ? null : JSON.stringify(prev),
      next: next == null ? null : JSON.stringify(next),
    });
    this.data.audit = this.data.audit.slice(0, 1000);
  }

  exportBackupPayload() {
    return {
      schemaVersion: 2,
      exportedAt: Date.now(),
      data: deepClone(this.data),
      bank: deepClone(this.bank),
    };
  }

  async importBackupPayload(payload) {
    if (!payload || typeof payload !== "object") {
      throw new Error("Dữ liệu sao lưu không hợp lệ.");
    }
    const rawData = payload.data && Array.isArray(payload.data.inv) ? payload.data : payload;
    if (!Array.isArray(rawData.inv)) {
      throw new Error("Không tìm thấy danh sách hóa đơn trong tệp sao lưu.");
    }
    this.data = normalizeDatabase(rawData);
    if (payload.bank && typeof payload.bank === "object") {
      this.bank = { ...this.bank, ...payload.bank };
    }
    await this.persist();
  }


  async refreshPublicLoginAdmins() {
    if (!this.isSupabase || typeof this.adapter.getLoginAdmins !== "function") return;
    try {
      const publicAdmins = await this.adapter.getLoginAdmins();
      if (Array.isArray(publicAdmins) && publicAdmins.length) {
        this.data.adm = this.data.adm.map((existing) => {
          const hit = publicAdmins.find((p) => Number(p.id) === Number(existing.id));
          return hit ? { ...existing, ...hit } : existing;
        });
      }
    } catch (_) {}
  }

  getPendingResetRequest() {
    if (!this.data) return null;
    return getActivePendingResetRequest(this.data.resetRequests || []);
  }

  getResetHistory() {
    if (!this.data) return [];
    const { list } = expireOverdueResetRequests(this.data.resetRequests || []);
    return list;
  }

  async createResetRequest(admin) {
    if (this.isSupabase) {
      const req = await this.adapter.createResetRequest(24);
      await this.reloadFromServer();
      return req;
    }
    const req = createLocalResetRequest(this.data, admin);
    this.logAudit(admin.n, "Khởi tạo yêu cầu Reset Data (1/3)", req.id, null, {
      expiresAt: req.expiresAt,
    });
    await this.persist();
    return req;
  }

  async approveResetRequest(requestId, admin) {
    if (this.isSupabase) {
      const res = await this.adapter.respondResetRequest(requestId, "approve", "");
      await this.reloadFromServer();
      return res;
    }
    const res = approveLocalResetRequest(this.data, requestId, admin);
    if (res.executed) {
      this.data = res.nextData;
    } else {
      this.logAudit(
        admin.n,
        `Xác nhận yêu cầu Reset Data (${res.request.approvals.length}/3)`,
        requestId,
        null,
        null
      );
    }
    await this.persist();
    return res;
  }

  async rejectResetRequest(requestId, admin, reason = "") {
    if (this.isSupabase) {
      const res = await this.adapter.respondResetRequest(requestId, "reject", reason);
      await this.reloadFromServer();
      return res;
    }
    const req = rejectLocalResetRequest(this.data, requestId, admin, reason);
    this.logAudit(admin.n, "Từ chối yêu cầu Reset Data", requestId, null, { reason: req.rejectedReason });
    await this.persist();
    return { executed: false, request: req };
  }

  async cancelResetRequest(requestId, admin, reason = "") {
    if (this.isSupabase) {
      const req = await this.adapter.cancelResetRequest(requestId, reason);
      await this.reloadFromServer();
      return req;
    }
    const req = cancelLocalResetRequest(this.data, requestId, admin, reason);
    this.logAudit(admin.n, "Hủy yêu cầu Reset Data", requestId, null, { reason: req.rejectedReason });
    await this.persist();
    return req;
  }

  async resetDemo() {
    const { data, bank } = await this.adapter.reset();
    this.data = data;
    this.bank = bank;
    this._bumpVersion();
    this._notify();
  }
}

export const db = new DatabaseService();
