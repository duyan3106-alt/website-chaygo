import { PAGES, PAYMENT_METHODS } from "../config.js";
import { db } from "../db/database.js";
import { state, saveCartDraftTemp } from "../state.js";
import { $, esc, fm, fmtT, num, dec, genId, deepClone, dateKeyVN } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import {
  calcInvoiceSummary,
  getInvoiceStatus,
  canDeleteInvoice,
} from "../core/calculations.js";
import { accountOfMethod, calcAccountBalance, runIntegrityChecks } from "../core/ledger.js";
import { syncInvoiceInventory } from "../core/inventory.js";
import { isBankConfigured, buildVietQRPayload, renderQRSvg } from "../core/vietqr.js";
import {
  buildReceiptModel,
  renderReceiptHTML,
  downloadReceiptPNG,
  copyReceiptPNG,
} from "../core/receipt.js";
import { openCustomerPickerModal } from "./pos.js";


export function openOfficialFinalBillModal(code) {
  const v = db.findInvoice(code);
  if (!v) return;
  const c = calcInvoiceSummary(v);
  const cu = v.cust || { n: "Khách lẻ", p: "", a: "" };
  const bankReady = isBankConfigured(db.bank);

  const itemsHTML = (v.items || [])
    .map(
      (it) =>
        `<div class="t"><span>${it.q}× <b>${esc(it.n)}</b></span><span class="num">${fm(
          it.q * it.p
        )}</span></div>`
    )
    .join("");

  const qrHTML =
    c.out > 0
      ? bankReady
        ? renderQRSvg(buildVietQRPayload(db.bank, c.out)) +
          `<div class="qr-meta">Quét mã QR thanh toán phần còn lại <strong>${fm(
            c.out
          )} VND</strong><br><strong>${esc(db.bank.bank)}</strong> · STK <strong>${esc(
            db.bank.acc
          )}</strong> · ${esc(db.bank.holder)}</div>`
        : `<div class="notice-box">Chưa cấu hình STK ngân hàng. <button class="btn pri" style="height:32px;margin-top:6px" data-act="bank">Nhập STK ngân hàng</button></div>`
      : "";

  openModal(
    `Bill chính thức · ${v.id}`,
    `<div class="bill-banner official">
      <div class="row" style="justify-content:space-between">
        <b>BILL CHÍNH THỨC (THANH TOÁN PHẦN CÒN LẠI)</b>
        <span class="chip ok">${esc(v.ord)}</span>
      </div>
      <div class="mu" style="font-size:12px">Khách: <b>${esc(cu.n)}</b>${
        cu.p ? ` · ${esc(cu.p)}` : ""
      }${cu.a ? `<br>Địa chỉ: ${esc(cu.a)}` : ""}</div>
    </div>
    <div>
      <h3>Sản phẩm</h3>
      ${itemsHTML}
    </div>
    <div class="sm">
      <div><span class="mu">Tổng đơn</span><b class="num">${fm(c.total)}</b></div>
      <div><span class="mu">Đã cọc</span><span class="num" style="color:var(--ok)">${fm(
        c.paid
      )}</span></div>
      <div><span class="mu">Còn lại</span><b class="num" style="color:var(--dg)">${fm(
        c.out
      )}</b></div>
    </div>
    ${qrHTML}
    <div class="row" style="justify-content:space-between;margin-top:4px">
      <button class="btn" data-act="rc" data-c="${esc(v.id)}">Xem / Tải biên lai PNG</button>
      ${
        c.out > 0
          ? `<button class="btn pri" data-act="paynow" data-c="${esc(v.id)}">Thu ${fm(
              c.out
            )} còn lại</button>`
          : `<button class="btn pri" data-act="close">Đóng</button>`
      }
    </div>`
  );
}

export function openReceiptModal(code) {
  const v = db.findInvoice(code);
  if (!v) return;
  const rows = buildReceiptModel(v, db.cfg, db.bank);
  openModal(
    `Biên lai · ${v.id}`,
    `<div style="overflow:auto">${renderReceiptHTML(rows)}</div>
    <div class="row">
      <button class="btn pri" data-act="rcdl" data-c="${esc(code)}">Tải PNG</button>
      <button class="btn" data-act="rccp" data-c="${esc(code)}">Sao chép ảnh</button>
      <button class="btn gh" data-act="bank">Cấu hình STK</button>
    </div>
    <p class="mu" style="font-size:12px">Mã QR chuẩn VietQR lấy STK từ Cài đặt và số tiền còn lại của hóa đơn. Nội dung chuyển khoản giữ mặc định của ngân hàng.</p>`
  );
}


