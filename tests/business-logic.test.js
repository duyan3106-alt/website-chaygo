import {
  calcInvoice,
  calcInvoiceSummary,
  getInvoiceStatus,
  calcPrice,
  roundToNearestThousand,
  getStockStatus,
  canDeleteInvoice,
  calcProfitShares,
} from "../js/core/calculations.js";
import { crc16, isBankConfigured, buildVietQRPayload } from "../js/core/vietqr.js";
import { parseAddress } from "../js/core/address-parser.js";
import {
  buildLedger,
  calcAccountBalance,
  calcCapitalBalance,
  calcTotalCash,
  calcPeriodMetrics,
  calcDistribution,
  isPeriodLocked,
  runIntegrityChecks,
} from "../js/core/ledger.js";
import { normalizeDatabase } from "../js/db/local-adapter.js";
import { isWhitelistedAdminEmail, evaluatePasswordChecks, validateNewPassword } from "../js/core/password-policy.js";
import {
  hasInvoiceDeposit,
  createLocalResetRequest,
  approveLocalResetRequest,
  rejectLocalResetRequest,
  cancelLocalResetRequest,
} from "../js/core/reset-service.js";
import { syncInvoiceInventory } from "../js/core/inventory.js";
import { esc } from "../js/utils.js";
import { renderAdminAvatar } from "../js/ui/avatar.js";
import { pushNotification, getNotificationsForUser, getUnreadNotificationCount, markNotificationRead } from "../js/core/notifications.js";

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, pass: true });
  } catch (err) {
    results.push({ name, pass: false, error: err.message });
  }
}

