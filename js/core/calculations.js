import { INITIAL_ORDER_STATUS } from "../config.js";

/**
 * Tính toán hóa đơn thuần (số nguyên VND).
 * - Giảm giá không bao giờ làm tổng hóa đơn âm.
 * - Hỗ trợ thanh toán dư: trả về cả `out` (còn phải thu >= 0) và `overpaid` (tiền thừa cần hoàn/cấn trừ >= 0).
 */
export function calcInvoice({ items = [], disc = 0, pct = 0, ship = 0, chg = 0, paid = 0 }) {
  const sub = items.reduce((sum, item) => sum + (Number(item.q) || 0) * (Number(item.p) || 0), 0);
  const rawDisc = Math.round((sub * (Number(pct) || 0)) / 100) + (Number(disc) || 0);
  const d = Math.min(sub, Math.max(0, rawDisc));
  const total = Math.max(0, sub - d + (Number(ship) || 0) + (Number(chg) || 0));
  const diff = total - (Number(paid) || 0);
  return {
    sub,
    d,
    total,
    out: Math.max(0, diff),
    overpaid: Math.max(0, -diff),
  };
}

/**
 * Tổng hợp đầy đủ số tiền trên một hóa đơn (thay thế hàm C(v) cũ).
 */
export function calcInvoiceSummary(v) {
  const chgTotal = (v.chg || []).reduce((s, x) => s + (Number(x.a) || 0), 0);
  const base = calcInvoice({
    items: v.items || [],
    disc: v.disc || 0,
    pct: v.pct || 0,
    ship: v.ship || 0,
    chg: chgTotal,
  });
  const sumAmount = (arr) => arr.reduce((s, p) => s + (Number(p.a) || 0), 0);
  const pays = v.pays || [];
  const gross = sumAmount(pays.filter((p) => p.st === "ok"));
  const ref = sumAmount(v.refunds || []);
  const paid = gross - ref;
  const cod = sumAmount(pays.filter((p) => p.st === "pending"));
  const cost = sumAmount(v.costs || []);

  const isCancelled = v.ord === "Khách hủy";
  const rawDiff = base.total - paid;
  const out = isCancelled ? 0 : Math.max(0, rawDiff);
  // Khi hủy đơn mà vẫn còn tiền thực thu ròng > 0, toàn bộ tiền đang giữ là cần hoàn;
  // Khi đơn hoạt động, tiền trả vượt tổng hóa đơn là thanh toán dư.
  const overpaid = isCancelled ? Math.max(0, paid) : Math.max(0, -rawDiff);

  return {
    ...base,
    paid,
    gross,
    ref,
    cod,
    out,
    overpaid,
    cost,
  };
}

/**
 * Nhãn và màu trạng thái thanh toán của hóa đơn (thay thế hàm stat(v) cũ).
 */
export function getInvoiceStatus(v) {
  if (v.st === "draft") return ["Nháp", ""];
  const c = calcInvoiceSummary(v);
  if (c.overpaid > 0 && v.ord !== "Khách hủy") {
    return ["Thanh toán dư", "ac"];
  }
  if (c.ref > 0) {
    return c.paid <= 0 ? ["Đã hoàn tiền", "dg"] : ["Hoàn tiền một phần", "act"];
  }
  if (c.total > 0 && c.paid >= c.total) {
    return ["Đã thanh toán đủ", "ok"];
  }
  if (c.paid > 0) {
    return ["Thanh toán một phần", "act"];
  }
  if (c.cod > 0) {
    return ["COD chờ thu", "act"];
  }
  return ["Chờ thanh toán", "dg"];
}

/**
 * Làm tròn đến hàng nghìn VNĐ gần nhất:
 * - 288,686 -> 289,000
 * - 288,400 -> 288,000
 * - 288,500 -> 289,000
 */
export function roundToNearestThousand(amount) {
  return Math.round((Number(amount) || 0) / 1000) * 1000;
}

/**
 * Công thức tính giá CHAYGO.ORDER (tập trung duy nhất tại đây):
 * Giá bán = [(Giá sản phẩm + 1 CNY) × 4,100 + 12,000] × (1 + tỷ lệ lợi nhuận)
 * Sau đó làm tròn đến hàng nghìn VNĐ gần nhất.
 */
