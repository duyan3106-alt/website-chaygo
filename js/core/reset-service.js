import { deepClone, genId } from "../utils.js";
import { calcInvoiceSummary } from "./calculations.js";

export const RESET_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 giờ
export const RESET_REQUIRED_APPROVALS = 3;

export const RESET_WARNING_TEXT = [
  "Bạn đang chuẩn bị đặt lại toàn bộ dữ liệu hệ thống.",
  "Các dữ liệu hóa đơn, kho hàng và những thông tin vận hành sẽ bị xóa. Những hóa đơn đã thu tiền cọc từ khách hàng sẽ được giữ lại để đảm bảo khả năng tiếp tục theo dõi và xử lý đơn hàng.",
  "Đây là thao tác không thể hoàn tác. Bạn có chắc chắn muốn tiếp tục?",
].join("\n");

/**
 * Xác định hóa đơn đã thu tiền cọc từ khách hàng:
 * - Không phải nháp (`st === "saved"`)
 * - Có ít nhất 1 khoản thanh toán đã xác nhận (`st === "ok"`) và tiền thực thu ròng > 0.
 */
export function hasInvoiceDeposit(invoice) {
  if (!invoice || invoice.st !== "saved") return false;
  const c = calcInvoiceSummary(invoice);
  return c.gross > 0 && c.paid > 0;
}

/**
 * Tự động đánh dấu hết hạn các yêu cầu Reset quá thời hạn hiệu lực.
 */
export function expireOverdueResetRequests(requests = [], now = Date.now()) {
  let changed = false;
  const list = Array.isArray(requests) ? requests : [];
  for (const req of list) {
    if (req && req.status === "pending" && req.expiresAt && now > req.expiresAt) {
      req.status = "expired";
      req.expiredAt = now;
      changed = true;
    }
  }
  return { list, changed };
}

export function getActivePendingResetRequest(requests = [], now = Date.now()) {
  const { list } = expireOverdueResetRequests(requests, now);
  return list.find((r) => r && r.status === "pending") || null;
}

/**
 * Thực thi Reset có chọn lọc theo cơ chế copy-on-write transaction:
 * - Xóa toàn bộ hóa đơn chưa thu cọc & hóa đơn nháp.
 * - Giữ nguyên toàn bộ hóa đơn đã thu tiền cọc (khách hàng, sản phẩm, thanh toán, còn lại, trạng thái đơn, đơn mua/vận đơn).
 * - Xóa dữ liệu tồn kho & kho hàng cần làm mới (`prod`, `mv`, `calc`).
 * - Xóa các giao dịch vận hành cũ (`ft`, `cap`, `dist`), đặt số dư đầu kỳ các quỹ về 0.
 * - Giữ lại `Khách lẻ` và các khách thuộc hóa đơn đã thu cọc; xóa khách chưa có hóa đơn giữ lại.
 * - KHÔNG xóa tài khoản Admin, mật khẩu, avatar, cài đặt hệ thống (`cfg`), STK VietQR (`bank`) và `audit`.
 */
export function applySelectiveResetTransaction(dbData, actorNames = [], now = Date.now()) {
  const nextData = deepClone(dbData);

  const allInvoices = Array.isArray(nextData.inv) ? nextData.inv : [];
  const keptInvoices = allInvoices.filter(hasInvoiceDeposit);
  const deletedInvoiceCount = allInvoices.length - keptInvoices.length;

  const keptCustIds = new Set(["1"]);
  keptInvoices.forEach((v) => {
    if (v.cust?.id != null) keptCustIds.add(String(v.cust.id));
  });

  const allCustomers = Array.isArray(nextData.cust) ? nextData.cust : [];
  const keptCustomers = allCustomers.filter((c) => keptCustIds.has(String(c.id)));
  const deletedCustomerCount = allCustomers.length - keptCustomers.length;

  const clearedProducts = (nextData.prod || []).length;
  const clearedMovements = (nextData.mv || []).length;

  nextData.inv = keptInvoices;
  nextData.cust = keptCustomers.length
    ? keptCustomers
    : [{ id: 1, n: "Khách lẻ", p: "", a: "", addrs: [], deleted: false }];
  nextData.prod = [];
  nextData.mv = [];
  nextData.calc = [];
  nextData.ft = [];
  nextData.cap = [];
  nextData.dist = [];
  nextData.acc = (nextData.acc || []).map((a) => ({ ...a, open: 0 }));

  const summary = {
    keptInvoices: keptInvoices.length,
    deletedInvoices: deletedInvoiceCount,
    clearedProducts,
    clearedMovements,
    keptCustomers: nextData.cust.length,
    deletedCustomers: deletedCustomerCount,
    executedAt: now,
    approvedBy: actorNames,
  };

  nextData.audit = Array.isArray(nextData.audit) ? nextData.audit : [];
  nextData.audit.unshift({
    id: genId("A"),
    at: now,
    by: actorNames.join(", ") || "3/3 Admin",
    act: "Thực thi Reset toàn bộ dữ liệu (3/3 Admin xác nhận)",
    ent: "Hệ thống",
    prev: null,
    next: JSON.stringify(summary),
  });

  return { nextData, summary };
}

/**
 * Khởi tạo yêu cầu Reset Data (Bước 2 -> Bước 3) cho chế độ cục bộ.
 * - Không cho phép nhiều yêu cầu pending đồng thời.
 * - Admin khởi tạo được ghi nhận là xác nhận đầu tiên (1/3).
 */