function assertEqual(actual, expected, msg = "") {
  if (actual !== expected) {
    throw new Error(`${msg ? msg + ": " : ""}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assert(cond, msg = "Assertion failed") {
  if (!cond) throw new Error(msg);
}

// 1. Tính tổng hóa đơn, giảm giá, phụ phí
test("Tính tổng hóa đơn chuẩn (110,000 + ship 25,000 = 135,000)", () => {
  const r = calcInvoice({ items: [{ q: 1, p: 110000 }], ship: 25000 });
  assertEqual(r.total, 135000);
  assertEqual(r.out, 135000);
});

test("Tính giảm giá phần trăm + phụ phí, không bao giờ âm", () => {
  const r1 = calcInvoice({ items: [{ q: 2, p: 100000 }], pct: 10, ship: 25000, chg: 15000 });
  assertEqual(r1.sub, 200000);
  assertEqual(r1.d, 20000);
  assertEqual(r1.total, 220000);

  const r2 = calcInvoice({ items: [{ q: 1, p: 5000 }], disc: 20000 });
  assertEqual(r2.total, 0);
});

// 2. Đặt cọc, số dư còn lại, thanh toán nhiều lần, thanh toán dư
test("Đặt cọc 50%, thanh toán nhiều lần & COD chờ thu", () => {
  const inv = {
    st: "saved",
    ord: "Đã order",
    items: [{ q: 1, p: 110000 }],
    ship: 25000,
    chg: [],
    costs: [],
    pays: [
      { id: 1, at: 1, a: 67500, m: "bank", st: "ok" },
      { id: 2, at: 2, a: 67500, m: "cod", st: "pending" },
    ],
    refunds: [],
  };
  const c = calcInvoiceSummary(inv);
  assertEqual(c.total, 135000);
  assertEqual(c.paid, 67500, "COD chờ thu không tính vào tiền đã thu");
  assertEqual(c.cod, 67500);
  assertEqual(c.out, 67500);
  assertEqual(getInvoiceStatus(inv)[0], "Thanh toán một phần");
});

test("Thanh toán dư (overpayment) tính chính xác số tiền thừa", () => {
  const inv = {
    st: "saved",
    ord: "Đã order",
    items: [{ q: 1, p: 100000 }],
    ship: 25000,
    chg: [],
    costs: [],
    pays: [{ id: 1, at: 1, a: 150000, m: "bank", st: "ok" }],
    refunds: [],
  };
  const c = calcInvoiceSummary(inv);
  assertEqual(c.total, 125000);
  assertEqual(c.out, 0);
  assertEqual(c.overpaid, 25000);
  assertEqual(getInvoiceStatus(inv)[0], "Thanh toán dư");
});

// 3. Hoàn tiền & hủy đơn
test("Hoàn tiền và hóa đơn bị hủy", () => {
  const inv = {
    st: "saved",
    ord: "Khách hủy",
    items: [{ q: 1, p: 200000 }],
    ship: 25000,
    chg: [],
    costs: [],
    pays: [{ id: 1, at: 1, a: 100000, m: "bank", st: "ok" }],
    refunds: [{ id: 2, at: 2, a: 100000, m: "bank", reason: "Khách hủy" }],
  };
  const c = calcInvoiceSummary(inv);
  assertEqual(c.paid, 0);
  assertEqual(c.out, 0);
  assertEqual(c.overpaid, 0);
  assertEqual(getInvoiceStatus(inv)[0], "Đã hoàn tiền");
});

// 4. Quy tắc xóa hóa đơn
test("Chỉ cho xóa hóa đơn chưa cọc, chưa đặt hàng, chưa giao dịch liên kết", () => {
  const clean = { id: "HD-1", st: "saved", ord: "Chưa đặt hàng", pays: [], refunds: [], tb: [] };
  assertEqual(canDeleteInvoice(clean, []), "");

  const hasPay = { ...clean, pays: [{ id: 1, a: 50000, st: "ok" }] };
  assert(canDeleteInvoice(hasPay, []).length > 0);
  assert(canDeleteInvoice(clean, [{ inv: "HD-1" }]).length > 0);

  const hasOrder = { ...clean, tb: [{ id: 1, no: "PDD-1", platform: "Pinduoduo", amt: 80000 }] };
  assert(canDeleteInvoice(hasOrder, []).length > 0);
});

// 5. Tính giá order theo công thức mới [(Giá + 1 CNY) × 4,100 + 12,000] × (1 + lợi nhuận), làm tròn hàng nghìn
test("Công thức tính giá mới: 10 CNY (30% & 40%) và làm tròn đến hàng nghìn VNĐ", () => {
  const r30 = calcPrice({ price: 10, addCny: 1, rate: 4100, fixedFee: 12000, mk: 30 });
  assertEqual(r30.effectiveCny, 11);
  assertEqual(r30.conv, 45100);
  assertEqual(r30.cost, 57100);
  assertEqual(r30.sell, 74230);
  assertEqual(r30.roundedSell, 74000);

  const r40 = calcPrice({ price: 10, addCny: 1, rate: 4100, fixedFee: 12000, mk: 40 });
  assertEqual(r40.cost, 57100);
  assertEqual(r40.sell, 79940);
  assertEqual(r40.roundedSell, 80000);

  // Quy tắc làm tròn đến hàng nghìn gần nhất
  assertEqual(roundToNearestThousand(288686), 289000);
  assertEqual(roundToNearestThousand(288400), 288000);
  assertEqual(roundToNearestThousand(288500), 289000);
});

// 6. VietQR (không hardcode bank, không ghi đè nội dung chuyển khoản)
test("VietQR CRC16-CCITT & kiểm tra cấu hình ngân hàng trống", () => {
  assertEqual(crc16("123456789"), "29B1");
  assertEqual(isBankConfigured({ bank: "", bin: "", acc: "", holder: "" }), false);
  const bank = { bank: "Vietcombank", bin: "970436", acc: "1234567890", holder: "TEST USER" };
  assertEqual(isBankConfigured(bank), true);
  const qr = buildVietQRPayload(bank, 67500);
  assert(qr.includes("970436"), "Phải chứa BIN");
  assert(qr.includes("1234567890"), "Phải chứa STK");
  assert(qr.includes("540567500"), "Phải chứa số tiền 67500");
  assert(!qr.slice(0, -8).includes("620") && qr.endsWith(crc16(qr.slice(0, -4))), "VietQR có CRC hợp lệ và không chứa tag 62");
});

// 7. Phân tích địa chỉ
test("Phân tích địa chỉ 3 dòng với +84", () => {
  const a = parseAddress("Tên: Lan Anh\nSĐT: +84 901 234 567\nĐC: 123 Nguyễn Trãi, Q1");
  assertEqual(a.name, "Lan Anh");
  assertEqual(a.ph, "0901234567");
  assertEqual(a.addr, "123 Nguyễn Trãi, Q1");
  assertEqual(a.flags.length, 0);
});

// 8. Sổ cái, lợi nhuận, dự phòng 650k & chia lợi nhuận 3 admin
test("Sổ cái đa sàn (Pinduoduo/Taobao), dự phòng 650,000 VND & chia lợi nhuận", () => {
  const ts = Date.parse("2026-11-15T12:00:00+07:00");
  const db = normalizeDatabase({
    seq: 2,
    acc: [
      { id: "bank", n: "Ngân hàng", open: 650000 },
      { id: "cash", n: "Tiền mặt", open: 0 },
    ],
    inv: [
      {
        id: "261115-ABCD-001",
        at: ts,
        recvAt: ts,
        st: "saved",
        ord: "Khách đã nhận hàng",
        cust: { id: 1, n: "Khách A" },
        items: [{ pid: 1, n: "Áo", q: 1, p: 500000, cost: 200000 }],
        ship: 25000,
        chg: [],
        costs: [],
        pays: [{ id: 10, at: ts, a: 525000, m: "bank", st: "ok", by: "Admin 1" }],
        refunds: [],
        tb: [{ id: 20, platform: "Pinduoduo", no: "PDD-999", seller: "Shop PDD", date: "2026-11-10", amt: 225000, tracks: [] }],
      },
    ],
    ft: [],
    cap: [],
    dist: [],
    target: 650000,
    ratio: [33.3333, 33.3333, 33.3334],
  });

  const ledger = buildLedger(db, db.adm);
  const cash = calcTotalCash(db, ledger);
  // 650,000 mở đầu + 525,000 thu - 225,000 mua PDD = 950,000
  assertEqual(cash, 950000);

  const metrics = calcPeriodMetrics(db, ledger, "2026-11");
  assertEqual(metrics.rev, 525000);
  assertEqual(metrics.cogs, 225000);
  assertEqual(metrics.profit, 300000);

  const dist = calcDistribution(db, ledger, "2026-11");
  // Quỹ đang 950k, giữ lại 650k -> chia đủ 300k
  assertEqual(dist.dd, 300000);
  assertEqual(dist.block, "");
  assertEqual(dist.sh[0] + dist.sh[1] + dist.sh[2], 300000);

  const checks = runIntegrityChecks(db, ledger);
  assert(checks.every((c) => c[1] === true), "Toàn vẹn dữ liệu phải đạt 100%");
});

test("Chia lợi nhuận 3 admin không mất đồng lẻ", () => {
  const sh = calcProfitShares(100000, [33.3333, 33.3333, 33.3334]);
  assertEqual(sh[0] + sh[1] + sh[2], 100000);
});


// 9. Phase 2: Đa sàn (Pinduoduo, Taobao, sàn khác) & vận đơn có chọn sàn riêng
test("Chuẩn hóa và lưu sàn mua hàng trên cả đơn mua và từng mã vận đơn", () => {
  const db = normalizeDatabase({
    seq: 2,
    inv: [
      {
        id: "261201-PDD1-001",
        at: Date.now(),
        st: "saved",
        ord: "Đã order",
        cust: { id: 1, n: "Khách lẻ" },
        items: [{ pid: 1, n: "Túi", q: 1, p: 200000 }],
        ship: 25000,
        pays: [],
        tb: [
          {
            id: 1,
            platform: "Pinduoduo",
            no: "PDD-888",
            seller: "Shop PDD",
            date: "2026-12-01",
            amt: 120000,
            tracks: [{ no: "ZTO123456", platform: "Pinduoduo", car: "ZTO", st: "Đang vận chuyển" }],
          },
          {
            id: 2,
            platform: "Olive Young",
            no: "OY-101",
            seller: "Olive Young KR",
            date: "2026-12-01",
            amt: 90000,
            tracks: [{ no: "KR999888", platform: "Olive Young", car: "EMS", st: "Đang vận chuyển" }],
          },
        ],
      },
    ],
  });
  const ledger = buildLedger(db, db.adm);
  assertEqual(db.inv[0].tb[0].platform, "Pinduoduo");
  assertEqual(db.inv[0].tb[0].tracks[0].platform, "Pinduoduo");
  assertEqual(db.inv[0].tb[1].platform, "Olive Young");
  assert(ledger.some((e) => e.cat === "Mua hàng Pinduoduo" && e.amt === 120000));
  assert(ledger.some((e) => e.cat === "Mua hàng Olive Young" && e.amt === 90000));
});

// 10. Phase 2: Thanh toán dư sau khi sửa hóa đơn giảm tổng & hoàn đúng tiền thừa
test("Sửa hóa đơn đã thu tiền làm giảm tổng → tự tính tiền thừa và hoàn tiền dư", () => {
  const inv = {
    st: "saved",
    ord: "Đã order",
    items: [{ q: 1, p: 150000 }],
    ship: 25000,
    chg: [],
    costs: [],
    pays: [{ id: 1, at: 1, a: 200000, m: "bank", st: "ok" }],
    refunds: [],
  };
  const beforeRefund = calcInvoiceSummary(inv);
  assertEqual(beforeRefund.total, 175000);
  assertEqual(beforeRefund.out, 0);
  assertEqual(beforeRefund.overpaid, 25000);
  assertEqual(getInvoiceStatus(inv)[0], "Thanh toán dư");

  inv.refunds.push({ id: 2, at: 2, a: 25000, m: "bank", reason: "Hoàn tiền thanh toán dư" });
  const afterRefund = calcInvoiceSummary(inv);
  assertEqual(afterRefund.paid, 175000);
  assertEqual(afterRefund.overpaid, 0);
  assertEqual(afterRefund.out, 0);
});

// 11. Phase 2: Cọc 0%, 30%, 50%, 100% và COD
test("Tính đúng các mức cọc 0%, 30%, 50%, 100% và đối soát COD", () => {
  const total = 200000;
  assertEqual(Math.round((total * 0) / 100), 0);
  assertEqual(Math.round((total * 30) / 100), 60000);
  assertEqual(Math.round((total * 50) / 100), 100000);
  assertEqual(Math.round((total * 100) / 100), 200000);

  const inv = {
    st: "saved",
    ord: "Đã gửi ĐVVC",
    items: [{ q: 1, p: 175000 }],
    ship: 25000,
    chg: [],
    costs: [],
    pays: [{ id: 1, at: 1, a: 200000, m: "cod", st: "pending" }],
    refunds: [],
  };
  assertEqual(calcInvoiceSummary(inv).paid, 0);
  assertEqual(calcInvoiceSummary(inv).cod, 200000);
  assertEqual(getInvoiceStatus(inv)[0], "COD chờ thu");

  // Đối soát COD -> chuyển sang tiền thực thu
  inv.pays[0].st = "ok";
  assertEqual(calcInvoiceSummary(inv).paid, 200000);
  assertEqual(calcInvoiceSummary(inv).cod, 0);
  assertEqual(getInvoiceStatus(inv)[0], "Đã thanh toán đủ");
});


// 12. Phase 3: Đảo bút toán thủ công triệt tiêu đúng dòng tiền & giữ nguyên bản gốc
test("Đảo bút toán thủ công giữ nguyên gốc và triệt tiêu tác động tài chính", () => {
  const ts = Date.parse("2026-12-02T12:00:00+07:00");
  const db = normalizeDatabase({
    seq: 1,
    acc: [
      { id: "bank", n: "Ngân hàng", open: 1000000 },
      { id: "cash", n: "Tiền mặt", open: 0 },
    ],
    inv: [],
    ft: [
      { id: "M1", at: ts, dir: -1, cat: "Đóng gói", amt: 50000, acct: "bank", d: "Mua túi gói", by: "Admin 1", k: "op", rvd: 1 },
      { id: "M2", at: ts, dir: 1, cat: "Đảo: Đóng gói", bc: "Đóng gói", amt: 50000, acct: "bank", d: "Nhập nhầm", by: "Admin 1", k: "op", rev: "M1" },
    ],
    cap: [],
    dist: [],
  });
  const ledger = buildLedger(db, db.adm);
  assertEqual(calcTotalCash(db, ledger), 1000000);
  assertEqual(calcPeriodMetrics(db, ledger, "2026-12").opx, 0);
});

// 13. Phase 3: Chuyển quỹ nội bộ & góp vốn không làm thay đổi doanh thu/lợi nhuận
test("Chuyển quỹ nội bộ và góp vốn chỉ đổi quỹ/vốn, không tính là doanh thu hay lợi nhuận", () => {
  const ts = Date.parse("2026-12-02T12:00:00+07:00");
  const db = normalizeDatabase({
    seq: 1,
    acc: [
      { id: "bank", n: "Ngân hàng", open: 500000 },
      { id: "cash", n: "Tiền mặt", open: 100000 },
    ],
    inv: [],
    ft: [
      { id: "X1a", at: ts, dir: -1, cat: "Chuyển quỹ", amt: 200000, acct: "bank", k: "xfer" },
      { id: "X1b", at: ts, dir: 1, cat: "Chuyển quỹ", amt: 200000, acct: "cash", k: "xfer" },
    ],
    cap: [
      { id: "V1", at: ts, adm: 1, amt: 1000000, acct: "bank", kind: "in", by: "Admin 1" },
      { id: "V2", at: ts, adm: 1, amt: 300000, acct: "bank", kind: "out", note: "Rút bớt", by: "Admin 1" },
    ],
    dist: [],
  });
  const ledger = buildLedger(db, db.adm);
  assertEqual(calcAccountBalance(db, ledger, "bank"), 1000000);
  assertEqual(calcAccountBalance(db, ledger, "cash"), 300000);
  assertEqual(calcTotalCash(db, ledger), 1300000);
  assertEqual(calcCapitalBalance(db, 1), 700000);
  const m = calcPeriodMetrics(db, ledger, "2026-12");
  assertEqual(m.rev, 0);
  assertEqual(m.profit, 0);
});

// 14. Phase 3: Quy tắc giữ quỹ tối thiểu 650,000 VND & khóa kỳ sau khi chia lợi nhuận
test("Chia lợi nhuận đảm bảo giữ lại tối thiểu 650,000 VND và khóa kỳ sau chốt", () => {
  const ts = Date.parse("2026-12-05T12:00:00+07:00");
  const db = normalizeDatabase({
    seq: 2,
    acc: [
      { id: "bank", n: "Ngân hàng", open: 300000 },
      { id: "cash", n: "Tiền mặt", open: 0 },
    ],
    inv: [
      {
        id: "261205-TEST-001",
        at: ts,
        recvAt: ts,
        st: "saved",
        ord: "Khách đã nhận hàng",
        cust: { id: 1, n: "Khách B" },
        items: [{ pid: 1, n: "Áo", q: 1, p: 500000, cost: 200000 }],
        ship: 0,
        chg: [],
        costs: [],
        pays: [{ id: 1, at: ts, a: 500000, m: "bank", st: "ok" }],
        refunds: [],
        tb: [{ id: 2, platform: "Taobao", no: "TB-1", seller: "Shop TB", date: "2026-12-03", amt: 200000, tracks: [] }],
      },
    ],
    ft: [],
    cap: [],
    dist: [],
    target: 650000,
    ratio: [33.3333, 33.3333, 33.3334],
  });
  // Quỹ hiện tại: 300k + 500k - 200k = 600k < 650k -> toàn bộ lợi nhuận 300k phải giữ lại để đạt 650k
  const ledger = buildLedger(db, db.adm);
  const dist1 = calcDistribution(db, ledger, "2026-12");
  assertEqual(dist1.cash, 600000);
  assertEqual(dist1.m.profit, 300000);
  assertEqual(dist1.dd, 0);
  assert(dist1.block.length > 0, "Phải chặn chia khi chưa đạt mốc giữ 650,000");

  // Đánh dấu đã chốt kỳ
  db.dist.push({ id: "D1", at: ts, period: "2026-12", profit: 300000, retain: 300000, distr: 0, shares: [0, 0, 0], by: "Admin 1" });
  assertEqual(isPeriodLocked(db, "2026-12"), true);
});


// 15. Phase 4: Kiểm tra quyền 3 admin & chặn email ngoài danh sách
test("Whitelist chỉ cho phép đúng 3 email admin hoạt động", () => {
  const db = normalizeDatabase(null);
  assertEqual(db.adm.length, 3);
  assertEqual(isWhitelistedAdminEmail("duyan3112@gmail.com", db.adm), true);
  assertEqual(isWhitelistedAdminEmail("HOANGTRANTHUHAVT@gmail.com", db.adm), true);
  assertEqual(isWhitelistedAdminEmail("thaobyvy3010@gmail.com", db.adm), true);
  assertEqual(isWhitelistedAdminEmail("khachhang@gmail.com", db.adm), false);

  // Khi 1 admin bị tắt -> không còn quyền
  db.adm[2].st = "off";
  assertEqual(isWhitelistedAdminEmail("thaobyvy3010@gmail.com", db.adm), false);
});

// 16. Quy tắc 5 điều kiện mật khẩu mới (chữ hoa, thường, số, ký tự đặc biệt, >= 8 ký tự)
test("Kiểm tra 5 điều kiện đổi mật khẩu lần đầu & trạng thái từng điều kiện", () => {
  assert(validateNewPassword("Ab1@xyz", "Ab1@xyz", "OldPass1@").length > 0, "Phải từ 8 ký tự");
  assert(validateNewPassword("alllower1@", "alllower1@", "OldPass1@").length > 0, "Phải có chữ hoa");
  assert(validateNewPassword("ALLUPPER1@", "ALLUPPER1@", "OldPass1@").length > 0, "Phải có chữ thường");
  assert(validateNewPassword("NoNumber@", "NoNumber@", "OldPass1@").length > 0, "Phải có chữ số");
  assert(validateNewPassword("NoSpecial1A", "NoSpecial1A", "OldPass1@").length > 0, "Phải có ký tự đặc biệt");
  assert(validateNewPassword("OldPass1@", "OldPass1@", "OldPass1@").length > 0, "Không trùng mật khẩu cũ");
  assert(validateNewPassword("Chaygo@2026", "Mismatch@2026", "OldPass1@").length > 0, "Xác nhận phải khớp");

  const ok = evaluatePasswordChecks("Chaygo@2026", "Chaygo@2026", "OldPass1@");
  assertEqual(ok.minLength, true);
  assertEqual(ok.hasUpper, true);
  assertEqual(ok.hasLower, true);
  assertEqual(ok.hasNumber, true);
  assertEqual(ok.hasSpecial, true);
  assertEqual(ok.matchesConfirm, true);
  assertEqual(ok.allValid, true);
  assertEqual(validateNewPassword("Chaygo@2026", "Chaygo@2026", "OldPass1@"), "");
});


// 17. Tồn kho âm & tự động cập nhật tồn kho bất biến lặp (idempotent)
test("Tồn kho 10 bán 12 -> -2; nháp không trừ; tải lại không trừ lặp; sửa chỉ cập nhật chênh lệch; hủy hoàn kho", () => {
  const dbData = {
    prod: [{ id: 1, n: "Túi mini", stock: 10, min: 2, deleted: false }],
    mv: [],
  };

  // 1) Hóa đơn nháp KHÔNG trừ kho
  const draftInv = {
    id: "NHAP-1",
    st: "draft",
    ord: "Chưa đặt hàng",
    items: [{ pid: 1, n: "Túi mini", q: 12, p: 110000 }],
  };
  syncInvoiceInventory(dbData, draftInv, "Duy An");
  assertEqual(dbData.prod[0].stock, 10, "Hóa đơn nháp không được trừ kho");

  // 2) Xác nhận bán 12 khi tồn 10 -> tồn kho = -2 (cho phép âm)
  const savedInv = {
    id: "261202-TEST-001",
    st: "saved",
    ord: "Chưa đặt hàng",
    items: [{ pid: 1, n: "Túi mini", q: 12, p: 110000 }],
  };
  syncInvoiceInventory(dbData, savedInv, "Duy An");
  assertEqual(dbData.prod[0].stock, -2, "10 - 12 phải bằng -2");
  assertEqual(getStockStatus(dbData.prod[0])[0], "Âm kho");

  // 3) Gọi lại / tải lại trang -> tuyệt đối KHÔNG trừ thêm
  syncInvoiceInventory(dbData, savedInv, "Duy An");
  assertEqual(dbData.prod[0].stock, -2, "Không được trừ lặp lại");

  // 4) Sửa số lượng từ 12 xuống 9 -> chỉ hoàn chênh lệch +3 (tồn từ -2 lên +1)
  savedInv.items[0].q = 9;
  syncInvoiceInventory(dbData, savedInv, "Duy An");
  assertEqual(dbData.prod[0].stock, 1, "Sửa SL 12 -> 9 phải cập nhật chênh lệch +3 thành 1");

  // 5) Hủy hóa đơn -> hoàn lại đúng 9 đã trừ (tồn về lại 10)
  savedInv.ord = "Khách hủy";
  syncInvoiceInventory(dbData, savedInv, "Duy An");
  assertEqual(dbData.prod[0].stock, 10, "Hủy đơn phải hoàn đủ tồn về 10");
  assert(dbData.mv.length >= 3, "Phải lưu lịch sử điều chỉnh tồn kho");
});

// 18. Xóa mềm khách hàng & sản phẩm bảo toàn lịch sử hóa đơn cũ
test("Xóa mềm khách hàng và sản phẩm không làm mất lịch sử hóa đơn cũ", () => {
  const db = normalizeDatabase(null);
  db.cust[1].deleted = true;
  db.prod[0].deleted = true;
  const activeCust = db.cust.filter((c) => !c.deleted);
  const activeProd = db.prod.filter((p) => !p.deleted && !p.arch);
  assert(!activeCust.some((c) => c.id === 2), "Khách đã xóa mềm không hiện ở danh sách hoạt động");
  assert(!activeProd.some((p) => p.id === 1), "SP đã xóa mềm không hiện khi tạo hóa đơn mới");
  // Hóa đơn cũ vẫn giữ nguyên tên, giá bán, giá vốn của SP id=1
  assertEqual(db.inv[0].items[0].n, "Túi mini");
  assertEqual(db.inv[0].items[0].p, 110000);
  assertEqual(db.inv[0].items[0].cost, 76000);
});


// 19. Reset Data đồng thuận 3/3 Admin: chặn tạo trùng, chặn tự xác nhận thay, giữ hóa đơn có cọc, xóa kho & hóa đơn chưa cọc
test("Quy trình Reset Data 3/3 Admin: đồng thuận, chống tự duyệt, giữ HĐ có cọc, giữ Admin & avatar", () => {
  const db = normalizeDatabase(null);
  // Gán avatar tùy chỉnh riêng cho Admin 1, không ảnh hưởng Admin 2 & 3
  db.adm[0].avatar = "data:image/webp;base64,CUSTOM_A1";
  assertEqual(db.adm[1].avatar, "");
  assertEqual(db.adm[2].avatar, "");

  // Thêm 1 hóa đơn chưa thu cọc & 1 hóa đơn nháp bên cạnh hóa đơn mẫu đã thu cọc 67,500
  const now = Date.now();
  db.inv.push(
    {
      id: "HD-UNPAID",
      at: now,
      st: "saved",
      ord: "Chưa đặt hàng",
      cust: db.cust[1],
      items: [{ pid: 2, n: "Ví da nhỏ", q: 1, p: 185000 }],
      ship: 25000,
      chg: [],
      costs: [],
      pays: [],
      refunds: [],
      tb: [],
      log: [],
    },
    {
      id: "NHAP-99",
      at: now,
      st: "draft",
      ord: "Chưa đặt hàng",
      cust: db.cust[2],
      items: [{ pid: 3, n: "Kẹp tóc", q: 2, p: 45000 }],
      ship: 25000,
      chg: [],
      costs: [],
      pays: [],
      refunds: [],
      tb: [],
      log: [],
    }
  );
  assertEqual(hasInvoiceDeposit(db.inv[0]), true, "HĐ mẫu đã thu 67,500 phải được giữ lại");
  assertEqual(hasInvoiceDeposit(db.inv[1]), false, "HĐ chưa thu cọc phải bị xóa");
  assertEqual(hasInvoiceDeposit(db.inv[2]), false, "HĐ nháp phải bị xóa");

  // Bước 1: Admin 1 khởi tạo yêu cầu (1/3)
  const req = createLocalResetRequest(db, db.adm[0], now);
  assertEqual(req.status, "pending");
  assertEqual(req.approvals.length, 1);

  // Chặn tạo yêu cầu thứ 2 đồng thời
  let dupBlocked = false;
  try { createLocalResetRequest(db, db.adm[1], now + 1000); } catch (_) { dupBlocked = true; }
  assert(dupBlocked, "Không được phép tạo nhiều yêu cầu Reset đồng thời");

  // Chặn Admin 1 tự xác nhận thay Admin khác
  let selfBlocked = false;
  try { approveLocalResetRequest(db, req.id, db.adm[0], now + 2000); } catch (_) { selfBlocked = true; }
  assert(selfBlocked, "Admin khởi tạo không được xác nhận lần 2");

  // Admin 2 xác nhận (2/3) — chưa thực thi Reset
  const step2 = approveLocalResetRequest(db, req.id, db.adm[1], now + 3000);
  assertEqual(step2.executed, false);
  assertEqual(step2.request.approvals.length, 2);
  assertEqual(db.inv.length, 3, "Chưa đủ 3/3 nên chưa xóa dữ liệu");

  // Admin 3 xác nhận (3/3) — thực thi Reset nguyên tử
  const step3 = approveLocalResetRequest(db, req.id, db.adm[2], now + 4000);
  assertEqual(step3.executed, true);
  assertEqual(step3.request.status, "completed");

  const after = step3.nextData;
  assertEqual(after.inv.length, 1, "Chỉ giữ lại đúng 1 hóa đơn đã thu tiền cọc");
  assertEqual(after.inv[0].id, "261122-19RJ-002");
  assertEqual(after.inv[0].items[0].n, "Túi mini");
  assertEqual(calcInvoiceSummary(after.inv[0]).paid, 67500);
  assertEqual(calcInvoiceSummary(after.inv[0]).out, 67500);
  assertEqual(after.prod.length, 0, "Dữ liệu kho hàng được làm mới");
  assertEqual(after.mv.length, 0, "Lịch sử tồn kho được làm mới");
  assertEqual(after.adm.length, 3, "Giữ nguyên 3 tài khoản Admin");
  assertEqual(after.adm[0].avatar, "data:image/webp;base64,CUSTOM_A1", "Giữ nguyên avatar tùy chỉnh của Admin 1");
  assertEqual(after.cfg.cny, 4100, "Giữ nguyên thiết lập hệ thống");
});

// 20. Từ chối & hủy yêu cầu Reset trước khi đủ 3 xác nhận
test("Từ chối hoặc hủy yêu cầu Reset giữ nguyên toàn bộ dữ liệu và cho phép tạo yêu cầu mới sau đó", () => {
  const db = normalizeDatabase(null);
  const now = Date.now();
  const r1 = createLocalResetRequest(db, db.adm[0], now);
  rejectLocalResetRequest(db, r1.id, db.adm[1], "Chưa đối soát xong", now + 1000);
  assertEqual(r1.status, "rejected");

  const r2 = createLocalResetRequest(db, db.adm[0], now + 2000);
  cancelLocalResetRequest(db, r2.id, db.adm[0], "Hủy nhầm", now + 3000);
  assertEqual(r2.status, "cancelled");
  assertEqual(db.prod.length, 5, "Dữ liệu sản phẩm vẫn nguyên vẹn");
});


// 21. Phase 6: Kiểm tra dữ liệu sau khi lưu & tải lại trang (JSON round-trip + normalizeDatabase)
test("Dữ liệu hóa đơn, tồn kho âm, avatar & cài đặt giữ nguyên sau khi lưu và tải lại trang", () => {
  const original = normalizeDatabase(null);
  original.adm[0].avatar = "data:image/webp;base64,TEST_AVATAR_A1";
  original.prod[0].stock = -3;
  original.inv.push({
    id: "261202-RELD-009",
    at: Date.now(),
    st: "saved",
    ord: "Đã order",
    cust: original.cust[1],
    items: [{ pid: 1, n: "Túi mini", q: 4, p: 110000, cost: 76000 }],
    ship: 25000,
    pct: 0,
    disc: 0,
    chg: [],
    costs: [],
    pays: [{ id: "P99", at: Date.now(), a: 200000, m: "bank", st: "ok", by: "Duy An" }],
    refunds: [],
    tb: [{ id: "TB9", platform: "Pinduoduo", no: "PDD-RELOAD", seller: "Shop", date: "2026-12-02", amt: 150000, tracks: [] }],
    stockDeducted: { "1": 4 },
    log: [],
    by: "Duy An",
  });

  // Giả lập chu kỳ localStorage.setItem -> reload -> localStorage.getItem -> normalizeDatabase
  const serialized = JSON.stringify(original);
  const reloaded = normalizeDatabase(JSON.parse(serialized));

  assertEqual(reloaded.inv.length, original.inv.length);
  assertEqual(reloaded.prod[0].stock, -3, "Tồn kho âm không được tự đưa về 0 sau reload");
  assertEqual(reloaded.adm[0].avatar, "data:image/webp;base64,TEST_AVATAR_A1");
  assertEqual(reloaded.adm[1].avatar, "", "Avatar Admin 2 không bị ảnh hưởng");

  // Đảm bảo chạy lại syncInvoiceInventory sau reload không trừ kho thêm lần nữa
  const reloadedInv = reloaded.inv.find((i) => i.id === "261202-RELD-009");
  syncInvoiceInventory(reloaded, reloadedInv, "Duy An");
  assertEqual(reloaded.prod[0].stock, -3, "Tải lại trang không trừ kho lặp lại");

  const ledger = buildLedger(reloaded, reloaded.adm);
  const checks = runIntegrityChecks(reloaded, ledger);
  assert(checks.every((c) => c[1] === true), "Toàn vẹn dữ liệu sau reload đạt 100%");
});

// 22. Phase 6: Avatar mặc định không dùng số thứ tự & hiển thị độc lập từng Admin
test("Avatar mặc định dùng SVG tối giản (không số 1/2/3) và tùy chỉnh độc lập từng Admin", () => {
  const htmlDefault = renderAdminAvatar({ id: 1, n: "Duy An", avatar: "" }, "lg");
  assert(htmlDefault.includes("<svg"), "Avatar mặc định phải render SVG trực tiếp");
  assert(!htmlDefault.includes(">1<"), "Không hiển thị số thứ tự làm avatar");

  const htmlCustom = renderAdminAvatar({ id: 1, n: "Duy An", avatar: "data:image/webp;base64,ABC" }, "lg");
  assert(htmlCustom.includes("<img") && htmlCustom.includes("data:image/webp;base64,ABC"), "Avatar tùy chỉnh phải render ảnh đã lưu");
});

// 23. Phase 6: Chống XSS cơ bản cho mọi chuỗi nhập liệu
test("Escape HTML chống XSS đầy đủ cho ký tự đặc biệt", () => {
  const payload = `<img src=x onerror="alert(1)"> & 'test'`;
  const safe = esc(payload);
  assert(!safe.includes("<img") && safe.includes("&lt;img") && safe.includes("&quot;") && safe.includes("&amp;"));
});


// 24. Phiếu yêu cầu: Thanh toán (trừ Ngân hàng), Góp vốn (cộng Ngân hàng + ghi vốn góp), Từ chối (giữ nguyên)
test("Phiếu yêu cầu: Thanh toán trừ Ngân hàng, Góp vốn cộng Ngân hàng, Từ chối giữ nguyên quỹ", () => {
  const db = normalizeDatabase({
    seq: 1,
    acc: [
      { id: "bank", n: "Ngân hàng", open: 1000000 },
      { id: "cash", n: "Tiền mặt", open: 200000 },
    ],
    inv: [],
    reqSlips: [
      {
        id: "REQ-1",
        senderId: 1,
        senderName: "Duy An",
        recipientIds: [2],
        recipientMode: "single",
        cat: "Hoàn tiền ứng mua hàng (đã tự trả trước)",
        baseCat: "Mua hàng",
        cny: 100,
        amt: 400000,
        acct: "bank",
        title: "Mua 100 tệ hàng cho khách",
        status: "pending",
        createdAt: Date.now(),
      },
      {
        id: "REQ-2",
        senderId: 1,
        senderName: "Duy An",
        recipientIds: [2, 3],
        recipientMode: "others",
        cat: "Hoàn tiền ứng mua hàng (đã tự trả trước)",
        baseCat: "Mua hàng",
        cny: 50,
        amt: 200000,
        acct: "bank",
        title: "Phiếu bị từ chối",
        status: "rejected",
        decidedBy: "Thu Hà",
        decidedAt: Date.now(),
        createdAt: Date.now(),
      },
    ],
  });

  // Khi REQ-1 đang pending và REQ-2 bị rejected -> quỹ Ngân hàng vẫn giữ nguyên 1,000,000
  assertEqual(calcAccountBalance(db, buildLedger(db, db.adm), "bank"), 1000000);

  // Thu Hà duyệt REQ-1 -> quỹ Ngân hàng tự động trừ 400,000 còn 600,000
  db.reqSlips[0].status = "approved";
  db.reqSlips[0].decidedBy = "Thu Hà";
  db.reqSlips[0].decidedAt = Date.now();
  const ledgerAfter = buildLedger(db, db.adm);
  assertEqual(calcAccountBalance(db, ledgerAfter, "bank"), 600000);
  assertEqual(calcTotalCash(db, ledgerAfter), 800000);
  const checks = runIntegrityChecks(db, ledgerAfter);
  assert(checks.every((c) => c[1] === true), "Toàn vẹn dữ liệu sau duyệt phiếu yêu cầu");
});

// 25. Thông báo đẩy phân quyền người nhận: gửi riêng Thu Hà chỉ Thu Hà nhận; gửi tất cả / đơn hàng thì tất cả nhận
test("Phân quyền thông báo đẩy: gửi riêng vs gửi tất cả & cập nhật vận đơn/đơn hàng", () => {
  const db = normalizeDatabase(null);

  // 1) Duy An gửi phiếu yêu cầu chỉ cho Thu Hà (id=2)
  const n1 = pushNotification(db, {
    type: "request_new",
    title: "Phiếu yêu cầu từ Duy An",
    body: "Mua 100 tệ (400k)",
    senderId: 1,
    senderName: "Duy An",
    recipientIds: [2],
  });
  assertEqual(getNotificationsForUser(db, 1).length, 0, "Duy An không nhận noti gửi riêng Thu Hà");
  assertEqual(getNotificationsForUser(db, 2).length, 1, "Thu Hà nhận noti");
  assertEqual(getNotificationsForUser(db, 3).length, 0, "Thảo Vy không nhận noti gửi riêng Thu Hà");
  assertEqual(getUnreadNotificationCount(db, 2), 1);

  // 2) Duy An cập nhật Đơn 12345: ABCXYZ đã cập nhật lên web ĐVVC -> tất cả đều nhận
  pushNotification(db, {
    type: "tracking_status",
    title: "Cập nhật vận đơn · ABCXYZ",
    body: "Duy An cập nhật Đơn 12345: ABCXYZ đã cập nhật lên web ĐVVC",
    senderId: 1,
    senderName: "Duy An",
    recipientIds: [1, 2, 3],
  });
  assertEqual(getNotificationsForUser(db, 1).length, 1);
  assertEqual(getNotificationsForUser(db, 2).length, 2);
  assertEqual(getNotificationsForUser(db, 3).length, 1);

  markNotificationRead(db, n1.id, 2);
  assertEqual(getUnreadNotificationCount(db, 2), 1);
});

export function getTestResults() {
  return results;
}

// Chạy trực tiếp bằng Node.js CLI
if (typeof process !== "undefined" && process.versions?.node) {
  const passed = results.filter((r) => r.pass).length;
  for (const r of results) {
    console.log(`${r.pass ? "PASS" : "FAIL"} | ${r.name}${r.error ? " -> " + r.error : ""}`);
  }
  console.log(`\nTotal: ${passed}/${results.length} passed`);
  if (passed !== results.length) process.exit(1);
}
