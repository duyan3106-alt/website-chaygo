const tlv = (id, value) => id + String(value.length).padStart(2, "0") + value;

/**
 * CRC16-CCITT (False) theo chuẩn EMVCo VietQR.
 * Giá trị chuẩn kiểm chứng: crc16("123456789") === "29B1".
 */
export function crc16(str) {
  let c = 0xffff;
  for (let i = 0; i < str.length; i++) {
    c ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
    }
  }
  return c.toString(16).toUpperCase().padStart(4, "0");
}

export function isBankConfigured(bank) {
  if (!bank) return false;
  return (
    /^\d{6}$/.test(String(bank.bin || "").trim()) &&
    /^\d{6,19}$/.test(String(bank.acc || "").trim()) &&
    Boolean(String(bank.holder || "").trim())
  );
}

/**
 * Sinh chuỗi EMVCo VietQR với số tài khoản + số tiền.
 * KHÔNG thêm tag 62 (nội dung chuyển khoản) để ngân hàng tự điền mặc định.
 */
export function buildVietQRPayload(bank, amount = 0) {
  if (!isBankConfigured(bank)) return "";
  const amt = Math.max(0, Math.round(Number(amount) || 0));
  const merchant =
    tlv("00", "A000000727") +
    tlv("01", tlv("00", String(bank.bin).trim()) + tlv("01", String(bank.acc).trim())) +
    tlv("02", "QRIBFTTA");
  const body =
    tlv("00", "01") +
    tlv("01", amt > 0 ? "12" : "11") +
    tlv("38", merchant) +
    tlv("53", "704") +
    (amt > 0 ? tlv("54", String(amt)) : "") +
    tlv("58", "VN") +
    "6304";
  return body + crc16(body);
}

export function createQRMatrix(text) {
  if (typeof globalThis.qrcode !== "function") {
    throw new Error("Không tải được thư viện tạo mã QR.");
  }
  const qr = globalThis.qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return {
    n: qr.getModuleCount(),
    isDark: (r, c) => qr.isDark(r, c),
  };
}

export function renderQRSvg(text) {
  if (!text) {
    return `<p class="err">Chưa cấu hình tài khoản ngân hàng trong Cài đặt.</p>`;
  }
  try {
    const q = createQRMatrix(text);
    const pad = 6;
    let d = "";
    for (let r = 0; r < q.n; r++) {
      for (let c = 0; c < q.n; c++) {
        if (q.isDark(r, c)) d += `M${c + pad} ${r + pad}h1v1h-1z`;
      }
    }
    const dim = q.n + pad * 2;
    return `<div class="qr-box"><svg class="qr-svg" viewBox="0 0 ${dim} ${dim}" width="240" height="240" shape-rendering="crispEdges" role="img" aria-label="Mã VietQR"><rect width="${dim}" height="${dim}" fill="#FFFFFF"/><path d="${d}" fill="#111311"/></svg></div>`;
  } catch (err) {
    return `<p class="err">${err.message}</p>`;
  }
}
