import { esc, fm, dateKeyVN, sA } from "../utils.js";
import { calcMoneyOverview } from "../core/ledger.js";

export function renderBarChart(labels, seriesList, colors) {
  const flat = seriesList.flat();
  const maxVal = Math.max(1, ...flat);
  const w = 300 / Math.max(1, labels.length);

  const barsHTML = labels
    .map((label, i) => {
      const rects = seriesList
        .map((ser, j) => {
          const val = ser[i] || 0;
          const h = (val / maxVal) * 90;
          const bw = w / (seriesList.length + 1);
          const x = i * w + bw * (j + 0.5);
          const y = 100 - h;
          return `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${bw.toFixed(2)}" height="${h.toFixed(
            2
          )}" fill="${colors[j]}"><title>${esc(label)}: ${fm(val)}</title></rect>`;
        })
        .join("");
      return `${rects}<text x="${(i * w + w / 2).toFixed(
        2
      )}" y="116" font-size="9" text-anchor="middle" fill="var(--mu)">${esc(label)}</text>`;
    })
    .join("");

  return `<svg viewBox="0 0 300 126" style="width:100%;height:auto" role="img" aria-label="Biểu đồ cột">${barsHTML}</svg>`;
}

export function renderWeekCashflowChart(ledger) {
  const days = Array.from({ length: 7 }, (_, i) => Date.now() - (6 - i) * 86400000);
  const isOp = (e) => ["rev", "ref", "cogs", "op"].includes(e.k);
  const series = [1, -1].map((dir) =>
    days.map((ts) => {
      const key = dateKeyVN(ts);
      return sA(
        ledger.filter((e) => isOp(e) && e.dir === dir && dateKeyVN(e.at) === key),
        (e) => e.amt
      );
    })
  );
  return renderBarChart(
    days.map((ts) => dateKeyVN(ts).slice(5)),
    series,
    ["var(--ok)", "var(--dg)"]
  );
}

export function renderMoneyOverviewBlock(dbData) {
  const x = calcMoneyOverview(dbData);
  const row = (label, val, tone = "") =>
    `<div><span class="${tone ? "" : "mu"}">${label}</span><span class="num">${
      tone ? `<b style="color:var(--${tone})">${fm(val)}</b>` : fm(val)
    }</span></div>`;

  return `<div class="pn" style="margin-bottom:16px">
    <h3>Phân biệt các khoản tiền</h3>
    <div class="sm">
      ${row("Tiền thực thu (đã nhận, ròng hoàn tiền)", x.recv, "ok")}
      ${row("Trong đó tiền cọc đang giữ (đơn chưa giao)", x.held)}
      ${row("Công nợ còn phải thu", x.debt, x.debt > 0 ? "dg" : "")}
      ${x.overpaid > 0 ? row("Thanh toán dư (cần hoàn / cấn trừ cho khách)", x.overpaid, "ac") : ""}
      ${row("Doanh thu dự kiến (hóa đơn chưa thanh toán đủ)", x.expRev)}
      ${row("Cọc dự kiến (hóa đơn chưa thu gì)", x.expDep)}
    </div>
    <p class="mu" style="font-size:12px;margin-top:6px">Các khoản dự kiến chỉ là số phải thu, không phải tiền đã có. Xóa hóa đơn chưa thanh toán chỉ làm giảm khoản dự kiến và công nợ, không đổi tiền thực thu hay số dư quỹ.</p>
  </div>`;
}
