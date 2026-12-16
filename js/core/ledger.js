import { PAYMENT_METHODS } from "../config.js";
import { ym, sA, parseVNDateNoon } from "../utils.js";
import { calcInvoiceSummary, calcProfitShares } from "./calculations.js";

export const accountOfMethod = (method) => (method === "cash" ? "cash" : "bank");

/**
 * Sổ cái hợp nhất sinh từ nguồn dữ liệu gốc duy nhất (single source of truth).
 * Đã sửa: đơn mua hàng lấy ngày mua `t.date` (fallback sang timestamp tạo),
 * hỗ trợ chọn tài khoản quỹ `t.acct` và `d.acct` thay vì hardcode bank.
 */
export function buildLedger(db, users) {
  const entries = [];
  const adminName = (id) => (users.find((u) => u.id === id) || { n: `Admin ${id}` }).n;

  (db.inv || [])
    .filter((v) => v.st !== "draft")
    .forEach((v) => {
      const total = calcInvoiceSummary(v).total;
      (v.pays || []).forEach((p, idx) => {
        if (p.st === "ok") {
          entries.push({
            id: `P-${v.id}-${p.id}-${idx}`,
            at: p.okAt || p.at,
            dir: 1,
            cat:
              p.m === "cod"
                ? "COD đã nhận"
                : idx === 0 && p.a < total
                ? "Khách cọc"
                : "Khách thanh toán",
            amt: p.a,
            acct: p.acct || accountOfMethod(p.m),
            inv: v.id,
            k: "rev",
            by: p.by,
            auto: 1,
            d: `${PAYMENT_METHODS[p.m] || p.m}${p.note ? ` · ${p.note}` : ""}`,
          });
        }
      });

      (v.refunds || []).forEach((r, idx) => {
        entries.push({
          id: `R-${v.id}-${r.id}-${idx}`,
          at: r.at,
          dir: -1,
          cat: "Hoàn tiền",
          amt: r.a,
          acct: r.acct || accountOfMethod(r.m),
          inv: v.id,
          k: "ref",
          by: r.by,
          auto: 1,
          d: r.reason || "",
        });
      });

      (v.tb || []).forEach((t, idx) => {
        const purchaseAt = parseVNDateNoon(t.date) || (typeof t.id === "number" ? t.id : Date.now());
        const plat = t.platform ? `[${t.platform}] ` : "";
        entries.push({
          id: `T-${v.id}-${t.id}-${idx}`,
          at: purchaseAt,
          dir: -1,
          cat: t.platform ? `Mua hàng ${t.platform}` : "Mua hàng Taobao",
          amt: t.amt,
          acct: t.acct || "bank",
          inv: v.id,
          k: "cogs",
          auto: 1,
          d: `${plat}${t.no} · ${t.seller}`,
        });
      });
    });

  (db.ft || []).forEach((x) => {
    entries.push({ ...x, k: x.k || "op" });
  });

  (db.reqSlips || [])
    .filter(
      (r) =>
        r &&
        r.status === "approved" &&
        Number(r.amt) > 0 &&
        r.baseCat !== "Góp vốn" &&
        r.cat !== "Góp vốn"
    )
    .forEach((r) => {
      entries.push({
        id: `REQ-${r.id}`,
        at: r.decidedAt || r.createdAt || Date.now(),
        dir: -1,
        cat: r.cat || "Thanh toán",
        bc: r.baseCat || "Mua hàng",
        amt: Number(r.amt) || 0,
        acct: "bank",
        inv: r.invId || "",
        k: "op",
        by: r.decidedBy || r.senderName,
        auto: 1,
        d: `Phiếu YC (${r.senderName} → ${r.decidedBy || ""}): ${r.title}`,
      });
    });

  (db.cap || []).forEach((x, idx) => {
    entries.push({
      id: `V-${x.id}-${idx}`,
      at: x.at,
      dir: x.kind === "in" ? 1 : -1,
      cat: x.kind === "in" ? "Góp vốn" : "Rút vốn",
      amt: x.amt,
      acct: x.acct,
      k: "cap",
      by: x.by,
      d: `${adminName(x.adm)}${x.note ? ` · ${x.note}` : ""}`,
    });
  });

  (db.dist || []).forEach((d) => {
    (d.shares || []).forEach((amt, idx) => {
      entries.push({
        id: `D-${d.id}-${idx}`,
        at: d.at,
        dir: -1,
        cat: "Chia lợi nhuận",
        amt,
        acct: d.acct || "bank",
        k: "dist",
        by: d.by,
        d: `Kỳ ${d.period} · ${adminName(idx + 1)}`,
      });
    });
  });

  return entries.sort((a, b) => b.at - a.at);
}

