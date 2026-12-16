import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state, createDefaultPricing } from "../state.js";
import { $, esc, fm, fmtT, num, dec, copyText, genId } from "../utils.js";
import { openModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcPrice } from "../core/calculations.js";

function computeCurrentPricing() {
  return calcPrice(state.pc);
}

function recordCalculationHistory(productId) {
  const r = computeCurrentPricing();
  db.data.calc = db.data.calc || [];
  db.data.calc.unshift({
    id: genId("C"),
    cur: "CNY",
    price: r.price,
    addCny: r.addCny,
    rate: r.rate,
    fixedFee: r.fixedFee,
    mk: r.mk,
    at: Date.now(),
    by: state.user.n,
    cost: r.cost,
    sell: r.sell,
    final: r.roundedSell,
    pid: productId,
  });
}

function renderPricingResultInner() {
  const r = computeCurrentPricing();
  const rw = (label, val, bold = false) =>
    `<div><span class="${bold ? "" : "mu"}">${label}</span><span class="num">${
      bold ? `<b>${val}</b>` : val
    }</span></div>`;
  const kLabel = r.roundedSell > 0 ? ` (${Math.round(r.roundedSell / 1000)}k)` : "";
  return `<h3>Kết quả tính giá</h3>
    <div class="sm">
      ${rw("Giá sản phẩm đầu vào", `${r.price} CNY`)}
      ${rw("Cộng thêm cố định", `+${r.addCny} CNY (= ${r.effectiveCny} CNY)`)}
      ${rw(`Quy đổi theo tỷ giá ${fm(r.rate)}`, `${fm(r.conv)} VNĐ`)}
      ${rw("Phí cố định", `+${fm(r.fixedFee)} VNĐ`)}
      ${rw("Tổng giá vốn", `${fm(r.cost)} VNĐ`, true)}
      ${rw(`Tỷ lệ lợi nhuận áp dụng`, `${r.mk}%`)}
      ${rw("Giá bán trước khi làm tròn", `${fm(r.sell)} VNĐ`)}
      <div class="tot" style="border-top:1px dotted var(--bd);margin-top:8px">
        <span>Giá bán (làm tròn nghìn)</span>
        <span class="num" style="color:var(--ok)">${fm(r.roundedSell)} VNĐ</span>
      </div>
      ${
        r.roundedSell > 0
          ? `<div><span class="mu">Lợi nhuận sau làm tròn</span><span class="num">${fm(r.profit)} VNĐ${kLabel}</span></div>`
          : ""
      }
    </div>
    <div class="row" style="margin-top:14px">
      <button class="btn pri" data-act="psv">Lưu vào danh mục</button>
      <button class="btn" data-act="pcopy">Sao chép giá</button>
    </div>`;
}

export function renderPricing() {
  const s = state.pc;
  const r = computeCurrentPricing();
  const rw = (label, val, bold = false) =>
    `<div><span class="${bold ? "" : "mu"}">${label}</span><span class="num">${
      bold ? `<b>${val}</b>` : val
    }</span></div>`;

  const kLabel = r.roundedSell > 0 ? ` (${Math.round(r.roundedSell / 1000)}k)` : "";

  return (
    pageHead(PAGES["tinh-gia"], `<button class="btn" data-act="prs">Đặt lại mặc định</button>`) +
    `<div class="g g2">
      <div class="pn sec">
        <h3>Thông số đầu vào</h3>
        <label class="fl">Giá sản phẩm gốc (CNY / tệ)
          <input class="in num" id="pc_price" inputmode="decimal" data-pc="price" value="${
            s.price === "" ? "" : s.price
          }" placeholder="Ví dụ: 10">
        </label>

        <h3>Tỷ lệ lợi nhuận</h3>
        <div class="row">
          ${[30, 40]
            .map(
              (m) =>
                `<button class="btn ${Number(s.mk) === m ? "pri" : ""}" style="min-width:92px" data-act="pmk" data-v="${m}">${m}%</button>`
            )
            .join("")}
        </div>

        <div class="row" style="margin-top:4px">
          <label class="fl" style="flex:1">Cộng thêm cố định (CNY)
            <input class="in num" id="pc_add" inputmode="decimal" data-pc="addCny" value="${s.addCny}">
          </label>
          <label class="fl" style="flex:1">Tỷ giá CNY/VND
            <input class="in num" id="pc_rate" inputmode="numeric" data-pc="rate" value="${s.rate}">
          </label>
        </div>
        <label class="fl">Phí cố định (VNĐ)
          <input class="in num" id="pc_fee" inputmode="numeric" data-pc="fixedFee" value="${s.fixedFee}">
        </label>
        <p class="mu" style="font-size:12px">Công thức: <b>[(Giá SP + ${s.addCny} CNY) × ${fm(
          s.rate
        )} + ${fm(s.fixedFee)}] × (1 + ${s.mk}%)</b> → làm tròn đến hàng nghìn VNĐ gần nhất. Mặc định quản lý tập trung tại <a href="#cai-dat" style="color:inherit">Cài đặt → Giá & tỷ giá</a>.</p>
      </div>

      <div class="pn" id="pc-result-panel">
        ${renderPricingResultInner()}
      </div>
    </div>` +
    ((db.data.calc || []).length
      ? `<div class="pn">
          <h3>Lịch sử tính giá (bất biến)</h3>
          ${db.data.calc
            .slice(0, 8)
            .map(
              (h) => `<div class="t">
                <span class="mu">${fmtT(h.at)}</span>
                <span style="flex:1">(${h.price} + ${h.addCny ?? 1}) CNY × ${fm(h.rate)} + ${fm(
                h.fixedFee ?? 12000
              )} · lợi nhuận ${h.mk}%</span>
                <span class="num"><b>${fm(h.final)}</b></span>
              </div>`
            )
            .join("")}
        </div>`
      : "")
  );
}

