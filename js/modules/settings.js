import { DEFAULT_PLATFORMS, EMPTY_BANK, PAGES, getRuntimeEnv, saveSupabaseRuntimeConfig } from "../config.js";
import { auth } from "../auth.js";
import { db } from "../db/database.js";
import { state, createDefaultPricing } from "../state.js";
import { $, esc, fm, fmtT, num, dec, noVN, downloadBlob, readJsonFile } from "../utils.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead, renderPasswordRulesList } from "../navigation.js";
import { DEFAULT_AVATAR_PATH, getAdminAvatarSrc, processAvatarImageFile, renderAdminAvatar } from "../ui/avatar.js";
import { isBankConfigured } from "../core/vietqr.js";
import { RESET_WARNING_TEXT } from "../core/reset-service.js";
import {
  getPushPermissionStatus,
  getEffectiveVapidPublicKey,
  saveVapidPublicKey,
  sendTestBackgroundPush,
} from "../core/notifications.js";

const CFG_FORMS = {
  bk: [
    "Hồ sơ kinh doanh",
    [
      ["name", "Tên hiển thị trên biên lai", "t"],
      ["footer", "Lời cảm ơn cuối biên lai", "t"],
    ],
  ],
  gia: [
    "Thông số công thức tính giá mặc định",
    [
      ["cny", "Tỷ giá CNY/VND mặc định (4,100)", "n"],
      ["cnAdd", "Khoản cộng thêm cố định (CNY)", "d"],
      ["cnFixedFee", "Phí cố định (VNĐ)", "n"],
      ["mk", "Tỷ lệ lợi nhuận mặc định (% — 30 hoặc 40)", "d"],
    ],
  ],
  hd: [
    "Cài đặt hóa đơn mặc định",
    [
      ["ship", "Phí ship mặc định cho khách (VND)", "n"],
      ["dep", "Tỷ lệ cọc mặc định (%)", "d"],
    ],
  ],
};

const TABS = [
  ["bk", "Kinh doanh & Sàn"],
  ["bq", "Ngân hàng & QR"],
  ["gia", "Giá & tỷ giá"],
  ["hd", "Hóa đơn"],
  ["tc", "Tài chính"],
  ["ad", "Quản trị viên"],
  ["nk", "Nhật ký"],
  ["dl", "Dữ liệu"],
];

const RESET_STATUS_META = {
  pending: ["Đang chờ xác nhận", "act"],
  completed: ["Đã hoàn tất Reset", "ok"],
  rejected: ["Đã từ chối", "dg"],
  cancelled: ["Đã hủy", ""],
  expired: ["Đã hết hạn", ""],
  failed: ["Thất bại", "dg"],
};

function isStandalone() {
  try {
    return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  } catch (_) {
    return false;
  }
}

export function openAvatarModal() {
  const me = state.user;
  if (!me) return;
  state.pendingAvatarData = me.avatar || "";
  state.avatarChanged = false;

  openModal(
    `Tùy chỉnh avatar · ${me.n}`,
    `<div class="avatar-preview-box">
      <div id="avatar-preview-slot">${renderAdminAvatar(me, "xl")}</div>
      <div class="mu" style="font-size:12px;text-align:center">Chỉ thay đổi avatar của tài khoản <b>${esc(
        me.n
      )}</b>. Ảnh của 2 Admin còn lại giữ nguyên.</div>
      <div class="row">
        <button class="btn" data-act="avatar-pick">Tải ảnh từ thiết bị</button>
        <button class="btn gh" data-act="avatar-default">Khôi phục mặc định</button>
      </div>
      <input type="file" id="avatar-file" accept="image/*" style="display:none">
    </div>
    <div class="err" id="fe" role="alert"></div>
    <div class="row" style="justify-content:flex-end">
      <button class="btn" data-act="close">Hủy</button>
      <button class="btn pri" data-act="avatar-save">Lưu avatar</button>
    </div>`
  );
}