export function calcAccountBalance(db, ledger, accountId) {
  const acc = (db.acc || []).find((a) => a.id === accountId);
  const open = acc ? Number(acc.open) || 0 : 0;
  return open + sA(ledger.filter((e) => e.acct === accountId), (e) => e.dir * e.amt);
}

export function calcTotalCash(db, ledger) {
  return sA(db.acc || [], (a) => calcAccountBalance(db, ledger, a.id));
}

export function calcCapitalBalance(db, adminId) {
  return sA(
    (db.cap || []).filter((c) => c.adm === adminId),
    (c) => (c.kind === "in" ? c.amt : -c.amt)
  );
}

export function isPeriodLocked(db, period) {
  return (db.dist || []).some((d) => d.period === period);
}

/**
 * Chỉ số tài chính theo kỳ (tháng YYYY-MM hoặc "all").
 */
export function calcPeriodMetrics(db, ledger, period) {
  const inPeriod = (ts) => period === "all" || ym(ts) === period;
  const L = ledger.filter((e) => inPeriod(e.at));
  const savedInv = (db.inv || []).filter((v) => v.st !== "draft");
  const received = savedInv.filter(
    (v) => v.ord === "Khách đã nhận hàng" && v.recvAt && inPeriod(v.recvAt)
  );

  let rev = 0;
  let cogs = 0;
  let costs = 0;
  let estN = 0;
  let missN = 0;

  received.forEach((v) => {
    const c = calcInvoiceSummary(v);
    const purchaseTotal = sA(v.tb || [], (t) => Number(t.amt) || 0);
    rev += c.total - c.ref;
    costs += c.cost;
    if (purchaseTotal > 0) {
      cogs += purchaseTotal;
    } else {
      const est = sA(v.items || [], (i) => (Number(i.q) || 0) * (Number(i.cost) || 0));
      cogs += est;
      estN++;
      if (!est) missN++;
    }
  });

  const opx = sA(
    L.filter((e) => e.k === "op" && (e.bc || e.cat) !== "Mua hàng"),
    (e) => e.dir * e.amt
  );

  // Tiền khách đã cọc trên các đơn đang xử lý (chưa giao, chưa hủy) trong kỳ — cộng vào doanh thu hiển thị, KHÔNG cộng vào lợi nhuận chia lời
  const depositRev = sA(
    savedInv.filter((v) => v.ord !== "Khách đã nhận hàng" && v.ord !== "Khách hủy"),
    (v) => {
      const paidInPer = sA(
        (v.pays || []).filter((p) => p.st === "ok" && inPeriod(p.okAt || p.at)),
        (p) => Number(p.a) || 0
      );
      const refInPer = sA(
        (v.refunds || []).filter((r) => inPeriod(r.at)),
        (r) => Number(r.a) || 0
      );
      return Math.max(0, paidInPer - refInPer);
    }
  );
  const displayRev = rev + depositRev;

  return {
    rev,
    depositRev,
    displayRev,
    cogs,
    costs,
    opx,
    profit: rev - cogs - costs + opx,
    estN,
    missN,
    recN: received.length,
    cashIn: sA(L.filter((e) => e.k === "rev"), (e) => e.dir * e.amt),
    debt: sA(
      savedInv.filter((v) => v.ord !== "Khách hủy"),
      (v) => calcInvoiceSummary(v).out
    ),
    overpaid: sA(savedInv, (v) => calcInvoiceSummary(v).overpaid),
    cod: sA(savedInv, (v) => calcInvoiceSummary(v).cod),
    refN: L.filter((e) => e.k === "ref").length,
  };
}

/**
 * Khối phân biệt các khoản tiền (thay thế XP()).
 */