export function createLocalResetRequest(dbData, admin, now = Date.now()) {
  if (!admin || !admin.id) throw new Error("Không xác định được tài khoản quản trị.");
  dbData.resetRequests = Array.isArray(dbData.resetRequests) ? dbData.resetRequests : [];
  expireOverdueResetRequests(dbData.resetRequests, now);

  const existing = dbData.resetRequests.find((r) => r.status === "pending");
  if (existing) {
    throw new Error("Đang có một yêu cầu Reset Data chờ xác nhận. Không thể tạo đồng thời nhiều yêu cầu.");
  }

  const req = {
    id: genId("RST"),
    status: "pending",
    initiatedBy: Number(admin.id),
    initiatedByName: admin.n,
    initiatedByEmail: admin.e,
    createdAt: now,
    expiresAt: now + RESET_EXPIRY_MS,
    approvals: [
      {
        adminId: Number(admin.id),
        name: admin.n,
        email: admin.e,
        approvedAt: now,
      },
    ],
    rejectedBy: null,
    rejectedReason: "",
    cancelledBy: null,
    completedAt: null,
    resultSummary: null,
    errorMessage: "",
  };

  dbData.resetRequests.unshift(req);
  dbData.resetRequests = dbData.resetRequests.slice(0, 20);
  return req;
}

/**
 * Một Admin khác xác nhận yêu cầu Reset đang chờ.
 * - Cấm Admin đã xác nhận tự xác nhận lại / xác nhận thay người khác.
 * - Khi đủ 3/3 Admin khác nhau xác nhận -> chạy transaction Reset nguyên tử.
 */
export function approveLocalResetRequest(dbData, requestId, admin, now = Date.now()) {
  if (!admin || !admin.id) throw new Error("Không xác định được tài khoản quản trị.");
  dbData.resetRequests = Array.isArray(dbData.resetRequests) ? dbData.resetRequests : [];
  expireOverdueResetRequests(dbData.resetRequests, now);

  const req = dbData.resetRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Không tìm thấy yêu cầu Reset Data.");
  if (req.status === "expired") throw new Error("Yêu cầu Reset Data đã hết hạn hiệu lực.");
  if (req.status !== "pending") throw new Error("Yêu cầu Reset Data này không còn ở trạng thái chờ xác nhận.");

  const already = (req.approvals || []).some((a) => Number(a.adminId) === Number(admin.id));
  if (already) {
    throw new Error("Bạn đã xác nhận yêu cầu này rồi. Không thể tự xác nhận thay cho Admin khác.");
  }

  req.approvals.push({
    adminId: Number(admin.id),
    name: admin.n,
    email: admin.e,
    approvedAt: now,
  });

  const uniqueAdminIds = new Set(req.approvals.map((a) => Number(a.adminId)));
  if (uniqueAdminIds.size < RESET_REQUIRED_APPROVALS) {
    return { executed: false, request: req, nextData: dbData };
  }

  // Đủ 3/3 Admin xác nhận -> thực thi transaction nguyên tử
  try {
    const approverNames = req.approvals.map((a) => a.name);
    const { nextData, summary } = applySelectiveResetTransaction(dbData, approverNames, now);
    const nextReq = nextData.resetRequests.find((r) => r.id === requestId);
    if (nextReq) {
      nextReq.status = "completed";
      nextReq.completedAt = now;
      nextReq.resultSummary = summary;
    }
    return { executed: true, request: nextReq || req, nextData, summary };
  } catch (err) {
    req.status = "failed";
    req.errorMessage = err?.message || "Lỗi trong quá trình Reset dữ liệu (đã hoàn tác).";
    throw err;
  }
}

export function rejectLocalResetRequest(dbData, requestId, admin, reason = "", now = Date.now()) {
  if (!admin || !admin.id) throw new Error("Không xác định được tài khoản quản trị.");
  dbData.resetRequests = Array.isArray(dbData.resetRequests) ? dbData.resetRequests : [];
  expireOverdueResetRequests(dbData.resetRequests, now);

  const req = dbData.resetRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Không tìm thấy yêu cầu Reset Data.");
  if (req.status !== "pending") throw new Error("Yêu cầu Reset Data không còn ở trạng thái chờ.");

  req.status = "rejected";
  req.rejectedBy = { adminId: Number(admin.id), name: admin.n, email: admin.e, at: now };
  req.rejectedReason = String(reason || "").trim() || "Từ chối xác nhận";
  return req;
}

export function cancelLocalResetRequest(dbData, requestId, admin, reason = "", now = Date.now()) {
  if (!admin || !admin.id) throw new Error("Không xác định được tài khoản quản trị.");
  dbData.resetRequests = Array.isArray(dbData.resetRequests) ? dbData.resetRequests : [];
  expireOverdueResetRequests(dbData.resetRequests, now);

  const req = dbData.resetRequests.find((r) => r.id === requestId);
  if (!req) throw new Error("Không tìm thấy yêu cầu Reset Data.");
  if (req.status !== "pending") throw new Error("Chỉ có thể hủy yêu cầu đang chờ xác nhận.");

  req.status = "cancelled";
  req.cancelledBy = { adminId: Number(admin.id), name: admin.n, email: admin.e, at: now };
  req.rejectedReason = String(reason || "").trim() || "Đã hủy trước khi đủ 3 xác nhận";
  return req;
}
