import { INITIAL_ORDER_STATUS, ORDER_STATUSES, PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, todayISO, genId } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import {
  calcInvoiceSummary,
  getInvoiceStatus,
  getOrderStatusTone,
} from "../core/calculations.js";
import { syncInvoiceInventory } from "../core/inventory.js";
import { pushNotification } from "../core/notifications.js";
import { openOfficialFinalBillModal } from "./invoices.js";

const TRACK_STATUSES = [
  "Đang vận chuyển",
  "Đã đến kho TQ",
  "Đã cập nhật lên web ĐVVC",
  "Đang về VN",
  "Đã về kho VN",
  "Đã giao khách",
];

function getPlatformOptions(selected = "Pinduoduo") {
  const list = db.cfg.platforms || ["Pinduoduo", "Taobao", "1688", "Olive Young", "Khác"];
  const unique = list.includes(selected) ? list : [...list, selected];
  return unique
    .map((p) => `<option value="${esc(p)}" ${p === selected ? "selected" : ""}>${esc(p)}</option>`)
    .join("");
}

function getPlatformValue(selectId, customInputId) {
  const sel = $(`#${selectId}`)?.value || "Pinduoduo";
  const custom = $(`#${customInputId}`)?.value.trim() || "";
  return sel === "Khác" && custom ? custom : sel;
}

async function setOrderStatus(v, nextStatus, note = "") {
  const prev = v.ord;
  if (nextStatus === "Khách hủy") v.prevOrd = prev;
  if (nextStatus === "Khách đã nhận hàng") v.recvAt = Date.now();
  v.ord = nextStatus;
  v.log = v.log || [];
  v.log.push({
    at: Date.now(),
    by: state.user.n,
    t: `Trạng thái: ${prev} → ${nextStatus}${note ? ` (${note})` : ""}`,
  });
  pushNotification(db.data, {
    type: "order_status",
    title: `Cập nhật đơn ${v.id}`,
    body: `${state.user.n} cập nhật Đơn ${v.id} (${v.cust?.n || "Khách lẻ"}): ${nextStatus}${note ? ` (${note})` : ""}`,
    route: "don-hang",
    refId: v.id,
    senderId: state.user.id,
    senderName: state.user.n,
    recipientIds: db.users.map((u) => Number(u.id)),
  });
  db.logAudit(state.user.n, "Đổi trạng thái đơn", v.id, { ord: prev }, { ord: nextStatus, note });
  await db.persist();
  toast(`Đơn chuyển sang: ${nextStatus}`, "ok");
}

