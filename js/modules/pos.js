import { DEPOSIT_PRESETS, INITIAL_ORDER_STATUS } from "../config.js";
import { db } from "../db/database.js";
import { state, clearCartDraftTemp, saveCartDraftTemp } from "../state.js";
import { $, esc, fm, num, dec, deepClone, newInvoiceCode } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcInvoiceSummary } from "../core/calculations.js";
import { isBankConfigured, buildVietQRPayload, renderQRSvg } from "../core/vietqr.js";
import { copyReceiptPNG, downloadReceiptPNG } from "../core/receipt.js";
import { syncInvoiceInventory } from "../core/inventory.js";
import { parseAddress } from "../core/address-parser.js";

function getDepositSuggestion(cart, total) {
  if (cart.depMode === "cod") return total;
  if (cart.depMode === "manual") return Math.max(0, Number(cart.depManual) || 0);
  return Math.round((total * (Number(cart.dep) || 0)) / 100);
}

function addProductToCart(productId) {
  const p = db.findProduct(productId);
  if (!p) return;
  const existing = state.cart.items.find((i) => String(i.pid) === String(p.id) && i.p === p.p);
  if (existing) {
    existing.q++;
  } else {
    state.cart.items.push({ pid: p.id, n: p.n, p: p.p, q: 1, cost: p.cost || 0 });
  }
  saveCartDraftTemp();
}

export function openCustomerPickerModal(query = "", onSelectAct = "pc") {
  const q = String(query || "").toLowerCase();
  const list = (db.data.cust || []).filter(
    (c) => !c.deleted && `${c.n} ${c.p || ""} ${c.a || ""}`.toLowerCase().includes(q)
  );
  openModal(
    "Chọn khách hàng",
    `<input class="in" id="cq" data-sel-act="${esc(onSelectAct)}" placeholder="Tìm theo tên, SĐT hoặc địa chỉ" value="${esc(
      query
    )}">
    <div id="cust-pick-list" style="max-height:220px;overflow:auto">
      ${
        list.length
          ? list
              .map(
                (c) => `<button class="pk" data-act="${esc(onSelectAct)}" data-id="${c.id}">
                  <span class="av">${esc((c.n || "?")[0])}</span>
                  <span style="flex:1;min-width:0">
                    <b>${esc(c.n)}</b><br>
                    <span class="mu" style="font-size:12px">${esc(c.p || "Chưa có SĐT")}${
                  c.a ? ` · ${esc(c.a.slice(0, 48))}` : ""
                }</span>
                  </span>
                </button>`
              )
              .join("")
          : `<p class="mu" style="padding:8px 0">Không có khách khớp. Tạo khách mới bên dưới.</p>`
      }
    </div>
    <h3 style="margin-top:4px">Tạo khách mới nhanh</h3>
    <div class="row">
      <input class="in" id="nn" placeholder="Họ tên *" style="flex:1">
      <input class="in" id="np" inputmode="tel" placeholder="SĐT" style="flex:1">
    </div>
    <input class="in" id="na" placeholder="Địa chỉ giao hàng">
    <div class="row">
      <button class="btn gh" style="height:32px;font-size:12px" data-act="cparse">Tự tách từ ô địa chỉ</button>
    </div>
    <div class="err" id="fe" role="alert"></div>
    <button class="btn pri" data-act="cnew" data-sel-act="${esc(onSelectAct)}">Tạo và chọn khách</button>`
  );
}

function openProductPickerModal() {
  const activeProds = (db.data.prod || []).filter((p) => !p.deleted && !p.arch);
  openModal(
    "Thêm sản phẩm",
    `<div style="max-height:300px;overflow:auto">
      ${
        activeProds
          .map(
            (p) => `<button class="pk" data-act="prod" data-id="${p.id}">
              <span class="th"></span>
              <span style="flex:1"><b>${esc(p.n)}</b><br><span class="mu" style="font-size:12px">Tồn ${
              p.stock || 0
            }</span></span>
              <span class="num">${fm(p.p)}</span>
            </button>`
          )
          .join("") || `<p class="mu">Danh mục chưa có sản phẩm.</p>`
      }
    </div>
    <button class="btn" data-act="cp">${ic("plus")}Sản phẩm tùy chỉnh</button>`
  );
}

