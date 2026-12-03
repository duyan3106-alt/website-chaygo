import { esc, fm, fmtT, downloadBlob, copyImageBlob } from "../utils.js";
import { calcInvoiceSummary, getInvoiceStatus } from "./calculations.js";
import { isBankConfigured, buildVietQRPayload, createQRMatrix, renderQRSvg } from "./vietqr.js";

/**
 * Một mô hình biên lai duy nhất phục vụ cả HTML preview và xuất ảnh PNG.
 */
export function buildReceiptModel(invoice, cfg, bank) {
  const c = calcInvoiceSummary(invoice);
  const isDepositDraft = invoice.billStage === "deposit_draft" || invoice.st === "draft";
  const isOfficialFinal = invoice.billStage === "official_final" || (invoice.st !== "draft" && c.out === 0 && c.paid > 0);
  const billTitle = isDepositDraft
    ? "HÓA ĐƠN THU CỌC (NHÁP)"
    : isOfficialFinal
    ? "BILL CHÍNH THỨC"
    : "BIÊN LAI";

  if (isDepositDraft) {
    const depNeed =
      invoice.depMode === "cod"
        ? c.total
        : invoice.depMode === "manual"
        ? Math.max(0, Number(invoice.depManual) || 0)
        : Math.round((c.total * (Number(invoice.dep) || 0)) / 100);
    const depLabel = invoice.depMode === "cod" ? "Cần thu (COD)" : `Cần cọc (${invoice.dep || 0}%)`;
    const rows = [
      ["title", cfg.name || "CHAYGO.ORDER"],
      ["cap", billTitle],
      ["sep"],
      ["kv", "Mã đơn", invoice.id || "(chờ ck)"],
      ["kv", "Khách hàng", invoice.cust?.n || "Khách lẻ"],
      ["sep"],
    ];
    (invoice.items || []).forEach((item) => {
      rows.push(["kv", `${item.q}× ${item.n}`, fm(item.q * item.p), "b"]);
      if (item.q > 1) {
        rows.push(["sub", `   @ ${fm(item.p)}`]);
      }
    });
    rows.push(
      ["sep"],
      ["big", "TỔNG TIỀN", fm(c.total)],
      ["kv", depLabel, fm(depNeed), "rd"],
      ["kv", "Trạng thái", c.paid > 0 ? "Đã nhận cọc" : "Chờ khách CK"],
      ["sep"]
    );
    if (depNeed > 0) {
      if (isBankConfigured(bank)) {
        rows.push(
          ["ctr", "QUÉT MÃ QR CỌC"],
          ["qr", buildVietQRPayload(bank, depNeed)],
          ["ctr", `${bank.bank || "Ngân hàng"} · ${bank.acc}`],
          ["ctr", bank.holder],
          ["sep"]
        );
      } else {
        rows.push(
          ["ctr", "CHƯA CẤU HÌNH TÀI KHOẢN NGÂN HÀNG"],
          ["ctr", "Vào Cài đặt > Ngân hàng & QR để tạo mã QR"],
          ["sep"]
        );
      }
    }
    rows.push(["ctr", cfg.footer || "CẢM ƠN QUÝ KHÁCH"]);
    return rows;
  }

  const rows = [
    ["title", cfg.name || "CHAYGO.ORDER"],
    ["cap", billTitle],
    ["sep"],
    ["kv", "Thời gian", fmtT(invoice.at || Date.now()).replace(", ", " · ")],
    ["kv", "Mã đơn", invoice.id || "(chưa lưu)"],
    ["kv", "Khách hàng", invoice.cust?.n || "Khách lẻ"],
    ["sep"],
  ];

  (invoice.items || []).forEach((item) => {
    rows.push(["kv", `${item.q}× ${item.n}`, fm(item.q * item.p), "b"]);
    if (item.q > 1) {
      rows.push(["sub", `   @ ${fm(item.p)}`]);
    }
  });

  rows.push(["sep"], ["kv", "Tạm tính", fm(c.sub)]);
  if (c.d) rows.push(["kv", "Giảm giá", `-${fm(c.d)}`]);
  if (invoice.ship) rows.push(["kv", "Phí ship", `+${fm(invoice.ship)}`]);
  (invoice.chg || []).forEach((x) => rows.push(["kv", x.n, `+${fm(x.a)}`]));

  rows.push(
    ["big", "TỔNG", fm(c.total)],
    ["kv", "Đã thu", fm(c.paid)],
    ["kv", "Còn lại", fm(c.out), c.out ? "rd" : "ok"]
  );

  if (c.overpaid > 0) {
    rows.push(["kv", "Tiền thừa (hoàn/cấn trừ)", fm(c.overpaid), "ok"]);
  }
  if (c.cod > 0) {
    rows.push(["kv", "COD chờ thu", fm(c.cod)]);
  }
  rows.push(["kv", "Trạng thái", getInvoiceStatus(invoice)[0]], ["sep"]);

  if (invoice.st !== "draft" && c.out > 0) {
    if (isBankConfigured(bank)) {
      rows.push(
        ["ctr", "QUÉT QR ĐỂ THANH TOÁN"],
        ["qr", buildVietQRPayload(bank, c.out)],
        ["ctr", `${bank.bank || "Ngân hàng"} · ${bank.acc}`],
        ["ctr", bank.holder],
        ["sep"]
      );
    } else {
      rows.push(
        ["ctr", "CHƯA CẤU HÌNH TÀI KHOẢN NGÂN HÀNG"],
        ["ctr", "Vào Cài đặt > Ngân hàng & QR để tạo mã QR"],
        ["sep"]
      );
    }
  }

  rows.push(["ctr", cfg.footer || "CẢM ƠN QUÝ KHÁCH"]);
  return rows;
}

