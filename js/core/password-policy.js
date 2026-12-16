import { ADMIN_EMAIL_WHITELIST } from "../config.js";

export const PASSWORD_RULE_DEFS = [
  { key: "minLength", label: "Tối thiểu 8 ký tự" },
  { key: "hasUpper", label: "Có ít nhất 1 chữ cái viết hoa (A–Z)" },
  { key: "hasLower", label: "Có ít nhất 1 chữ cái viết thường (a–z)" },
  { key: "hasNumber", label: "Có ít nhất 1 chữ số (0–9)" },
  { key: "hasSpecial", label: "Có ít nhất 1 ký tự đặc biệt (!@#$%^&*...)" },
];

/**
 * Kiểm tra email có nằm trong danh sách 3 admin được cấp quyền hay không.
 */
export function isWhitelistedAdminEmail(email, users = []) {
  const norm = String(email || "").trim().toLowerCase();
  if (!norm) return false;
  if (users.length > 0) {
    return users.some((u) => String(u.e || "").trim().toLowerCase() === norm && u.st === "on");
  }
  return ADMIN_EMAIL_WHITELIST.includes(norm);
}

/**
 * Đánh giá chi tiết từng điều kiện mật khẩu (phục vụ cả checklist live UI và validation).
 */
export function evaluatePasswordChecks(newPassword = "", confirmPassword = "", previousPassword = "") {
  const pw = String(newPassword || "");
  const cf = String(confirmPassword || "");
  const prev = String(previousPassword || "");

  const checks = {
    minLength: pw.length >= 8,
    hasUpper: /[A-Z]/.test(pw),
    hasLower: /[a-z]/.test(pw),
    hasNumber: /\d/.test(pw),
    hasSpecial: /[^A-Za-z0-9\s]/.test(pw),
  };

  const rulesPassed =
    checks.minLength &&
    checks.hasUpper &&
    checks.hasLower &&
    checks.hasNumber &&
    checks.hasSpecial;
  const notSameAsPrev = !prev || pw !== prev;
  const matchesConfirm = pw.length > 0 && pw === cf;

  return {
    ...checks,
    rulesPassed,
    notSameAsPrev,
    matchesConfirm,
    allValid: rulesPassed && notSameAsPrev && matchesConfirm,
  };
}

/**
 * Trả về thông báo lỗi đầu tiên (hoặc chuỗi rỗng "" nếu hợp lệ hoàn toàn).
 */
export function validateNewPassword(newPassword, confirmPassword, previousPassword = "") {
  const res = evaluatePasswordChecks(newPassword, confirmPassword, previousPassword);
  if (!res.minLength) return "Mật khẩu mới phải có ít nhất 8 ký tự.";
  if (!res.hasUpper) return "Mật khẩu mới phải có ít nhất 1 chữ cái viết hoa.";
  if (!res.hasLower) return "Mật khẩu mới phải có ít nhất 1 chữ cái viết thường.";
  if (!res.hasNumber) return "Mật khẩu mới phải có ít nhất 1 chữ số.";
  if (!res.hasSpecial) return "Mật khẩu mới phải có ít nhất 1 ký tự đặc biệt.";
  if (!res.notSameAsPrev) return "Mật khẩu mới không được trùng với mật khẩu cũ / mặc định.";
  if (!res.matchesConfirm) return "Xác nhận mật khẩu mới không khớp.";
  return "";
}
