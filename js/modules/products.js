import { INVENTORY_MOVEMENT_TYPES, PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, signedNum, genId } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { getStockStatus } from "../core/calculations.js";

function openProductFormModal(id = "") {
  const p = id ? db.findProduct(id) : {};
  openFormModal(
    id ? "Sửa sản phẩm" : "Sản phẩm mới",
    `<label class="fl">Tên sản phẩm *<input class="in" id="v1" value="${esc(p?.n || "")}"></label>
    <div class="row">
      <label class="fl" style="flex:1">Giá vốn (VND)<input class="in num" id="v2" inputmode="numeric" value="${
        p?.cost || ""
      }"></label>
      <label class="fl" style="flex:1">Giá bán mặc định *<input class="in num" id="v3" inputmode="numeric" value="${
        p?.p || ""
      }"></label>
    </div>
    <div class="row">
      <label class="fl" style="flex:1">SKU<input class="in" id="v4" value="${esc(p?.sku || "")}"></label>
      <label class="fl" style="flex:1">Báo tồn thấp từ<input class="in num" id="v5" inputmode="numeric" value="${
        p?.min || 0
      }"></label>
    </div>
    ${
      id
        ? ""
        : `<label class="fl">Tồn kho ban đầu (cho phép nhập số âm nếu cần)<input class="in num" id="v6" value="0"></label>`
    }
    <p class="mu" style="font-size:12px">Thay đổi giá bán mặc định chỉ áp dụng cho hóa đơn mới, không làm đổi hóa đơn cũ.</p>`,
    "psave",
    String(id || "")
  );
}

