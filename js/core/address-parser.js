/**
 * Phân tích văn bản địa chỉ thô thành 3 dòng: Họ tên, Số điện thoại, Địa chỉ.
 * Không tự bịa thông tin còn thiếu; cảnh báo rõ các trường chưa nhận dạng được.
 */
export function parseAddress(rawText = "") {
  let r = String(rawText).replace(
    /(họ tên|tên|sđt|số điện thoại|đt|địa chỉ|đc)\s*:/gi,
    "\n"
  );
  const phoneMatch = r.match(/(\+?84|0)[\s.\-]?\d{2,3}[\s.\-]?\d{3}[\s.\-]?\d{3,4}/);
  let ph = "";
  if (phoneMatch) {
    ph = phoneMatch[0].replace(/[\s.\-]/g, "").replace(/^\+?84/, "0");
    r = r.replace(phoneMatch[0], " ");
  }

  const parts = r
    .split(/[\n,;]+/)
    .map((x) => x.replace(/^[\s\-:–]+|[\s\-:–]+$/g, ""))
    .filter(Boolean);

  const addrKeywords =
    /\d|đường|phường|quận|huyện|xã|tỉnh|thành phố|tp\.?|ấp|khu|số|ngõ|hẻm|ward|district|street/i;
  const nameIdx = parts.findIndex(
    (x) => !addrKeywords.test(x) && x.split(/\s+/).length <= 5
  );
  let name = "";
  if (nameIdx >= 0) {
    name = parts.splice(nameIdx, 1)[0];
  }

  const flags = [
    !name && "Chưa nhận dạng được tên",
    !ph
      ? "Chưa nhận dạng được số điện thoại"
      : !/^0\d{9}$/.test(ph) && "Số điện thoại chưa đủ 10 số",
    !parts.length && "Chưa nhận dạng được địa chỉ",
  ].filter(Boolean);

  return {
    name,
    ph,
    addr: parts.join(", "),
    flags,
  };
}
