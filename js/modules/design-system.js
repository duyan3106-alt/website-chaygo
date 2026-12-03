import { PAGES } from "../config.js";
import { pageHead } from "../navigation.js";
import { calcInvoice, calcPrice, roundToNearestThousand } from "../core/calculations.js";
import { crc16, buildVietQRPayload, isBankConfigured } from "../core/vietqr.js";
import { parseAddress } from "../core/address-parser.js";

function runInlineSanityTests() {
  const inv1 = calcInvoice({ items: [{ q: 1, p: 110000 }], ship: 25000 });
  const inv2 = calcInvoice({ items: [{ q: 1, p: 110000 }], ship: 25000, paid: 67500 });
  const invOver = calcInvoice({ items: [{ q: 1, p: 100000 }], paid: 120000 });
  const invNeg = calcInvoice({ items: [{ q: 1, p: 1000 }], disc: 5000 });
  const price30 = calcPrice({ price: 10, addCny: 1, rate: 4100, fixedFee: 12000, mk: 30 });
  const price40 = calcPrice({ price: 10, addCny: 1, rate: 4100, fixedFee: 12000, mk: 40 });
  const addr1 = parseAddress("Nguyễn Văn A, +84 901 234 567, 123 Nguyễn Trãi, Quận 1");
  const sampleBank = { bank: "VCB", bin: "970436", acc: "1234567890", holder: "NGUYEN VAN A" };
  const qrPayload = buildVietQRPayload(sampleBank, 67500);

  return [
    ["Tổng hóa đơn: 110,000 + ship 25,000 = 135,000", inv1.total === 135000],
    ["Cọc 50% = 67,500; còn lại 67,500", inv2.out === 67500 && inv2.overpaid === 0],
    ["Thanh toán dư: tổng 100,000, thu 120,000 → dư 20,000, còn lại 0", invOver.out === 0 && invOver.overpaid === 20000],
    ["Giảm giá không làm tổng hóa đơn âm", invNeg.total === 0],
    ["Tính giá mới: 10 CNY (30% → 74,000; 40% → 80,000; làm tròn 288,686 → 289,000)", price30.roundedSell === 74000 && price40.roundedSell === 80000 && roundToNearestThousand(288686) === 289000],
    ["CRC16 VietQR chuẩn EMVCo (123456789 → 29B1)", crc16("123456789") === "29B1"],
    ["VietQR không ghi đè nội dung chuyển khoản (không có tag 62)", isBankConfigured(sampleBank) && !qrPayload.includes("620")],
    ["Phân tích địa chỉ nhận dạng +84 → 0901234567", addr1.name === "Nguyễn Văn A" && addr1.ph === "0901234567"],
  ];
}

export function renderDesignSystem() {
  const swatches = [
    ["Nền", "--bg", "Trang"],
    ["Bề mặt", "--sf", "Thẻ, bảng"],
    ["Chữ chính", "--tx", "Nội dung"],
    ["Chữ phụ", "--mu", "Nhãn, trạng thái chờ"],
    ["Xanh lá", "--ok", "Đã thu, hoàn tất"],
    ["Cam hành động", "--act", "Thanh toán, nút chính"],
    ["Đỏ", "--dg", "Còn nợ, lỗi, hủy"],
    ["Xanh rêu", "--ac", "Đang chọn, nhấn nhẹ"],
    ["Cam phụ", "--ac2", "Điểm nhấn phụ"],
    ["Viền", "--bd", "Đường kẻ"],
  ];

  const tests = runInlineSanityTests();

  return (
    pageHead(PAGES.design, `<span class="chip ok">Phase 1 · Đã tách module</span>`) +
    `<div class="pn sec">
      <h3>Màu</h3>
      <div class="sg">${swatches
        .map(
          ([label, token, usage]) =>
            `<div><div class="sw" style="background:var(${token})"></div><b>${label}</b><div class="mu" style="font-size:12px">${token} · ${usage}</div></div>`
        )
        .join("")}</div>
    </div>
    <div class="pn sec">
      <h3>Kiểu chữ: Geist, số dùng tabular</h3>
      <h1>Tiêu đề trang 20/600</h1>
      <h2>Tiêu đề khối 15/600</h2>
      <div>Nội dung 14/400, tiếng Việt: Ướt, Đồng, Hoàn tiền, Khách hủy</div>
      <div class="mu">Nhãn phụ 14/400 màu chữ phụ</div>
      <div class="kv num">135,000</div>
      <div class="num mu">110,000 · 25,000 · 67,500 · 576,420 (cột số thẳng hàng)</div>
    </div>
    <div class="pn sec">
      <h3>Nút, trạng thái, ô nhập</h3>
      <div class="row">
        <button class="btn pri" data-act="t-ok">Thanh toán</button>
        <button class="btn" data-act="t-ok">Lưu nháp</button>
        <button class="btn gh" data-act="t-dg">Hủy</button>
        <button class="btn dg" data-act="t-dg">Xóa hóa đơn</button>
      </div>
      <div class="row">
        <span class="chip ok">Đã thanh toán đủ</span>
        <span class="chip act">Thanh toán một phần</span>
        <span class="chip ac">Thanh toán dư</span>
        <span class="chip dg">Còn nợ</span>
        <span class="chip">Nháp</span>
      </div>
    </div>
    <div class="pn sec">
      <h3>Kiểm tra nhanh logic lõi (ES Modules)</h3>
      ${tests
        .map(
          ([name, pass]) =>
            `<div class="t"><span class="chip ${pass ? "ok" : "dg"}">${pass ? "Đạt" : "Lỗi"}</span><span>${name}</span></div>`
        )
        .join("")}
      <p class="mu" style="font-size:12px">Bộ kiểm thử đầy đủ nằm tại <code>tests/test-runner.html</code> và <code>tests/business-logic.test.js</code>.</p>
    </div>`
  );
}