function renderOrderList() {
  const q = (state.oq || "").toLowerCase();
  const stFilter = state.ost || "all";
  const platFilter = state.oplat || "all";

  const list = (db.data.inv || []).filter((v) => {
    if (v.st === "draft") return false;
    if (stFilter !== "all" && v.ord !== stFilter) return false;
    if (platFilter !== "all") {
      const hasPlat = (v.tb || []).some(
        (t) =>
          (t.platform || "Taobao") === platFilter ||
          (t.tracks || []).some((k) => (k.platform || t.platform || "Taobao") === platFilter)
      );
      if (!hasPlat) return false;
    }
    if (!q) return true;
    const blob = [
      v.id,
      v.cust?.n,
      (v.items || []).map((i) => i.n).join(" "),
      (v.tb || [])
        .map(
          (t) =>
            `${t.platform || ""} ${t.no} ${t.seller || ""} ${(t.tracks || [])
              .map((k) => `${k.no} ${k.platform || ""} ${k.car || ""}`)
              .join(" ")}`
        )
        .join(" "),
    ]
      .join(" ")
      .toLowerCase();
    return blob.includes(q);
  });

  const platforms = db.cfg.platforms || ["Pinduoduo", "Taobao", "1688", "Olive Young", "Khác"];

  return (
    pageHead(
      PAGES["don-hang"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="oq" value="${esc(
        state.oq || ""
      )}" placeholder="Mã, khách, sàn, mã đơn, vận đơn" aria-label="Tìm đơn hàng"></label>
        <select class="in" style="width:auto;height:38px" data-ordf="ost" aria-label="Lọc trạng thái đơn">
          <option value="all" ${stFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
          <option value="${INITIAL_ORDER_STATUS}" ${stFilter === INITIAL_ORDER_STATUS ? "selected" : ""}>${INITIAL_ORDER_STATUS}</option>
          ${ORDER_STATUSES.map(
            (s) => `<option value="${esc(s)}" ${stFilter === s ? "selected" : ""}>${esc(s)}</option>`
          ).join("")}
        </select>
        <select class="in" style="width:auto;height:38px" data-ordf="oplat" aria-label="Lọc theo sàn">
          <option value="all" ${platFilter === "all" ? "selected" : ""}>Tất cả sàn</option>
          ${platforms
            .map((p) => `<option value="${esc(p)}" ${platFilter === p ? "selected" : ""}>${esc(p)}</option>`)
            .join("")}
        </select>
      </div>`
    ) +
    (list.length
      ? `<div class="pn tw">
          <table>
            <thead>
              <tr>
                <th>Mã đơn</th>
                <th>Khách</th>
                <th>Sản phẩm</th>
                <th>Sàn</th>
                <th class="r">Đơn mua</th>
                <th class="r">Vận đơn</th>
                <th>Trạng thái đơn</th>
                <th>Thanh toán</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((v) => {
                  const tb = v.tb || [];
                  const trackCount = tb.reduce((s, t) => s + (t.tracks || []).length, 0);
                  const plats = [...new Set(tb.map((t) => t.platform || "Taobao"))];
                  const curIdx = ORDER_STATUSES.indexOf(v.ord);
                  const nextStatus = curIdx < 6 ? ORDER_STATUSES[curIdx + 1] : null;
                  const [sl, sc] = getInvoiceStatus(v);

                  return `<tr>
                    <td><button class="btn gh" style="height:28px;padding:0 6px;font-weight:600" data-act="od" data-c="${esc(
                      v.id
                    )}">${esc(v.id)}</button></td>
                    <td>${esc(v.cust?.n || "Khách lẻ")}</td>
                    <td class="mu">${esc(
                      (v.items || [])
                        .map((i) => `${i.q}× ${i.n}`)
                        .join(", ")
                        .slice(0, 36)
                    )}</td>
                    <td>${
                      plats.length
                        ? plats.map((pl) => `<span class="chip">${esc(pl)}</span>`).join(" ")
                        : `<span class="mu">—</span>`
                    }</td>
                    <td class="r num">${tb.length}</td>
                    <td class="r num">${trackCount}</td>
                    <td><span class="chip ${getOrderStatusTone(v.ord)}">${esc(v.ord)}</span></td>
                    <td><span class="chip ${sc}">${esc(sl)}</span></td>
                    <td>
                      ${
                        nextStatus
                          ? `<button class="btn" style="height:30px" data-act="os" data-c="${esc(v.id)}" data-s="${
                              curIdx + 1
                            }">→ ${esc(nextStatus)}</button>`
                          : ""
                      }
                      ${
                        v.ord === "Khách hủy" || sl === "Đã hoàn tiền"
                          ? `<button class="btn gh" style="height:30px;color:var(--dg)" data-act="delinv" data-c="${esc(
                              v.id
                            )}">Xóa hóa đơn</button>`
                          : ""
                      }
                    </td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>`
      : `<div class="pn empty-state">Chưa có đơn hàng phù hợp. Đơn được tạo khi bạn lưu hóa đơn ở trang Bán hàng.</div>`)
  );
}

function renderOrderDetail(v) {
  const c = calcInvoiceSummary(v);
  const [sl, sc] = getInvoiceStatus(v);
  const tab = state.ot || "tq";
  const tb = v.tb || [];
  const cancelled = v.ord === "Khách hủy";
  const buyTotal = tb.reduce((s, x) => s + (Number(x.amt) || 0), 0);
  const allTracks = tb.flatMap((x, i) =>
    (x.tracks || []).map((k, j) => ({
      ...k,
      orderNo: x.no,
      platform: k.platform || x.platform || "Taobao",
      i,
      j,
    }))
  );

  const tabs = [
    ["tq", "Tổng quan"],
    ["tb", `Đơn mua (${tb.length})`],
    ["vd", `Vận đơn (${allTracks.length})`],
    ["ls", "Lịch sử"],
    ["tc", "Tài chính"],
  ];

  let body = "";
  if (tab === "tq") {
    body = `<h3>Khách hàng</h3>
      <div><b>${esc(v.cust?.n || "Khách lẻ")}</b></div>
      <div class="mu">${esc(v.cust?.p || "Không có SĐT")} · ${esc(v.cust?.a || "Không có địa chỉ")}</div>
      <h3 style="margin-top:12px">Sản phẩm</h3>
      ${(v.items || [])
        .map((i) => `<div class="t"><span style="flex:1">${esc(i.n)}</span><span class="num">${i.q} × ${fm(i.p)}</span></div>`)
        .join("")}
      <h3 style="margin-top:12px">Thanh toán</h3>
      <div class="t"><span class="chip ${sc}">${esc(sl)}</span><span class="num">Còn lại ${fm(c.out)}</span></div>
      <div class="row" style="margin-top:10px">
        <button class="btn" data-act="vi2" data-c="${esc(v.id)}">Xem / Sửa hóa đơn</button>
      </div>`;
  } else if (tab === "tb") {
    body =
      `<button class="btn pri" data-act="tbn" data-c="${esc(v.id)}">${ic("plus")}Thêm đơn mua hàng</button>` +
      (tb.length
        ? tb
            .map(
              (x, i) => `<div class="pn" style="margin-top:12px">
                <div class="row" style="justify-content:space-between">
                  <div class="row">
                    <span class="chip ac">${esc(x.platform || "Taobao")}</span>
                    <b>${esc(x.no)}</b>
                  </div>
                  <span class="num"><b>${fm(x.amt)} VND</b></span>
                </div>
                <div class="mu" style="margin-top:4px">${esc(x.seller)} · mua ${esc(x.date || "—")}${
                x.note ? ` · ${esc(x.note)}` : ""
              }</div>
                ${
                  (x.tracks || []).length
                    ? x.tracks
                        .map(
                          (k) => `<div class="t">
                            <span class="chip">${esc(k.platform || x.platform || "Taobao")}</span>
                            <span style="flex:1">${esc(k.no)}${
                            k.car ? ` <span class="mu">(${esc(k.car)})</span>` : ""
                          }</span>
                            <span class="chip ${
                              k.st === "Đã về kho VN" || k.st === "Đã giao khách" ? "ok" : "act"
                            }">${esc(k.st)}</span>
                          </div>`
                        )
                        .join("")
                    : `<p class="mu" style="margin-top:6px">Chưa có mã vận đơn.</p>`
                }
                <button class="btn" style="margin-top:8px;height:34px" data-act="trn" data-c="${esc(
                  v.id
                )}" data-i="${i}">+ Thêm mã vận đơn</button>
              </div>`
            )
            .join("")
        : `<p class="mu" style="margin-top:12px">Chưa có đơn mua hàng. Một hóa đơn có thể gắn nhiều đơn từ Pinduoduo, Taobao, 1688, Olive Young... và nhiều mã vận đơn.</p>`);
  } else if (tab === "vd") {
    const arrivedCount = allTracks.filter((k) => k.st === "Đã về kho VN" || k.st === "Đã giao khách").length;
    body =
      `<div class="row" style="justify-content:space-between;margin-bottom:10px">
        <p class="mu">${arrivedCount}/${allTracks.length} vận đơn đã về kho VN / giao khách.</p>
        <button class="btn pri" style="height:34px" data-act="trn-direct" data-c="${esc(v.id)}">${ic(
        "plus"
      )}Thêm mã vận đơn</button>
      </div>` +
      (allTracks.length
        ? `<div class="tw">
            <table>
              <thead>
                <tr><th>Mã vận đơn</th><th>Sàn</th><th>Đơn mua</th><th>Hãng VC</th><th>Trạng thái</th><th>Cập nhật</th><th></th></tr>
              </thead>
              <tbody>
                ${allTracks
                  .map(
                    (k) => `<tr>
                      <td><b>${esc(k.no)}</b></td>
                      <td><span class="chip">${esc(k.platform)}</span></td>
                      <td>${esc(k.orderNo)}</td>
                      <td>${esc(k.car || "—")}</td>
                      <td>
                        <select class="in" style="width:auto;height:30px;padding:0 8px" data-trst="${esc(
                          `${v.id}|${k.i}|${k.j}`
                        )}">
                          ${TRACK_STATUSES.map(
                            (st) => `<option value="${esc(st)}" ${k.st === st ? "selected" : ""}>${esc(st)}</option>`
                          ).join("")}
                        </select>
                      </td>
                      <td class="mu">${esc(k.recv || "—")}</td>
                      <td>${
                        k.st === "Đã về kho VN" || k.st === "Đã giao khách"
                          ? ""
                          : `<button class="btn" style="height:30px" data-act="tarr" data-c="${esc(v.id)}" data-i="${
                              k.i
                            }" data-j="${k.j}">Đã về kho VN</button>`
                      }</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        : `<p class="mu">Chưa có mã vận đơn nào.</p>`);
  } else if (tab === "ls") {
    body = (v.log || [])
      .slice()
      .reverse()
      .map((l) => `<div class="t"><span class="mu">${fmtT(l.at)}</span><span>${esc(l.by)}: ${esc(l.t)}</span></div>`)
      .join("");
  } else {
    body = `<div class="sm">
      <div><span class="mu">Doanh thu hóa đơn</span><span class="num">${fm(c.total)}</span></div>
      <div><span class="mu">Đã thu (đã xác nhận)</span><span class="num">${fm(c.paid)}</span></div>
      <div><span class="mu">Chi phí mua hàng (các sàn)</span><span class="num">${fm(buyTotal)}</span></div>
      <div><span class="mu">Chi phí nội bộ khác</span><span class="num">${fm(c.cost)}</span></div>
      <div><b>${v.ord === "Khách đã nhận hàng" ? "Lợi nhuận thực tế" : "Lợi nhuận ước tính"}</b><b class="num" style="color:var(--ok)">${fm(
        c.total - c.ref - buyTotal - c.cost
      )}</b></div>
    </div>
    <p class="mu" style="font-size:12px;margin-top:8px">Lợi nhuận chỉ được ghi nhận chính thức khi đơn chuyển sang "Khách đã nhận hàng". Tiền cọc không phải lợi nhuận.</p>`;
  }

  const isArrivedOrReady = ["Về kho VN", "Ở nhà Su", "Đã lên đơn", "Đã gửi ĐVVC", "Khách đã nhận hàng"].includes(v.ord);
  const billBtnHTML =
    c.paid > 0 || isArrivedOrReady
      ? `<button class="btn ${c.out > 0 ? "pri" : ""}" data-act="send-official-bill" data-c="${esc(
          v.id
        )}">${c.out > 0 ? `Gửi bill chính thức (còn ${fm(c.out)})` : "Xem bill chính thức"}</button>`
      : "";

  const canDelOrder = cancelled || sl === "Đã hoàn tiền";
  const delBtnHTML = canDelOrder
    ? `<button class="btn dg" data-act="delinv" data-c="${esc(v.id)}">Xóa hóa đơn</button>`
    : "";

  return (
    pageHead(
      { t: `Đơn ${v.id}`, d: `${v.cust?.n || "Khách lẻ"} · Tổng ${fm(c.total)} · Đã cọc ${fm(c.paid)} · Còn lại ${fm(c.out)}` },
      `<div class="row">${delBtnHTML}${billBtnHTML}<button class="btn" data-act="od" data-c="">← Danh sách</button></div>`
    ) +
    `<div class="pn" style="margin-bottom:16px">
      <h3>Trạng thái đơn hàng</h3>
      <div class="row" style="margin-top:8px">
        ${ORDER_STATUSES.map(
          (s, idx) =>
            `<button class="btn ${v.ord === s ? "pri" : ""}" style="height:34px" data-act="os" data-c="${esc(
              v.id
            )}" data-s="${idx}" ${cancelled ? "disabled" : ""}>${esc(s)}</button>`
        ).join("")}
      </div>
      ${
        cancelled
          ? `<p class="err" style="margin-top:8px">Đã hủy: ${esc(v.cancel || "")}. Đã thu ${fm(
              c.paid
            )}: hãy kiểm tra và ghi nhận hoàn tiền riêng nếu cần. <button class="btn" style="height:32px;margin-left:8px" data-act="reopen" data-c="${esc(
              v.id
            )}">Mở lại đơn</button></p>`
          : ""
      }
    </div>
    <div class="pn">
      <div class="tabs">
        ${tabs
          .map(
            ([id, label]) =>
              `<button class="tb2" data-act="otab" data-t="${id}" ${
                tab === id ? 'aria-current="true"' : ""
              }>${esc(label)}</button>`
          )
          .join("")}
      </div>
      ${body}
    </div>`
  );
}

export function renderOrders() {
  if (state.od) {
    const v = db.findInvoice(state.od);
    if (v && v.st !== "draft") return renderOrderDetail(v);
    state.od = null;
  }
  return renderOrderList();
}

export function registerOrderActions(register, rerender) {
  register({
    od: (el) => {
      state.od = el.dataset.c || null;
      state.ot = "tq";
      if (location.hash === "#don-hang") rerender();
      else location.hash = "don-hang";
    },

    "send-official-bill": (el) => openOfficialFinalBillModal(el.dataset.c),

    otab: (el) => {
      state.ot = el.dataset.t;
      rerender();
    },

    os: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const idx = Number(el.dataset.s);
      const next = ORDER_STATUSES[idx];
      const curIdx = ORDER_STATUSES.indexOf(v.ord);
      if (next === v.ord) return;

      if (next === "Khách hủy") {
        return openFormModal(
          `Hủy đơn ${v.id}`,
          `<p class="mu">Hóa đơn và lịch sử thanh toán được giữ nguyên. Đã thu ${fm(
            calcInvoiceSummary(v).paid
          )} VND: hệ thống không tự hoàn tiền, bạn cần ghi nhận hoàn tiền riêng nếu cần.</p>
          <label class="fl">Lý do hủy (bắt buộc)<input class="in" id="v1"></label>`,
          "cancel2",
          v.id,
          "Xác nhận hủy đơn"
        );
      }

      if (idx > curIdx + 1) {
        return openModal(
          "Bỏ qua bước?",
          `<p class="mu">Đơn đang ở "${esc(v.ord)}". Chuyển thẳng tới "${esc(next)}" sẽ bỏ qua ${
            idx - curIdx - 1
          } bước.</p>
          <div class="row" style="justify-content:flex-end">
            <button class="btn" data-act="close">Quay lại</button>
            <button class="btn pri" data-act="os2" data-c="${esc(v.id)}" data-s="${idx}">Vẫn chuyển</button>
          </div>`
        );
      }

      await setOrderStatus(v, next);
      if (next === "Khách hủy") {
        const restored = syncInvoiceInventory(db.data, v, state.user.n, { reason: "Hoàn kho (hủy đơn)" });
        if (restored.length) await db.persist();
      }
      rerender();
      if (next === "Về kho VN" && calcInvoiceSummary(v).out > 0) {
        openOfficialFinalBillModal(v.id);
      }
    },

    os2: async (el) => {
      closeModal();
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      await setOrderStatus(v, ORDER_STATUSES[Number(el.dataset.s)]);
      rerender();
    },

    cancel2: async (el) => {
      const reason = $("#v1").value.trim();
      if (!reason) return setFormError("Cần nhập lý do hủy đơn.");
      const v = db.findInvoice(el.dataset.k);
      if (!v) return;
      v.cancel = reason;
      v.prevOrd = v.ord;
      v.ord = "Khách hủy";
      const restored = syncInvoiceInventory(db.data, v, state.user.n, {
        reason: "Hoàn kho (hủy đơn)",
      });
      v.log = v.log || [];
      v.log.push({
        at: Date.now(),
        by: state.user.n,
        t: `Trạng thái: ${v.prevOrd} → Khách hủy (${reason})${
          restored.length ? ` · đã hoàn kho ${restored.length} SP` : ""
        }`,
      });
      db.logAudit(state.user.n, "Hủy đơn hàng & hoàn kho", v.id, { ord: v.prevOrd }, {
        ord: "Khách hủy",
        reason,
        restored,
      });
      closeModal();
      await db.persist();
      rerender();
      toast(
        restored.length
          ? "Đã hủy đơn và tự động hoàn lại tồn kho đã trừ"
          : "Đã hủy đơn hàng",
        "ok"
      );
    },

    reopen: (el) =>
      openModal(
        "Mở lại đơn hàng?",
        `<p class="mu">Đơn quay về trạng thái trước khi hủy và được ghi vào lịch sử.</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Không</button>
          <button class="btn pri" data-act="reopen2" data-c="${esc(el.dataset.c)}">Mở lại</button>
        </div>`
      ),

    reopen2: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      closeModal();
      const prev = v.prevOrd || INITIAL_ORDER_STATUS;
      v.cancel = "";
      v.ord = prev;
      const deducted = syncInvoiceInventory(db.data, v, state.user.n, {
        reason: "Xuất bán (mở lại đơn)",
      });
      v.log.push({
        at: Date.now(),
        by: state.user.n,
        t: `Mở lại đơn, về trạng thái: ${prev}${deducted.length ? ` · cập nhật lại tồn kho` : ""}`,
      });
      db.logAudit(state.user.n, "Mở lại đơn đã hủy", v.id, { ord: "Khách hủy" }, { ord: prev, deducted });
      await db.persist();
      rerender();
      toast("Đã mở lại đơn hàng và cập nhật tồn kho", "ok");
    },

    tbn: (el) =>
      openFormModal(
        "Thêm đơn mua hàng",
        `<div class="row">
          <label class="fl" style="flex:1">Sàn mua hàng
            <select class="in" id="v_plat">${getPlatformOptions("Pinduoduo")}</select>
          </label>
          <label class="fl" style="flex:1">Tên sàn khác (nếu chọn Khác)
            <input class="in" id="v_plat_c" placeholder="Ví dụ: Tmall, Mercari...">
          </label>
        </div>
        <div class="row">
          <label class="fl" style="flex:1">Số đơn hàng trên sàn *<input class="in" id="v1"></label>
          <label class="fl" style="flex:1">Shop / Người bán *<input class="in" id="v2"></label>
        </div>
        <div class="row">
          <label class="fl" style="flex:1">Ngày mua<input class="in" id="v3" type="date" value="${todayISO()}"></label>
          <label class="fl" style="flex:1">Chi phí mua (VND) *<input class="in num" id="v4" inputmode="numeric"></label>
        </div>
        <label class="fl">Chi từ quỹ
          <select class="in" id="v_acct">
            ${(db.data.acc || []).map((a) => `<option value="${esc(a.id)}">${esc(a.n)}</option>`).join("")}
          </select>
        </label>
        <div class="row">
          <label class="fl" style="flex:1">Mã vận đơn (nếu đã có)<input class="in" id="v5" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"></label>
          <label class="fl" style="flex:1">Hãng vận chuyển<input class="in" id="v6" placeholder="Ví dụ: ZTO, YTO, SF..."></label>
        </div>
        <label class="fl">Ghi chú<input class="in" id="v7"></label>`,
        "tbn2",
        el.dataset.c,
        "Lưu đơn mua hàng"
      ),

    tbn2: async (el) => {
      const v = db.findInvoice(el.dataset.k);
      if (!v) return;
      const platform = getPlatformValue("v_plat", "v_plat_c");
      const no = $("#v1").value.trim();
      const seller = $("#v2").value.trim();
      const date = $("#v3").value || todayISO();
      const amt = num($("#v4").value);
      const acct = $("#v_acct")?.value || "bank";
      const tk = $("#v5").value.trim();
      const car = $("#v6").value.trim();
      const note = $("#v7").value.trim();

      if (!no || !seller) return setFormError("Nhập số đơn hàng trên sàn và tên shop.");
      if (amt <= 0) return setFormError("Chi phí mua hàng phải lớn hơn 0.");
      if (db.data.inv.some((i) => (i.tb || []).some((t) => t.no === no))) {
        return setFormError("Số đơn hàng này đã tồn tại trên hệ thống.");
      }
      if (tk && db.data.inv.some((i) => (i.tb || []).some((t) => (t.tracks || []).some((k) => k.no === tk)))) {
        return setFormError("Mã vận đơn này đã tồn tại trên hệ thống.");
      }

      v.tb = v.tb || [];
      v.tb.push({
        id: genId("TB"),
        platform,
        no,
        seller,
        date,
        amt,
        acct,
        note,
        tracks: tk ? [{ no: tk, platform, car, st: "Đang vận chuyển" }] : [],
      });
      v.log.push({
        at: Date.now(),
        by: state.user.n,
        t: `Thêm đơn [${platform}] ${no} (${fm(amt)} VND)${tk ? ` · MVĐ ${tk}` : ""}`,
      });
      db.logAudit(state.user.n, "Thêm đơn mua hàng", v.id, null, { platform, no, amt, tk });

      closeModal();
      if (v.ord === INITIAL_ORDER_STATUS) {
        await setOrderStatus(v, "Đã order");
      } else {
        await db.persist();
        toast("Đã thêm đơn mua hàng", "ok");
      }
      rerender();
    },

    trn: (el) => {
      const v = db.findInvoice(el.dataset.c);
      const orderObj = v?.tb?.[Number(el.dataset.i)];
      const defaultPlat = orderObj?.platform || "Pinduoduo";
      openFormModal(
        "Thêm mã vận đơn",
        `<div class="row">
          <label class="fl" style="flex:1">Từ sàn nào *
            <select class="in" id="t_plat">${getPlatformOptions(defaultPlat)}</select>
          </label>
          <label class="fl" style="flex:1">Tên sàn khác (nếu chọn Khác)
            <input class="in" id="t_plat_c" placeholder="Nhập tên sàn...">
          </label>
        </div>
        <label class="fl">Mã vận đơn *<input class="in" id="v1" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"></label>
        <label class="fl">Hãng vận chuyển (nếu biết)<input class="in" id="v2" placeholder="Ví dụ: ZTO, J&T, YTO..."></label>`,
        "trn2",
        `${el.dataset.c}|${el.dataset.i}`,
        "Lưu mã vận đơn"
      );
    },

    "trn-direct": (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const tb = v.tb || [];
      openFormModal(
        `Thêm mã vận đơn · ${v.id}`,
        `<div class="row">
          <label class="fl" style="flex:1">Từ sàn nào *
            <select class="in" id="t_plat">${getPlatformOptions("Pinduoduo")}</select>
          </label>
          <label class="fl" style="flex:1">Tên sàn khác (nếu chọn Khác)
            <input class="in" id="t_plat_c" placeholder="Nhập tên sàn...">
          </label>
        </div>
        ${
          tb.length
            ? `<label class="fl">Gắn vào đơn mua hàng
                <select class="in" id="t_oidx">
                  ${tb
                    .map((t, idx) => `<option value="${idx}">[${esc(t.platform || "Taobao")}] ${esc(t.no)} · ${esc(t.seller)}</option>`)
                    .join("")}
                  <option value="__new__">+ Tạo nhóm vận đơn riêng (chưa nhập tiền mua)</option>
                </select>
              </label>`
            : `<p class="mu" style="font-size:12px">Hóa đơn chưa có đơn mua hàng: hệ thống sẽ tạo một nhóm vận đơn tự động (0đ chi phí, cập nhật chi phí mua sau).</p>`
        }
        <label class="fl">Mã vận đơn *<input class="in" id="v1" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"></label>
        <label class="fl">Hãng vận chuyển<input class="in" id="v2" placeholder="Ví dụ: ZTO, J&T, YTO..."></label>`,
        "trn-direct2",
        v.id,
        "Lưu mã vận đơn"
      );
    },

    "trn-direct2": async (el) => {
      const v = db.findInvoice(el.dataset.k);
      if (!v) return;
      const no = $("#v1").value.trim();
      const car = $("#v2").value.trim();
      const platform = getPlatformValue("t_plat", "t_plat_c");
      if (!no) return setFormError("Nhập mã vận đơn.");
      if (db.data.inv.some((x) => (x.tb || []).some((t) => (t.tracks || []).some((k) => k.no === no)))) {
        return setFormError("Mã vận đơn này đã tồn tại trên hệ thống.");
      }

      v.tb = v.tb || [];
      const oidxVal = $("#t_oidx")?.value;
      if (oidxVal != null && oidxVal !== "__new__" && v.tb[Number(oidxVal)]) {
        v.tb[Number(oidxVal)].tracks.push({ no, platform, car, st: "Đang vận chuyển" });
      } else {
        v.tb.push({
          id: genId("TB"),
          platform,
          no: `${platform.slice(0, 3).toUpperCase()}-${no.slice(-6)}`,
          seller: `Đơn ${platform}`,
          date: todayISO(),
          amt: 0,
          acct: "bank",
          note: "Tạo nhanh khi nhập vận đơn",
          tracks: [{ no, platform, car, st: "Đang vận chuyển" }],
        });
      }

      v.log.push({ at: Date.now(), by: state.user.n, t: `Thêm vận đơn [${platform}] ${no}` });
      db.logAudit(state.user.n, "Thêm mã vận đơn", v.id, null, { platform, no, car });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã thêm mã vận đơn", "ok");
    },

    trn2: async (el) => {
      const [code, idxStr] = el.dataset.k.split("|");
      const v = db.findInvoice(code);
      if (!v) return;
      const no = $("#v1").value.trim();
      const car = $("#v2").value.trim();
      const platform = getPlatformValue("t_plat", "t_plat_c");

      if (!no) return setFormError("Nhập mã vận đơn.");
      if (db.data.inv.some((x) => (x.tb || []).some((t) => (t.tracks || []).some((k) => k.no === no)))) {
        return setFormError("Mã vận đơn này đã tồn tại trên hệ thống.");
      }

      v.tb[Number(idxStr)].tracks.push({ no, platform, car, st: "Đang vận chuyển" });
      v.log.push({ at: Date.now(), by: state.user.n, t: `Thêm vận đơn [${platform}] ${no}` });
      db.logAudit(state.user.n, "Thêm mã vận đơn", v.id, null, { platform, no, car });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã thêm mã vận đơn", "ok");
    },

    tarr: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const k = v.tb[Number(el.dataset.i)].tracks[Number(el.dataset.j)];
      k.st = "Đã về kho VN";
      k.recv = todayISO();
      v.log.push({ at: Date.now(), by: state.user.n, t: `Vận đơn [${k.platform || "Taobao"}] ${k.no} đã về kho VN` });
      pushNotification(db.data, {
        type: "tracking_status",
        title: `Hàng đã về kho VN · ${v.id}`,
        body: `${state.user.n} cập nhật Đơn ${v.id}: vận đơn ${k.no} đã về kho VN`,
        route: "don-hang",
        refId: v.id,
        senderId: state.user.id,
        senderName: state.user.n,
        recipientIds: db.users.map((u) => Number(u.id)),
      });
      db.logAudit(state.user.n, "Cập nhật vận đơn về kho VN", v.id, null, { no: k.no, recv: k.recv });
      await db.persist();
      rerender();
      toast("Đã xác nhận vận đơn về kho VN. Nhập kho thủ công ở trang Sản phẩm nếu cần.", "ok");
    },
  });
}

export async function handleOrderFieldChange(target, rerender) {
  if (target.dataset.ordf) {
    state[target.dataset.ordf] = target.value;
    rerender();
    return true;
  }
  if (target.dataset.trst) {
    const [code, iStr, jStr] = target.dataset.trst.split("|");
    const v = db.findInvoice(code);
    if (!v) return true;
    const k = v.tb?.[Number(iStr)]?.tracks?.[Number(jStr)];
    if (!k) return true;
    const prev = k.st;
    k.st = target.value;
    if (k.st === "Đã về kho VN" || k.st === "Đã giao khách") {
      k.recv = todayISO();
    }
    v.log.push({ at: Date.now(), by: state.user.n, t: `Vận đơn ${k.no}: ${prev} → ${k.st}` });
    pushNotification(db.data, {
      type: "tracking_status",
      title: `Cập nhật vận đơn · ${v.id}`,
      body: `${state.user.n} cập nhật Đơn ${v.id}: ${k.no} → ${k.st}`,
      route: "don-hang",
      refId: v.id,
      senderId: state.user.id,
      senderName: state.user.n,
      recipientIds: db.users.map((u) => Number(u.id)),
    });
    await db.persist();
    rerender();
    toast(`Đã cập nhật trạng thái vận đơn ${k.no}`, "ok");
    return true;
  }
  return false;
}
