import { EMPTY_BANK } from "../config.js";
import { deepClone } from "../utils.js";
import { normalizeDatabase } from "./local-adapter.js";

const SUPABASE_ESM_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const CACHE_KEY = "cg_sb_cache";

let _sdkPromise = null;
async function loadSupabaseSdk() {
  if (!_sdkPromise) {
    _sdkPromise = import(SUPABASE_ESM_URL);
  }
  return _sdkPromise;
}

export class SupabaseAdapter {
  constructor(url, anonKey) {
    this.url = url;
    this.anonKey = anonKey;
    this.mode = "supabase";
    this.label = "Supabase (Đồng bộ 3 admin)";
    this.client = null;
    this.serverVersion = null;
    this.channel = null;
    this.onRemoteChange = null;
  }

  async ensureClient() {
    if (this.client) return this.client;
    const { createClient } = await loadSupabaseSdk();
    this.client = createClient(this.url, this.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
    return this.client;
  }

  _saveOfflineCache(data, bank, version) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ data, bank, version, cachedAt: Date.now() }));
    } catch (_) {}
  }

  _loadOfflineCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
      if (raw && raw.data) {
        return {
          data: normalizeDatabase(raw.data),
          bank: { ...deepClone(EMPTY_BANK), ...(raw.bank || {}) },
          version: raw.version || null,
        };
      }
    } catch (_) {}
    return null;
  }

  async load() {
    const client = await this.ensureClient();
    const { data: sess } = await client.auth.getSession();

    // Khi chưa đăng nhập, chưa gọi RPC dữ liệu để tôn trọng RLS;
    // trả về cấu trúc rỗng an toàn (màn hình login chỉ hiển thị 3 admin cấu hình).
    if (!sess?.session) {
      return {
        data: normalizeDatabase(null),
        bank: deepClone(EMPTY_BANK),
        unauthenticated: true,
      };
    }

    try {
      const { data: snap, error } = await client.rpc("load_workspace_snapshot");
      if (error) throw error;

      this.serverVersion = snap?.version ?? 1;
      const rawSnapData = snap?.data || {};
      const hasServerTrackNotes = Object.prototype.hasOwnProperty.call(rawSnapData, "trackNotes");
      const hasServerPersonalNotes = Object.prototype.hasOwnProperty.call(rawSnapData, "personalNotes");
      const hasServerReqSlips = Object.prototype.hasOwnProperty.call(rawSnapData, "reqSlips");
      const hasServerNotifications = Object.prototype.hasOwnProperty.call(rawSnapData, "notifications");
      const normalizedData = normalizeDatabase(snap?.data || null);
      const bank = { ...deepClone(EMPTY_BANK), ...(snap?.bank || {}) };
      this._saveOfflineCache(normalizedData, bank, this.serverVersion);
      return {
        data: normalizedData,
        bank,
        version: this.serverVersion,
        hasServerTrackNotes,
        hasServerPersonalNotes,
        hasServerReqSlips,
        hasServerNotifications,
      };
    } catch (err) {
      const cached = this._loadOfflineCache();
      if (cached && navigator.onLine === false) {
        this.serverVersion = cached.version;
        return { ...cached, fromCache: true };
      }
      throw new Error(err?.message || "Không thể tải dữ liệu từ Supabase. Kiểm tra kết nối mạng.");
    }
  }

  async save(data, bank) {
    if (navigator.onLine === false) {
      throw new Error("Đang mất kết nối mạng. Không thể lưu lên Supabase lúc này.");
    }
    const client = await this.ensureClient();
    const { data: res, error } = await client.rpc("save_workspace_snapshot", {
      p_expected_version: this.serverVersion,
      p_data: data,
      p_bank: bank,
    });
    if (error) {
      throw new Error(error.message || "Lỗi lưu dữ liệu lên Supabase.");
    }
    if (res?.conflict) {
      const conflictErr = new Error(
        "Dữ liệu vừa được một admin khác cập nhật. Hệ thống đang tải bản mới nhất để tránh ghi đè."
      );
      conflictErr.code = "SYNC_CONFLICT";
      conflictErr.serverVersion = res.serverVersion;
      throw conflictErr;
    }
    if (res?.version != null) {
      this.serverVersion = res.version;
    }
    this._saveOfflineCache(data, bank, this.serverVersion);
    return true;
  }

  async subscribeRealtime(callback) {
    this.onRemoteChange = callback;
    const client = await this.ensureClient();
    await this.unsubscribeRealtime();

    this.channel = client
      .channel("chaygo-sync-meta")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "sync_meta", filter: "id=eq.1" },
        (payload) => {
          const newVersion = payload?.new?.version;
          if (newVersion != null && newVersion !== this.serverVersion) {
            if (typeof this.onRemoteChange === "function") {
              this.onRemoteChange(newVersion, payload?.new?.updated_by_email || "");
            }
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "reset_requests" },
        () => {
          if (typeof this.onRemoteChange === "function") {
            this.onRemoteChange(null, "");
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "request_slips" },
        () => {
          if (typeof this.onRemoteChange === "function") {
            this.onRemoteChange(null, "");
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications" },
        () => {
          if (typeof this.onRemoteChange === "function") {
            this.onRemoteChange(null, "");
          }
        }
      )
      .subscribe();
  }

  async unsubscribeRealtime() {
    if (this.channel && this.client) {
      try {
        await this.client.removeChannel(this.channel);
      } catch (_) {}
      this.channel = null;
    }
  }


  async getLoginAdmins() {
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("get_login_admins");
    if (error) return null;
    return Array.isArray(data) ? data : null;
  }

  async updateMyAvatar(avatarUrl) {
    if (navigator.onLine === false) {
      throw new Error("Đang mất kết nối mạng. Không thể cập nhật avatar lên máy chủ.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("update_my_avatar", {
      p_avatar_url: avatarUrl || "",
    });
    if (error) throw new Error(error.message || "Không thể cập nhật avatar.");
    return data;
  }

  async createResetRequest(expiresHours = 24) {
    if (navigator.onLine === false) {
      throw new Error("Cần kết nối mạng để khởi tạo yêu cầu Reset Data trên Supabase.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("create_reset_request", {
      p_expires_hours: expiresHours,
    });
    if (error) throw new Error(error.message || "Không thể khởi tạo yêu cầu Reset Data.");
    return data;
  }

  async respondResetRequest(requestId, decision, reason = "") {
    if (navigator.onLine === false) {
      throw new Error("Cần kết nối mạng để xác nhận yêu cầu Reset Data trên Supabase.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("respond_reset_request", {
      p_request_id: requestId,
      p_decision: decision,
      p_reason: reason || "",
    });
    if (error) throw new Error(error.message || "Không thể xử lý yêu cầu Reset Data.");
    return data;
  }

  async cancelResetRequest(requestId, reason = "") {
    if (navigator.onLine === false) {
      throw new Error("Cần kết nối mạng để hủy yêu cầu Reset Data trên Supabase.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("cancel_reset_request", {
      p_request_id: requestId,
      p_reason: reason || "",
    });
    if (error) throw new Error(error.message || "Không thể hủy yêu cầu Reset Data.");
    return data;
  }

  async getWebPushConfig() {
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("get_web_push_config");
    if (error) return null;
    return data || null;
  }

  async setVapidPublicKey(key) {
    if (navigator.onLine === false) {
      throw new Error("Cần kết nối mạng để lưu khóa VAPID lên Supabase.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("set_vapid_public_key", {
      p_key: String(key || "").trim(),
    });
    if (error) throw new Error(error.message || "Không thể lưu khóa VAPID Public Key.");
    return data;
  }

  async upsertPushSubscription({ endpoint, p256dh, auth, userAgent }) {
    if (navigator.onLine === false) {
      throw new Error("Cần kết nối mạng để đăng ký thiết bị nhận thông báo đẩy.");
    }
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("upsert_push_subscription", {
      p_endpoint: endpoint,
      p_p256dh: p256dh,
      p_auth: auth,
      p_user_agent: userAgent || "",
    });
    if (error) throw new Error(error.message || "Không thể lưu đăng ký thiết bị nhận thông báo.");
    return data;
  }

  async deletePushSubscription(endpoint) {
    if (!endpoint || navigator.onLine === false) return null;
    const client = await this.ensureClient();
    const { data, error } = await client.rpc("delete_push_subscription", {
      p_endpoint: endpoint,
    });
    if (error) return null;
    return data;
  }

  async invokeSendPush(payload) {
    if (navigator.onLine === false) return null;
    const client = await this.ensureClient();
    const { data, error } = await client.functions.invoke("send-push", {
      body: payload,
    });
    if (error) {
      throw new Error(error.message || "Chưa triển khai Edge Function send-push trên Supabase.");
    }
    return data;
  }

  async reset() {
    throw new Error("Không cho phép xóa trắng toàn bộ dữ liệu sản xuất trên Supabase từ giao diện.");
  }
}
