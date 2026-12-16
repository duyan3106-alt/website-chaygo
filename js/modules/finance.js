import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { esc, fm, ym, sA } from "../utils.js";
import { pageHead } from "../navigation.js";
import { renderBarChart, renderWeekCashflowChart, renderMoneyOverviewBlock } from "../ui/charts.js";
import { calcInvoiceSummary } from "../core/calculations.js";
import {
  calcCapitalBalance,
  calcPeriodMetrics,
  calcTotalCash,
  isPeriodLocked,
  runIntegrityChecks,
} from "../core/ledger.js";

export function getAvailableMonths() {
  const set = new Set([ym(Date.now())]);
  db.getLedger().forEach((e) => set.add(ym(e.at)));
  (db.data.inv || []).forEach((v) => {
    if (v.recvAt) set.add(ym(v.recvAt));
    if (v.at) set.add(ym(v.at));
  });
  return [...set].sort().reverse();
}

export function renderPeriodSelect(stateKey, includeAll = false) {
  const current = state[stateKey] || (includeAll ? ym(Date.now()) : ym(Date.now()));
  return `<select class="in" style="width:auto;height:38px" data-pf="${esc(stateKey)}" aria-label="Chọn kỳ">
    ${includeAll ? `<option value="all" ${current === "all" ? "selected" : ""}>Tất cả</option>` : ""}
    ${getAvailableMonths()
      .map((m) => `<option value="${esc(m)}" ${current === m ? "selected" : ""}>${esc(m)}</option>`)
      .join("")}
  </select>`;
}

export function renderFinance() {
  const per = state.fp || ym(Date.now());
  const ledger = db.getLedger();
  const m = calcPeriodMetrics(db.data, ledger, per);
  const cash = calcTotalCash(db.data, ledger);
  const capTotal = sA(db.users, (u) => calcCapitalBalance(db.data, u.id));
  const savedInv = (db.data.inv || []).filter((v) => v.st !== "draft");

  const curMonth = ym(Date.now());
  const months6 = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(
      Date.UTC(Number(curMonth.slice(0, 4)), Number(curMonth.slice(5)) - 1 - (5 - i), 1)
    );
    return d.toISOString().slice(0, 7);
  });

  const hasEst = m.estN > 0;
  const totalExpenses = m.cogs + m.costs + Math.max(0, -m.opx);
  const kpis = [
    ["Tổng doanh thu", fm(m.displayRev), `Đã giao ${m.recN} đơn (${fm(m.rev)}) + cọc đã thu (${fm(m.depositRev)})`, ""],
    ["Tiền thực thu", fm(m.cashIn), "Tiền khách đã trả, gồm cả cọc", "ok"],
    ["Tổng chi phí", fm(totalExpenses), "Giá vốn, chi phí nội bộ, chi hoạt động", ""],
    [
      hasEst ? "Lợi nhuận (có ước tính)" : "Lợi nhuận thực tế",
      fm(m.profit),
      hasEst ? `${m.estN} đơn dùng giá vốn ước tính` : "Theo chi phí thực tế",
      m.profit < 0 ? "dg" : "ok",
    ],
    ["Công nợ khách hàng", fm(m.debt), "Tổng còn phải thu", m.debt > 0 ? "dg" : ""],
    ["COD chờ đối soát", fm(m.cod), "Chưa tính vào quỹ", ""],
    ["Số dư quỹ", fm(cash), "Tiền thật đang có trong quỹ", ""],
    ["Vốn kinh doanh", fm(capTotal), "Vốn góp ròng của 3 admin", ""],
  ];

  const checkRow = (count, label, route, tone) =>
    `<div class="t"><span class="chip ${count ? tone : "ok"}">${count}</span><a href="#${route}" style="color:inherit;flex:1">${esc(
      label
    )}</a></div>`;

  const integrity = runIntegrityChecks(db.data, ledger);
  const periodLocked = per !== "all" && isPeriodLocked(db.data, per);

  return (
    pageHead(
      PAGES["tai-chinh"],
      `<div class="row">
        ${renderPeriodSelect("fp", true)}
        <a class="btn" href="#thu-chi">Sổ thu chi</a>
        <a class="btn pri" href="#chia-loi-nhuan">Chia lợi nhuận</a>
      </div>`
    ) +
    `<div class="kp">${kpis
      .map(
        ([label, val, sub, tone]) =>
          `<div><div class="mu">${label}</div><div class="kv num" ${
            tone ? `style="color:var(--${tone})"` : ""
          }>${val}</div><div class="mu" style="font-size:12px">${sub}</div></div>`
      )
      .join("")}</div>` +
    renderMoneyOverviewBlock(db.data) +
    `<div class="g g2">
      <div class="pn">
        <h3>Thu và chi hoạt động, 7 ngày gần nhất</h3>
        ${renderWeekCashflowChart(ledger)}
        <span class="mu" style="font-size:12px">Xanh: tiền vào · Đỏ: tiền ra. Không gồm vốn góp, chuyển quỹ, chia lợi nhuận.</span>
      </div>
      <div class="pn">
        <h3>Lợi nhuận ghi nhận 6 tháng</h3>
        ${renderBarChart(
          months6.map((x) => x.slice(5)),
          [months6.map((x) => Math.max(0, calcPeriodMetrics(db.data, ledger, x).profit))],
          ["var(--ac)"]
        )}
        <span class="mu" style="font-size:12px">Lợi nhuận khác dòng tiền: tiền cọc không phải lợi nhuận.</span>
      </div>
    </div>
    <div class="g g2">
      <div class="pn">
        <h3>Danh sách đối soát</h3>
        ${checkRow(savedInv.filter((x) => calcInvoiceSummary(x).cod > 0).length, "Hóa đơn có COD chờ đối soát", "hoa-don", "act")}
        ${checkRow(savedInv.filter((x) => x.ord !== "Khách hủy" && calcInvoiceSummary(x).out > 0).length, "Hóa đơn còn công nợ", "hoa-don", "dg")}
        ${checkRow(savedInv.filter((x) => calcInvoiceSummary(x).overpaid > 0).length, "Hóa đơn thanh toán dư cần hoàn/cấn trừ", "hoa-don", "ac")}
        ${checkRow(m.estN, "Đơn đã giao chưa có chi phí mua thực tế (đang ước tính)", "don-hang", "act")}
        ${checkRow(m.missN, "Đơn đã giao hoàn toàn thiếu giá vốn", "san-pham", "dg")}
        ${checkRow(m.refN, "Khoản hoàn tiền trong kỳ cần xem lại", "thu-chi", "act")}
        <div class="t">
          <span class="chip ${periodLocked ? "ok" : ""}">${periodLocked ? "Đã chốt" : "Chưa chốt"}</span>
          <a href="#chia-loi-nhuan" style="color:inherit;flex:1">Trạng thái chốt kỳ ${esc(per)}</a>
        </div>
      </div>
      <div class="pn">
        <h3>Kiểm tra toàn vẹn dữ liệu</h3>
        ${integrity
          .map(
            ([label, ok, diff]) =>
              `<div class="t"><span class="chip ${ok ? "ok" : "dg"}">${ok ? "Đạt" : `Lệch ${fm(diff)}`}</span><span>${esc(
                label
              )}</span></div>`
          )
          .join("")}
      </div>
    </div>`
  );
}