function renderChargeList(key) {
  const arr = state.cart[key] || [];
  return arr
    .map(
      (x, idx) =>
        `<div class="t"><span style="flex:1">${esc(x.n)}</span><span class="num">${fm(
          x.a
        )}</span><button class="btn gh" style="height:28px" data-act="delx" data-k="${key}" data-i="${idx}" aria-label="Xóa khoản">${ic(
          "x"
        )}</button></div>`
    )
    .join("");
}

export function renderPOS() {
  const v = state.cart;
  const c = calcInvoiceSummary(v);
  const depAmt = getDepositSuggestion(v, c.total);
  const pq = (state.pq || "").toLowerCase();

  const linesHTML = v.items.length
    ? v.items
        .map(
          (item, idx) => `<div class="ln">
            <div class="th"></div>
            <div>
              <div class="row" style="justify-content:space-between;flex-wrap:nowrap">
                <b>${esc(item.n)}${item.pid ? "" : ` <span class="chip">Tùy chỉnh</span>`}</b>
                <button class="btn gh" style="height:32px" data-act="rm" data-k="${idx}" aria-label="Xóa dòng">${ic(
            "x"
          )}</button>
              </div>
              <div class="ctl">
                <input class="in num" inputmode="numeric" data-f="price" data-k="${idx}" value="${fm(
            item.p
          )}" aria-label="Đơn giá">
                <div class="st">
                  <button data-act="qm" data-k="${idx}" aria-label="Giảm">−</button>
                  <input data-f="qty" data-k="${idx}" inputmode="numeric" value="${item.q}" aria-label="Số lượng">
                  <button data-act="qp" data-k="${idx}" aria-label="Tăng">+</button>
                </div>
                <b class="num" style="margin-left:auto">${fm(item.q * item.p)}</b>
              </div>
            </div>
          </div>`
        )
        .join("")
    : `<div class="empty-state">Chưa có sản phẩm. Chọn từ danh mục hoặc thêm sản phẩm tùy chỉnh.</div>`;

  const qaBtn = (active, label, act) =>
    `<button class="btn ${active ? "on" : ""}" data-act="${act}">${label}</button>`;

  const payButtonLabel =
    v.depMode === "cod"
      ? `Tạo hóa đơn COD ${fm(c.total)}`
      : depAmt === 0
      ? "Lưu hóa đơn (0đ cọc)"
      : `Thanh toán ${fm(depAmt)}`;

  return (
    pageHead(
      {
        t: "Bán hàng",
        d: `Hóa đơn ${v.id || "mới, chưa lưu"}${v.st === "draft" && v.id ? " (nháp)" : ""}`,
      },
      `<span class="chip">${v.id ? "Đang sửa nháp" : "Hóa đơn mới"}</span>`
    ) +
    `<div class="pos">
      <div class="pn dsk">
        <h3>Danh mục sản phẩm</h3>
        <input class="in" id="pq" placeholder="Tìm sản phẩm theo tên / SKU" value="${esc(
          state.pq || ""
        )}" style="margin:8px 0">
        <div id="pos-prod-list" style="max-height:420px;overflow:auto">
          ${(db.data.prod || [])
            .filter((p) => !p.deleted && !p.arch && `${p.n} ${p.sku || ""}`.toLowerCase().includes(pq))
            .map(
              (p) => `<button class="pk" data-act="prod" data-id="${p.id}">
                <span class="th"></span>
                <span style="flex:1"><b>${esc(p.n)}</b><br><span class="mu" style="font-size:12px;${(Number(p.stock)||0)<0?"color:var(--dg);font-weight:600":""}">Tồn ${Number(p.stock)||0}</span></span>
                <span class="num">${fm(p.p)}</span>
              </button>`
            )
            .join("")}
        </div>
        <button class="btn" style="width:100%;margin-top:8px" data-act="cp">${ic("plus")}Sản phẩm tùy chỉnh</button>
      </div>

      <div class="pn">
        <div class="row" style="justify-content:space-between">
          <h3>Hóa đơn hiện tại</h3>
          <button class="btn" data-act="cust">${ic("users")}${esc(v.cust?.n || "Khách lẻ")}</button>
        </div>
        ${
          v.cust?.p || v.cust?.a
            ? `<div class="mu" style="font-size:12px;margin-top:4px">${esc(v.cust.p || "")}${
                v.cust.a ? ` · ${esc(v.cust.a)}` : ""
              }</div>`
            : ""
        }
        ${linesHTML}
        <button class="btn mob" data-act="addp" style="width:100%;margin-top:12px">${ic("plus")}Thêm sản phẩm</button>
      </div>

      <div class="pn">
        <div class="qa">
          ${qaBtn(v.cust?.id !== 1, "+ Khách", "cust")}
          ${qaBtn(Boolean(v.pct || v.disc), v.pct && v.disc ? `Giảm ${v.pct}% + ${fm(v.disc)}` : v.pct ? `Giảm ${v.pct}%` : v.disc ? `Giảm ${fm(v.disc)}` : "+ Giảm giá", "disc")}
          ${qaBtn(Boolean(v.note), "+ Ghi chú", "note")}
          ${qaBtn(v.ship !== (db.cfg.ship ?? 25000), "Phí ship", "shipm")}
          ${qaBtn((v.costs || []).length > 0, "+ Chi phí", "cost")}
          ${qaBtn((v.chg || []).length > 0, "+ Phụ thu", "chg")}
        </div>
        <div class="sm">
          <div><span class="mu">Tạm tính</span><span class="num">${fm(c.sub)}</span></div>
          <div><span class="mu">Phí ship</span><span class="num">+${fm(v.ship)}</span></div>
          ${c.d ? `<div><span class="mu">Giảm giá${v.pct && v.disc ? ` (${v.pct}% + ${fm(v.disc)})` : v.pct ? ` (${v.pct}%)` : " (tiền mặt)"}</span><span class="num">−${fm(c.d)}</span></div>` : ""}
          ${(v.chg || [])
            .map((x) => `<div><span class="mu">${esc(x.n)}</span><span class="num">+${fm(x.a)}</span></div>`)
            .join("")}
          ${
            c.cost
              ? `<div><span class="mu">Chi phí nội bộ (chỉ admin thấy)</span><span class="num">${fm(c.cost)}</span></div>`
              : ""
          }
          <div class="tot"><span>Tổng cộng</span><span class="num">${fm(c.total)}</span></div>
        </div>

        <h3 style="margin:14px 0 6px">Đặt cọc / COD</h3>
        <div class="row">
          ${DEPOSIT_PRESETS.map(
            (pct) =>
              `<button class="btn ${v.depMode === "pct" && v.dep === pct ? "pri" : ""}" style="height:34px;padding:0 10px" data-act="dep" data-x="${pct}">${pct}%</button>`
          ).join("")}
          <button class="btn ${v.depMode === "cod" ? "pri" : ""}" style="height:34px;padding:0 10px" data-act="dep-cod">COD</button>
        </div>
        <div class="row" style="margin-top:8px">
          <label class="fl" style="flex:1">Số tiền cọc / thu dự kiến (chỉnh tay)
            <input class="in num" style="height:36px" inputmode="numeric" data-f="depManual" value="${fm(depAmt)}">
          </label>
        </div>
        ${
          v.depMode === "cod"
            ? `<div style="margin-top:10px">
                <button class="btn" style="width:100%" data-act="cod-info-cart">COD – Xem thông tin giao hàng</button>
              </div>`
            : ""
        }
        <p class="mu" style="font-size:12px;margin-top:8px">Lưu nháp không trừ kho. Xác nhận bán sẽ tự động trừ tồn kho (cho phép số âm).</p>
      </div>
    </div>
    <div class="bar">
      <button class="btn dg" data-act="clr" aria-label="Xóa nháp">${ic("x")}</button>
      <button class="btn pri" data-act="pay">${payButtonLabel}</button>
      <button class="btn" data-act="draft">Lưu nháp</button>
    </div>`
  );
}

