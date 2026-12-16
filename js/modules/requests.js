import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, genId } from "../utils.js";
import { ic } from "../ui/icons.js";
import { renderAdminAvatar } from "../ui/avatar.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcAccountBalance } from "../core/ledger.js";
import { pushNotification } from "../core/notifications.js";

const REQ_TYPES = [
  { key: "pay", label: "Thanh toán", baseCat: "Mua hàng", dir: -1, desc: "Duyệt sẽ tự động trừ quỹ Ngân hàng" },
  { key: "capital", label: "Góp vốn", baseCat: "Góp vốn", dir: 1, desc: "Duyệt sẽ cộng quỹ Ngân hàng & ghi nhận Vốn góp" },
  { key: "expense", label: "Chi phí khác", baseCat: "Chi phí khác", dir: -1, desc: "Duyệt sẽ trừ quỹ Ngân hàng & tính chi phí vận hành" },
];

function isCapitalReq(req) {
  return req?.baseCat === "Góp vốn" || req?.cat === "Góp vốn";
}

function getStatusMeta(req) {
  if (req.status === "pending") return ["Chờ duyệt", "act"];
  if (req.status === "approved") {
    return isCapitalReq(req)
      ? ["Đã duyệt · Đã cộng Ngân hàng", "ok"]
      : ["Đã duyệt · Đã trừ Ngân hàng", "ok"];
  }
  if (req.status === "rejected") return ["Từ chối · Giữ nguyên quỹ", "dg"];
  if (req.status === "cancelled") return ["Đã hủy", ""];
  return [req.status || "", ""];
}

function getRecipientLabels(req) {
  const ids = Array.isArray(req.recipientIds) ? req.recipientIds.map(Number) : [];
  if (req.recipientMode === "all" || ids.length >= db.users.length) {
    return "Tất cả (3 Admin)";
  }
  const names = ids
    .map((id) => db.users.find((u) => Number(u.id) === id)?.n)
    .filter(Boolean);
  return names.length ? names.join(", ") : "—";
}

function canUserDecideRequest(req, userId) {
  if (!req || req.status !== "pending") return false;
  const uid = Number(userId);
  const ids = Array.isArray(req.recipientIds) ? req.recipientIds.map(Number) : [];
  if (!ids.includes(uid)) return false;
  const nonSenderRecipients = ids.filter((id) => id !== Number(req.senderId));
  if (nonSenderRecipients.length > 0) {
    return uid !== Number(req.senderId);
  }
  return true;
}

function openCreateRequestModal() {
  const me = state.user;
  const others = db.users.filter((u) => Number(u.id) !== Number(me.id) && u.st === "on");
  const bankBal = calcAccountBalance(db.data, db.getLedger(), "bank");

  openFormModal(
    "Tạo phiếu yêu cầu",
    `<div class="notice-box" style="font-size:12.5px">
      Người tạo: <b>${esc(me.n)}</b> · Nguồn tiền: <b>Ngân hàng</b> (hiện có <b class="num">${fm(
        bankBal
      )} VND</b>).
    </div>
    <label class="fl">Loại yêu cầu *
      <select class="in" id="rq_cat">
        ${REQ_TYPES.map(
          (t, idx) => `<option value="${idx}">${esc(t.label)} — ${esc(t.desc)}</option>`
        ).join("")}
      </select>
    </label>
    <label class="fl">Số tiền (VND) *
      <input class="in num" id="rq_amt" inputmode="numeric" placeholder="VD: 100,000">
    </label>
    <label class="fl">Nội dung *
      <input class="in" id="rq_title" placeholder="VD: Tiền mua hàng cho khách / Góp vốn đợt tháng 12">
    </label>
    <div class="fl">Gửi đến ai *
      <div class="row" style="margin-top:2px">
        ${others
          .map(
            (u, idx) => `<label class="btn" style="height:36px;padding:0 12px;gap:6px;cursor:pointer">
              <input type="checkbox" name="rq_rec" value="${u.id}" ${idx === 0 ? "checked" : ""}>
              <span>${esc(u.n)}</span>
            </label>`
          )
          .join("")}
        <label class="btn" style="height:36px;padding:0 12px;gap:6px;cursor:pointer">
          <input type="checkbox" id="rq_all_flag">
          <span>Tất cả (cả 3 người)</span>
        </label>
      </div>
      <div class="row" style="margin-top:4px">
        <button type="button" class="btn gh" style="height:28px;font-size:12px;padding:0 6px" data-act="rq-pick-others">Chọn cả ${esc(
          others.map((o) => o.n).join(" & ")
        )}</button>
      </div>
    </div>
    <label class="fl">Ghi chú thêm (không bắt buộc)
      <input class="in" id="rq_note" placeholder="VD: STK nhận lại tiền hoặc chi tiết thêm">
    </label>`,
    "rqsave",
    "",
    "Gửi phiếu yêu cầu"
  );
}

