import { db } from "./db/database.js";
import { unregisterDevicePushSubscription } from "./core/notifications.js";
import { state } from "./state.js";
import { isWhitelistedAdminEmail, validateNewPassword } from "./core/password-policy.js";

const LOCAL_SESSION_KEY = "cg_u";
const LOCAL_CRED_KEY = "cg_local_cred";
const AVATAR_CACHE_KEY = "cg_adm_avatars";
const REMEMBER_PW_KEY = "cg_rem_pw_v1";
const LAST_SB_PROFILE_KEY = "cg_sb_last_profile";
const REM_XOR_MASK = "CHAYGO.ORD#2026!LOCAL";

function encodeRemembered(plain) {
  const bytes = new TextEncoder().encode(String(plain || ""));
  const mask = new TextEncoder().encode(REM_XOR_MASK);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ mask[i % mask.length];
  }
  let bin = "";
  for (let i = 0; i < out.length; i++) bin += String.fromCharCode(out[i]);
  return btoa(bin);
}

function decodeRemembered(encoded) {
  if (!encoded) return "";
  try {
    const bin = atob(String(encoded));
    const mask = new TextEncoder().encode(REM_XOR_MASK);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i) ^ mask[i % mask.length];
    }
    return new TextDecoder().decode(out);
  } catch (_) {
    return "";
  }
}

function readRememberedMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(REMEMBER_PW_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch (_) {
    return {};
  }
}

function writeRememberedMap(map) {
  try {
    localStorage.setItem(REMEMBER_PW_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function getRememberedPassword(adminId) {
  if (adminId == null) return "";
  const map = readRememberedMap();
  return decodeRemembered(map[String(adminId)] || "");
}

export function hasRememberedPassword(adminId) {
  return Boolean(getRememberedPassword(adminId));
}

export function setRememberedPassword(adminId, password) {
  if (adminId == null || !password) return;
  const map = readRememberedMap();
  map[String(adminId)] = encodeRemembered(password);
  writeRememberedMap(map);
}

export function clearRememberedPassword(adminId) {
  if (adminId == null) return;
  const map = readRememberedMap();
  if (Object.prototype.hasOwnProperty.call(map, String(adminId))) {
    delete map[String(adminId)];
    writeRememberedMap(map);
  }
}

function saveLastSupabaseProfile(profile) {
  try {
    if (profile) localStorage.setItem(LAST_SB_PROFILE_KEY, JSON.stringify(profile));
    else localStorage.removeItem(LAST_SB_PROFILE_KEY);
  } catch (_) {}
}

function loadLastSupabaseProfile() {
  try {
    return JSON.parse(localStorage.getItem(LAST_SB_PROFILE_KEY) || "null");
  } catch (_) {
    return null;
  }
}

// Chỉ lưu salted SHA-256 digest cho mật khẩu khởi tạo ở chế độ cục bộ (KHÔNG lưu plain text).
const LOCAL_INIT_SALT = "cg-ord-init-2026:";
const LOCAL_INIT_DIGEST = "c8b584982d440659b2f48c180359befc3753e5c92d106c1f87488bfa592a5136";

function sha256FallbackBytes(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, "0")).join("");
}

export async function sha256Hex(text) {
  const enc = new TextEncoder().encode(String(text));
  if (globalThis.crypto?.subtle) {
    const buf = await globalThis.crypto.subtle.digest("SHA-256", enc);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  return sha256FallbackBytes(enc);
}

function getLocalCredMap() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_CRED_KEY) || "{}");
  } catch (_) {
    return {};
  }
}

