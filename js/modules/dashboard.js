import { INITIAL_ORDER_STATUS, ORDER_STATUSES, TIMEZONE } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { esc, fm, ym } from "../utils.js";
import { ic } from "../ui/icons.js";
import { pageHead } from "../navigation.js";
import { renderBarChart, renderWeekCashflowChart, renderMoneyOverviewBlock } from "../ui/charts.js";
import { calcInvoiceSummary, getInvoiceStatus, getStockStatus } from "../core/calculations.js";
import { calcPeriodMetrics, calcTotalCash } from "../core/ledger.js";
import { isBankConfigured } from "../core/vietqr.js";

export function renderDashboard() {
  const me = state.user;
  const curMonth = ym(Date.now());
  const prevMonth = new Date(
    Date.UTC(Number(curMonth.slice(0, 4)), Number(curMonth.slice(5)) - 2, 1)
  )
    .toISOString()
    .slice(0, 7);

  const ledger = db.getLedger();
  const m = calcPeriodMetrics(db.data, ledger, curMonth);
  const p = calcPeriodMetrics(db.data, ledger, prevMonth);
  const cash = calcTotalCash(db.data, ledger);

  const allSaved = (db.data.inv || []).filter((v) => v.st !== "draft");
  const active = allSaved.filter((v) => v.ord !== "Khách hủy");
  const processing = active.filter((v) => v.ord !== "Khách đã nhận hàng");

  const cmp = (a, b) =>
    b > 0
      ? `${a >= b ? "▲ " : "▼ "}${Math.abs(Math.round(((a - b) / b) * 100))}% so với tháng trước`
      : "Chưa có số tháng trước";

  const kpis = [
    ["Tổng đơn hàng", active.length, "don-hang", `${allSaved.filter((v) => ym(v.at) === curMonth).length} hóa đơn mới trong tháng`],
    ["Đơn đang xử lý", processing.length, "don-hang", "Chưa giao cho khách"],
    ["Doanh thu bán hàng", fm(m.displayRev), "tai-chinh", m.depositRev > 0 ? `Gồm ${fm(m.depositRev)} tiền cọc · ${cmp(m.displayRev, p.displayRev)}` : cmp(m.displayRev, p.displayRev)],
    ["Tiền thực thu", fm(m.cashIn), "thu-chi", cmp(m.cashIn, p.cashIn)],
    ["Lợi nhuận thực tế", fm(m.profit), "tai-chinh", m.estN ? `Có ${m.estN} đơn giá vốn ước tính` : cmp(m.profit, p.profit)],
    ["Số dư quỹ", fm(cash), "quy", `COD chờ ${fm(m.cod)} chưa tính`],
  ];

  const months6 = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(
      Date.UTC(Number(curMonth.slice(0, 4)), Number(curMonth.slice(5)) - 1 - (5 - i), 1)
    );
    return d.toISOString().slice(0, 7);
  });

  const isUnpaid = (v) => {
    const c = calcInvoiceSummary(v);
    return c.gross <= 0 && c.cod <= 0;
  };

  const todos = [
    [active.filter((v) => v.ord !== "Khách đã nhận hàng" && isUnpaid(v)).length, "Cọc chưa thu", "hoa-don", "dg"],
    [active.filter((v) => v.ord === INITIAL_ORDER_STATUS).length, "Chưa đặt mua hàng", "don-hang", "act"],
    [
      active.filter((v) => (v.tb || []).some((t) => (t.tracks || []).some((k) => k.st !== "Đã về kho VN" && k.st !== "Đã giao khách"))).length,
      "Có vận đơn chưa về kho VN",
      "don-hang",
      "ac",
    ],
    [active.filter((v) => ["Về kho VN", "Ở nhà Su", "Đã lên đơn"].includes(v.ord)).length, "Hàng đã về, chưa giao", "don-hang", "ac"],
    [active.filter((v) => calcInvoiceSummary(v).cod > 0).length, "COD chờ đối soát", "hoa-don", "act"],
    [active.filter((v) => calcInvoiceSummary(v).overpaid > 0).length, "Thanh toán dư cần hoàn/cấn trừ", "hoa-don", "ac"],
  ];

  const lowStock = (db.data.prod || []).filter((prod) => !prod.deleted && !prod.arch && (Number(prod.stock) || 0) <= (Number(prod.min) || 0));
  const statuses = [INITIAL_ORDER_STATUS, ...ORDER_STATUSES];
  const pendingReset = db.getPendingResetRequest();
  const meApprovedReset = pendingReset
    ? (pendingReset.approvals || []).some((a) => Number(a.adminId) === Number(me.id))
    : false;
  const pendingReqForMe = (db.data.reqSlips || []).filter((r) => {
    if (!r || r.status !== "pending") return false;
    const uid = Number(me.id);
    const ids = Array.isArray(r.recipientIds) ? r.recipientIds.map(Number) : [];
    if (!ids.includes(uid)) return false;
    const others = ids.filter((id) => id !== Number(r.senderId));
    return others.length > 0 ? uid !== Number(r.senderId) : true;
  });
  const reqNotice = pendingReqForMe.length
    ? `<div class="notice-box row" style="margin-bottom:16px;justify-content:space-between;border-color:var(--act)">
        <span><b>Có ${pendingReqForMe.length} phiếu yêu cầu chờ bạn duyệt</b> (${esc(
          pendingReqForMe.map((r) => `${r.senderName}: ${fm(r.amt)} VND`).join(" · ")
        )})</span>
        <a class="btn pri" style="height:34px" href="#phieu-yeu-cau">Xem & Duyệt ngay</a>
      </div>`
    : "";

  const resetNotice = pendingReset
    ? `<div class="notice-box row" style="margin-bottom:16px;justify-content:space-between;border-color:var(--dg)">
        <span><b>Yêu cầu Reset Data đang chờ xác nhận (${(pendingReset.approvals || []).length}/3 Admin)</b> — khởi tạo bởi ${esc(
        pendingReset.initiatedByName
      )}. ${
        meApprovedReset
          ? "Bạn đã xác nhận, đang chờ các Admin còn lại."
          : "Cần xác nhận hoặc từ chối từ tài khoản của bạn."
      }</span>
        <button class="btn ${meApprovedReset ? "" : "pri"}" style="height:34px" data-act="go-reset-tab">Xem yêu cầu Reset</button>
      </div>`
    : "";

  const bankNotice = !isBankConfigured(db.bank)
    ? `<div class="notice-box row" style="margin-bottom:16px;justify-content:space-between">
        <span>Chưa cấu hình tài khoản ngân hàng để tự tạo mã VietQR trên hóa đơn và biên lai.</span>
        <button class="btn pri" style="height:34px" data-act="bank">Cấu hình STK ngay</button>
      </div>`
    : "";

  const dateText = new Date().toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TIMEZONE,
  });

  return (
    pageHead({ t: `Chào ${me.n}`, d: dateText }, `<div class="row"><a class="btn" href="#phieu-yeu-cau">+ Phiếu yêu cầu</a><a class="btn pri" href="#ban-hang">${ic("plus")}Tạo hóa đơn</a></div>`) +
    reqNotice +
    resetNotice +
    bankNotice +
    `<div class="kp">${kpis
      .map(
        ([label, val, route, sub]) =>
          `<a href="#${route}"><div class="mu">${label}</div><div class="kv num">${val}</div><div class="mu" style="font-size:12px">${sub}</div></a>`
      )
      .join("")}</div>` +
    renderMoneyOverviewBlock(db.data) +
    `<div class="g g3" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
      <div class="pn">
        <h3>Thu và chi hoạt động 7 ngày</h3>
        ${renderWeekCashflowChart(ledger)}
        <span class="mu" style="font-size:12px">Xanh: tiền vào · Đỏ: tiền ra.</span>
      </div>
      <div class="pn">
        <h3>Lợi nhuận ghi nhận 6 tháng</h3>
        ${renderBarChart(
          months6.map((x) => x.slice(5)),
          [months6.map((x) => Math.max(0, calcPeriodMetrics(db.data, ledger, x).profit))],
          ["var(--ac)"]
        )}
        <span class="mu" style="font-size:12px">Chỉ ghi nhận khi khách đã nhận hàng.</span>
      </div>
      <div class="pn">
        <h3>Trạng thái đơn hàng</h3>
        ${statuses
          .map(
            (s) =>
              `<div class="t"><span style="flex:1">${esc(s)}</span><span class="num">${
                allSaved.filter((v) => v.ord === s).length
              }</span></div>`
          )
          .join("")}
      </div>
    </div>
    <div class="g g2" style="grid-template-columns:1.6fr 1fr">
      <div class="pn tw">
        <h3>Hóa đơn gần đây</h3>
        <table>
          <thead>
            <tr><th>Mã</th><th>Khách</th><th class="r">Tổng</th><th class="r">Đã thu</th><th class="r">Còn lại</th><th>Thanh toán</th></tr>
          </thead>
          <tbody>
            ${
              allSaved.length
                ? allSaved
                    .slice(0, 5)
                    .map((v) => {
                      const c = calcInvoiceSummary(v);
                      const [sl, sc] = getInvoiceStatus(v);
                      return `<tr>
                        <td><button class="btn gh" style="height:28px;padding:0 6px;font-weight:600" data-act="vi2" data-c="${esc(
                          v.id
                        )}">${esc(v.id)}</button></td>
                        <td>${esc(v.cust?.n || "Khách lẻ")}</td>
                        <td class="r num">${fm(c.total)}</td>
                        <td class="r num">${fm(c.paid)}</td>
                        <td class="r num" ${c.out ? `style="color:var(--dg)"` : ""}>${fm(c.out)}</td>
                        <td><span class="chip ${sc}">${esc(sl)}</span></td>
                      </tr>`;
                    })
                    .join("")
                : `<tr><td colspan="6" class="empty-state">Chưa có hóa đơn nào.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div class="pn">
        <h3>Cần xử lý</h3>
        ${todos
          .map(
            ([count, label, route, tone]) =>
              `<div class="t"><span class="chip ${count ? tone : "ok"}">${count}</span><a href="#${route}" style="color:inherit;flex:1">${esc(
                label
              )}</a></div>`
          )
          .join("")}
        <h3 style="margin-top:14px">Cảnh báo tồn kho</h3>
        ${
          lowStock.length
            ? lowStock
                .map((prod) => {
                  const [lbl, tone] = getStockStatus(prod);
                  return `<div class="t"><span class="chip ${tone}">${lbl}</span><a href="#san-pham" style="color:inherit;flex:1">${esc(
                    prod.n
                  )} (tồn ${prod.stock || 0})</a></div>`;
                })
                .join("")
            : `<p class="mu" style="margin-top:6px">Không có sản phẩm sắp hết.</p>`
        }
      </div>
    </div>`
  );
}