export function openCodInfoModal(code) {
  const v = db.findInvoice(code);
  if (!v) return;
  const c = calcInvoiceSummary(v);
  const cu = v.cust || { n: "Khách lẻ", p: "", a: "" };
  const codAmount = c.cod > 0 ? c.cod : c.out;

  openModal(
    `COD – Thông tin giao hàng · ${v.id}`,
    `<div class="sm">
      <div><span class="mu">Người nhận</span><b>${esc(cu.n)}</b></div>
      <div><span class="mu">Số điện thoại</span><span class="num">${esc(cu.p || "Chưa có SĐT")}</span></div>
      <div><span class="mu">Địa chỉ giao hàng</span><span style="text-align:right;max-width:65%">${esc(
        cu.a || "Chưa nhập địa chỉ"
      )}</span></div>
      <div style="border-top:1px dotted var(--bd);margin-top:6px;padding-top:6px"><span class="mu">Tổng hóa đơn</span><span class="num">${fm(
        c.total
      )} VNĐ</span></div>
      <div><span class="mu">Đã thu (đã xác nhận)</span><span class="num">${fm(c.paid)} VNĐ</span></div>
      <div><span class="mu">Tiền thu hộ COD</span><b class="num" style="color:var(--act)">${fm(
        codAmount
      )} VNĐ</b></div>
      <div><span class="mu">Trạng thái đơn hàng</span><span class="chip">${esc(v.ord)}</span></div>
    </div>
    <div class="notice-box">
      <b>Hướng dẫn giao hàng COD:</b>
      <ul style="margin:6px 0 0 18px;display:grid;gap:4px">
        <li>Kiểm tra đúng SĐT, địa chỉ và đúng số tiền thu hộ <b>${fm(codAmount)} VNĐ</b> khi tạo vận đơn ĐVVC.</li>
        <li>Khoản COD chờ thu <b>chưa được tính vào tiền thực thu / số dư quỹ</b>.</li>
        <li>Khi tiền COD đã về tài khoản, bấm nút <b>Đối soát COD</b> ở mục Thanh toán của hóa đơn này.</li>
      </ul>
    </div>
    <div class="row" style="justify-content:flex-end">
      ${
        cu.a
          ? `<button class="btn" data-act="copy-addr" data-t="${esc(
              `${cu.n}
${cu.p || ""}
${cu.a}`
            )}">Sao chép địa chỉ</button>`
          : ""
      }
      <button class="btn pri" data-act="close">Đóng</button>
    </div>`
  );
}

export function openPaymentModal(code) {
  const v = db.findInvoice(code);
  if (!v) return;
  const c = calcInvoiceSummary(v);
  const p = state.pay || { code, m: "bank", amt: c.out, note: "" };
  state.pay = p;

  const bankReady = isBankConfigured(db.bank);
  const willOverpay = p.m !== "cod" && p.amt > c.out;
  const extraAmt = Math.max(0, p.amt - c.out);

  const qrBlock =
    p.m === "bank" && p.amt > 0
      ? bankReady
        ? renderQRSvg(buildVietQRPayload(db.bank, p.amt)) +
          `<div class="qr-meta"><strong>${esc(db.bank.bank)}</strong> · STK <strong>${esc(
            db.bank.acc
          )}</strong> · ${esc(db.bank.holder)}<br>Số tiền: <strong>${fm(
            p.amt
          )} VND</strong>. Nội dung chuyển khoản theo mặc định của ngân hàng.</div>`
        : `<div class="notice-box">Chưa cấu hình tài khoản ngân hàng nên chưa thể tạo mã VietQR. <button class="btn pri" style="height:32px;margin-top:6px" data-act="bank">Nhập STK ngân hàng</button></div>`
      : "";

  openModal(
    `Thu tiền · ${v.id}`,
    `<div class="sm">
      <div><span class="mu">Tổng hóa đơn</span><b class="num">${fm(c.total)}</b></div>
      <div><span class="mu">Đã thu (đã xác nhận)</span><span class="num">${fm(c.paid)}</span></div>
      <div><span class="mu">Còn lại</span><b class="num" style="color:var(--dg)">${fm(c.out)}</b></div>
      ${
        c.overpaid > 0
          ? `<div><span class="mu">Đang thanh toán dư</span><b class="num" style="color:var(--ac)">${fm(
              c.overpaid
            )}</b></div>`
          : ""
      }
    </div>
    <div class="row">
      ${Object.keys(PAYMENT_METHODS)
        .map(
          (m) =>
            `<button class="btn ${p.m === m ? "pri" : ""}" data-act="pm" data-m="${m}">${PAYMENT_METHODS[m]}</button>`
        )
        .join("")}
    </div>
    <div class="row">
      ${[30, 50, 100]
        .map(
          (pct) =>
            `<button class="btn" style="height:34px" data-act="pa" data-a="${Math.round(
              (c.total * pct) / 100
            )}">${pct}%</button>`
        )
        .join("")}
      <button class="btn" style="height:34px" data-act="pa" data-a="${c.out}">Còn lại (${fm(c.out)})</button>
    </div>
    <label class="fl">Số tiền (VND)
      <input class="in num" id="pamt" inputmode="numeric" value="${p.amt}">
    </label>
    ${
      p.m === "cod"
        ? `<div class="row">
            <button class="btn" style="width:100%" data-act="cod-info" data-c="${esc(v.id)}">COD – Xem thông tin giao hàng</button>
          </div>`
        : `<label class="fl">Ghi chú thanh toán (không bắt buộc)
            <input class="in" id="pnote" placeholder="Ví dụ: Khách chuyển khoản đợt 2" value="${esc(p.note || "")}">
          </label>`
    }
    ${
      willOverpay
        ? `<div class="notice-box" style="border-color:var(--ac)">Số tiền vượt quá phần còn lại <b>${fm(
            extraAmt
          )} VND</b>. Hệ thống sẽ ghi nhận <b>thanh toán dư</b> để hoàn hoặc cấn trừ cho khách.</div>`
        : ""
    }
    ${qrBlock}
    <div class="err" id="fe" role="alert"></div>
    <button class="btn pri" data-act="pconf">${
      p.m === "cod" ? `Ghi nhận COD chờ thu (${fm(p.amt)})` : `Xác nhận đã nhận ${fm(p.amt)}`
    }</button>
    <div class="row">
      <button class="btn gh" data-act="close">Lưu, thu sau</button>
      <button class="btn gh" data-act="bank">Sửa STK ngân hàng</button>
    </div>`
  );
}

function openEditInvoiceModal(code) {
  const v = db.findInvoice(code);
  if (!v) return;
  state.editInvCode = code;

  const itemsRows = (v.items || [])
    .map(
      (item, idx) => `<div class="row" style="flex-wrap:nowrap;border-bottom:1px dotted var(--bd);padding-bottom:6px">
        <input class="in" style="flex:2;height:34px" data-ei-name="${idx}" value="${esc(item.n)}" aria-label="Tên SP">
        <input class="in num" style="width:60px;height:34px" inputmode="numeric" data-ei-qty="${idx}" value="${item.q}" aria-label="SL">
        <input class="in num" style="width:104px;height:34px" inputmode="numeric" data-ei-price="${idx}" value="${item.p}" aria-label="Đơn giá">
        <button class="btn gh" style="height:34px" data-act="eirm" data-c="${esc(code)}" data-i="${idx}" aria-label="Xóa dòng">${ic(
        "x"
      )}</button>
      </div>`
    )
    .join("");

  openModal(
    `Sửa hóa đơn · ${v.id}`,
    `<p class="mu" style="font-size:12px">Cho phép chỉnh sửa trong mọi trường hợp. Mọi thay đổi đều được ghi vào nhật ký hóa đơn và nhật ký hoạt động.</p>
    <h3>Thông tin khách trên hóa đơn</h3>
    <div class="row">
      <input class="in" id="ec_n" style="flex:1" placeholder="Tên khách" value="${esc(v.cust?.n || "")}">
      <input class="in" id="ec_p" style="flex:1" placeholder="SĐT" value="${esc(v.cust?.p || "")}">
    </div>
    <input class="in" id="ec_a" placeholder="Địa chỉ giao hàng" value="${esc(v.cust?.a || "")}">
    <div class="row">
      <button class="btn gh" style="height:32px;font-size:12px" data-act="edit-inv-cust" data-c="${esc(
        code
      )}">Chọn khách khác từ danh bạ</button>
    </div>

    <h3>Danh sách sản phẩm</h3>
    <div style="display:grid;gap:6px">${itemsRows || `<p class="mu">Chưa có sản phẩm.</p>`}</div>
    <div class="row">
      <select class="in" id="ei_add_prod" style="flex:1;height:36px">
        <option value="">-- Chọn SP từ danh mục để thêm --</option>
        ${(db.data.prod || [])
          .filter((p) => !p.deleted && !p.arch)
          .map((p) => `<option value="${p.id}">${esc(p.n)} (${fm(p.p)})</option>`)
          .join("")}
      </select>
      <button class="btn" style="height:36px" data-act="eiadd" data-c="${esc(code)}">+ Thêm</button>
    </div>

    <h3>Phí, giảm giá & ghi chú</h3>
    <div class="row">
      <label class="fl" style="flex:1">Phí ship (VND)<input class="in num" id="ei_ship" inputmode="numeric" value="${
        v.ship || 0
      }"></label>
      <label class="fl" style="flex:1">Giảm giá (%)<input class="in num" id="ei_pct" inputmode="decimal" value="${
        v.pct || 0
      }"></label>
      <label class="fl" style="flex:1">Giảm giá (VND)<input class="in num" id="ei_disc" inputmode="numeric" value="${
        fm(v.disc || 0)
      }"></label>
    </div>
    <label class="fl">Ghi chú hóa đơn<input class="in" id="ei_note" value="${esc(v.note || "")}"></label>
    <label class="fl">Lý do chỉnh sửa (không bắt buộc)<input class="in" id="ei_reason" placeholder="Ví dụ: Cập nhật địa chỉ / thêm sản phẩm / đổi phí ship"></label>
    <div class="err" id="fe" role="alert"></div>
    <button class="btn pri" data-act="eisave" data-c="${esc(code)}">Lưu thay đổi</button>`
  );
}

export function renderInvoices() {
  if (state.vi) {
    const found = db.findInvoice(state.vi);
    if (found) return renderInvoiceDetail(found);
    state.vi = null;
  }

  const q = (state.iq || "").toLowerCase();
  const stFilter = state.ist || "all";
  const fromDate = state.ifrom || "";
  const toDate = state.ito || "";

  const list = (db.data.inv || []).filter((v) => {
    const searchBlob = [
      v.id,
      v.cust?.n,
      v.cust?.p,
      v.cust?.a,
      (v.items || []).map((i) => i.n).join(" "),
      (v.tb || [])
        .map((t) => `${t.platform || ""} ${t.no} ${(t.tracks || []).map((k) => `${k.no} ${k.platform || ""}`).join(" ")}`)
        .join(" "),
    ]
      .join(" ")
      .toLowerCase();

    if (q && !searchBlob.includes(q)) return false;
    if (stFilter !== "all" && getInvoiceStatus(v)[0] !== stFilter) return false;
    const dKey = dateKeyVN(v.at);
    if (fromDate && dKey < fromDate) return false;
    if (toDate && dKey > toDate) return false;
    return true;
  });

  const statusOpts = [
    "all",
    "Chờ thanh toán",
    "Thanh toán một phần",
    "Đã thanh toán đủ",
    "Thanh toán dư",
    "COD chờ thu",
    "Hoàn tiền một phần",
    "Đã hoàn tiền",
    "Nháp",
  ];

  return (
    pageHead(
      PAGES["hoa-don"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="iq" value="${esc(
        state.iq || ""
      )}" placeholder="Mã, khách, SĐT, SP, vận đơn" aria-label="Tìm hóa đơn"></label>
        <select class="in" style="width:auto;height:38px" data-invf="ist" aria-label="Lọc trạng thái">
          ${statusOpts
            .map(
              (o) =>
                `<option value="${esc(o)}" ${stFilter === o ? "selected" : ""}>${
                  o === "all" ? "Tất cả trạng thái" : o
                }</option>`
            )
            .join("")}
        </select>
        <input class="in" style="width:auto;height:38px" type="date" data-invf="ifrom" value="${esc(
          fromDate
        )}" aria-label="Từ ngày">
        <input class="in" style="width:auto;height:38px" type="date" data-invf="ito" value="${esc(
          toDate
        )}" aria-label="Đến ngày">
      </div>`
    ) +
    (list.length
      ? `<div class="pn tw">
          <table>
            <thead>
              <tr>
                <th>Mã</th>
                <th>Ngày</th>
                <th>Khách</th>
                <th class="r">Tổng</th>
                <th class="r">Đã thu</th>
                <th class="r">Còn lại</th>
                <th>Thanh toán</th>
                <th>Đơn hàng</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${list
                .map((v) => {
                  const c = calcInvoiceSummary(v);
                  const [sl, sc] = getInvoiceStatus(v);
                  const delReason = canDeleteInvoice(v, db.data.ft);
                  return `<tr>
                    <td><button class="btn gh" style="height:28px;padding:0 6px;font-weight:600" data-act="${
                      v.st === "draft" ? "resume" : "vi"
                    }" data-c="${esc(v.id)}">${esc(v.id)}</button></td>
                    <td>${fmtT(v.at)}</td>
                    <td>${esc(v.cust?.n || "Khách lẻ")}</td>
                    <td class="r num">${fm(c.total)}</td>
                    <td class="r num">${fm(c.paid)}</td>
                    <td class="r num" ${c.out ? `style="color:var(--dg)"` : c.overpaid ? `style="color:var(--ac)"` : ""}>${
                    c.overpaid > 0 ? `Dư ${fm(c.overpaid)}` : fm(c.out)
                  }</td>
                    <td><span class="chip ${sc}">${esc(sl)}</span></td>
                    <td class="mu">${v.st === "draft" ? "—" : esc(v.ord)}</td>
                    <td>
                      ${
                        v.st === "draft"
                          ? `<button class="btn gh" data-act="deld" data-c="${esc(v.id)}">Xóa nháp</button>`
                          : `<button class="btn gh" data-act="rc" data-c="${esc(v.id)}">Biên lai</button>${
                              delReason
                                ? ""
                                : `<button class="btn gh" style="color:var(--dg)" data-act="delinv" data-c="${esc(
                                    v.id
                                  )}">Xóa</button>`
                            }`
                      }
                    </td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table>
        </div>`
      : `<div class="pn empty-state">Không có hóa đơn phù hợp. Tạo hóa đơn ở trang Bán hàng.</div>`)
  );
}

