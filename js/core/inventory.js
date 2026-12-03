import { genId } from "../utils.js";

/**
 * Tổng hợp số lượng sản phẩm danh mục (có `pid`) trong một hóa đơn.
 */
export function aggregateCatalogQuantities(items = []) {
  const map = {};
  for (const item of items) {
    if (item && item.pid != null && item.pid !== "") {
      const key = String(item.pid);
      const q = Math.max(0, Math.round(Number(item.q) || 0));
      if (q > 0) {
        map[key] = (map[key] || 0) + q;
      }
    }
  }
  return map;
}

/**
 * Đồng bộ tồn kho tự động & bất biến lặp (idempotent) cho một hóa đơn:
 * - Hóa đơn nháp (`st === "draft"`): KHÔNG trừ tồn kho.
 * - Hóa đơn đã xác nhận (`st === "saved"` và chưa hủy): trừ đúng số lượng bán, CHO PHÉP tồn kho âm.
 * - Hóa đơn bị hủy (`ord === "Khách hủy"`) hoặc bị xóa (`forceRestore: true`): hoàn trả đúng phần đã trừ.
 * - Sửa số lượng hóa đơn đã xác nhận: chỉ cập nhật phần chênh lệch (delta).
 * - Gọi lại nhiều lần (hoặc tải lại trang): delta = 0, tuyệt đối KHÔNG trừ lặp.
 * - Ghi lịch sử biến động tồn kho vào `dbData.mv`.
 */
export function syncInvoiceInventory(dbData, invoice, actorName = "Hệ thống", options = {}) {
  if (!dbData || !invoice) return [];

  const forceRestore = Boolean(options.forceRestore);
  const shouldDeduct =
    !forceRestore && invoice.st === "saved" && invoice.ord !== "Khách hủy";

  const desiredMap = shouldDeduct ? aggregateCatalogQuantities(invoice.items || []) : {};
  const prevMap = invoice.stockDeducted && typeof invoice.stockDeducted === "object"
    ? invoice.stockDeducted
    : {};

  const allPids = new Set([...Object.keys(prevMap), ...Object.keys(desiredMap)]);
  const changes = [];
  const now = Date.now();
  dbData.mv = dbData.mv || [];

  for (const pid of allPids) {
    const prevQty = Number(prevMap[pid]) || 0;
    const nextQty = Number(desiredMap[pid]) || 0;
    const deltaDeducted = nextQty - prevQty;
    if (deltaDeducted === 0) continue;

    // stockDelta < 0 khi trừ kho bán thêm; stockDelta > 0 khi hoàn kho (hủy/giảm SL/xóa)
    const stockDelta = -deltaDeducted;
    const prod = (dbData.prod || []).find((p) => String(p.id) === String(pid));
    if (!prod) continue;

    const prevStock = Number(prod.stock) || 0;
    const nextStock = prevStock + stockDelta;
    prod.stock = nextStock; // Cho phép giá trị âm (ví dụ 10 - 12 = -2), không đưa về 0
    prod.upd = now;

    const movementLabel =
      options.reason ||
      (forceRestore
        ? "Hoàn kho (xóa hóa đơn)"
        : invoice.ord === "Khách hủy"
        ? "Hoàn kho (hủy đơn)"
        : prevQty === 0
        ? "Xuất bán tự động"
        : stockDelta < 0
        ? "Điều chỉnh tăng SL bán"
        : "Điều chỉnh giảm SL bán");

    dbData.mv.unshift({
      id: genId("MV"),
      pid: prod.id,
      invoiceId: invoice.id || "",
      t: movementLabel,
      q: stockDelta,
      afterStock: nextStock,
      at: now,
      by: actorName,
      note: `HĐ ${invoice.id || ""}`.trim(),
    });

    changes.push({
      pid: prod.id,
      name: prod.n,
      prevStock,
      stockDelta,
      nextStock,
    });
  }

  invoice.stockDeducted = desiredMap;
  return changes;
}