export function renderReceiptHTML(rows) {
  return (
    `<div class="rv">` +
    rows
      .map((r) => {
        const [type, label, value, flag] = r;
        const tone = flag === "rd" || flag === "ok" ? flag : "";
        if (type === "title") {
          return `<div style="text-align:center;font-size:18px;font-weight:600">${esc(label)}</div>`;
        }
        if (type === "cap") {
          return `<div class="g" style="text-align:center;letter-spacing:.15em">${esc(label)}</div>`;
        }
        if (type === "sep") return `<div class="dt"></div>`;
        if (type === "qr") return renderQRSvg(label);
        if (type === "sub") {
          return `<div class="g" style="font-size:11px">${esc(label)}</div>`;
        }
        if (type === "ctr") {
          return `<div class="g" style="text-align:center;font-size:11px;letter-spacing:.08em">${esc(label)}</div>`;
        }
        if (type === "big") {
          return `<div class="rr" style="align-items:baseline"><b>${esc(label)}</b><span class="tt">${esc(value)}</span></div>`;
        }
        return `<div class="rr"><span class="${tone || (flag === "b" ? "" : "g")}">${esc(label)}</span><span class="${tone}">${esc(value)}</span></div>`;
      })
      .join("") +
    `</div>`
  );
}

export function renderReceiptPNG(rows) {
  const W = 640;
  const P = 48;
  const H = { title: 56, cap: 40, sep: 30, kv: 34, sub: 22, big: 64, ctr: 30, qr: 330 };
  const scale = 2;
  const height = rows.reduce((sum, r) => sum + (H[r[0]] || 30), P * 2);

  const canvas = document.createElement("canvas");
  canvas.width = W * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, height);

  const font = "'Geist Mono', ui-monospace, Menlo, monospace";
  let y = P;

  for (const r of rows) {
    const [type, label, value, flag] = r;
    const rowH = H[type] || 30;
    const cy = y + rowH / 2;
    ctx.textBaseline = "middle";

    if (type === "title") {
      ctx.fillStyle = "#222522";
      ctx.font = `600 30px ${font}`;
      ctx.textAlign = "center";
      ctx.fillText(String(label), W / 2, cy);
    } else if (type === "cap" || type === "ctr") {
      ctx.fillStyle = "#85847D";
      ctx.font = `400 ${type === "cap" ? 22 : 19}px ${font}`;
      ctx.textAlign = "center";
      ctx.fillText(String(label), W / 2, cy);
    } else if (type === "sep") {
      ctx.strokeStyle = "#bbb";
      ctx.setLineDash([2, 6]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(P, cy);
      ctx.lineTo(W - P, cy);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (type === "sub") {
      ctx.fillStyle = "#85847D";
      ctx.font = `400 17px ${font}`;
      ctx.textAlign = "left";
      ctx.fillText(String(label), P, cy - 4);
    } else if (type === "qr") {
      const q = createQRMatrix(label);
      const cell = Math.floor(280 / (q.n + 8));
      const ox = (W - cell * (q.n + 8)) / 2;
      const oy = cy - (cell * (q.n + 8)) / 2;
      ctx.fillStyle = "#000";
      for (let a = 0; a < q.n; a++) {
        for (let b = 0; b < q.n; b++) {
          if (q.isDark(a, b)) {
            ctx.fillRect(ox + (b + 4) * cell, oy + (a + 4) * cell, cell, cell);
          }
        }
      }
    } else {
      const big = type === "big";
      const col = flag === "rd" ? "#C43D2B" : flag === "ok" ? "#398454" : "#222522";
      ctx.textAlign = "left";
      ctx.fillStyle = flag === "b" || big ? "#222522" : flag === "rd" || flag === "ok" ? col : "#85847D";
      ctx.font = `${big ? "600 24px" : "400 21px"} ${font}`;
      ctx.fillText(String(label).slice(0, 28), P, cy);
      ctx.textAlign = "right";
      ctx.fillStyle = col;
      ctx.font = `${big ? "600 44px" : "400 21px"} ${font}`;
      ctx.fillText(String(value), W - P, cy);
    }
    y += rowH;
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Không thể xuất ảnh PNG."));
    }, "image/png");
  });
}

export async function downloadReceiptPNG(invoice, cfg, bank) {
  const blob = await renderReceiptPNG(buildReceiptModel(invoice, cfg, bank));
  downloadBlob(blob, `${invoice.id || "bien-lai"}.png`);
}

export async function copyReceiptPNG(invoice, cfg, bank) {
  const blob = await renderReceiptPNG(buildReceiptModel(invoice, cfg, bank));
  return copyImageBlob(blob);
}