function renderInvoiceDetail(v) {
  const c = calcInvoiceSummary(v);
  const [sl, sc] = getInvoiceStatus(v);
  const cu = v.cust || { n: "Khách lẻ", p: "", a: "" };
  const delReason = canDeleteInvoice(v, db.data.ft);
  const tb = v.tb || [];
  const trackCount = tb.reduce((s, t) => s + (t.tracks || []).length, 0);
  const usesCod = c.cod > 0 || (v.pays || []).some((p) => p.m === "cod") || v.depMode === "cod";

  return (
    pageHead({ t: `Hóa đơn ${v.id}`, d: `${fmtT(v.at)} · tạo bởi ${v.by}` }, `<span class="chip ${sc}">${esc(sl)}</span>`) +
    `<div class="row" style="margin-bottom:16px">
      <button class="btn" data-act="vi" data-c="">← Danh sách</button>
      <button class="btn ${c.out > 0 ? "pri" : ""}" data-act="paynow" data-c="${esc(v.id)}">${
      c.out > 0 ? "Thu tiền" : "Thu thêm (dư)"
    }</button>
      <button class="btn" data-act="editinv" data-c="${esc(v.id)}">${ic("edit")}Sửa hóa đơn</button>
      <button class="btn" data-act="tbn" data-c="${esc(v.id)}">+ Đơn mua / MVĐ</button>
      ${
        c.paid > 0
          ? `<button class="btn" data-act="rfd" data-c="${esc(v.id)}">${
              c.overpaid > 0 ? `Hoàn tiền dư (${fm(c.overpaid)})` : "Hoàn tiền"
            }</button>`
          : ""
      }
      ${
        c.paid > 0 && c.out > 0
          ? `<button class="btn pri" data-act="official-bill" data-c="${esc(
              v.id
            )}">Bill chính thức (còn ${fm(c.out)})</button>`
          : ""
      }
      <button class="btn" data-act="rc" data-c="${esc(v.id)}">Biên lai</button>
      ${usesCod ? `<button class="btn" data-act="cod-info" data-c="${esc(v.id)}">COD – Xem thông tin giao hàng</button>` : ""}
      ${
        delReason
          ? `<span class="mu" style="font-size:12px;flex-basis:100%">Không thể xóa: ${esc(delReason)}</span>`
          : `<button class="btn dg" data-act="delinv" data-c="${esc(v.id)}">Xóa hóa đơn</button>`
      }
    </div>

    <div class="g g2">
      <div class="pn tw">
        <h3>Sản phẩm</h3>
        <table>
          <tbody>
            ${(v.items || [])
              .map(
                (i) =>
                  `<tr><td>${esc(i.n)}</td><td class="r num">${i.q} × ${fm(i.p)}</td><td class="r num">${fm(
                    i.q * i.p
                  )}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
        <div class="sm" style="margin-top:8px">
          <div><span class="mu">Tạm tính</span><span class="num">${fm(c.sub)}</span></div>
          <div><span class="mu">Phí ship</span><span class="num">+${fm(v.ship)}</span></div>
          ${c.d ? `<div><span class="mu">Giảm giá</span><span class="num">−${fm(c.d)}</span></div>` : ""}
          ${(v.chg || [])
            .map((x) => `<div><span class="mu">${esc(x.n)}</span><span class="num">+${fm(x.a)}</span></div>`)
            .join("")}
          <div><b>Tổng cộng</b><b class="num">${fm(c.total)}</b></div>
          <div><span class="mu">Đã thu ròng</span><span class="num" style="color:var(--ok)">${fm(c.paid)}</span></div>
          <div><span class="mu">Còn lại</span><b class="num" style="color:var(--dg)">${fm(c.out)}</b></div>
          ${
            c.overpaid > 0
              ? `<div><span class="mu">Thanh toán dư (cần hoàn / cấn trừ)</span><b class="num" style="color:var(--ac)">${fm(
                  c.overpaid
                )}</b></div>`
              : ""
          }
        </div>
      </div>

      <div class="pn">
        <h3>Thanh toán & Hoàn tiền</h3>
        ${
          (v.pays || []).length
            ? v.pays
                .map(
                  (p, i) => `<div class="t">
                    <span style="flex:1">${PAYMENT_METHODS[p.m] || p.m}${
                    p.note ? ` · ${esc(p.note)}` : ""
                  }<br><span class="mu" style="font-size:12px">${fmtT(p.at)} · ${esc(p.by)}</span></span>
                    <span class="num">${fm(p.a)}</span>
                    ${
                      p.st === "ok"
                        ? `<span class="chip ok">Đã xác nhận</span>`
                        : `<button class="btn" style="height:30px" data-act="codok" data-c="${esc(
                            v.id
                          )}" data-i="${i}">Đối soát COD</button>`
                    }
                  </div>`
                )
                .join("")
            : `<p class="mu">Chưa có khoản thu nào.</p>`
        }
        ${(v.refunds || [])
          .map(
            (r) => `<div class="t">
              <span style="flex:1">Hoàn tiền (${PAYMENT_METHODS[r.m] || r.m})<br><span class="mu" style="font-size:12px">${fmtT(
              r.at
            )} · ${esc(r.reason)}</span></span>
              <span class="num" style="color:var(--dg)">−${fm(r.a)}</span>
            </div>`
          )
          .join("")}
        ${
          c.cod > 0
            ? `<p class="mu" style="font-size:12px;margin-top:6px">COD chờ thu ${fm(
                c.cod
              )}: chưa tính vào tiền đã thu cho đến khi đối soát.</p>`
            : ""
        }
      </div>
    </div>

    <div class="g g2">
      <div class="pn">
        <h3>Khách hàng & Đơn mua hàng</h3>
        <div><b>${esc(cu.n)}</b></div>
        <div class="mu">${esc(cu.p || "Không có SĐT")} · ${esc(cu.a || "Không có địa chỉ")}</div>
        ${
          cu.a
            ? `<button class="btn gh" style="height:30px;margin-top:4px;padding-left:0" data-act="copy-addr" data-t="${esc(
                `${cu.n}
${cu.p || ""}
${cu.a}`
              )}">${ic("copy")}Sao chép địa chỉ</button>`
            : ""
        }
        <div style="margin-top:10px">
          Trạng thái đơn: <span class="chip">${esc(v.ord)}</span>
          <span class="mu" style="font-size:12px;margin-left:6px">${tb.length} đơn mua · ${trackCount} vận đơn</span>
        </div>
        <div class="row" style="margin-top:8px">
          <button class="btn" style="height:34px" data-act="od" data-c="${esc(v.id)}">Mở quản lý đơn hàng</button>
          <button class="btn gh" style="height:34px" data-act="trn-direct" data-c="${esc(v.id)}">+ Nhập mã vận đơn</button>
        </div>
        ${v.note ? `<div class="mu" style="margin-top:8px">Ghi chú: ${esc(v.note)}</div>` : ""}
      </div>

      <div class="pn">
        <h3>Chi phí nội bộ (admin)</h3>
        ${
          (v.costs || []).length
            ? v.costs
                .map((x) => `<div class="t"><span style="flex:1">${esc(x.n)}</span><span class="num">${fm(x.a)}</span></div>`)
                .join("")
            : `<p class="mu">Chưa có.</p>`
        }
        <h3 style="margin-top:12px">Lịch sử thay đổi</h3>
        ${(v.log || [])
          .slice()
          .reverse()
          .map((l) => `<div class="t"><span class="mu">${fmtT(l.at)}</span><span>${esc(l.by)}: ${esc(l.t)}</span></div>`)
          .join("")}
      </div>
    </div>`
  );
}

export function registerInvoiceActions(register, rerender) {
  register({
    vi: (el) => {
      state.vi = el.dataset.c || null;
      rerender();
    },

    vi2: (el) => {
      state.vi = el.dataset.c;
      if (location.hash === "#hoa-don") rerender();
      else location.hash = "hoa-don";
    },

    resume: (el) => {
      const draft = db.findInvoice(el.dataset.c);
      if (!draft) return;
      state.cart = deepClone(draft);
      state.cart.depMode = state.cart.depMode || "pct";
      saveCartDraftTemp();
      location.hash = "ban-hang";
    },

    deld: (el) =>
      openModal(
        "Xóa hóa đơn nháp?",
        `<p class="mu">Nháp ${esc(el.dataset.c)} sẽ bị xóa vĩnh viễn.</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Giữ lại</button>
          <button class="btn dg" data-act="deld2" data-c="${esc(el.dataset.c)}">Xóa nháp</button>
        </div>`
      ),

    deld2: async (el) => {
      db.data.inv = db.data.inv.filter((i) => i.id !== el.dataset.c);
      closeModal();
      await db.persist();
      rerender();
      toast("Đã xóa hóa đơn nháp", "ok");
    },

    rc: (el) => openReceiptModal(el.dataset.c),
    "cod-info": (el) => openCodInfoModal(el.dataset.c),
    "official-bill": (el) => openOfficialFinalBillModal(el.dataset.c),

    rcdl: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      try {
        await downloadReceiptPNG(v, db.cfg, db.bank);
        toast("Đã tải ảnh biên lai PNG", "ok");
      } catch (err) {
        toast(err.message || "Không tải được ảnh biên lai", "dg");
      }
    },

    rccp: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      try {
        await copyReceiptPNG(v, db.cfg, db.bank);
        toast("Đã sao chép ảnh biên lai", "ok");
      } catch (err) {
        toast(err.message || "Trình duyệt không hỗ trợ sao chép ảnh", "dg");
      }
    },

    paynow: (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const c = calcInvoiceSummary(v);
      state.pay = { code: v.id, m: "bank", amt: c.out, note: "" };
      openPaymentModal(v.id);
    },

    pm: (el) => {
      state.pay.m = el.dataset.m;
      state.pay.note = $("#pnote")?.value || "";
      openPaymentModal(state.pay.code);
    },

    pa: (el) => {
      state.pay.amt = Number(el.dataset.a);
      state.pay.note = $("#pnote")?.value || "";
      openPaymentModal(state.pay.code);
    },

    pconf: async () => {
      const v = db.findInvoice(state.pay.code);
      if (!v) return;
      const c = calcInvoiceSummary(v);
      const m = state.pay.m;
      const amt = num($("#pamt")?.value ?? state.pay.amt);
      const note = ($("#pnote")?.value || "").trim();

      if (amt <= 0) return setFormError("Số tiền phải lớn hơn 0.");


      const isOver = m !== "cod" && amt > c.out;
      v.pays = v.pays || [];
      v.pays.push({
        id: genId("P"),
        at: Date.now(),
        a: amt,
        m,
        st: m === "cod" ? "pending" : "ok",
        by: state.user.n,
        note,
      });

      const logMsg =
        m === "cod"
          ? `Ghi nhận COD chờ thu ${fm(amt)}${note ? ` (${note})` : ""}`
          : `Xác nhận thu ${fm(amt)} (${PAYMENT_METHODS[m]})${isOver ? " [thanh toán dư]" : ""}${
              note ? ` · ${note}` : ""
            }`;
      v.log.push({ at: Date.now(), by: state.user.n, t: logMsg });
      db.logAudit(state.user.n, m === "cod" ? "Ghi nhận COD" : "Thu tiền hóa đơn", v.id, null, {
        a: amt,
        m,
        overpaid: isOver ? amt - c.out : 0,
      });

      await db.persist();
      closeModal();
      rerender();
      toast(
        m === "cod"
          ? "Đã ghi nhận COD chờ thu (chưa tính vào tiền thực thu)"
          : isOver
          ? `Đã ghi nhận thanh toán dư (+${fm(amt - c.out)} VND thừa)`
          : "Đã ghi nhận khoản thu",
        "ok"
      );
      openReceiptModal(v.id);
    },

    codok: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const pay = v.pays[Number(el.dataset.i)];
      if (!pay) return;
      pay.st = "ok";
      pay.okAt = Date.now();
      v.log.push({ at: Date.now(), by: state.user.n, t: `Đối soát COD ${fm(pay.a)}` });
      db.logAudit(state.user.n, "Đối soát COD", v.id, { st: "pending" }, { st: "ok", a: pay.a });
      await db.persist();
      rerender();
      toast("Đã đối soát COD vào tiền thực thu", "ok");
    },

    rfd: (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      const c = calcInvoiceSummary(v);
      const suggest = c.overpaid > 0 ? c.overpaid : c.paid;
      openFormModal(
        `Hoàn tiền · ${v.id}`,
        `<p class="mu">Đã thu ròng ${fm(c.paid)} VND${
          c.overpaid > 0 ? ` (trong đó tiền thừa ${fm(c.overpaid)} VND)` : ""
        }. Khoản thu gốc được giữ nguyên.</p>
        <label class="fl">Số tiền hoàn (VND)<input class="in num" id="v1" inputmode="numeric" value="${suggest}"></label>
        <label class="fl">Hình thức hoàn
          <select class="in" id="v2">
            <option value="bank">Chuyển khoản (Ngân hàng)</option>
            <option value="cash">Tiền mặt</option>
          </select>
        </label>
        <label class="fl">Lý do hoàn tiền (bắt buộc)<input class="in" id="v3" value="${
          c.overpaid > 0 ? "Hoàn tiền thanh toán dư" : ""
        }"></label>`,
        "rfd2",
        v.id,
        "Xác nhận hoàn tiền"
      );
    },

    rfd2: async (el) => {
      const v = db.findInvoice(el.dataset.k);
      if (!v) return;
      const c = calcInvoiceSummary(v);
      const a = num($("#v1").value);
      const m = $("#v2").value;
      const reason = $("#v3").value.trim();

      if (a <= 0 || a > c.paid) {
        return setFormError(`Số tiền hoàn phải từ 1 đến ${fm(c.paid)} VND.`);
      }
      if (!reason) return setFormError("Cần nhập lý do hoàn tiền.");
      const acctId = accountOfMethod(m);
      const acctBal = calcAccountBalance(db.data, db.getLedger(), acctId);
      if (acctBal < a) {
        return setFormError(`Quỹ không đủ tiền để hoàn (hiện còn ${fm(acctBal)} VND).`);
      }

      v.refunds = v.refunds || [];
      v.refunds.push({ id: genId("R"), at: Date.now(), a, m, reason, by: state.user.n });
      v.log.push({ at: Date.now(), by: state.user.n, t: `Hoàn tiền ${fm(a)}: ${reason}` });
      db.logAudit(state.user.n, "Hoàn tiền", v.id, null, { a, m, reason });

      await db.persist();
      closeModal();
      rerender();
      toast("Đã ghi nhận hoàn tiền", "ok");
    },

    editinv: (el) => openEditInvoiceModal(el.dataset.c),

    "edit-inv-cust": (el) => {
      state.editInvCode = el.dataset.c;
      openCustomerPickerModal("", "edit-inv-cust-pick");
    },

    "edit-inv-cust-pick": async (el) => {
      const inv = db.findInvoice(state.editInvCode);
      const cust = db.findCustomer(el.dataset.id);
      if (!inv || !cust) return;
      const prev = inv.cust?.n;
      inv.cust = deepClone(cust);
      inv.log.push({ at: Date.now(), by: state.user.n, t: `Đổi khách hàng: ${prev} → ${cust.n}` });
      db.logAudit(state.user.n, "Sửa khách trên hóa đơn", inv.id, { khach: prev }, { khach: cust.n });
      await db.persist();
      openEditInvoiceModal(inv.id);
      rerender();
    },

    eiadd: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      const pid = $("#ei_add_prod")?.value;
      if (!v || !pid) return;
      const prod = db.findProduct(pid);
      if (!prod) return;
      v.items.push({ pid: prod.id, n: prod.n, p: prod.p, q: 1, cost: prod.cost || 0 });
      v.log.push({ at: Date.now(), by: state.user.n, t: `Thêm sản phẩm khi sửa hóa đơn: ${prod.n}` });
      syncInvoiceInventory(db.data, v, state.user.n);
      await db.persist();
      openEditInvoiceModal(v.id);
    },

    eirm: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;
      if (v.items.length <= 1) return setFormError("Hóa đơn cần giữ ít nhất 1 sản phẩm.");
      const removed = v.items.splice(Number(el.dataset.i), 1)[0];
      v.log.push({ at: Date.now(), by: state.user.n, t: `Bỏ sản phẩm khi sửa hóa đơn: ${removed?.n}` });
      syncInvoiceInventory(db.data, v, state.user.n);
      await db.persist();
      openEditInvoiceModal(v.id);
    },

    eisave: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v) return;

      const prevSummary = {
        khach: v.cust?.n,
        sdt: v.cust?.p,
        dc: v.cust?.a,
        tong: calcInvoiceSummary(v).total,
        ship: v.ship,
        pct: v.pct,
      };

      const nextItems = [];
      for (let i = 0; i < v.items.length; i++) {
        const name = document.querySelector(`[data-ei-name="${i}"]`)?.value.trim() || "";
        const qty = Math.max(1, num(document.querySelector(`[data-ei-qty="${i}"]`)?.value));
        const price = num(document.querySelector(`[data-ei-price="${i}"]`)?.value);
        if (!name || price <= 0) {
          return setFormError("Tên sản phẩm không được trống và đơn giá phải lớn hơn 0.");
        }
        nextItems.push({ ...v.items[i], n: name, q: qty, p: price });
      }

      const pct = dec($("#ei_pct").value);
      const discAmt = num($("#ei_disc")?.value);
      if (pct < 0 || pct > 100) return setFormError("Giảm giá (%) phải nằm trong khoảng 0 đến 100%.");
      if (discAmt < 0) return setFormError("Giảm giá (VND) không được âm.");

      const custName = $("#ec_n").value.trim() || "Khách lẻ";
      const custPhone = $("#ec_p").value.replace(/[\s.]/g, "");
      const custAddr = $("#ec_a").value.trim();

      v.cust = { ...(v.cust || { id: 1 }), n: custName, p: custPhone, a: custAddr };
      v.items = nextItems;
      v.ship = num($("#ei_ship").value);
      v.pct = pct;
      v.disc = discAmt;
      v.note = $("#ei_note").value.trim();
      syncInvoiceInventory(db.data, v, state.user.n);

      const nextTotal = calcInvoiceSummary(v).total;
      const reason = $("#ei_reason").value.trim();
      v.log.push({
        at: Date.now(),
        by: state.user.n,
        t: `Sửa hóa đơn (tổng ${fm(prevSummary.tong)} → ${fm(nextTotal)})${reason ? `: ${reason}` : ""}`,
      });
      db.logAudit(state.user.n, "Sửa hóa đơn đã lưu", v.id, prevSummary, {
        khach: v.cust.n,
        sdt: v.cust.p,
        dc: v.cust.a,
        tong: nextTotal,
        ship: v.ship,
        pct: v.pct,
        reason,
      });

      await db.persist();
      closeModal();
      rerender();
      toast("Đã cập nhật hóa đơn và ghi nhật ký", "ok");
    },

    delinv: (el) => {
      const v = db.findInvoice(el.dataset.c);
      const why = canDeleteInvoice(v, db.data.ft);
      if (why) return toast(why, "dg");
      const c = calcInvoiceSummary(v);
      const dp = Math.round((c.total * (Number(v.dep) || 0)) / 100);
      openModal(
        `Xóa hóa đơn ${v.id}?`,
        `<p>Bạn có chắc muốn xóa hóa đơn này không? Thao tác này ảnh hưởng đến số liệu công nợ và dự kiến.</p>
        <div class="sm">
          <div><span class="mu">Doanh thu dự kiến giảm</span><span class="num">−${fm(c.total)}</span></div>
          <div><span class="mu">Công nợ giảm</span><span class="num">−${fm(c.out)}</span></div>
          <div><span class="mu">Cọc dự kiến giảm</span><span class="num">−${fm(dp)}</span></div>
          <div><span class="mu">Tiền thực thu, số dư quỹ</span><span class="num">không đổi</span></div>
        </div>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Giữ lại</button>
          <button class="btn dg" data-act="delinv2" data-c="${esc(v.id)}">Xóa hóa đơn</button>
        </div>`
      );
    },

    delinv2: async (el) => {
      const v = db.findInvoice(el.dataset.c);
      if (!v || canDeleteInvoice(v, db.data.ft)) {
        return toast("Hóa đơn không còn đủ điều kiện để xóa.", "dg");
      }
      db.logAudit(
        state.user.n,
        "Xóa hóa đơn chưa thanh toán",
        v.id,
        {
          khach: v.cust?.n,
          tong: calcInvoiceSummary(v).total,
          mon: (v.items || []).map((i) => `${i.q}x ${i.n}`).join(", "),
          tao: fmtT(v.at),
        },
        null
      );
      syncInvoiceInventory(db.data, v, state.user.n, { forceRestore: true, reason: "Hoàn kho (xóa hóa đơn)" });
      db.data.inv = db.data.inv.filter((i) => i.id !== v.id);
      state.vi = null;
      if (state.od === v.id) state.od = null;
      await db.persist();
      closeModal();
      rerender();

      const bad = runIntegrityChecks(db.data, db.getLedger()).filter((x) => !x[1]).length;
      toast(
        bad
          ? "Đã xóa nhưng kiểm tra toàn vẹn báo lệch. Xem trang Tài chính."
          : "Đã xóa hóa đơn. Công nợ và các khoản dự kiến đã được tính lại.",
        bad ? "dg" : "ok"
      );
    },
  });
}

export function handleInvoiceFilterChange(target, rerender) {
  const f = target.dataset.invf;
  if (!f) return false;
  state[f] = target.value;
  rerender();
  return true;
}

export function handlePaymentInputChange(target) {
  if (target.id === "pamt" && state.pay) {
    state.pay.amt = num(target.value);
    state.pay.note = $("#pnote")?.value || state.pay.note || "";
    openPaymentModal(state.pay.code);
    return true;
  }
  return false;
}