export function registerPricingActions(register, rerender) {
  register({
    pmk: (el) => {
      state.pc.mk = Number(el.dataset.v);
      rerender();
    },
    prs: () => {
      state.pc = createDefaultPricing(db.cfg);
      rerender();
    },
    pcopy: async () => {
      const { roundedSell } = computeCurrentPricing();
      if (roundedSell <= 0) return toast("Nhập giá sản phẩm lớn hơn 0 trước khi sao chép.", "dg");
      try {
        await copyText(String(roundedSell));
        toast(`Đã sao chép giá bán: ${fm(roundedSell)} VNĐ`, "ok");
      } catch (_) {
        toast("Không sao chép được giá.", "dg");
      }
    },
    psv: () => {
      const r = computeCurrentPricing();
      if (r.roundedSell <= 0) return toast("Giá bán phải lớn hơn 0 trước khi lưu.", "dg");
      const activeProds = (db.data.prod || []).filter((p) => !p.deleted && !p.arch);
      openModal(
        "Lưu vào danh mục sản phẩm",
        `<p class="mu">Giá vốn <b>${fm(r.cost)} VNĐ</b> · Giá bán làm tròn <b>${fm(
          r.roundedSell
        )} VNĐ</b>. Chọn tạo mới hoặc cập nhật sản phẩm có sẵn:</p>
        <label class="fl">Tên sản phẩm mới<input class="in" id="v1"></label>
        <div class="err" id="fe" role="alert"></div>
        <button class="btn pri" data-act="psv2">Lưu thành sản phẩm mới</button>
        <h3>Hoặc cập nhật sản phẩm có sẵn</h3>
        <div style="max-height:200px;overflow:auto">
          ${activeProds
            .map(
              (p) => `<button class="pk" data-act="psv3" data-id="${p.id}">
                <b style="flex:1">${esc(p.n)}</b>
                <span class="mu num">${fm(p.cost || 0)} / ${fm(p.p)}</span>
              </button>`
            )
            .join("")}
        </div>
        <p class="mu" style="font-size:12px">Cập nhật giá chỉ áp dụng cho hóa đơn mới, hóa đơn cũ giữ nguyên.</p>`
      );
    },
    psv2: async () => {
      const n = $("#v1").value.trim();
      if (!n) return setFormError("Nhập tên sản phẩm.");
      const r = computeCurrentPricing();
      const prod = {
        id: genId("PR"),
        n,
        sku: "",
        cost: r.cost,
        p: r.roundedSell,
        stock: 0,
        min: 0,
        deleted: false,
        upd: Date.now(),
      };
      db.data.prod.push(prod);
      recordCalculationHistory(prod.id);
      db.logAudit(state.user.n, "Tạo sản phẩm từ tính giá", n, null, { cost: r.cost, p: r.roundedSell });
      await db.persist();
      closeModal();
      rerender();
      toast(`Đã thêm "${n}" với giá bán ${fm(r.roundedSell)} VNĐ`, "ok");
    },
    psv3: async (el) => {
      const r = computeCurrentPricing();
      const prod = db.findProduct(el.dataset.id);
      if (!prod) return;
      const prev = { cost: prod.cost, p: prod.p };
      prod.cost = r.cost;
      prod.p = r.roundedSell;
      prod.upd = Date.now();
      recordCalculationHistory(prod.id);
      db.logAudit(state.user.n, "Cập nhật giá từ tính giá", prod.n, prev, { cost: r.cost, p: r.roundedSell });
      await db.persist();
      closeModal();
      rerender();
      toast(`Đã cập nhật giá "${prod.n}" thành ${fm(r.roundedSell)} VNĐ`, "ok");
    },
  });
}

export function handlePricingFieldChange(target, rerender) {
  const key = target.dataset.pc;
  if (!key) return false;
  if (key === "price") {
    state.pc.price = target.value.trim() === "" ? "" : dec(target.value);
  } else if (key === "addCny") {
    state.pc.addCny = target.value.trim() === "" ? 0 : dec(target.value);
  } else {
    state.pc[key] = num(target.value);
  }
  const panel = $("#pc-result-panel");
  if (panel) {
    panel.innerHTML = renderPricingResultInner();
  } else if (typeof rerender === "function") {
    rerender();
  }
  return true;
}