async function commitCart(targetStatus) {
  const v = state.cart;
  const oldId = v.id;

  if (!v.items.length) {
    toast("Thêm ít nhất một sản phẩm.", "dg");
    return null;
  }
  if (v.items.some((i) => i.p <= 0 || i.q < 1)) {
    toast("Đơn giá phải lớn hơn 0 và số lượng tối thiểu là 1.", "dg");
    return null;
  }

  if (targetStatus === "saved" && (!oldId || v.st === "draft")) {
    v.id = newInvoiceCode(db.data.seq++);
    v.at = Date.now();
  } else if (!oldId) {
    v.id = "NHAP-" + Math.random().toString(36).slice(2, 7).toUpperCase();
    v.at = Date.now();
  }

  v.st = targetStatus;
  v.by = state.user.n;
  v.ord = v.ord || INITIAL_ORDER_STATUS;
  v.log = v.log || [];
  v.log.push({
    at: Date.now(),
    by: state.user.n,
    t: targetStatus === "draft" ? "Lưu nháp" : "Tạo hóa đơn",
  });

  const snapshot = deepClone(v);
  db.data.inv = db.data.inv.filter((i) => i.id !== oldId);
  db.data.inv.unshift(snapshot);
  if (targetStatus === "saved") {
    const stockChanges = syncInvoiceInventory(db.data, snapshot, state.user.n, {
      reason: "Xuất bán tự động",
    });
    db.logAudit(state.user.n, "Tạo hóa đơn", snapshot.id, null, {
      khach: snapshot.cust?.n,
      tong: calcInvoiceSummary(snapshot).total,
      stockUpdates: stockChanges.length,
    });
  }
  await db.persist();
  return snapshot.id;
}