function renderResetSection() {
  const me = state.user;
  const pending = db.getPendingResetRequest();
  const history = db.getResetHistory().filter((r) => r.status !== "pending").slice(0, 5);

  let activeBlock = "";
  if (pending) {
    const approvals = pending.approvals || [];
    const approvedIds = new Set(approvals.map((a) => Number(a.adminId)));
    const meApproved = approvedIds.has(Number(me.id));

    activeBlock = `<div class="reset-card">
      <div class="row" style="justify-content:space-between">
        <b>Yêu cầu Reset Data đang chờ xác nhận (${approvals.length}/3 Admin)</b>
        <span class="chip act">Pending</span>
      </div>
      <div class="mu" style="font-size:12.5px">
        Khởi tạo bởi <b>${esc(pending.initiatedByName)}</b> lúc ${fmtT(pending.createdAt)} ·
        Hết hạn lúc ${fmtT(pending.expiresAt)}
      </div>
      <div>
        ${db.users
          .map((u) => {
            const ap = approvals.find((a) => Number(a.adminId) === Number(u.id));
            return `<div class="t">
              ${renderAdminAvatar(u, "sm")}
              <span style="flex:1"><b>${esc(u.n)}</b> <span class="mu" style="font-size:12px">${esc(u.e)}</span></span>
              ${
                ap
                  ? `<span class="chip ok">Đã xác nhận · ${fmtT(ap.approvedAt).slice(11)}</span>`
                  : `<span class="chip">Chờ xác nhận</span>`
              }
            </div>`;
          })
          .join("")}
      </div>
      ${
        meApproved
          ? `<p class="mu" style="font-size:12.5px">Bạn đã xác nhận yêu cầu này. Hệ thống đang chờ <b>${
              3 - approvals.length
            } Admin còn lại</b> đăng nhập tài khoản của chính mình để xác nhận hoặc từ chối.</p>
            <div class="row">
              <button class="btn dg" data-act="rst-cancel" data-id="${esc(pending.id)}">Hủy yêu cầu Reset</button>
            </div>`
          : `<p class="mu" style="font-size:12.5px">Cần bạn xác nhận bằng mật khẩu tài khoản <b>${esc(
              me.n
            )}</b> hoặc từ chối yêu cầu này.</p>
            <div class="row">
              <button class="btn pri" data-act="rst-approve-open" data-id="${esc(pending.id)}">Xác nhận (nhập mật khẩu)</button>
              <button class="btn dg" data-act="rst-reject-open" data-id="${esc(pending.id)}">Từ chối</button>
            </div>`
      }
    </div>`;
  } else {
    activeBlock = `<p class="mu" style="font-size:13px">Đặt lại dữ liệu vận hành (xóa hóa đơn chưa thu cọc, tồn kho, kho hàng cũ; <b>giữ nguyên các hóa đơn đã thu tiền cọc</b>, tài khoản Admin, mật khẩu, avatar và cài đặt). Bắt buộc đủ <b>3/3 Admin</b> xác thực mật khẩu để thực thi.</p>
    <div class="row">
      <button class="btn dg" data-act="rst-init">Reset Data (yêu cầu 3/3 Admin)</button>
    </div>`;
  }

  const historyBlock = history.length
    ? `<div style="border-top:1px dotted var(--bd);padding-top:10px">
        <h3 style="margin-bottom:6px">Lịch sử yêu cầu Reset gần đây</h3>
        ${history
          .map((h) => {
            const [lbl, tone] = RESET_STATUS_META[h.status] || [h.status, ""];
            const sum = h.resultSummary;
            const detail = sum
              ? `Giữ ${sum.keptInvoices} HĐ có cọc · Xóa ${sum.deletedInvoices} HĐ chưa cọc · Làm mới ${sum.clearedProducts} SP & ${sum.clearedMovements} biến động kho`
              : h.rejectedReason || h.errorMessage || "";
            return `<div class="t" style="flex-wrap:wrap">
              <span class="chip ${tone}">${esc(lbl)}</span>
              <span style="flex:1;min-width:180px">
                Khởi tạo: <b>${esc(h.initiatedByName)}</b> · ${fmtT(h.createdAt)}
                ${detail ? `<br><span class="mu" style="font-size:12px">${esc(detail)}</span>` : ""}
              </span>
            </div>`;
          })
          .join("")}
      </div>`
    : "";

  return `<div class="danger-zone">
    <h3 style="color:var(--dg)">Vùng nguy hiểm – Reset toàn bộ dữ liệu hệ thống</h3>
    ${activeBlock}
    ${historyBlock}
  </div>`;
}