export function renderRequests() {
  const me = state.user;
  const uid = Number(me.id);
  const filter = state.rqf || "all";
  const q = (state.rqq || "").toLowerCase();

  const all = (db.data.reqSlips || []).slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const pendingForMe = all.filter((r) => canUserDecideRequest(r, uid));
  const totalPendingAmt = pendingForMe.reduce((s, r) => s + (Number(r.amt) || 0), 0);
  const approvedOut = all
    .filter((r) => r.status === "approved" && !isCapitalReq(r))
    .reduce((s, r) => s + (Number(r.amt) || 0), 0);
  const approvedIn = all
    .filter((r) => r.status === "approved" && isCapitalReq(r))
    .reduce((s, r) => s + (Number(r.amt) || 0), 0);

  const list = all.filter((r) => {
    if (filter === "for-me" && !canUserDecideRequest(r, uid)) return false;
    if (filter === "mine" && Number(r.senderId) !== uid) return false;
    if (filter === "pending" && r.status !== "pending") return false;
    if (filter === "approved" && r.status !== "approved") return false;
    if (filter === "rejected" && r.status !== "rejected") return false;
    if (!q) return true;
    return `${r.cat || ""} ${r.title} ${r.note || ""} ${r.senderName} ${getRecipientLabels(r)}`
      .toLowerCase()
      .includes(q);
  });

  return (
    pageHead(
      PAGES["phieu-yeu-cau"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="rqq" value="${esc(
        state.rqq || ""
      )}" placeholder="Tìm nội dung, loại phiếu, người gửi..." aria-label="Tìm phiếu yêu cầu"></label>
        <select class="in" style="width:auto;height:38px" data-rqf="rqf" aria-label="Lọc phiếu">
          <option value="all" ${filter === "all" ? "selected" : ""}>Tất cả phiếu (${all.length})</option>
          <option value="for-me" ${filter === "for-me" ? "selected" : ""}>Chờ tôi duyệt (${pendingForMe.length})</option>
          <option value="mine" ${filter === "mine" ? "selected" : ""}>Tôi đã gửi</option>
          <option value="pending" ${filter === "pending" ? "selected" : ""}>Đang chờ duyệt</option>
          <option value="approved" ${filter === "approved" ? "selected" : ""}>Đã duyệt</option>
          <option value="rejected" ${filter === "rejected" ? "selected" : ""}>Đã từ chối</option>
        </select>
        <button class="btn pri" data-act="rqnew">${ic("plus")}Tạo phiếu yêu cầu</button>
      </div>`
    ) +
    `<div class="kp">
      <div><div class="mu">Phiếu chờ tôi duyệt</div><div class="kv num" style="color:${
        pendingForMe.length ? "var(--act)" : "var(--tx)"
      }">${pendingForMe.length} phiếu</div><div class="mu" style="font-size:12px">Tổng ${fm(
      totalPendingAmt
    )} VND</div></div>
      <div><div class="mu">Đã duyệt chi (Ngân hàng)</div><div class="kv num" style="color:var(--dg)">−${fm(
        approvedOut
      )}</div><div class="mu" style="font-size:12px">Thanh toán & chi phí khác</div></div>
      <div><div class="mu">Đã duyệt góp vốn (Ngân hàng)</div><div class="kv num" style="color:var(--ok)">+${fm(
        approvedIn
      )}</div><div class="mu" style="font-size:12px">Tự động cộng quỹ & Vốn góp</div></div>
    </div>` +
    (list.length
      ? `<div style="display:grid;gap:12px">
          ${list
            .map((r) => {
              const [stLbl, stTone] = getStatusMeta(r);
              const capReq = isCapitalReq(r);
              const canDecide = canUserDecideRequest(r, uid);
              const isMine = Number(r.senderId) === uid;
              const senderUser = db.users.find((u) => Number(u.id) === Number(r.senderId)) || {
                id: r.senderId,
                n: r.senderName,
                avatar: "",
              };

              return `<div class="pn" style="display:grid;gap:10px;${
                canDecide ? "border-color:var(--act)" : ""
              }">
                <div class="row" style="justify-content:space-between;align-items:flex-start">
                  <div class="row" style="flex-wrap:nowrap">
                    ${renderAdminAvatar(senderUser, "md")}
                    <div>
                      <div class="row" style="gap:6px">
                        <b>${esc(r.senderName)}</b>
                        <span class="mu">→</span>
                        <span class="chip ac">${esc(getRecipientLabels(r))}</span>
                        <span class="chip">${esc(r.cat || "Thanh toán")}</span>
                        <span class="chip ${stTone}">${esc(stLbl)}</span>
                      </div>
                      <div class="mu" style="font-size:12px;margin-top:2px">
                        ${fmtT(r.createdAt)} · Quỹ: <b>Ngân hàng</b>
                      </div>
                    </div>
                  </div>
                  <div class="r">
                    <div class="kv num" style="font-size:20px;margin:0;color:var(--${
                      r.status === "approved"
                        ? capReq
                          ? "ok"
                          : "dg"
                        : r.status === "rejected"
                        ? "mu"
                        : "act"
                    })">${capReq ? "+" : "−"}${fm(r.amt)} VND</div>
                  </div>
                </div>

                <div style="font-size:14px"><b>${esc(r.title)}</b>${
                r.note ? `<div class="mu" style="font-size:13px;margin-top:2px">${esc(r.note)}</div>` : ""
              }</div>

                ${
                  r.status === "approved"
                    ? `<div class="notice-box" style="border-color:var(--ok);padding:8px 12px;font-size:12.5px">
                        ✓ <b>${esc(r.decidedBy)}</b> đã duyệt lúc ${fmtT(r.decidedAt)} — ${
                        capReq
                          ? `Đã cộng <b>+${fm(r.amt)} VND</b> vào quỹ <b>Ngân hàng</b> và ghi Vốn góp.`
                          : `Đã trừ <b>−${fm(r.amt)} VND</b> khỏi quỹ <b>Ngân hàng</b>.`
                      }${r.decisionNote ? ` Ghi chú: ${esc(r.decisionNote)}` : ""}
                      </div>`
                    : r.status === "rejected"
                    ? `<div class="notice-box" style="border-color:var(--dg);padding:8px 12px;font-size:12.5px">
                        ✕ <b>${esc(r.decidedBy)}</b> đã từ chối lúc ${fmtT(
                        r.decidedAt
                      )} — Số dư Ngân hàng giữ nguyên.${
                        r.decisionNote ? ` Lý do: ${esc(r.decisionNote)}` : ""
                      }
                      </div>`
                    : ""
                }

                ${
                  canDecide || (isMine && r.status === "pending")
                    ? `<div class="row" style="justify-content:flex-end;border-top:1px dotted var(--bd);padding-top:8px">
                        ${
                          isMine && r.status === "pending"
                            ? `<button class="btn gh" style="color:var(--dg)" data-act="rqcancel" data-id="${esc(
                                r.id
                              )}">Hủy phiếu</button>`
                            : ""
                        }
                        ${
                          canDecide
                            ? `<button class="btn dg" data-act="rqreject" data-id="${esc(
                                r.id
                              )}">Từ chối</button>
                               <button class="btn pri" data-act="rqapprove" data-id="${esc(
                                 r.id
                               )}">${capReq ? `Duyệt & cộng ${fm(r.amt)}` : `Duyệt & trừ ${fm(r.amt)}`}</button>`
                            : ""
                        }
                      </div>`
                    : ""
                }
              </div>`;
            })
            .join("")}
        </div>`
      : `<div class="pn empty-state">Chưa có phiếu yêu cầu nào. Bấm <b>+ Tạo phiếu yêu cầu</b> để gửi phiếu thanh toán hoặc góp vốn giữa 3 Admin.</div>`)
  );
}

export function registerRequestActions(register, rerender) {
  register({
    rqnew: () => openCreateRequestModal(),

    "rq-pick-others": () => {
      const allFlag = $("#rq_all_flag");
      if (allFlag) allFlag.checked = false;
      document.querySelectorAll('input[name="rq_rec"]').forEach((cb) => {
        cb.checked = true;
      });
    },

    rqsave: async () => {
      const me = state.user;
      const sendAll = Boolean($("#rq_all_flag")?.checked);
      const checkedIds = [...document.querySelectorAll('input[name="rq_rec"]:checked')].map((cb) =>
        Number(cb.value)
      );

      let recipientIds = [];
      let recipientMode = "single";
      if (sendAll) {
        recipientIds = db.users.filter((u) => u.st === "on").map((u) => Number(u.id));
        recipientMode = "all";
      } else {
        recipientIds = [...new Set(checkedIds)].filter((id) => id > 0);
        if (!recipientIds.length) {
          return setFormError("Vui lòng chọn ít nhất 1 người nhận phiếu yêu cầu (hoặc chọn Tất cả).");
        }
        recipientMode = recipientIds.length > 1 ? "others" : "single";
      }

      const typeIdx = Number($("#rq_cat")?.value || 0);
      const typeDef = REQ_TYPES[typeIdx] || REQ_TYPES[0];
      const amt = num($("#rq_amt")?.value);
      const title = ($("#rq_title")?.value || "").trim();
      const note = ($("#rq_note")?.value || "").trim();

      if (amt <= 0) return setFormError("Số tiền (VND) phải lớn hơn 0.");
      if (!title) return setFormError("Vui lòng nhập nội dung phiếu yêu cầu.");

      db.data.reqSlips = Array.isArray(db.data.reqSlips) ? db.data.reqSlips : [];
      const req = {
        id: genId("REQ"),
        senderId: Number(me.id),
        senderName: me.n,
        recipientIds,
        recipientMode,
        cat: typeDef.label,
        baseCat: typeDef.baseCat,
        cny: 0,
        amt,
        acct: "bank",
        invId: "",
        title,
        note,
        status: "pending",
        decidedBy: "",
        decidedById: null,
        decidedAt: null,
        decisionNote: "",
        createdAt: Date.now(),
      };

      db.data.reqSlips.unshift(req);

      const recLabel = getRecipientLabels(req);
      pushNotification(db.data, {
        type: "request_new",
        title: `${me.n} tạo phiếu ${typeDef.label} (${fm(amt)} VND)`,
        body: `${me.n} gửi đến ${recLabel}: ${title}`,
        route: "phieu-yeu-cau",
        refId: req.id,
        senderId: me.id,
        senderName: me.n,
        recipientIds,
      });

      db.logAudit(me.n, "Tạo phiếu yêu cầu", req.id, null, {
        type: typeDef.label,
        to: recLabel,
        amt,
        title,
      });

      await db.persist();
      closeModal();
      rerender();
      toast(`Đã gửi phiếu ${typeDef.label} tới ${recLabel}`, "ok");
    },

    rqapprove: (el) => {
      const req = (db.data.reqSlips || []).find((r) => String(r.id) === String(el.dataset.id));
      if (!req || req.status !== "pending") return;
      const capReq = isCapitalReq(req);
      const curBal = calcAccountBalance(db.data, db.getLedger(), "bank");
      const nextBal = capReq ? curBal + Number(req.amt) : curBal - Number(req.amt);

      openFormModal(
        `Duyệt phiếu ${req.cat || "Thanh toán"}`,
        `<div class="sm">
          <div><span class="mu">Người gửi</span><b>${esc(req.senderName)}</b></div>
          <div><span class="mu">Loại yêu cầu</span><b>${esc(req.cat || "Thanh toán")}</b></div>
          <div><span class="mu">Nội dung</span><span>${esc(req.title)}</span></div>
          <div><span class="mu">Số tiền</span><b class="num" style="color:var(--${
            capReq ? "ok" : "dg"
          })">${capReq ? "+" : "−"}${fm(req.amt)} VND</b></div>
          <div><span class="mu">Số dư Ngân hàng hiện tại</span><span class="num">${fm(curBal)} VND</span></div>
          <div><span class="mu">Số dư Ngân hàng sau duyệt</span><b class="num">${fm(nextBal)} VND</b></div>
        </div>
        ${
          capReq
            ? `<label class="fl">Ghi nhận vốn góp cho ai
                <select class="in" id="rq_cap_adm">
                  ${db.users
                    .map(
                      (u) =>
                        `<option value="${u.id}" ${
                          Number(u.id) === Number(state.user.id) ? "selected" : ""
                        }>${esc(u.n)}</option>`
                    )
                    .join("")}
                </select>
              </label>`
            : ""
        }
        <label class="fl">Ghi chú khi duyệt (không bắt buộc)
          <input class="in" id="rq_dec_note" placeholder="${
            capReq ? "VD: Đã chuyển khoản góp vốn vào Ngân hàng" : "VD: Đã CK lại cho Duy An"
          }">
        </label>`,
        "rqapprove2",
        req.id,
        capReq
          ? `Xác nhận duyệt & cộng ${fm(req.amt)} VND`
          : `Xác nhận duyệt & trừ ${fm(req.amt)} VND`
      );
    },

    rqapprove2: async (el) => {
      const req = (db.data.reqSlips || []).find((r) => String(r.id) === String(el.dataset.k));
      if (!req) return;
      if (req.status !== "pending") {
        closeModal();
        rerender();
        return toast("Phiếu yêu cầu này đã được xử lý trước đó.", "dg");
      }

      const capReq = isCapitalReq(req);
      const curBal = calcAccountBalance(db.data, db.getLedger(), "bank");
      if (!capReq && curBal < Number(req.amt)) {
        return setFormError(
          `Quỹ Ngân hàng không đủ số dư (hiện có ${fm(curBal)} VND, cần ${fm(req.amt)} VND).`
        );
      }

      const me = state.user;
      const note = ($("#rq_dec_note")?.value || "").trim();
      const now = Date.now();
      req.acct = "bank";
      req.status = "approved";
      req.decidedBy = me.n;
      req.decidedById = Number(me.id);
      req.decidedAt = now;
      req.decisionNote = note;

      if (capReq) {
        const capAdmId = Number($("#rq_cap_adm")?.value || me.id);
        db.data.cap = Array.isArray(db.data.cap) ? db.data.cap : [];
        db.data.cap.push({
          id: genId("V"),
          at: now,
          adm: capAdmId,
          amt: Number(req.amt),
          acct: "bank",
          kind: "in",
          note: `Phiếu YC góp vốn (${req.senderName}): ${req.title}${note ? ` · ${note}` : ""}`,
          by: me.n,
        });
      }

      pushNotification(db.data, {
        type: "request_approved",
        title: `${me.n} đã duyệt phiếu ${req.cat || "yêu cầu"}`,
        body: capReq
          ? `Phiếu góp vốn ${fm(req.amt)} VND (${req.title}) đã được duyệt và cộng vào Ngân hàng.`
          : `Phiếu ${fm(req.amt)} VND (${req.title}) đã được duyệt và trừ quỹ Ngân hàng.`,
        route: "phieu-yeu-cau",
        refId: req.id,
        senderId: me.id,
        senderName: me.n,
        recipientIds: [Number(req.senderId)],
      });

      db.logAudit(me.n, "Duyệt phiếu yêu cầu", req.id, { status: "pending" }, {
        status: "approved",
        cat: req.cat,
        amt: req.amt,
        acct: "bank",
        note,
      });

      await db.persist();
      closeModal();
      rerender();
      toast(
        capReq
          ? `Đã duyệt góp vốn +${fm(req.amt)} VND vào quỹ Ngân hàng`
          : `Đã duyệt phiếu và trừ ${fm(req.amt)} VND khỏi quỹ Ngân hàng`,
        "ok"
      );
    },

    rqreject: (el) => {
      const req = (db.data.reqSlips || []).find((r) => String(r.id) === String(el.dataset.id));
      if (!req || req.status !== "pending") return;
      openFormModal(
        "Từ chối phiếu yêu cầu",
        `<p class="mu">Từ chối phiếu <b>${esc(req.cat || "Thanh toán")} · ${fm(req.amt)} VND</b> của <b>${esc(
          req.senderName
        )}</b> (${esc(req.title)}). Số dư Ngân hàng giữ nguyên.</p>
        <label class="fl">Lý do từ chối
          <input class="in" id="rq_dec_note" placeholder="VD: Nhập sai số tiền / không cần nữa">
        </label>`,
        "rqreject2",
        req.id,
        "Xác nhận từ chối"
      );
    },

    rqreject2: async (el) => {
      const req = (db.data.reqSlips || []).find((r) => String(r.id) === String(el.dataset.k));
      if (!req) return;
      if (req.status !== "pending") {
        closeModal();
        rerender();
        return toast("Phiếu yêu cầu này đã được xử lý trước đó.", "dg");
      }

      const me = state.user;
      const reason = ($("#rq_dec_note")?.value || "").trim();
      req.status = "rejected";
      req.decidedBy = me.n;
      req.decidedById = Number(me.id);
      req.decidedAt = Date.now();
      req.decisionNote = reason;

      pushNotification(db.data, {
        type: "request_rejected",
        title: `${me.n} đã từ chối phiếu ${req.cat || "yêu cầu"}`,
        body: `Phiếu ${fm(req.amt)} VND (${req.title}) không được duyệt${reason ? `: ${reason}` : ""}. Số dư Ngân hàng giữ nguyên.`,
        route: "phieu-yeu-cau",
        refId: req.id,
        senderId: me.id,
        senderName: me.n,
        recipientIds: [Number(req.senderId)],
      });

      db.logAudit(me.n, "Từ chối phiếu yêu cầu", req.id, { status: "pending" }, {
        status: "rejected",
        reason,
      });

      await db.persist();
      closeModal();
      rerender();
      toast("Đã từ chối phiếu yêu cầu (số dư Ngân hàng giữ nguyên)", "ok");
    },

    rqcancel: async (el) => {
      const req = (db.data.reqSlips || []).find((r) => String(r.id) === String(el.dataset.id));
      if (!req || req.status !== "pending") return;
      req.status = "cancelled";
      req.decidedBy = state.user.n;
      req.decidedAt = Date.now();
      db.logAudit(state.user.n, "Hủy phiếu yêu cầu", req.id, { status: "pending" }, { status: "cancelled" });
      await db.persist();
      rerender();
      toast("Đã hủy phiếu yêu cầu", "ok");
    },
  });
}

export function handleRequestFieldChange(target, rerender) {
  if (target.dataset?.rqf) {
    state[target.dataset.rqf] = target.value;
    rerender();
    return true;
  }
  if (target.id === "rq_all_flag") {
    const checked = target.checked;
    document.querySelectorAll('input[name="rq_rec"]').forEach((cb) => {
      cb.checked = checked;
    });
    return true;
  }
  if (target.name === "rq_rec") {
    const allFlag = $("#rq_all_flag");
    if (allFlag && !target.checked) allFlag.checked = false;
    return true;
  }
  return false;
}