function openStockModal(id) {
  const p = db.findProduct(id);
  if (!p) return;
  const type = state.mt || "in";
  const curStock = Number(p.stock) || 0;
  openModal(
    `Kho · ${p.n}`,
    `<p>Tồn hiện tại: <b class="num" ${curStock < 0 ? `style="color:var(--dg)"` : ""}>${curStock}</b></p>
    <div class="row">
      ${Object.keys(INVENTORY_MOVEMENT_TYPES)
        .map(
          (k) =>
            `<button class="btn ${type === k ? "pri" : ""}" style="height:34px" data-act="mtp" data-k="${k}" data-id="${
              p.id
            }">${INVENTORY_MOVEMENT_TYPES[k][0]}</button>`
        )
        .join("")}
    </div>
    <label class="fl">${type === "adj" ? "Số tồn thực tế sau kiểm kê (cho phép nhập số âm, vd: -2)" : "Số lượng"}
      <input class="in num" id="v1" placeholder="${type === "adj" ? "Ví dụ: 10 hoặc -2" : "Nhập số lượng > 0"}">
    </label>
    <label class="fl">Ghi chú<input class="in" id="v2"></label>
    ${
      type === "adj"
        ? `<p class="mu" style="font-size:12px">Điều chỉnh ghi nhận đúng số tồn thực tế (kể cả số âm) và lưu vào lịch sử biến động kho.</p>`
        : `<p class="mu" style="font-size:12px">Hệ thống cho phép tồn kho âm nếu xuất vượt tồn hiện tại.</p>`
    }
    <div class="err" id="fe" role="alert"></div>
    <button class="btn pri" data-act="mvok" data-id="${p.id}">${
      type === "adj" ? "Xác nhận điều chỉnh tồn" : "Ghi nhận biến động kho"
    }</button>
    <h3>Lịch sử gần đây</h3>
    ${
      (db.data.mv || [])
        .filter((m) => String(m.pid) === String(p.id))
        .slice(0, 8)
        .map(
          (m) => `<div class="t">
            <span class="mu">${fmtT(m.at)}</span>
            <span style="flex:1">${esc(m.t)}${m.note ? ` · ${esc(m.note)}` : ""}</span>
            <span class="num" style="color:var(--${m.q < 0 ? "dg" : "ok"})">${m.q > 0 ? "+" : ""}${m.q}</span>
          </div>`
        )
        .join("") || `<p class="mu">Chưa có biến động.</p>`
    }`
  );
}

export function renderProducts() {
  const q = (state.sq || "").toLowerCase();
  const stFilter = state.pst || "all";

  const list = (db.data.prod || []).filter((p) => {
    if (p.deleted) return false;
    if (!state.sa && p.arch) return false;
    if (q && !`${p.n} ${p.sku || ""}`.toLowerCase().includes(q)) return false;
    if (stFilter !== "all" && !p.arch && getStockStatus(p)[0] !== stFilter) return false;
    return true;
  });

  return (
    pageHead(
      PAGES["san-pham"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="sq" value="${esc(
        state.sq || ""
      )}" placeholder="Tìm theo tên hoặc SKU" aria-label="Tìm sản phẩm"></label>
        <select class="in" style="width:auto;height:38px" data-prdf="pst" aria-label="Lọc tồn kho">
          <option value="all" ${stFilter === "all" ? "selected" : ""}>Tất cả tồn kho</option>
          <option value="Âm kho" ${stFilter === "Âm kho" ? "selected" : ""}>Âm kho</option>
          <option value="Hết hàng" ${stFilter === "Hết hàng" ? "selected" : ""}>Hết hàng (0)</option>
          <option value="Sắp hết" ${stFilter === "Sắp hết" ? "selected" : ""}>Sắp hết</option>
          <option value="Còn hàng" ${stFilter === "Còn hàng" ? "selected" : ""}>Còn hàng</option>
        </select>
        <button class="btn" data-act="parch">${state.sa ? "Ẩn" : "Hiện"} lưu trữ</button>
        <button class="btn pri" data-act="pnew">${ic("plus")}Sản phẩm</button>
      </div>`
    ) +
    `<div class="pn tw">
      <table>
        <thead>
          <tr><th>Sản phẩm</th><th class="r">Giá vốn</th><th class="r">Giá bán</th><th class="r">Tồn kho</th><th>Trạng thái</th><th>Cập nhật</th><th></th></tr>
        </thead>
        <tbody>
          ${
            list.length
              ? list
                  .map((p) => {
                    const stockVal = Number(p.stock) || 0;
                    const [stLbl, stTone] = getStockStatus(p);
                    return `<tr ${p.arch ? `style="opacity:.55"` : ""}>
                      <td>
                        <div class="row" style="flex-wrap:nowrap">
                          <span class="th"></span>
                          <span><b>${esc(p.n)}</b><br><span class="mu" style="font-size:12px">${esc(
                      p.sku || "Không có SKU"
                    )}</span></span>
                        </div>
                      </td>
                      <td class="r num">${fm(p.cost || 0)}</td>
                      <td class="r num">${fm(p.p)}</td>
                      <td class="r num" ${stockVal < 0 ? `style="color:var(--dg);font-weight:600"` : ""}>${stockVal}</td>
                      <td>${
                        p.arch
                          ? `<span class="chip">Đã lưu trữ</span>`
                          : `<span class="chip ${stTone}">${stLbl}</span>`
                      }</td>
                      <td class="mu">${fmtT(p.upd || Date.now()).slice(0, 10)}</td>
                      <td>
                        <button class="btn gh" data-act="pedit" data-id="${p.id}">Sửa</button>
                        <button class="btn gh" data-act="pstock" data-id="${p.id}">Kho</button>
                        <button class="btn gh" data-act="parc" data-id="${p.id}">${
                      p.arch ? "Khôi phục" : "Lưu trữ"
                    }</button>
                        <button class="btn gh" style="color:var(--dg)" data-act="pdel" data-id="${p.id}">Xóa</button>
                      </td>
                    </tr>`;
                  })
                  .join("")
              : `<tr><td colspan="7" class="empty-state">Không có sản phẩm khớp.</td></tr>`
          }
        </tbody>
      </table>
    </div>
    <div class="pn" style="margin-top:16px">
      <h3>Biến động kho gần đây</h3>
      ${
        (db.data.mv || []).length
          ? db.data.mv
              .slice(0, 15)
              .map((m) => {
                const prod = db.findProduct(m.pid) || { n: "?" };
                return `<div class="t">
                  <span class="mu">${fmtT(m.at)}</span>
                  <span style="flex:1">${esc(prod.n)} · ${esc(m.t)}${m.note ? ` · ${esc(m.note)}` : ""}${
                  m.afterStock != null ? ` <span class="mu">(tồn sau: ${m.afterStock})</span>` : ""
                }</span>
                  <span class="num" style="color:var(--${m.q < 0 ? "dg" : "ok"})">${m.q > 0 ? "+" : ""}${m.q}</span>
                </div>`;
              })
              .join("")
          : `<p class="mu">Chưa có biến động kho. Hóa đơn nháp không trừ kho; khi xác nhận bán trên hóa đơn, tồn kho sẽ tự động cập nhật (cho phép số âm).</p>`
      }
    </div>`
  );
}