export function renderSettings() {
  const tab = state.st || "bk";
  let body = "";

  if (CFG_FORMS[tab]) {
    const [title, fields] = CFG_FORMS[tab];
    body = `<h3>${esc(title)}</h3>
      ${fields
        .map(
          ([key, label, type]) =>
            `<label class="fl" style="margin-top:10px">${esc(label)}<input class="in ${
              type === "t" ? "" : "num"
            }" data-cf="${key}" value="${esc(db.cfg[key])}"></label>`
        )
        .join("")}
      <p class="mu" style="font-size:12px;margin-top:8px">Thay đổi chỉ áp dụng cho giao dịch mới. Hóa đơn và phép tính cũ được giữ nguyên.</p>
      <div class="row" style="margin-top:10px">
        <button class="btn pri" data-act="cfsave" data-t="${tab}">Lưu cài đặt</button>
      </div>`;

    if (tab === "bk") {
      const plats = db.cfg.platforms || DEFAULT_PLATFORMS;
      body += `<div style="border-top:1px solid var(--bd);margin-top:18px;padding-top:16px">
        <h3>Danh sách sàn mua hàng</h3>
        <p class="mu" style="font-size:12px;margin:4px 0 10px">Hiển thị trong ô chọn "Từ sàn nào" khi tạo đơn mua hàng và nhập mã vận đơn.</p>
        <div class="row" style="margin-bottom:10px">
          ${plats
            .map(
              (pl, idx) =>
                `<span class="chip ac" style="height:28px;gap:6px">${esc(pl)}${
                  pl !== "Khác"
                    ? `<button class="btn gh" style="height:20px;padding:0 2px;font-size:12px" data-act="platdel" data-i="${idx}" aria-label="Xóa sàn ${esc(
                        pl
                      )}">×</button>`
                    : ""
                }</span>`
            )
            .join("")}
        </div>
        <div class="row">
          <input class="in" id="new_plat" style="max-width:240px" placeholder="Thêm sàn mới (vd: Tmall, Gmarket)">
          <button class="btn" data-act="platadd">+ Thêm sàn</button>
        </div>
      </div>`;
    }
  } else if (tab === "bq") {
    const ready = isBankConfigured(db.bank);
    body = `<h3>Tài khoản nhận tiền & VietQR</h3>
      ${
        ready
          ? `<div class="sm" style="margin:10px 0">
              <div><span class="mu">Ngân hàng</span><span>${esc(db.bank.bank)}</span></div>
              <div><span class="mu">Mã BIN</span><span class="num">${esc(db.bank.bin)}</span></div>
              <div><span class="mu">Số tài khoản</span><span class="num">${esc(db.bank.acc)}</span></div>
              <div><span class="mu">Chủ tài khoản</span><span>${esc(db.bank.holder)}</span></div>
            </div>`
          : `<div class="notice-box" style="margin:10px 0">Chưa cấu hình tài khoản ngân hàng. Nhập STK nhận tiền để hóa đơn và biên lai tự tạo mã VietQR theo đúng STK + số tiền còn lại.</div>`
      }
      <p class="mu" style="font-size:12px;margin-bottom:10px">Mã QR chỉ chứa số tài khoản và số tiền; nội dung chuyển khoản giữ mặc định của ngân hàng.</p>
      <div class="row">
        <button class="btn pri" data-act="bank">${ready ? "Sửa thông tin ngân hàng" : "Nhập thông tin ngân hàng"}</button>
        ${ready ? `<button class="btn dg" data-act="bank-clear">Xóa STK đã lưu</button>` : ""}
      </div>`;
  } else if (tab === "tc") {
    body = `<h3>Cấu hình tài chính</h3>
      <div class="sm" style="margin:10px 0">
        <div><span class="mu">Mức giữ quỹ tối thiểu</span><span class="num">${fm(db.data.target)} VND</span></div>
        <div><span class="mu">Tỷ lệ chia lợi nhuận 3 admin</span><span class="num">${db.data.ratio.join(" / ")}%</span></div>
        ${(db.data.acc || [])
          .map((a) => `<div><span class="mu">Số dư đầu kỳ · ${esc(a.n)}</span><span class="num">${fm(a.open || 0)}</span></div>`)
          .join("")}
      </div>
      <div class="row">
        <button class="btn" data-act="tgt" data-v="650000">Đặt mức 650,000</button>
        <button class="btn" data-act="ratio">Sửa tỷ lệ chia</button>
        <button class="btn" data-act="opn">Sửa số dư đầu kỳ</button>
      </div>`;
  } else if (tab === "ad") {
    const meId = Number(state.user?.id);
    body = `<h3>Quản trị viên (3 tài khoản)</h3>
      <div class="row" style="justify-content:space-between;margin:4px 0 12px">
        <p class="mu">Cả ba tài khoản có quyền vận hành ngang nhau. Mỗi Admin có thể tự đổi avatar và mật khẩu của chính mình.</p>
        <div class="row">
          <button class="btn" style="height:34px" data-act="my-avatar">Đổi avatar của tôi</button>
          <button class="btn" style="height:34px" data-act="chg-my-pw">Đổi mật khẩu của tôi</button>
        </div>
      </div>
      ${db.users
        .map((u) => {
          const isMe = Number(u.id) === meId;
          return `<div class="t" style="flex-wrap:wrap">
            ${renderAdminAvatar(u, "md")}
            <span style="flex:1;min-width:170px">
              <b>${esc(u.n)}</b>${isMe ? ` <span class="chip ac">Bạn</span>` : ""}<br>
              <span class="mu" style="font-size:12px">${esc(u.e)} · đăng nhập gần nhất: ${
            u.ll ? fmtT(u.ll) : "chưa có"
          }</span>
            </span>
            <span class="chip ${u.st === "on" ? "ok" : "dg"}">${u.st === "on" ? "Hoạt động" : "Đã tắt"}</span>
            ${isMe ? `<button class="btn gh" data-act="my-avatar">Avatar</button>` : ""}
            <button class="btn gh" data-act="adm" data-id="${u.id}">Sửa</button>
            <button class="btn gh" data-act="admst" data-id="${u.id}">${u.st === "on" ? "Tắt" : "Bật"}</button>
          </div>`;
        })
        .join("")}`;
  } else if (tab === "nk") {
    const au = state.au || "all";
    const q = (state.aq || "").toLowerCase();
    const list = (db.data.audit || []).filter(
      (a) =>
        (au === "all" || a.by === au) &&
        `${a.act} ${a.ent} ${a.prev || ""} ${a.next || ""}`.toLowerCase().includes(q)
    );
    body = `<h3>Nhật ký hoạt động (${list.length})</h3>
      <div class="row" style="margin:8px 0 12px">
        <select class="in" style="width:auto;height:38px" data-pf="au" aria-label="Lọc người thực hiện">
          <option value="all">Tất cả admin</option>
          ${db.users.map((u) => `<option ${au === u.n ? "selected" : ""}>${esc(u.n)}</option>`).join("")}
        </select>
        <input class="in" id="aq" style="max-width:260px;height:38px" placeholder="Tìm hành động, mã đơn..." value="${esc(
          state.aq || ""
        )}">
      </div>
      <div id="audit-log-list">${
        list.length
          ? list
              .slice(0, 100)
              .map(
                (a) => `<div class="t" style="flex-wrap:wrap">
                  <span class="mu">${fmtT(a.at)}</span>
                  <span style="flex:1;min-width:200px">
                    <b>${esc(a.act)}</b> · ${esc(a.ent)}<br>
                    <span class="mu" style="font-size:12px">${esc(a.by)}${
                  a.prev ? ` · trước: ${esc(a.prev)}` : ""
                }${a.next ? ` · sau: ${esc(a.next)}` : ""}</span>
                  </span>
                </div>`
              )
              .join("")
          : `<p class="mu">Chưa có nhật ký phù hợp.</p>`
      }</div>
      <p class="mu" style="font-size:12px;margin-top:8px">Mỗi hóa đơn còn lưu lịch sử chi tiết riêng trong trang Hóa đơn / Đơn hàng.</p>`;
  } else {
    const mode = db.getModeInfo();
    const env = getRuntimeEnv();
    const standalone = isStandalone();
    body = `<h3>Kết nối Supabase (dữ liệu dùng chung 3 admin)</h3>
      <div class="t" style="flex-wrap:wrap">
        <span class="chip ${mode.synced ? "ok" : "act"}">${esc(mode.label)}</span>
        <span class="mu" style="flex:1;min-width:200px">${
          mode.synced
            ? `Đang đồng bộ realtime giữa 3 admin${mode.lastSyncAt ? ` · đồng bộ gần nhất ${fmtT(mode.lastSyncAt)}` : ""}.`
            : "Chưa kết nối Supabase: dữ liệu chỉ lưu cục bộ trong trình duyệt này, chưa đồng bộ giữa 3 máy."
        }</span>
        ${mode.synced ? `<button class="btn" style="height:34px" data-act="sb-sync">Đồng bộ ngay</button>` : ""}
      </div>
      ${mode.lastSyncError ? `<p class="err">${esc(mode.lastSyncError)}</p>` : ""}
      <div class="row" style="margin-top:10px">
        <button class="btn ${mode.synced ? "" : "pri"}" data-act="sb-cfg">${
      mode.synced ? "Cập nhật kết nối Supabase" : "Kết nối Supabase"
    }</button>
        ${env.source === "settings" ? `<button class="btn gh" data-act="sb-disconnect">Ngắt kết nối cục bộ</button>` : ""}
      </div>
      <p class="mu" style="font-size:12px;margin:6px 0 14px">Chỉ dùng <b>SUPABASE_URL</b> và <b>SUPABASE_ANON_KEY</b> (khóa công khai). Không bao giờ nhập <code>service_role</code> key vào trình duyệt.</p>
      <h3>Thông báo đẩy nền dạng Banner (ngay cả khi thoát app)</h3>
      <div class="t" style="flex-wrap:wrap;margin-bottom:10px">
        ${(() => {
          const perm = getPushPermissionStatus();
          const vapid = getEffectiveVapidPublicKey();
          const bgReady = perm === "granted" && state.devicePushSubscribed && Boolean(vapid);
          const lbl = bgReady
            ? "Đã bật đẩy nền"
            : perm === "denied"
            ? "Đang bị chặn"
            : !vapid
            ? "Thiếu khóa VAPID"
            : "Chưa bật đẩy nền";
          const tone = bgReady ? "ok" : perm === "denied" ? "dg" : "act";
          const summary = (state.pushConfig?.subscribedAdmins || [])
            .filter((x) => Number(x.devices) > 0)
            .map((x) => `${x.name} (${x.devices} máy)`)
            .join(", ");
          return `<span class="chip ${tone}">${lbl}</span>
            <span class="mu" style="flex:1;min-width:200px">${
              bgReady
                ? `Thiết bị này nhận Banner ngay cả khi khóa màn hình.${summary ? ` Đang bật: ${esc(summary)}.` : ""}`
                : !vapid
                ? "Cần cấu hình VAPID Public Key và triển khai Edge Function send-push để điện thoại nhận Banner khi ở ngoài app."
                : "Bấm Bật thông báo đẩy nền (trên iPhone hãy mở từ biểu tượng CHAYGO ngoài Màn hình chính)."
            }</span>`;
        })()}
      </div>
      <div class="row" style="margin-bottom:14px">
        <button class="btn pri" style="height:34px" data-act="enable-push">${
          state.devicePushSubscribed ? "Đồng bộ lại máy này" : "Bật thông báo đẩy nền"
        }</button>
        <button class="btn" style="height:34px" data-act="test-bg-push">Gửi thử Banner</button>
        <button class="btn gh" style="height:34px" data-act="vapid-cfg">Cấu hình khóa VAPID</button>
      </div>
      <h3>Ứng dụng & Sao lưu dữ liệu</h3>
      <div class="t" style="flex-wrap:wrap">
        <span class="chip ${standalone ? "ok" : ""}">${standalone ? "Đang chạy như ứng dụng" : "Chạy trong trình duyệt"}</span>
        <span class="mu" style="flex:1;min-width:200px">${
          state.installPrompt
            ? "Bạn có thể cài CHAYGO.ORDER lên màn hình chính."
            : "iPhone Safari: chạm biểu tượng Chia sẻ (Share) → Thêm vào MH chính (Add to Home Screen). Chrome/Android: Menu ⋮ → Cài đặt ứng dụng."
        }</span>
        ${state.installPrompt ? `<button class="btn pri" data-act="inst">Cài ứng dụng</button>` : ""}
      </div>
      <div class="row" style="margin-top:14px">
        <button class="btn pri" data-act="export">Tải bản sao lưu JSON</button>
        <button class="btn" data-act="import-trigger">Khôi phục từ JSON</button>
        <input type="file" id="import-file" accept=".json,application/json" style="display:none">
      </div>
      <p class="mu" style="font-size:12px;margin-top:8px">Bản sao lưu JSON bao gồm toàn bộ hóa đơn, đơn mua hàng, khách hàng, sản phẩm, sổ thu chi, quỹ, vốn góp, cài đặt và cấu hình STK ngân hàng.</p>
      ${renderResetSection()}`;
  }

  return (
    pageHead(PAGES["cai-dat"]) +
    `<div class="pn">
      <div class="tabs">
        ${TABS.map(
          ([id, label]) =>
            `<button class="tb2" data-act="stab" data-t="${id}" ${
              tab === id ? 'aria-current="true"' : ""
            }>${esc(label)}</button>`
        ).join("")}
      </div>
      ${body}
    </div>`
  );
}

