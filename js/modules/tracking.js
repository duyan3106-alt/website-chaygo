import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fmtT, genId, copyText } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { pushNotification } from "../core/notifications.js";

const TRACK_STATUSES = [
  "Đang vận chuyển",
  "Đã đến kho TQ",
  "Đã cập nhật lên web ĐVVC",
  "Đang về VN",
  "Đã về kho VN",
  "Đã giao khách",
];

const MVD_KB_KEY = "cg_mvd_num_kb";
function isMvdNumericKb() {
  try {
    return localStorage.getItem(MVD_KB_KEY) === "1";
  } catch (_) {
    return false;
  }
}
function setMvdNumericKb(val) {
  try {
    localStorage.setItem(MVD_KB_KEY, val ? "1" : "0");
  } catch (_) {}
}

function getPlatformOptions(selected = "Pinduoduo") {
  const list = db.cfg.platforms || ["Pinduoduo", "Taobao", "1688", "Olive Young", "Khác"];
  const unique = list.includes(selected) ? list : [...list, selected];
  return unique
    .map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`)
    .join("");
}

function getStatusTone(st) {
  if (st === "Đã giao khách" || st === "Đã về kho VN") return "ok";
  if (st === "Đã đến kho TQ" || st === "Đã cập nhật lên web ĐVVC" || st === "Đang về VN") return "ac";
  return "act";
}

function openTrackingModal(id = "") {
  const list = db.data.trackNotes || [];
  const item = id ? list.find((x) => String(x.id) === String(id)) : null;

  openFormModal(
    item ? "Sửa ghi chú mã vận đơn" : "Thêm mã vận đơn mới",
    `<label class="fl">Mã vận đơn (MVĐ) *
      <div class="row" style="flex-wrap:nowrap;gap:6px">
        <input class="in" id="tk_code" inputmode="${isMvdNumericKb() ? "numeric" : "text"}" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" value="${esc(item?.code || "")}" placeholder="VD: YT8823456789">
        <button type="button" class="btn ${isMvdNumericKb() ? "pri" : ""}" style="height:40px;padding:0 10px;font-size:12px" data-act="tkkb" data-target="tk_code" title="Đổi bàn phím số / chữ">${isMvdNumericKb() ? "123" : "ABC"}</button>
      </div>
    </label>
    <label class="fl">Ứng với sản phẩm gì *
      <input class="in" id="tk_prod" value="${esc(item?.product || "")}" placeholder="VD: Áo khoác dạ đen size M (khách Lan Anh)">
    </label>
    <div class="row">
      <label class="fl" style="flex:1">Sàn mua hàng
        <select class="in" id="tk_plat">${getPlatformOptions(item?.platform || "Taobao")}</select>
      </label>
      <label class="fl" style="flex:1">Trạng thái
        <select class="in" id="tk_st">
          ${TRACK_STATUSES.map(
            (s) => `<option value="${esc(s)}" ${(item?.status || "Đang vận chuyển") === s ? "selected" : ""}>${esc(s)}</option>`
          ).join("")}
        </select>
      </label>
    </div>
    <div class="row">
      <label class="fl" style="flex:1">Hãng vận chuyển (tùy chọn)
        <input class="in" id="tk_car" value="${esc(item?.carrier || "")}" placeholder="VD: ZTO, YTO, J&T...">
      </label>
      <label class="fl" style="flex:1">Mã hóa đơn liên kết (tùy chọn)
        <input class="in" id="tk_inv" value="${esc(item?.invId || "")}" placeholder="VD: 261202-ABCD-001">
      </label>
    </div>
    <label class="fl">Ghi chú thêm
      <input class="in" id="tk_note" value="${esc(item?.note || "")}" placeholder="Ghi chú màu sắc, số lượng, khách đặt...">
    </label>`,
    "tksave",
    String(id || ""),
    item ? "Lưu thay đổi" : "Lưu mã vận đơn"
  );
}

export function renderTracking() {
  const q = (state.tkq || "").toLowerCase();
  const stFilter = state.tkst || "all";
  const platFilter = state.tkplat || "all";
  const platforms = db.cfg.platforms || ["Pinduoduo", "Taobao", "1688", "Olive Young", "Khác"];

  const all = db.data.trackNotes || [];
  const list = all.filter((x) => {
    if (stFilter !== "all" && x.status !== stFilter) return false;
    if (platFilter !== "all" && (x.platform || "Taobao") !== platFilter) return false;
    if (!q) return true;
    return `${x.code} ${x.product} ${x.platform || ""} ${x.carrier || ""} ${x.invId || ""} ${x.note || ""}`
      .toLowerCase()
      .includes(q);
  });

  const inTransit = all.filter((x) => ["Đang vận chuyển", "Đã đến kho TQ", "Đã cập nhật lên web ĐVVC", "Đang về VN"].includes(x.status)).length;
  const arrived = all.filter((x) => x.status === "Đã về kho VN").length;

  return (
    pageHead(
      PAGES["van-don"],
      `<div class="row">
        <div class="row" style="flex-wrap:nowrap;gap:6px;flex:1;min-width:220px;max-width:420px">
          <label class="srch" style="flex:1">${ic("search")}<input id="tkq" inputmode="${isMvdNumericKb() ? "numeric" : "text"}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" value="${esc(
        state.tkq || ""
      )}" placeholder="Tìm MVĐ, sản phẩm, sàn, ghi chú..." aria-label="Tìm mã vận đơn"></label>
          <button type="button" class="btn ${isMvdNumericKb() ? "pri" : ""}" style="height:38px;padding:0 10px;font-size:12px" data-act="tkkb" data-target="tkq" title="Khóa bàn phím số 123 hoặc chữ ABC">${isMvdNumericKb() ? "123" : "ABC"}</button>
        </div>
        <select class="in" style="width:auto;height:38px" data-tkf="tkst" aria-label="Lọc trạng thái">
          <option value="all" ${stFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
          ${TRACK_STATUSES.map(
            (s) => `<option value="${esc(s)}" ${stFilter === s ? "selected" : ""}>${esc(s)}</option>`
          ).join("")}
        </select>
        <select class="in" style="width:auto;height:38px" data-tkf="tkplat" aria-label="Lọc theo sàn">
          <option value="all" ${platFilter === "all" ? "selected" : ""}>Tất cả sàn</option>
          ${platforms
            .map((p) => `<option value="${esc(p)}" ${platFilter === p ? "selected" : ""}>${esc(p)}</option>`)
            .join("")}
        </select>
        <button class="btn pri" data-act="tknew">${ic("plus")}Thêm MVĐ</button>
      </div>`
    ) +
    `<div class="pn" style="margin-bottom:16px">
      <h3>Ghi chú nhanh MVĐ → Sản phẩm</h3>
      <div class="row" style="margin-top:8px">
        <div class="row" style="flex:1;min-width:190px;flex-wrap:nowrap;gap:6px">
          <input class="in" id="tk_q_code" inputmode="${isMvdNumericKb() ? "numeric" : "text"}" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" placeholder="Nhập mã vận đơn (MVĐ)...">
          <button type="button" class="btn ${isMvdNumericKb() ? "pri" : ""}" style="height:40px;padding:0 10px;font-size:12px" data-act="tkkb" data-target="tk_q_code" title="Khóa bàn phím số 123 hoặc chữ ABC">${isMvdNumericKb() ? "123" : "ABC"}</button>
        </div>
        <input class="in" id="tk_q_prod" style="flex:2;min-width:220px" placeholder="Ứng với sản phẩm gì? (VD: Áo khoác dạ đen M - khách Lan Anh)">
        <select class="in" id="tk_q_plat" style="width:auto;min-width:120px">${getPlatformOptions("Taobao")}</select>
        <button class="btn pri" data-act="tkquick">+ Lưu nhanh</button>
      </div>
      <div class="mu" style="font-size:12px;margin-top:6px">
        Tổng: <b>${all.length}</b> mã vận đơn · Đang về: <b>${inTransit}</b> · Đã về kho VN: <b>${arrived}</b>
        · ${
          db.isSupabase
            ? `<span style="color:var(--ok);font-weight:600">Đồng bộ chung 3 Admin (Supabase)</span>`
            : `<span>Lưu cục bộ trên trình duyệt này</span>`
        }
      </div>
    </div>` +
    (list.length
      ? `<div class="pn tw">
          <table>
            <thead>
              <tr>
                <th>Mã vận đơn (MVĐ)</th>
                <th>Sản phẩm tương ứng</th>
                <th>Sàn</th>
                <th>Trạng thái</th>
                <th>Ghi chú / Đơn</th>
                <th>Cập nhật</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map(
                  (x) => `<tr>
                    <td>
                      <div class="row" style="flex-wrap:nowrap;gap:6px">
                        <b class="num">${esc(x.code)}</b>
                        <button class="btn gh" style="height:26px;padding:0 6px" data-act="tkcopy" data-id="${esc(
                          x.id
                        )}" title="Sao chép MVĐ & sản phẩm">${ic("copy")}</button>
                      </div>
                      ${x.carrier ? `<div class="mu" style="font-size:11px">${esc(x.carrier)}</div>` : ""}
                    </td>
                    <td style="white-space:normal;min-width:200px"><b>${esc(x.product)}</b></td>
                    <td><span class="chip">${esc(x.platform || "Taobao")}</span></td>
                    <td>
                      <select class="in" style="width:auto;height:32px;padding:0 8px" data-tkrowst="${esc(x.id)}">
                        ${TRACK_STATUSES.map(
                          (s) => `<option value="${esc(s)}" ${x.status === s ? "selected" : ""}>${esc(s)}</option>`
                        ).join("")}
                      </select>
                    </td>
                    <td class="mu" style="white-space:normal;min-width:140px">
                      ${
                        x.invId
                          ? `<button class="btn gh" style="height:24px;padding:0 4px;font-size:12px" data-act="vi2" data-c="${esc(
                              x.invId
                            )}">${esc(x.invId)}</button>`
                          : ""
                      }
                      ${x.note ? `<div>${esc(x.note)}</div>` : !x.invId ? "—" : ""}
                    </td>
                    <td class="mu">${fmtT(x.upd || x.at || Date.now()).slice(0, 10)}${x.by ? `<br><span style="font-size:11px">${esc(x.by)}</span>` : ""}</td>
                    <td>
                      <button class="btn gh" data-act="tkedit" data-id="${esc(x.id)}">Sửa</button>
                      <button class="btn gh" style="color:var(--dg)" data-act="tkdel" data-id="${esc(x.id)}">Xóa</button>
                    </td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>`
      : `<div class="pn empty-state">Chưa có mã vận đơn nào. Nhập nhanh ở khung phía trên để note MVĐ ứng với sản phẩm gì.</div>`)
  );
}

export function registerTrackingActions(register, rerender) {
  register({
    tkkb: (el) => {
      const nextNum = !isMvdNumericKb();
      setMvdNumericKb(nextNum);
      const mode = nextNum ? "numeric" : "text";
      ["tk_q_code", "tk_code", "tkq"].forEach((id) => {
        const inp = $(`#${id}`);
        if (inp) inp.setAttribute("inputmode", mode);
      });
      document.querySelectorAll('[data-act="tkkb"]').forEach((btn) => {
        btn.textContent = nextNum ? "123" : "ABC";
        btn.classList.toggle("pri", nextNum);
      });
      const targetId = el.dataset.target;
      const targetInp = targetId ? $(`#${targetId}`) : null;
      if (targetInp) {
        targetInp.blur();
        setTimeout(() => targetInp.focus(), 30);
      }
      toast(nextNum ? "Đã khóa bàn phím Số (123) cho ô MVĐ" : "Đã chuyển về bàn phím Chữ & Số (ABC)", "ok");
    },
    tknew: () => openTrackingModal(),
    tkedit: (el) => openTrackingModal(el.dataset.id),

    tkquick: async () => {
      const code = ($("#tk_q_code")?.value || "").trim();
      const product = ($("#tk_q_prod")?.value || "").trim();
      const platform = $("#tk_q_plat")?.value || "Taobao";

      if (!code) return toast("Nhập mã vận đơn trước khi lưu.", "dg");
      if (!product) return toast("Nhập tên sản phẩm tương ứng với mã vận đơn.", "dg");

      db.data.trackNotes = db.data.trackNotes || [];
      const dup = db.data.trackNotes.find((x) => x.code.toLowerCase() === code.toLowerCase());
      if (dup) {
        return toast(`Mã vận đơn ${code} đã tồn tại (ứng với: ${dup.product}).`, "dg");
      }

      const now = Date.now();
      db.data.trackNotes.unshift({
        id: genId("TN"),
        code,
        product,
        platform,
        carrier: "",
        invId: "",
        status: "Đang vận chuyển",
        note: "",
        at: now,
        upd: now,
        by: state.user?.n || "Admin",
      });
      db.logAudit(state.user?.n, "Thêm ghi chú mã vận đơn", code, null, { product, platform });
      await db.persist();
      rerender();
      toast(`Đã lưu MVĐ ${code}`, "ok");
    },

    tksave: async (el) => {
      const id = el.dataset.k;
      const code = ($("#tk_code")?.value || "").trim();
      const product = ($("#tk_prod")?.value || "").trim();
      const platform = $("#tk_plat")?.value || "Taobao";
      const status = $("#tk_st")?.value || "Đang vận chuyển";
      const carrier = ($("#tk_car")?.value || "").trim();
      const invId = ($("#tk_inv")?.value || "").trim();
      const note = ($("#tk_note")?.value || "").trim();

      if (!code) return setFormError("Vui lòng nhập mã vận đơn.");
      if (!product) return setFormError("Vui lòng nhập sản phẩm tương ứng.");

      db.data.trackNotes = db.data.trackNotes || [];
      const dup = db.data.trackNotes.find(
        (x) => x.code.toLowerCase() === code.toLowerCase() && String(x.id) !== String(id)
      );
      if (dup) return setFormError(`Mã vận đơn ${code} đã tồn tại trong danh sách.`);

      const now = Date.now();
      if (id) {
        const item = db.data.trackNotes.find((x) => String(x.id) === String(id));
        if (!item) return;
        const prev = { code: item.code, product: item.product, status: item.status };
        Object.assign(item, { code, product, platform, status, carrier, invId, note, upd: now });
        if (prev.status !== status) {
          pushNotification(db.data, {
            type: "tracking_status",
            title: `Cập nhật vận đơn · ${code}`,
            body: `${state.user?.n || "Admin"} cập nhật ${invId ? `Đơn ${invId}: ` : ""}${code} (${product}) → ${status}`,
            route: "van-don",
            refId: item.id,
            senderId: state.user?.id,
            senderName: state.user?.n || "Admin",
            recipientIds: db.users.map((u) => Number(u.id)),
          });
        }
        db.logAudit(state.user?.n, "Sửa ghi chú mã vận đơn", code, prev, { product, status });
      } else {
        db.data.trackNotes.unshift({
          id: genId("TN"),
          code,
          product,
          platform,
          status,
          carrier,
          invId,
          note,
          at: now,
          upd: now,
          by: state.user?.n || "Admin",
        });
        db.logAudit(state.user?.n, "Thêm ghi chú mã vận đơn", code, null, { product, platform });
      }

      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu mã vận đơn", "ok");
    },

    tkdel: async (el) => {
      const id = el.dataset.id;
      db.data.trackNotes = db.data.trackNotes || [];
      const item = db.data.trackNotes.find((x) => String(x.id) === String(id));
      if (!item) return;
      db.data.trackNotes = db.data.trackNotes.filter((x) => String(x.id) !== String(id));
      db.logAudit(state.user?.n, "Xóa ghi chú mã vận đơn", item.code, { product: item.product }, null);
      await db.persist();
      rerender();
      toast(`Đã xóa MVĐ ${item.code}`, "ok");
    },

    tkcopy: async (el) => {
      const item = (db.data.trackNotes || []).find((x) => String(x.id) === String(el.dataset.id));
      if (!item) return;
      const text = `MVĐ: ${item.code} — SP: ${item.product}${item.note ? ` (${item.note})` : ""}`;
      try {
        await copyText(text);
        toast("Đã sao chép MVĐ & sản phẩm", "ok");
      } catch (_) {
        toast("Không sao chép được.", "dg");
      }
    },
  });
}

export async function handleTrackingFieldChange(target, rerender) {
  if (target.dataset.tkf) {
    state[target.dataset.tkf] = target.value;
    rerender();
    return true;
  }
  if (target.dataset.tkrowst) {
    const id = target.dataset.tkrowst;
    const item = (db.data.trackNotes || []).find((x) => String(x.id) === String(id));
    if (!item) return true;
    const prev = item.status;
    item.status = target.value;
    item.upd = Date.now();
    if (prev !== item.status) {
      pushNotification(db.data, {
        type: "tracking_status",
        title: `Cập nhật vận đơn · ${item.code}`,
        body: `${state.user?.n || "Admin"} cập nhật ${item.invId ? `Đơn ${item.invId}: ` : ""}${item.code} (${item.product}) → ${item.status}`,
        route: "van-don",
        refId: item.id,
        senderId: state.user?.id,
        senderName: state.user?.n || "Admin",
        recipientIds: db.users.map((u) => Number(u.id)),
      });
    }
    db.logAudit(state.user?.n, "Đổi trạng thái MVĐ", item.code, { status: prev }, { status: item.status });
    await db.persist();
    rerender();
    toast(`MVĐ ${item.code}: ${item.status}`, "ok");
    return true;
  }
  return false;
}