export function calcMoneyOverview(db) {
  const all = (db.inv || []).filter((v) => v.st !== "draft");
  const active = all.filter((v) => v.ord !== "Khách hủy");
  const summaries = active.map((v) => [v, calcInvoiceSummary(v)]);

  return {
    recv: sA(all, (v) => calcInvoiceSummary(v).paid),
    held: sA(
      summaries.filter(([v]) => v.ord !== "Khách đã nhận hàng"),
      ([, c]) => c.paid
    ),
    debt: sA(summaries, ([, c]) => c.out),
    overpaid: sA(all, (v) => calcInvoiceSummary(v).overpaid),
    expRev: sA(
      summaries.filter(([, c]) => c.out > 0),
      ([, c]) => c.total
    ),
    expDep: sA(
      summaries.filter(([, c]) => c.gross <= 0 && c.cod <= 0),
      ([v, c]) => Math.round((c.total * (Number(v.dep) || 0)) / 100)
    ),
    n: active.length,
  };
}

/**
 * Tính chia lợi nhuận theo kỳ.
 * Quy tắc dự phòng đã xác nhận: đảm bảo tài khoản/quỹ luôn giữ tối thiểu mức target (mặc định 650,000 VND);
 * khoản tiền khách chưa chuyển không trừ trước vào quỹ.
 */
export function calcDistribution(db, ledger, period, manualReserve = null) {
  const m = calcPeriodMetrics(db, ledger, period);
  const cash = calcTotalCash(db, ledger);
  const lia = sA(
    (db.inv || []).filter(
      (v) => v.st !== "draft" && !["Khách đã nhận hàng", "Khách hủy"].includes(v.ord)
    ),
    (v) => calcInvoiceSummary(v).paid
  );
  const tg = Number(db.target) || 650000;
  // Tiền dự phòng hiện có trước khi chia lợi nhuận kỳ này
  const auto = Math.max(0, cash - Math.max(0, m.profit));
  const res = manualReserve != null ? manualReserve : auto;
  const need = Math.max(0, tg - res);
  const dd = Math.max(0, m.profit - need);
  // Luôn đảm bảo số dư quỹ sau khi chia >= target (650,000 VND)
  const maxPay = Math.max(0, cash - tg);

  let block = "";
  if (isPeriodLocked(db, period)) {
    block = "Kỳ này đã chốt. Điều chỉnh sau chốt phải dùng bút toán ở Thu chi.";
  } else if (m.profit <= 0) {
    block = "Kỳ này chưa có lợi nhuận để chia.";
  } else if (dd <= 0) {
    block = `Toàn bộ lợi nhuận được giữ lại để quỹ đạt mức dự phòng ${tg.toLocaleString("en-US")} VND.`;
  } else if (dd > maxPay) {
    block = `Tiền quỹ không đủ: chia xong quỹ sẽ thấp hơn mức dự phòng ${tg.toLocaleString("en-US")}. Tối đa có thể chia: ${maxPay.toLocaleString("en-US")}.`;
  }

  return {
    per: period,
    m,
    cash,
    lia,
    auto,
    res,
    tg,
    need,
    dd,
    maxPay,
    block,
    sh: calcProfitShares(dd, db.ratio),
  };
}

export function runIntegrityChecks(db, ledger) {
  const ids = new Set((db.inv || []).map((v) => v.id));
  const orphanCount = ledger.filter((e) => e.inv && !ids.has(e.inv)).length;
  const dupCount = ledger.length - new Set(ledger.map((e) => e.id)).size;
  const invPaidSum = sA(
    (db.inv || []).filter((v) => v.st !== "draft"),
    (v) => sA((v.pays || []).filter((p) => p.st === "ok"), (p) => p.a)
  );
  const ledgerRevSum = sA(ledger.filter((e) => e.k === "rev"), (e) => e.amt);
  const draftPaidCount = (db.inv || []).filter(
    (v) => v.st === "draft" && (v.pays || []).length > 0
  ).length;

  return [
    ["Không có giao dịch tài chính mồ côi (trỏ tới hóa đơn không tồn tại)", orphanCount === 0, orphanCount],
    ["Không có bút toán trùng mã", dupCount === 0, dupCount],
    ["Tổng thanh toán trong hóa đơn khớp sổ thu chi", invPaidSum === ledgerRevSum, invPaidSum - ledgerRevSum],
    ["Hóa đơn nháp không có thanh toán", draftPaidCount === 0, draftPaidCount],
  ];
}