export function registerSettingsActions(register, rerender) {
  register({
    stab: (el) => {
      state.st = el.dataset.t;
      rerender();
    },

    "go-reset-tab": () => {
      state.st = "dl";
      closeModal();
      if (location.hash === "#cai-dat") rerender();
      else location.hash = "cai-dat";
    },

    /* ===== Avatar tùy chỉnh từng Admin ===== */
    "my-avatar": () => openAvatarModal(),

    "avatar-pick": () => {
      const inp = $("#avatar-file");
      if (inp) {
        inp.value = "";
        inp.click();
      }
    },

    "avatar-default": () => {
      state.pendingAvatarData = "";
      state.avatarChanged = true;
      const slot = $("#avatar-preview-slot");
      if (slot) slot.innerHTML = renderAdminAvatar({ ...state.user, avatar: "" }, "xl");
      setFormError("");
    },

    "avatar-save": async () => {
      try {
        await auth.updateMyAvatar(state.pendingAvatarData || "");
        state.avatarChanged = false;
        closeModal();
        rerender();
        toast(
          state.pendingAvatarData ? "Đã lưu avatar mới" : "Đã khôi phục avatar mặc định",
          "ok"
        );
      } catch (err) {
        setFormError(err.message || "Không thể lưu avatar.");
      }
    },

    /* ===== Reset Data (3/3 Admin Consensus Workflow) ===== */
    "rst-init": () => {
      const existing = db.getPendingResetRequest();
      if (existing) {
        toast("Đang có một yêu cầu Reset Data chờ xác nhận.", "dg");
        return rerender();
      }
      const warningHTML = RESET_WARNING_TEXT.split("\n")
        .map((line) => `<p style="line-height:1.5">${esc(line)}</p>`)
        .join("");

      openModal(
        "Cảnh báo Reset toàn bộ dữ liệu",
        `<div class="notice-box" style="border-color:var(--dg);display:grid;gap:8px">${warningHTML}</div>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Hủy bỏ</button>
          <button class="btn dg" data-act="rst-init-pw">Tôi đã đọc và hiểu</button>
        </div>`
      );
    },

    "rst-init-pw": () => {
      const me = state.user;
      openFormModal(
        "Xác thực mật khẩu Admin khởi tạo",
        `<div class="who-selected">
          ${renderAdminAvatar(me, "md")}
          <span class="who-info">
            <b>${esc(me.n)}</b>
            <span class="mu">${esc(me.e)}</span>
          </span>
        </div>
        <p class="mu" style="font-size:12.5px">Nhập mật khẩu tài khoản của bạn để khởi tạo yêu cầu Reset Data. Sau khi xác thực, yêu cầu sẽ chuyển sang trạng thái chờ 2 Admin còn lại xác nhận.</p>
        <label class="fl">Mật khẩu của bạn *
          <input class="in" id="rst_pw" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu">
        </label>`,
        "rst-init-confirm",
        "",
        "Xác thực và tạo yêu cầu Reset"
      );
    },

    "rst-init-confirm": async () => {
      const pw = $("#rst_pw")?.value || "";
      try {
        await auth.verifyCurrentPassword(pw);
        await db.createResetRequest(state.user);
        closeModal();
        rerender();
        toast("Đã tạo yêu cầu Reset Data (1/3). Đang chờ 2 Admin còn lại xác nhận.", "ok");
      } catch (err) {
        setFormError(err.message || "Xác thực thất bại.");
      }
    },

    "rst-approve-open": (el) => {
      const reqId = el.dataset.id;
      const me = state.user;
      const pending = db.getPendingResetRequest();
      if (!pending || pending.id !== reqId) {
        toast("Yêu cầu Reset không còn hiệu lực.", "dg");
        return rerender();
      }
      const nextCount = (pending.approvals || []).length + 1;
      openFormModal(
        `Xác nhận yêu cầu Reset Data (${nextCount}/3)`,
        `<div class="who-selected">
          ${renderAdminAvatar(me, "md")}
          <span class="who-info">
            <b>${esc(me.n)}</b>
            <span class="mu">${esc(me.e)}</span>
          </span>
        </div>
        <div class="notice-box" style="border-color:var(--dg)">
          ${
            nextCount >= 3
              ? "<b>Đây là xác nhận cuối cùng (3/3).</b> Ngay sau khi bạn nhập đúng mật khẩu, hệ thống sẽ thực thi Reset dữ liệu (giữ nguyên các hóa đơn đã thu tiền cọc, xóa hóa đơn chưa cọc & dữ liệu kho hàng)."
              : "Sau khi xác nhận, hệ thống vẫn cần thêm 1 Admin còn lại xác nhận trước khi thực thi Reset."
          }
        </div>
        <label class="fl">Nhập mật khẩu tài khoản của bạn *
          <input class="in" id="rst_pw" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu">
        </label>`,
        "rst-approve-confirm",
        reqId,
        nextCount >= 3 ? "Xác nhận & Thực thi Reset (3/3)" : `Xác nhận (${nextCount}/3)`
      );
    },

    "rst-approve-confirm": async (el) => {
      const reqId = el.dataset.k;
      const pw = $("#rst_pw")?.value || "";
      try {
        await auth.verifyCurrentPassword(pw);
        const res = await db.approveResetRequest(reqId, state.user);
        closeModal();
        rerender();
        if (res?.executed) {
          toast("Đã hoàn tất Reset dữ liệu (3/3 Admin xác nhận). Hóa đơn đã thu cọc được giữ nguyên.", "ok");
        } else {
          const count = (res?.request?.approvals || []).length;
          toast(`Đã ghi nhận xác nhận (${count}/3). Đang chờ Admin còn lại.`, "ok");
        }
      } catch (err) {
        setFormError(err.message || "Không thể xác nhận yêu cầu Reset.");
      }
    },

    "rst-reject-open": (el) =>
      openFormModal(
        "Từ chối yêu cầu Reset Data",
        `<p class="mu">Từ chối sẽ hủy bỏ yêu cầu Reset Data đang chờ. Toàn bộ dữ liệu hệ thống được giữ nguyên.</p>
        <label class="fl">Lý do từ chối (không bắt buộc)<input class="in" id="v1" placeholder="Ví dụ: Chưa đối soát xong đơn trong tháng"></label>`,
        "rst-reject-confirm",
        el.dataset.id,
        "Xác nhận từ chối"
      ),

    "rst-reject-confirm": async (el) => {
      const reason = $("#v1")?.value.trim() || "";
      try {
        await db.rejectResetRequest(el.dataset.k, state.user, reason);
        closeModal();
        rerender();
        toast("Đã từ chối yêu cầu Reset Data", "ok");
      } catch (err) {
        setFormError(err.message || "Không thể từ chối yêu cầu.");
      }
    },

    "rst-cancel": (el) =>
      openFormModal(
        "Hủy yêu cầu Reset Data?",
        `<p class="mu">Yêu cầu đang chờ xác nhận sẽ bị hủy trước khi đủ 3 xác nhận.</p>
        <label class="fl">Lý do hủy (không bắt buộc)<input class="in" id="v1"></label>`,
        "rst-cancel-confirm",
        el.dataset.id,
        "Xác nhận hủy yêu cầu"
      ),

    "rst-cancel-confirm": async (el) => {
      const reason = $("#v1")?.value.trim() || "";
      try {
        await db.cancelResetRequest(el.dataset.k, state.user, reason);
        closeModal();
        rerender();
        toast("Đã hủy yêu cầu Reset Data", "ok");
      } catch (err) {
        setFormError(err.message || "Không thể hủy yêu cầu.");
      }
    },

    /* ===== Cài đặt hệ thống & sàn ===== */
    cfsave: async (el) => {
      const tab = el.dataset.t;
      const [sectionTitle, fields] = CFG_FORMS[tab];
      const prev = {};
      const next = {};

      for (const [key, , type] of fields) {
        const rawVal = document.querySelector(`[data-cf="${key}"]`)?.value.trim() ?? "";
        const parsed = type === "t" ? rawVal : type === "n" ? num(rawVal) : dec(rawVal);

        if (type === "t" && !rawVal) return toast("Không được để trống trường văn bản.", "dg");
        if (type !== "t" && !(parsed >= 0)) return toast("Giá trị số không hợp lệ.", "dg");
        if ((key === "fee" || key === "dep") && parsed > 100) return toast("Phần trăm tối đa là 100%.", "dg");
        if (key === "cny" && parsed <= 0) return toast("Tỷ giá phải lớn hơn 0.", "dg");

        if (db.cfg[key] !== parsed) {
          prev[key] = db.cfg[key];
          next[key] = parsed;
        }
      }

      if (!Object.keys(next).length) return toast("Không có thay đổi.");
      Object.assign(db.cfg, next);
      if (tab === "gia") state.pc = createDefaultPricing(db.cfg);
      db.logAudit(state.user.n, "Đổi cài đặt", sectionTitle, prev, next);
      await db.persist();
      rerender();
      toast("Đã lưu cài đặt (áp dụng cho giao dịch mới)", "ok");
    },

    platadd: async () => {
      const name = ($("#new_plat")?.value || "").trim();
      if (!name) return toast("Nhập tên sàn muốn thêm.", "dg");
      const list = db.cfg.platforms || [...DEFAULT_PLATFORMS];
      if (list.some((p) => p.toLowerCase() === name.toLowerCase())) {
        return toast("Sàn này đã có trong danh sách.", "dg");
      }
      const otherIdx = list.indexOf("Khác");
      if (otherIdx >= 0) list.splice(otherIdx, 0, name);
      else list.push(name);
      db.cfg.platforms = list;
      db.logAudit(state.user.n, "Thêm sàn mua hàng", name, null, { platforms: list });
      await db.persist();
      rerender();
      toast(`Đã thêm sàn "${name}"`, "ok");
    },

    platdel: async (el) => {
      const list = [...(db.cfg.platforms || DEFAULT_PLATFORMS)];
      const idx = Number(el.dataset.i);
      const removed = list[idx];
      if (!removed || removed === "Khác") return;
      if (list.length <= 2) return toast("Cần giữ lại ít nhất 1 sàn mua hàng.", "dg");
      list.splice(idx, 1);
      db.cfg.platforms = list;
      db.logAudit(state.user.n, "Xóa sàn mua hàng", removed, null, { platforms: list });
      await db.persist();
      rerender();
      toast(`Đã xóa sàn "${removed}"`, "ok");
    },

    bank: () =>
      openFormModal(
        "Cấu hình tài khoản nhận tiền (VietQR)",
        `<label class="fl">Ngân hàng *<input class="in" id="b1" placeholder="Ví dụ: Vietcombank, MB Bank, Techcombank" value="${esc(
          db.bank.bank
        )}"></label>
        <label class="fl">Mã BIN (6 chữ số) *<input class="in num" id="b2" inputmode="numeric" placeholder="Ví dụ: 970436" value="${esc(
          db.bank.bin
        )}"></label>
        <label class="fl">Số tài khoản *<input class="in num" id="b3" inputmode="numeric" value="${esc(
          db.bank.acc
        )}"></label>
        <label class="fl">Chủ tài khoản (không dấu) *<input class="in" id="b4" value="${esc(
          db.bank.holder
        )}"></label>
        <p class="mu" style="font-size:12px">Biên lai và màn hình thu tiền sẽ dựa vào STK này + số tiền còn lại để tạo VietQR. Nội dung chuyển khoản giữ mặc định theo ngân hàng.</p>`,
        "bank-save",
        "",
        "Lưu thông tin ngân hàng"
      ),

    "bank-save": async () => {
      const next = {
        bank: $("#b1").value.trim(),
        bin: $("#b2").value.trim(),
        acc: $("#b3").value.trim(),
        holder: noVN($("#b4").value).toUpperCase().trim(),
      };
      if (!next.bank) return setFormError("Nhập tên ngân hàng.");
      if (!/^\d{6}$/.test(next.bin)) return setFormError("Mã BIN gồm đúng 6 chữ số.");
      if (!/^\d{6,19}$/.test(next.acc)) return setFormError("Số tài khoản gồm 6 đến 19 chữ số.");
      if (!next.holder) return setFormError("Nhập tên chủ tài khoản.");

      const prev = { ...db.bank };
      Object.assign(db.bank, next);
      db.logAudit(state.user?.n, "Cập nhật tài khoản ngân hàng", "VietQR", prev, next);
      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu cấu hình ngân hàng VietQR", "ok");
    },

    "bank-clear": () =>
      openModal(
        "Xóa thông tin STK ngân hàng?",
        `<p class="mu">Biên lai sẽ không tạo mã VietQR cho đến khi bạn nhập lại thông tin ngân hàng.</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Giữ lại</button>
          <button class="btn dg" data-act="bank-clear2">Xóa STK</button>
        </div>`
      ),

    "bank-clear2": async () => {
      const prev = { ...db.bank };
      Object.assign(db.bank, EMPTY_BANK);
      db.logAudit(state.user?.n, "Xóa cấu hình ngân hàng", "VietQR", prev, null);
      await db.persist();
      closeModal();
      rerender();
      toast("Đã xóa thông tin ngân hàng", "ok");
    },

    adm: (el) => {
      const u = db.users.find((x) => String(x.id) === String(el.dataset.id));
      if (!u) return;
      openFormModal(
        "Sửa thông tin quản trị viên",
        `<label class="fl">Tên hiển thị *<input class="in" id="v1" value="${esc(u.n)}"></label>
        <label class="fl">Email *<input class="in" id="v2" type="email" value="${esc(u.e)}"></label>`,
        "adm2",
        String(u.id)
      );
    },

    adm2: async (el) => {
      const u = db.users.find((x) => String(x.id) === String(el.dataset.k));
      if (!u) return;
      const n = $("#v1").value.trim();
      const m = $("#v2").value.trim();
      if (!n || /[<>&"]/.test(n)) return setFormError('Tên không hợp lệ (không để trống, không chứa < > & ").');
      if (!/^\S+@\S+\.\S+$/.test(m)) return setFormError("Email không hợp lệ.");
      if (db.users.some((x) => x !== u && x.e.toLowerCase() === m.toLowerCase())) {
        return setFormError("Email này đã dùng cho tài khoản khác.");
      }

      db.logAudit(state.user.n, "Sửa quản trị viên", u.e, { n: u.n, e: u.e }, { n, e: m });
      u.n = n;
      u.e = m;
      await db.persist();
      closeModal();
      rerender();
      toast("Đã cập nhật thông tin quản trị viên", "ok");
    },

    admst: async (el) => {
      const u = db.users.find((x) => String(x.id) === String(el.dataset.id));
      if (!u) return;
      if (u.id === state.user.id) return toast("Không thể tự tắt tài khoản đang đăng nhập.", "dg");
      const nextSt = u.st === "on" ? "off" : "on";
      if (nextSt === "off" && db.users.filter((x) => x.st === "on").length <= 1) {
        return toast("Phải còn ít nhất một tài khoản quản trị hoạt động.", "dg");
      }
      u.st = nextSt;
      db.logAudit(state.user.n, nextSt === "off" ? "Tắt tài khoản admin" : "Bật tài khoản admin", u.e, null, { st: nextSt });
      await db.persist();
      rerender();
      toast(nextSt === "off" ? "Đã tạm tắt tài khoản" : "Đã bật lại tài khoản", "ok");
    },

    export: () => {
      const payload = db.exportBackupPayload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      downloadBlob(blob, `chaygo-order-backup-${new Date().toISOString().slice(0, 10)}.json`);
      toast("Đã tải bản sao lưu JSON", "ok");
    },

    "import-trigger": () => {
      const input = $("#import-file");
      if (input) {
        input.value = "";
        input.click();
      }
    },

    "import-confirm": async () => {
      if (!state.pendingImport) return;
      try {
        await db.importBackupPayload(state.pendingImport);
        state.pendingImport = null;
        closeModal();
        rerender();
        toast("Đã khôi phục toàn bộ dữ liệu từ bản sao lưu JSON", "ok");
      } catch (err) {
        toast(err.message || "Không thể khôi phục bản sao lưu.", "dg");
      }
    },

    "chg-my-pw": () =>
      openModal(
        "Đổi mật khẩu tài khoản",
        `<label class="fl">Mật khẩu hiện tại *<input class="in" id="cpw0" type="password" autocomplete="current-password"></label>
        <label class="fl">Mật khẩu mới *<input class="in" id="cpw1" type="password" autocomplete="new-password" placeholder="Nhập mật khẩu mới"></label>
        ${renderPasswordRulesList("chg")}
        <label class="fl">Xác nhận mật khẩu mới *<input class="in" id="cpw2" type="password" autocomplete="new-password"></label>
        <div id="chg-pw-match" class="pw-match" aria-live="polite"></div>
        <div class="err" id="fe" role="alert"></div>
        <button class="btn pri" id="btn-chg-pw-save" data-act="chg-my-pw2" disabled>Cập nhật mật khẩu</button>`
      ),

    "chg-my-pw2": async () => {
      const cur = $("#cpw0").value;
      const n1 = $("#cpw1").value;
      const n2 = $("#cpw2").value;
      try {
        await auth.changePassword(n1, n2, cur);
        closeModal();
        rerender();
        toast("Đã đổi mật khẩu thành công", "ok");
      } catch (err) {
        setFormError(err.message);
      }
    },

    "sb-cfg": () => {
      const env = getRuntimeEnv();
      openFormModal(
        "Cấu hình kết nối Supabase",
        `<label class="fl">SUPABASE_URL *<input class="in" id="sb_url" placeholder="https://xxxx.supabase.co" value="${esc(
          env.supabaseUrl
        )}"></label>
        <label class="fl">SUPABASE_ANON_KEY (khóa công khai) *<input class="in" id="sb_key" placeholder="eyJhbGci..." value="${esc(
          env.supabaseAnonKey
        )}"></label>
        <p class="mu" style="font-size:12px">Sau khi lưu, hệ thống tải lại để chuyển sang xác thực Supabase Auth và đồng bộ realtime giữa 3 admin. Bạn nên tải bản sao lưu JSON trước nếu muốn chuyển dữ liệu cục bộ lên Supabase.</p>`,
        "sb-cfg2",
        "",
        "Lưu và kết nối lại"
      );
    },

    "sb-cfg2": () => {
      const url = $("#sb_url").value.trim();
      const key = $("#sb_key").value.trim();
      if (!/^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(url.replace(/\/$/, ""))) {
        return setFormError("URL Supabase không hợp lệ (ví dụ: https://abcxyz.supabase.co).");
      }
      if (key.length < 20) return setFormError("SUPABASE_ANON_KEY không hợp lệ.");
      if (/service_role/i.test(key)) {
        return setFormError("Không được nhập service_role key vào frontend!");
      }
      saveSupabaseRuntimeConfig(url, key);
      closeModal();
      location.reload();
    },

    "sb-disconnect": () => {
      saveSupabaseRuntimeConfig("", "");
      location.reload();
    },

    "vapid-cfg": () => {
      const cur = getEffectiveVapidPublicKey();
      openFormModal(
        "Cấu hình VAPID Public Key (Web Push nền)",
        `<p class="mu" style="font-size:12.5px">Dán <b>Public Key</b> tạo từ lệnh <code>npx web-push generate-vapid-keys</code>. Khóa này dùng chung cho cả 3 Admin để đăng ký đẩy Banner nền trên iPhone/Android.</p>
        <label class="fl">VAPID Public Key *
          <input class="in" id="vapid_pub" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="BEl62iUYgUivxIkv..." value="${esc(
            cur
          )}">
        </label>
        <p class="mu" style="font-size:12px"><b>Lưu ý bảo mật:</b> Tuyệt đối KHÔNG dán Private Key vào đây. Private Key chỉ lưu trong Supabase Secrets.</p>`,
        "vapid-save",
        "",
        "Lưu khóa VAPID"
      );
    },

    "vapid-save": async () => {
      const key = ($("#vapid_pub")?.value || "").trim();
      try {
        await saveVapidPublicKey(key);
        closeModal();
        rerender();
        toast(key ? "Đã lưu VAPID Public Key cho 3 Admin" : "Đã xóa VAPID Public Key", "ok");
      } catch (err) {
        setFormError(err.message || "Không thể lưu khóa VAPID.");
      }
    },

    "test-bg-push": async () => {
      try {
        const res = await sendTestBackgroundPush();
        rerender();
        if (res?.sent > 0) {
          toast(`Đã gửi thử Banner tới ${res.sent} thiết bị! Hãy thử khóa màn hình hoặc ra màn hình chính.`, "ok");
        } else {
          toast("Không có thiết bị nào đang đăng ký cho tài khoản của bạn. Hãy bấm Bật thông báo đẩy nền trước.", "dg");
        }
      } catch (err) {
        toast(err.message || "Chưa gửi được thông báo nền (kiểm tra Edge Function send-push).", "dg");
      }
    },

    "sb-sync": async () => {
      try {
        await db.reloadFromServer();
        rerender();
        toast("Đã đồng bộ dữ liệu mới nhất từ Supabase", "ok");
      } catch (err) {
        toast(err.message || "Không thể đồng bộ từ Supabase", "dg");
      }
    },

    inst: async () => {
      if (!state.installPrompt) return;
      state.installPrompt.prompt();
      try {
        await state.installPrompt.userChoice;
      } catch (_) {}
      state.installPrompt = null;
      rerender();
    },
  });
}

export async function handleFinanceAndSettingsChange(target, rerender) {
  if (target.id === "avatar-file" && target.files?.[0]) {
    try {
      const dataUrl = await processAvatarImageFile(target.files[0]);
      state.pendingAvatarData = dataUrl;
      state.avatarChanged = true;
      const slot = $("#avatar-preview-slot");
      if (slot) slot.innerHTML = renderAdminAvatar({ ...state.user, avatar: dataUrl }, "xl");
      setFormError("");
    } catch (err) {
      setFormError(err.message || "Không thể đọc tệp ảnh.");
    }
    return true;
  }

  if (target.id === "import-file" && target.files?.[0]) {
    try {
      const payload = await readJsonFile(target.files[0]);
      const invArr = payload?.data?.inv || payload?.inv;
      if (!Array.isArray(invArr)) {
        toast("Tệp JSON không phải bản sao lưu hợp lệ của CHAYGO.ORDER.", "dg");
        return true;
      }
      state.pendingImport = payload;
      openModal(
        "Xác nhận khôi phục dữ liệu?",
        `<p>Tệp sao lưu chứa <b>${invArr.length} hóa đơn</b>. Khôi phục sẽ ghi đè toàn bộ dữ liệu hiện có trong trình duyệt này.</p>
        <p class="mu" style="font-size:12px">Khuyến nghị tải bản sao lưu hiện tại trước khi ghi đè.</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Hủy</button>
          <button class="btn pri" data-act="import-confirm">Khôi phục ngay</button>
        </div>`
      );
    } catch (err) {
      toast(err.message || "Không đọc được tệp JSON.", "dg");
    }
    return true;
  }

  const key = target.dataset.pf;
  if (!key) return false;
  const val = target.value;
  if (key === "rsv") {
    state.rsv = val.trim() === "" ? null : num(val);
  } else if (key === "target") {
    const n = num(val);
    if (n > 0) {
      db.data.target = n;
      await db.persist();
    }
  } else {
    state[key] = val;
  }
  rerender();
  return true;
}