export function registerProductActions(register, rerender) {
  register({
    parch: () => {
      state.sa = !state.sa;
      rerender();
    },
    pnew: () => openProductFormModal(),
    pedit: (el) => openProductFormModal(el.dataset.id),

    psave: async (el) => {
      const id = el.dataset.k;
      const n = $("#v1").value.trim();
      const cost = num($("#v2").value);
      const pr = num($("#v3").value);
      const sku = $("#v4").value.trim();
      const min = num($("#v5").value);

      if (!n) return setFormError("Nhập tên sản phẩm.");
      if (pr <= 0) return setFormError("Giá bán phải lớn hơn 0.");

      let p = id ? db.findProduct(id) : null;
      const prev = p ? { n: p.n, cost: p.cost, p: p.p } : null;

      if (!p) {
        p = { id: genId("PR"), stock: 0, deleted: false };
        db.data.prod.push(p);
        const s0 = signedNum($("#v6")?.value);
        if (s0 !== 0) {
          p.stock = s0;
          db.data.mv.unshift({
            id: genId("MV"),
            pid: p.id,
            t: "Tồn đầu",
            q: s0,
            afterStock: s0,
            at: Date.now(),
            by: state.user.n,
            note: "",
          });
        }
      }

      Object.assign(p, { n, cost, p: pr, sku, min, upd: Date.now() });
      db.logAudit(state.user.n, id ? "Sửa sản phẩm" : "Thêm sản phẩm", n, prev, { cost, p: pr, sku });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu sản phẩm", "ok");
    },

    parc: async (el) => {
      const p = db.findProduct(el.dataset.id);
      if (!p) return;
      p.arch = !p.arch;
      p.upd = Date.now();
      db.logAudit(state.user.n, p.arch ? "Lưu trữ sản phẩm" : "Khôi phục sản phẩm", p.n, null, { arch: p.arch });
      await db.persist();
      rerender();
      toast(p.arch ? "Đã lưu trữ. Hóa đơn cũ vẫn giữ sản phẩm này." : "Đã khôi phục sản phẩm", "ok");
    },

    pdel: (el) => {
      const p = db.findProduct(el.dataset.id);
      if (!p) return;
      const invCount = (db.data.inv || []).filter((v) =>
        (v.items || []).some((i) => String(i.pid) === String(p.id))
      ).length;
      const mvCount = (db.data.mv || []).filter((m) => String(m.pid) === String(p.id)).length;
      const hasHistory = invCount > 0 || mvCount > 0;

      const msg = hasHistory
        ? `<p>Sản phẩm <b>${esc(p.n)}</b> đã xuất hiện trong <b>${invCount} hóa đơn</b> và <b>${mvCount} biến động kho</b>.</p>
           <p class="mu">Hệ thống sẽ <b>xóa mềm</b> (ẩn khỏi danh mục sản phẩm và không cho chọn khi tạo hóa đơn mới), đồng thời <b>bảo toàn nguyên vẹn giá bán, giá vốn và thông tin trong hóa đơn cũ</b>.</p>`
        : `<p>Bạn có chắc muốn xóa sản phẩm <b>${esc(p.n)}</b> khỏi danh mục?</p>
           <p class="mu">Sản phẩm này chưa phát sinh hóa đơn hay lịch sử kho nào.</p>`;

      openModal(
        `Xóa sản phẩm · ${p.n}`,
        `${msg}
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Hủy</button>
          <button class="btn dg" data-act="pdel2" data-id="${p.id}">${hasHistory ? "Xác nhận xóa mềm" : "Xác nhận xóa"}</button>
        </div>`
      );
    },

    pdel2: async (el) => {
      const p = db.findProduct(el.dataset.id);
      if (!p) return;
      const invCount = (db.data.inv || []).filter((v) =>
        (v.items || []).some((i) => String(i.pid) === String(p.id))
      ).length;
      const mvCount = (db.data.mv || []).filter((m) => String(m.pid) === String(p.id)).length;
      const hasHistory = invCount > 0 || mvCount > 0;

      if (hasHistory) {
        p.deleted = true;
        p.deletedAt = Date.now();
        p.deletedBy = state.user.n;
        p.arch = true;
        p.upd = Date.now();
        db.logAudit(state.user.n, "Xóa mềm sản phẩm", p.n, { sku: p.sku, invCount }, { deleted: true });
      } else {
        db.data.prod = db.data.prod.filter((x) => String(x.id) !== String(p.id));
        db.logAudit(state.user.n, "Xóa sản phẩm", p.n, { sku: p.sku }, null);
      }

      await db.persist();
      closeModal();
      rerender();
      toast(
        hasHistory
          ? `Đã xóa mềm "${p.n}" (hóa đơn cũ vẫn giữ nguyên dữ liệu)`
          : `Đã xóa sản phẩm "${p.n}"`,
        "ok"
      );
    },

    pstock: (el) => {
      state.mt = "in";
      openStockModal(el.dataset.id);
    },

    mtp: (el) => {
      state.mt = el.dataset.k;
      openStockModal(el.dataset.id);
    },

    mvok: async (el) => {
      const p = db.findProduct(el.dataset.id);
      if (!p) return;
      const type = state.mt || "in";
      const rawStr = ($("#v1")?.value || "").trim();
      const note = ($("#v2")?.value || "").trim();

      if (!rawStr) return setFormError("Vui lòng nhập số lượng.");
      const val = type === "adj" ? signedNum(rawStr) : num(rawStr);
      if (type !== "adj" && val <= 0) return setFormError("Số lượng phải lớn hơn 0.");

      const prevStock = Number(p.stock) || 0;
      const delta = type === "adj" ? val - prevStock : INVENTORY_MOVEMENT_TYPES[type][1] * val;
      if (delta === 0) return setFormError("Số tồn mới trùng tồn hiện tại, không có gì thay đổi.");

      const nextStock = prevStock + delta; // Cho phép giá trị âm (ví dụ -2), không chặn
      p.stock = nextStock;
      p.upd = Date.now();
      db.data.mv.unshift({
        id: genId("MV"),
        pid: p.id,
        t: INVENTORY_MOVEMENT_TYPES[type][0],
        q: delta,
        afterStock: nextStock,
        at: Date.now(),
        by: state.user.n,
        note,
      });
      db.logAudit(state.user.n, "Biến động kho", p.n, { stock: prevStock }, { stock: nextStock, type, note });
      await db.persist();
      closeModal();
      rerender();
      toast(`Đã cập nhật tồn kho "${p.n}": ${nextStock}`, "ok");
    },
  });
}

export function handleProductFilterChange(target, rerender) {
  if (target.dataset.prdf) {
    state[target.dataset.prdf] = target.value;
    rerender();
    return true;
  }
  return false;
}