export function calcPrice({
  price = 0,
  addCny = 1,
  rate = 4100,
  fixedFee = 12000,
  mk = 30,
}) {
  const p = Math.max(0, Number(price) || 0);
  const add = Math.max(0, Number(addCny) || 0);
  const r = Math.max(0, Number(rate) || 0);
  const fee = Math.max(0, Number(fixedFee) || 0);
  const margin = Math.max(0, Number(mk) || 0);

  if (p <= 0) {
    return {
      price: 0,
      addCny: add,
      effectiveCny: 0,
      rate: r,
      conv: 0,
      fixedFee: fee,
      cost: 0,
      mk: margin,
      rawSell: 0,
      sell: 0,
      roundedSell: 0,
      profit: 0,
    };
  }

  const effectiveCny = p + add;
  const conv = Math.round(effectiveCny * r);
  const cost = conv + fee;
  const rawSell = cost * (1 + margin / 100);
  const sell = Math.round(rawSell);
  const roundedSell = roundToNearestThousand(rawSell);
  const profit = roundedSell - cost;

  return {
    price: p,
    addCny: add,
    effectiveCny,
    rate: r,
    conv,
    fixedFee: fee,
    cost,
    mk: margin,
    rawSell,
    sell,
    roundedSell,
    profit,
  };
}

export function roundSellPrice(sell, step = 1000, manualPrice = 0) {
  return step > 0 ? Math.round((Number(sell) || 0) / step) * step : Math.round(Number(manualPrice) || 0);
}

/**
 * Quy tắc xóa hóa đơn chưa nhận cọc / chưa xử lý (giữ nguyên nghiệp vụ canDel).
 * Trả về chuỗi rỗng "" nếu được phép xóa, hoặc lý do chặn nếu không được phép.
 */
export function canDeleteInvoice(v, manualTransactions = []) {
  if (!v) return "Không tìm thấy hóa đơn.";
  if (v.st === "draft") return "";
  if (manualTransactions.some((x) => x.inv === v.id)) {
    return "Có giao dịch thu chi thủ công gắn với hóa đơn này.";
  }
  const c = calcInvoiceSummary(v);
  const isCancelled = v.ord === "Khách hủy";
  const isRefunded = c.ref > 0 && c.paid <= 0;
  if (isCancelled || isRefunded) {
    return "";
  }
  if ((v.pays || []).length > 0) {
    return "Hóa đơn đã có thanh toán hoặc cọc. Hãy dùng quy trình hủy đơn và hoàn tiền.";
  }
  if ((v.refunds || []).length > 0) {
    return "Hóa đơn đã có hoàn tiền.";
  }
  if ((v.tb || []).length > 0) {
    return "Hóa đơn đã có đơn mua hàng, chi phí mua hàng đã được ghi. Hãy dùng quy trình hủy đơn.";
  }
  if (v.ord && v.ord !== INITIAL_ORDER_STATUS) {
    return `Đơn hàng đã được xử lý (${v.ord}). Hãy dùng quy trình hủy đơn.`;
  }
  return "";
}

/**
 * Chia lợi nhuận nguyên VND cho 3 admin, không mất xu lẻ.
 */
export function calcProfitShares(distributableAmount, ratio = [33.3333, 33.3333, 33.3334]) {
  const d = Math.max(0, Math.round(Number(distributableAmount) || 0));
  const a = Math.floor((d * ratio[0]) / 100);
  const b = Math.floor((d * ratio[1]) / 100);
  return [a, b, d - a - b];
}

export function getOrderStatusTone(status) {
  if (status === "Khách đã nhận hàng") return "ok";
  if (status === "Khách hủy") return "dg";
  if (status === INITIAL_ORDER_STATUS) return "";
  return "ac";
}

export function getStockStatus(product) {
  const stock = Number(product.stock) || 0;
  const min = Number(product.min) || 0;
  if (stock < 0) return ["Âm kho", "dg"];
  if (stock === 0) return ["Hết hàng", "dg"];
  if (stock <= min) return ["Sắp hết", "act"];
  return ["Còn hàng", "ok"];
}