function saveLocalCred(adminId, salt, hash) {
  const map = getLocalCredMap();
  map[String(adminId)] = { salt, hash, changedAt: Date.now() };
  try {
    localStorage.setItem(LOCAL_CRED_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function cacheAdminAvatarsLocally(admins = []) {
  try {
    const map = {};
    admins.forEach((a) => {
      if (a && a.id != null && a.avatar) {
        map[String(a.id)] = a.avatar;
      }
    });
    localStorage.setItem(AVATAR_CACHE_KEY, JSON.stringify(map));
  } catch (_) {}
}

export function hydrateCachedAdminAvatars(admins = []) {
  try {
    const map = JSON.parse(localStorage.getItem(AVATAR_CACHE_KEY) || "{}");
    admins.forEach((a) => {
      if (a && !a.avatar && map[String(a.id)]) {
        a.avatar = map[String(a.id)];
      }
    });
  } catch (_) {}
}

export const auth = {
  async restoreSession() {
    if (db.isSupabase) {
      try {
        const client = await db.adapter.ensureClient();
        const { data } = await client.auth.getSession();
        if (!data?.session) {
          state.user = null;
          state.mustChangePassword = false;
          await db.refreshPublicLoginAdmins();
          return null;
        }
        let profile = null;
        const { data: rpcProfile, error } = await client.rpc("sync_my_admin_login");
        if (!error && rpcProfile) {
          profile = rpcProfile;
          saveLastSupabaseProfile(profile);
        } else {
          // Nếu chỉ mất mạng tạm thời khi mở lại PWA, giữ phiên từ cache thay vì đá ra login
          const errMsg = String(error?.message || "");
          const isAuthRevoked = /jwt|invalid|expired|không thuộc|tạm khóa|chưa đăng nhập/i.test(errMsg);
          if (isAuthRevoked) {
            await client.auth.signOut();
            saveLastSupabaseProfile(null);
            state.user = null;
            state.mustChangePassword = false;
            return null;
          }
          const sessEmail = String(data.session.user?.email || "").toLowerCase();
          const cachedProfile = loadLastSupabaseProfile();
          profile =
            (cachedProfile && String(cachedProfile.e || "").toLowerCase() === sessEmail && cachedProfile) ||
            db.users.find((u) => String(u.e || "").toLowerCase() === sessEmail) ||
            null;
          if (!profile) {
            state.user = null;
            state.mustChangePassword = false;
            return null;
          }
        }
        state.user = profile;
        state.mustChangePassword = Boolean(profile.mustChangePassword);
        try {
          await db.reloadFromServer();
          const syncedUser = db.users.find((u) => Number(u.id) === Number(profile.id));
          if (syncedUser) {
            state.user = { ...syncedUser, mustChangePassword: Boolean(profile.mustChangePassword) };
            saveLastSupabaseProfile(state.user);
          }
          cacheAdminAvatarsLocally(db.users);
        } catch (_) {
          // Giữ phiên đăng nhập và dữ liệu cache cục bộ khi mạng chập chờn
        }
        return state.user;
      } catch (_) {
        state.user = null;
        state.mustChangePassword = false;
        return null;
      }
    }

    try {
      const savedId = localStorage.getItem(LOCAL_SESSION_KEY);
      if (!savedId) return null;
      const found = db.users.find((u) => String(u.id) === String(savedId) && u.st === "on");
      if (!found) return null;
      const cred = getLocalCredMap()[String(found.id)];
      state.user = found;
      state.mustChangePassword = !cred || Boolean(found.mustChangePassword);
      return state.user;
    } catch (_) {
      state.user = null;
      state.mustChangePassword = false;
      return null;
    }
  },

  async signIn(adminId, password, rememberPassword = true) {
    const picked = db.users.find((u) => String(u.id) === String(adminId));
    if (!picked) throw new Error("Vui lòng chọn một tài khoản quản trị.");
    if (picked.st !== "on") throw new Error("Tài khoản này đang bị tạm khóa.");
    if (!password) throw new Error("Vui lòng nhập mật khẩu.");

    if (db.isSupabase) {
      if (!isWhitelistedAdminEmail(picked.e, db.users)) {
        throw new Error("Tài khoản này không thuộc danh sách 3 quản trị viên được cấp quyền.");
      }
      const client = await db.adapter.ensureClient();
      const { error: authErr } = await client.auth.signInWithPassword({
        email: picked.e,
        password,
      });
      if (authErr) {
        throw new Error("Mật khẩu chưa đúng.");
      }
      const { data: profile, error: rpcErr } = await client.rpc("sync_my_admin_login");
      if (rpcErr || !profile) {
        await client.auth.signOut();
        throw new Error(rpcErr?.message || "Tài khoản không có quyền truy cập hệ thống.");
      }
      state.user = profile;
      state.mustChangePassword = Boolean(profile.mustChangePassword);
      state.lastLoginPasswordTemp = state.mustChangePassword ? password : "";
      await db.reloadFromServer();
      const syncedUser = db.users.find((u) => Number(u.id) === Number(profile.id));
      if (syncedUser) {
        state.user = { ...syncedUser, mustChangePassword: Boolean(profile.mustChangePassword) };
      }
      saveLastSupabaseProfile(state.user);
      cacheAdminAvatarsLocally(db.users);
      if (rememberPassword) setRememberedPassword(picked.id, password);
      else clearRememberedPassword(picked.id);
      return state.user;
    }

    // Chế độ cục bộ: xác thực qua salted SHA-256 (mật khẩu riêng sau đổi, hoặc mật khẩu mặc định lần đầu)
    const credMap = getLocalCredMap();
    const cred = credMap[String(picked.id)];

    if (cred && cred.hash) {
      const hashed = await sha256Hex(`${cred.salt}:${password}`);
      if (hashed !== cred.hash) {
        throw new Error("Mật khẩu chưa đúng.");
      }
      picked.mustChangePassword = false;
    } else {
      const initDigest = await sha256Hex(`${LOCAL_INIT_SALT}${password}`);
      if (initDigest !== LOCAL_INIT_DIGEST) {
        throw new Error("Mật khẩu mặc định chưa đúng.");
      }
      picked.mustChangePassword = true;
      state.lastLoginPasswordTemp = password;
    }

    picked.ll = Date.now();
    state.user = picked;
    state.mustChangePassword = Boolean(picked.mustChangePassword);
    try {
      localStorage.setItem(LOCAL_SESSION_KEY, String(picked.id));
    } catch (_) {}
    if (rememberPassword) setRememberedPassword(picked.id, password);
    else clearRememberedPassword(picked.id);
    await db.persist();
    return state.user;
  },

  /**
   * Xác thực lại mật khẩu của chính Admin đang đăng nhập (dùng cho Reset Data & đổi mật khẩu).
   */
  async verifyCurrentPassword(password) {
    if (!state.user) throw new Error("Phiên đăng nhập không hợp lệ.");
    if (!password) throw new Error("Vui lòng nhập mật khẩu tài khoản của bạn.");

    if (db.isSupabase) {
      const client = await db.adapter.ensureClient();
      const { error } = await client.auth.signInWithPassword({
        email: state.user.e,
        password,
      });
      if (error) {
        throw new Error("Mật khẩu không đúng. Không thể tiếp tục.");
      }
      return true;
    }

    const cred = getLocalCredMap()[String(state.user.id)];
    if (cred && cred.hash) {
      const hashed = await sha256Hex(`${cred.salt}:${password}`);
      if (hashed !== cred.hash) {
        throw new Error("Mật khẩu không đúng. Không thể tiếp tục.");
      }
      return true;
    }

    const initDigest = await sha256Hex(`${LOCAL_INIT_SALT}${password}`);
    if (initDigest !== LOCAL_INIT_DIGEST) {
      throw new Error("Mật khẩu không đúng. Không thể tiếp tục.");
    }
    return true;
  },

  async changePassword(newPassword, confirmPassword, currentPassword = "") {
    if (!state.user) throw new Error("Phiên đăng nhập không hợp lệ.");
    const prevPw = currentPassword || state.lastLoginPasswordTemp || "";
    const validationError = validateNewPassword(newPassword, confirmPassword, prevPw);
    if (validationError) throw new Error(validationError);

    if (db.isSupabase) {
      const client = await db.adapter.ensureClient();
      if (!state.mustChangePassword) {
        if (!currentPassword) throw new Error("Nhập mật khẩu hiện tại để xác nhận.");
        await this.verifyCurrentPassword(currentPassword);
      }

      const { error: updErr } = await client.auth.updateUser({
        password: newPassword,
        data: { must_change_password: false },
      });
      if (updErr) throw new Error(updErr.message || "Không thể cập nhật mật khẩu trên Supabase.");

      const { error: markErr } = await client.rpc("mark_password_changed");
      if (markErr) throw new Error(markErr.message || "Không thể xác nhận trạng thái đổi mật khẩu.");

      const admRow = db.users.find((u) => Number(u.id) === Number(state.user.id));
      if (admRow) admRow.mustChangePassword = false;
      state.user.mustChangePassword = false;
      state.mustChangePassword = false;
      state.lastLoginPasswordTemp = "";
      if (hasRememberedPassword(state.user.id)) {
        setRememberedPassword(state.user.id, newPassword);
      }
      saveLastSupabaseProfile(state.user);
      db.logAudit(state.user.n, "Đổi mật khẩu quản trị", state.user.e, null, { changed: true });
      await db.persist();
      return true;
    }

    if (!state.mustChangePassword) {
      if (!currentPassword) throw new Error("Nhập mật khẩu hiện tại để xác nhận.");
      await this.verifyCurrentPassword(currentPassword);
    }

    const salt = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const hash = await sha256Hex(`${salt}:${newPassword}`);
    saveLocalCred(state.user.id, salt, hash);

    const admRow = db.users.find((u) => Number(u.id) === Number(state.user.id));
    if (admRow) admRow.mustChangePassword = false;
    state.user.mustChangePassword = false;
    state.mustChangePassword = false;
    state.lastLoginPasswordTemp = "";
    if (hasRememberedPassword(state.user.id)) {
      setRememberedPassword(state.user.id, newPassword);
    }
    db.logAudit(state.user.n, "Đổi mật khẩu quản trị", state.user.e, null, { changed: true });
    await db.persist();
    return true;
  },

  async updateMyAvatar(avatarDataUrl = "") {
    if (!state.user) throw new Error("Chưa đăng nhập.");
    const clean = String(avatarDataUrl || "").trim();
    if (clean && !clean.startsWith("data:image/") && !clean.startsWith("https://")) {
      throw new Error("Định dạng ảnh đại diện không hợp lệ.");
    }

    if (db.isSupabase) {
      await db.adapter.updateMyAvatar(clean);
      await db.reloadFromServer();
    }

    const admRow = db.users.find((u) => Number(u.id) === Number(state.user.id));
    if (admRow) {
      admRow.avatar = clean;
    }
    state.user.avatar = clean;
    cacheAdminAvatarsLocally(db.users);

    db.logAudit(
      state.user.n,
      clean ? "Cập nhật avatar quản trị viên" : "Khôi phục avatar mặc định",
      state.user.e,
      null,
      { hasCustomAvatar: Boolean(clean) }
    );
    if (!db.isSupabase) {
      await db.persist();
    }
    return true;
  },

  async signOut() {
    await unregisterDevicePushSubscription().catch(() => {});
    await db.stopRealtimeSync();
    if (db.isSupabase) {
      try {
        const client = await db.adapter.ensureClient();
        await client.auth.signOut();
      } catch (_) {}
    }
    saveLastSupabaseProfile(null);
    state.user = null;
    state.pick = null;
    state.mustChangePassword = false;
    state.lastLoginPasswordTemp = "";
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    } catch (_) {}
  },
};