export function registerPOSActions(register, rerender, openPaymentModalFn, openReceiptModalFn) {
  register({
    addp: () => openProductPickerModal(),
    cust: () => openCustomerPickerModal("", "pc"),

    cparse: () => {
      const raw = $("#na")?.value || "";
      if (!raw.trim()) return setFormError("Dán thông tin khách vào ô Địa chỉ trước khi tách.");
      const parsed = parseAddress(raw);
      if (parsed.name && !$("#nn").value.trim()) $("#nn").value = parsed.name;
      if (parsed.ph && !$("#np").value.trim()) $("#np").value = parsed.ph;
      if (parsed.addr) $("#na").value = parsed.addr;
      if (parsed.flags.length) setFormError(parsed.flags.join(" · "));
      else setFormError("");
    },

    pc: (el) => {
      const found = db.findCustomer(el.dataset.id);
      if (found) {
        state.cart.cust = deepClone(found);
        saveCartDraftTemp();
      }
      closeModal();
      rerender();
    },

    cnew: async (el) => {
      const n = $("#nn").value.trim();
      const p = $("#np").value.replace(/[\s.]/g, "");
      const a = $("#na").value.trim();
      if (!n) return setFormError("Nhập họ tên khách.");
      if (p && !/^(0|\+84)\d{9,10}$/.test(p)) {
        return setFormError("SĐT không hợp lệ. Ví dụ: 0901234567.");
      }
      const dup = p && db.data.cust.find((c) => !c.deleted && c.p === p);
      if (dup) {
        return setFormError(`SĐT này đã thuộc về khách: ${dup.n}. Hãy chọn trong danh sách.`);
      }
      const created = { id: Date.now(), n, p, a, addrs: a ? [a] : [] };
      db.data.cust.push(created);
      db.logAudit(state.user.n, "Thêm khách hàng", created.n, null, { p, a });
      await db.persist();

      if (el.dataset.selAct === "edit-inv-cust-pick" && state.editInvCode) {
        const inv = db.findInvoice(state.editInvCode);
        if (inv) {
          const prev = inv.cust?.n;
          inv.cust = deepClone(created);
          inv.log.push({ at: Date.now(), by: state.user.n, t: `Đổi khách hàng: ${prev} → ${created.n}` });
          db.logAudit(state.user.n, "Sửa khách trên hóa đơn", inv.id, { khach: prev }, { khach: created.n });
          await db.persist();
        }
      } else {
        state.cart.cust = deepClone(created);
        saveCartDraftTemp();
      }
      closeModal();
      rerender();
      toast("Đã thêm khách hàng mới", "ok");
    },

    prod: (el) => {
      addProductToCart(el.dataset.id);
      closeModal();
      rerender();
    },

    cp: () =>
      openFormModal(
        "Sản phẩm tùy chỉnh",
        `<label class="fl">Tên sản phẩm<input class="in" id="v1"></label>
        <label class="fl">Giá bán (VND)<input class="in num" id="v2" inputmode="numeric"></label>
        <label class="fl">Giá vốn ước tính (không bắt buộc)<input class="in num" id="v3" inputmode="numeric" value="0"></label>`,
        "cp2",
        "",
        "Thêm vào hóa đơn"
      ),

    cp2: () => {
      const n = $("#v1").value.trim();
      const p = num($("#v2").value);
      const cost = num($("#v3").value);
      if (!n || p <= 0) return setFormError("Nhập tên sản phẩm và giá bán lớn hơn 0.");
      state.cart.items.push({ n, p, q: 1, cost });
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    rm: (el) => {
      state.cart.items.splice(Number(el.dataset.k), 1);
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    qm: (el) => {
      const idx = Number(el.dataset.k);
      const item = state.cart.items[idx];
      if (!item) return;
      if (item.q > 1) {
        item.q--;
        saveCartDraftTemp();
        rerender();
      } else {
        openModal(
          "Xóa dòng này?",
          `<p class="mu">${esc(item.n)} sẽ bị bỏ khỏi hóa đơn.</p>
          <div class="row" style="justify-content:flex-end">
            <button class="btn" data-act="close">Giữ lại</button>
            <button class="btn dg" data-act="rm" data-k="${idx}">Xóa dòng</button>
          </div>`
        );
      }
    },

    qp: (el) => {
      const item = state.cart.items[Number(el.dataset.k)];
      if (item) {
        item.q++;
        saveCartDraftTemp();
        rerender();
      }
    },

    dep: (el) => {
      state.cart.depMode = "pct";
      state.cart.dep = Number(el.dataset.x);
      saveCartDraftTemp();
      rerender();
    },

    "dep-cod": () => {
      state.cart.depMode = "cod";
      state.cart.dep = 0;
      saveCartDraftTemp();
      rerender();
    },

    disc: () =>
      openFormModal(
        "Giảm giá hóa đơn",
        `<p class="mu" style="font-size:12px">Có thể nhập theo <b>%</b> hoặc theo <b>số tiền (VND)</b> (hoặc kết hợp cả hai; để 0 hoặc trống để bỏ giảm giá).</p>
        <label class="fl">Giảm theo phần trăm (% trên tạm tính)
          <input class="in num" id="v1" inputmode="decimal" placeholder="Ví dụ: 10" value="${
            state.cart.pct || ""
          }">
        </label>
        <label class="fl">Giảm theo số tiền (VND)
          <input class="in num" id="v_disc_amt" inputmode="numeric" placeholder="Ví dụ: 20000" value="${
            state.cart.disc ? fm(state.cart.disc) : ""
          }">
        </label>`,
        "disc2",
        "",
        "Áp dụng giảm giá"
      ),

    disc2: () => {
      const pct = dec($("#v1").value);
      const discAmt = num($("#v_disc_amt")?.value);
      if (pct < 0 || pct > 100) return setFormError("Phần trăm giảm giá phải từ 0 đến 100.");
      if (discAmt < 0) return setFormError("Số tiền giảm giá không được âm.");
      state.cart.pct = pct;
      state.cart.disc = discAmt;
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    note: () =>
      openFormModal(
        "Ghi chú hóa đơn",
        `<label class="fl">Ghi chú<input class="in" id="v1" value="${esc(state.cart.note || "")}"></label>`,
        "note2"
      ),

    note2: () => {
      state.cart.note = $("#v1").value.trim();
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    "cod-info-cart": () => {
      const v = state.cart;
      const c = calcInvoiceSummary(v);
      const cu = v.cust || { n: "Khách lẻ", p: "", a: "" };
      openModal(
        "COD – Thông tin giao hàng",
        `<div class="sm">
          <div><span class="mu">Người nhận</span><b>${esc(cu.n)}</b></div>
          <div><span class="mu">Số điện thoại</span><span class="num">${esc(cu.p || "Chưa có SĐT")}</span></div>
          <div><span class="mu">Địa chỉ giao hàng</span><span style="text-align:right;max-width:65%">${esc(
            cu.a || "Chưa nhập địa chỉ"
          )}</span></div>
          <div style="border-top:1px dotted var(--bd);margin-top:6px;padding-top:6px"><span class="mu">Số tiền thu hộ COD dự kiến</span><b class="num" style="color:var(--act)">${fm(
            c.total
          )} VNĐ</b></div>
        </div>
        <div class="notice-box">
          <b>Quy trình giao hàng COD tại CHAYGO.ORDER:</b>
          <ul style="margin:6px 0 0 18px;display:grid;gap:4px">
            <li>Xác nhận lại SĐT và địa chỉ nhận hàng trước khi lên đơn cho ĐVVC.</li>
            <li>Chọn COD <b>chưa tính là tiền đã thu</b> và không làm đổi tổng tiền hóa đơn.</li>
            <li>Sau khi ĐVVC giao thành công và đối soát tiền về, vào chi tiết hóa đơn bấm <b>Đối soát COD</b> để ghi nhận vào quỹ.</li>
          </ul>
        </div>
        <div class="row" style="justify-content:flex-end">
          ${
            cu.a
              ? `<button class="btn" data-act="copy-addr" data-t="${esc(
                  `${cu.n}\n${cu.p || ""}\n${cu.a}`
                )}">Sao chép địa chỉ</button>`
              : ""
          }
          <button class="btn pri" data-act="close">Đóng</button>
        </div>`
      );
    },

    shipm: () =>
      openFormModal(
        "Phí ship cho khách",
        `<label class="fl">VND (nhập 0 nếu miễn phí)<input class="in num" id="v1" inputmode="numeric" value="${
          state.cart.ship
        }"></label>`,
        "ship2"
      ),

    ship2: () => {
      state.cart.ship = num($("#v1").value);
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    cost: () =>
      openFormModal(
        "Chi phí nội bộ (không in trên biên lai)",
        renderChargeList("costs") +
          `<label class="fl">Tên khoản<input class="in" id="v1"></label>
          <label class="fl">Số tiền<input class="in num" id="v2" inputmode="numeric"></label>`,
        "add",
        "costs",
        "Thêm chi phí"
      ),

    chg: () =>
      openFormModal(
        "Phụ thu (tính vào hóa đơn khách)",
        renderChargeList("chg") +
          `<label class="fl">Tên khoản<input class="in" id="v1"></label>
          <label class="fl">Số tiền<input class="in num" id="v2" inputmode="numeric"></label>`,
        "add",
        "chg",
        "Thêm phụ thu"
      ),

    add: (el) => {
      const n = $("#v1").value.trim();
      const a = num($("#v2").value);
      if (!n || a <= 0) return setFormError("Nhập tên khoản và số tiền lớn hơn 0.");
      state.cart[el.dataset.k].push({ n, a });
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    delx: (el) => {
      state.cart[el.dataset.k].splice(Number(el.dataset.i), 1);
      saveCartDraftTemp();
      closeModal();
      rerender();
    },

    clr: () =>
      openModal(
        "Xóa hóa đơn đang soạn?",
        `<p class="mu">Toàn bộ dòng hàng chưa lưu sẽ bị xóa.</p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Giữ lại</button>
          <button class="btn dg" data-act="clr2">Xóa</button>
        </div>`
      ),

    clr2: () => {
      clearCartDraftTemp(db);
      closeModal();
      rerender();
    },

    draft: async () => {
      if (await commitCart("draft")) {
        clearCartDraftTemp(db);
        rerender();
        toast("Đã lưu hóa đơn nháp", "ok");
      }
    },

    pay: async () => {
      const cart = state.cart;
      if (!cart.items.length) {
        return toast("Hãy chọn ít nhất 1 sản phẩm trước khi tạo hóa đơn.", "dg");
      }
      const c = calcInvoiceSummary(cart);
      const total = c.total;
      const mode = cart.depMode;
      const depAmt = getDepositSuggestion(cart, total);

      // Tạo hóa đơn thu cọc (nháp) để gửi khách CK trước; CHƯA tự đánh dấu đã nhận tiền
      cart.billStage = "deposit_draft";
      const id = await commitCart("draft");
      if (!id) return;

      const savedDraft = db.findInvoice(id);
      if (savedDraft) {
        savedDraft.billStage = "deposit_draft";
        savedDraft.dep = cart.dep;
        savedDraft.depMode = mode;
        savedDraft.depManual = depAmt;
        await db.persist();
      }

      clearCartDraftTemp(db);
      rerender();

      const depPctText = mode === "cod" ? "COD" : mode === "manual" ? "Tùy chỉnh" : `${cart.dep || 0}%`;
      const qrSection =
        depAmt > 0 && mode !== "cod"
          ? isBankConfigured(db.bank)
            ? renderQRSvg(buildVietQRPayload(db.bank, depAmt)) +
              `<div class="qr-meta"><strong>${esc(db.bank.bank || "Ngân hàng")}</strong> · STK <strong>${esc(
                db.bank.acc
              )}</strong> · ${esc(db.bank.holder)}<br>Số tiền cần cọc: <strong>${fm(
                depAmt
              )} VND</strong> (nội dung CK mặc định ngân hàng)</div>`
            : `<div class="notice-box">Chưa cấu hình STK ngân hàng để tạo mã QR. <button class="btn pri" style="height:32px;margin-top:6px" data-act="bank">Nhập STK ngân hàng</button></div>`
          : "";

      const itemsListHTML = (cart.items || [])
        .map(
          (it) =>
            `<div class="t"><span>${it.q}× <b>${esc(it.n)}</b></span><span class="num">${fm(
              it.q * it.p
            )}</span></div>`
        )
        .join("");

      openModal(
        `Hóa đơn thu cọc (Nháp) · ${id}`,
        `<div class="bill-banner deposit">
          <div class="row" style="justify-content:space-between">
            <b>HÓA ĐƠN THU CỌC (NHÁP)</b>
            <span class="chip act">Chờ khách CK</span>
          </div>
          <div class="mu" style="font-size:12px">Khách: <b>${esc(cart.cust?.n || "Khách lẻ")}</b> · Chưa ghi nhận tiền vào quỹ cho tới khi bấm <b>Đã nhận tiền</b>.</div>
        </div>
        <div>
          <h3>Sản phẩm</h3>
          ${itemsListHTML}
        </div>
        <div class="sm">
          <div><span class="mu">Tổng tiền</span><b class="num">${fm(total)} VND</b></div>
          <div><span class="mu">Cần cọc (${esc(depPctText)})</span><b class="num" style="color:var(--dg)">${fm(
            depAmt
          )} VND</b></div>
        </div>
        ${qrSection}
        <div class="err" id="fe" role="alert"></div>
        <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:4px">
          <button class="btn" data-act="copy-deposit-bill" data-c="${esc(
            id
          )}" data-a="${depAmt}">Copy bill gửi khách</button>
          <div class="row" style="gap:8px">
            <button class="btn" data-act="close">Để sau (giữ nháp)</button>
            <button class="btn pri" data-act="confirm-deposit-draft" data-c="${esc(
              id
            )}" data-a="${depAmt}">Đã nhận tiền (${fm(depAmt)})</button>
          </div>
        </div>`
      );
    },

    "copy-deposit-bill": async (el) => {
      const code = el.dataset.c || "";
      const inv = code ? db.findInvoice(code) : null;
      if (!inv) return toast("Không tìm thấy hóa đơn thu cọc.", "dg");
      try {
        await copyReceiptPNG(inv, db.cfg, db.bank);
        toast("Đã copy ảnh bill thu cọc gửi khách", "ok");
      } catch (_) {
        try {
          await downloadReceiptPNG(inv, db.cfg, db.bank);
          toast("Trình duyệt không hỗ trợ copy ảnh trực tiếp — đã tải ảnh PNG về máy.", "ok");
        } catch (err) {
          toast(err?.message || "Không xuất được ảnh bill thu cọc.", "dg");
        }
      }
    },

    "confirm-deposit-draft": async (el) => {
      const code = el.dataset.c;
      const amt = Math.max(0, Number(el.dataset.a) || 0);
      const v = db.findInvoice(code);
      if (!v) return;

      // Chuyển hóa đơn thu cọc (nháp) thành hóa đơn chính thức: cấp mã hóa đơn thật thay cho NHAP-...
      const oldDraftId = v.id;
      if (!v.id || String(v.id).startsWith("NHAP-")) {
        v.id = newInvoiceCode(db.data.seq++);
        v.at = Date.now();
      }
      v.st = "saved";
      v.billStage = "deposit_paid";
      v.ord = v.ord || INITIAL_ORDER_STATUS;
      v.pays = v.pays || [];
      if (amt > 0) {
        v.pays.push({
          id: `PAY-${Date.now().toString(36)}`,
          at: Date.now(),
          a: amt,
          m: v.depMode === "cod" ? "cod" : "bank",
          st: v.depMode === "cod" ? "pending" : "ok",
          by: state.user?.n || "Admin",
          note: `Khách thanh toán cọc (${v.depMode === "pct" ? `${v.dep || 0}%` : "cọc"})`,
        });
      }
      const deducted = syncInvoiceInventory(db.data, v, state.user?.n || "Admin");
      v.log = v.log || [];
      v.log.push({
        at: Date.now(),
        by: state.user?.n || "Admin",
        t: `Xác nhận đã nhận tiền cọc ${fm(amt)} VND — chuyển từ ${oldDraftId} sang hóa đơn chính thức ${v.id}${
          deducted.length ? ` (đã trừ kho ${deducted.length} SP)` : ""
        }`,
      });
      db.logAudit(state.user?.n || "Admin", "Xác nhận nhận tiền cọc", v.id, null, {
        depositPaid: amt,
        billStage: v.billStage,
      });

      await db.persist();
      closeModal();
      rerender();
      toast(`Đã xác nhận nhận tiền cọc ${fm(amt)} VND cho đơn ${v.id}`, "ok");
    },
  });
}

export function handlePOSFieldChange(target, rerender) {
  const field = target.dataset.f;
  if (!field) return false;

  if (field === "price") {
    const item = state.cart.items[Number(target.dataset.k)];
    if (item) item.p = num(target.value);
  } else if (field === "qty") {
    const item = state.cart.items[Number(target.dataset.k)];
    if (item) item.q = Math.max(1, num(target.value));
  } else if (field === "depManual") {
    state.cart.depMode = "manual";
    state.cart.depManual = num(target.value);
  } else {
    return false;
  }

  saveCartDraftTemp();
  rerender();
  return true;
}
