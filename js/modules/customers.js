import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state, createEmptyCart, saveCartDraftTemp } from "../state.js";
import { $, esc, fm, fmtT, copyText, deepClone, genId } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcInvoiceSummary, getInvoiceStatus } from "../core/calculations.js";
import { parseAddress } from "../core/address-parser.js";

function openCustomerFormModal(id = "") {
  const c = id ? db.findCustomer(id) : {};
  openFormModal(
    id ? `Sửa khách hàng · ${c?.n}` : "Thêm khách hàng mới",
    `<label class="fl">Họ tên *<input class="in" id="v1" value="${esc(c?.n || "")}"></label>
    <label class="fl">Số điện thoại<input class="in" id="v2" inputmode="tel" value="${esc(c?.p || "")}"></label>
    <label class="fl">Địa chỉ mặc định<input class="in" id="v3" value="${esc(c?.a || "")}"></label>
    <label class="fl">Ghi chú khách hàng<input class="in" id="v4" value="${esc(c?.note || "")}"></label>`,
    "cusave",
    String(id || "")
  );
}

function renderCustomerDetail(c) {
  const invs = (db.data.inv || []).filter((v) => v.st !== "draft" && String(v.cust?.id) === String(c.id));
  const totalSpent = invs.reduce((s, v) => s + calcInvoiceSummary(v).paid, 0);
  const totalDebt = invs
    .filter((v) => v.ord !== "Khách hủy")
    .reduce((s, v) => s + calcInvoiceSummary(v).out, 0);
  const addrs = Array.isArray(c.addrs) && c.addrs.length ? c.addrs : c.a ? [c.a] : [];

  return (
    pageHead(
      { t: c.n, d: `${c.p || "Chưa có SĐT"}${c.note ? ` · ${c.note}` : ""}` },
      `<div class="row">
        <button class="btn" data-act="cudet" data-id="">← Danh sách</button>
        <button class="btn" data-act="cuedit" data-id="${c.id}">${ic("edit")}Sửa hồ sơ</button>
        ${String(c.id) !== "1" ? `<button class="btn dg" data-act="cudel" data-id="${c.id}">Xóa khách</button>` : ""}
        <button class="btn pri" data-act="cinv" data-id="${c.id}">${ic("plus")}Tạo hóa đơn</button>
      </div>`
    ) +
    `<div class="kp">
      <div><div class="mu">Tổng hóa đơn</div><div class="kv num">${invs.length}</div></div>
      <div><div class="mu">Đã thanh toán</div><div class="kv num" style="color:var(--ok)">${fm(totalSpent)}</div></div>
      <div><div class="mu">Công nợ hiện tại</div><div class="kv num" ${
        totalDebt ? `style="color:var(--dg)"` : ""
      }>${fm(totalDebt)}</div></div>
    </div>
    <div class="pn sec">
      <div class="row" style="justify-content:space-between">
        <h3>Sổ địa chỉ giao hàng (${addrs.length})</h3>
        <button class="btn" style="height:34px" data-act="cuaddaddr" data-id="${c.id}">${ic("plus")}Thêm địa chỉ</button>
      </div>
      ${
        addrs.length
          ? addrs
              .map(
                (addr, idx) => `<div class="t" style="flex-wrap:wrap">
                  <span style="flex:1;min-width:200px">${esc(addr)} ${
                  addr === c.a ? `<span class="chip ok">Mặc định</span>` : ""
                }</span>
                  <button class="btn gh" style="height:30px" data-act="copy-addr" data-t="${esc(
                    `${c.n}
${c.p || ""}
${addr}`
                  )}">${ic("copy")}Sao chép</button>
                  ${
                    addr !== c.a
                      ? `<button class="btn gh" style="height:30px" data-act="cusetdef" data-id="${c.id}" data-i="${idx}">Đặt mặc định</button>`
                      : ""
                  }
                  <button class="btn gh" style="height:30px;color:var(--dg)" data-act="cudeladdr" data-id="${
                    c.id
                  }" data-i="${idx}">Xóa</button>
                </div>`
              )
              .join("")
          : `<p class="mu">Chưa lưu địa chỉ giao hàng.</p>`
      }
    </div>
    <div class="pn tw">
      <h3>Lịch sử hóa đơn</h3>
      ${
        invs.length
          ? `<table>
              <thead>
                <tr><th>Mã</th><th>Ngày</th><th class="r">Tổng</th><th class="r">Đã thu</th><th class="r">Còn lại</th><th>Thanh toán</th><th>Đơn hàng</th></tr>
              </thead>
              <tbody>
                ${invs
                  .map((v) => {
                    const s = calcInvoiceSummary(v);
                    const [sl, sc] = getInvoiceStatus(v);
                    return `<tr>
                      <td><button class="btn gh" style="height:28px;padding:0 6px;font-weight:600" data-act="vi2" data-c="${esc(
                        v.id
                      )}">${esc(v.id)}</button></td>
                      <td>${fmtT(v.at)}</td>
                      <td class="r num">${fm(s.total)}</td>
                      <td class="r num">${fm(s.paid)}</td>
                      <td class="r num" ${s.out ? `style="color:var(--dg)"` : ""}>${fm(s.out)}</td>
                      <td><span class="chip ${sc}">${esc(sl)}</span></td>
                      <td class="mu">${esc(v.ord)}</td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>`
          : `<p class="empty-state">Khách chưa có hóa đơn nào.</p>`
      }
    </div>`
  );
}

export function renderCustomers() {
  if (state.cuid) {
    const found = db.findCustomer(state.cuid);
    if (found) return renderCustomerDetail(found);
    state.cuid = null;
  }

  const q = (state.cuq || "").toLowerCase();
  const list = (db.data.cust || []).filter(
    (c) => !c.deleted && `${c.n} ${c.p || ""} ${c.a || ""} ${(c.addrs || []).join(" ")}`.toLowerCase().includes(q)
  );

  const rows = list
    .map((c) => {
      const invs = (db.data.inv || []).filter((v) => v.st !== "draft" && String(v.cust?.id) === String(c.id));
      const debt = invs
        .filter((v) => v.ord !== "Khách hủy")
        .reduce((s, v) => s + calcInvoiceSummary(v).out, 0);
      return `<tr>
        <td><button class="btn gh" style="height:28px;padding:0 6px;font-weight:600" data-act="cudet" data-id="${
          c.id
        }">${esc(c.n)}</button></td>
        <td>${esc(c.p || "—")}</td>
        <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis" title="${esc(c.a || "")}">${esc(
        c.a || "—"
      )}</td>
        <td class="r num">${invs.length}</td>
        <td class="r num" ${debt ? `style="color:var(--dg)"` : ""}>${fm(debt)}</td>
        <td>
          ${
            c.a
              ? `<button class="btn gh" data-act="copy-addr" data-t="${esc(
                  `${c.n}
${c.p || ""}
${c.a}`
                )}" title="Sao chép nhanh địa chỉ">${ic("copy")}Copy ĐC</button>`
              : ""
          }
          <button class="btn gh" data-act="cuedit" data-id="${c.id}">Sửa</button>
          <button class="btn gh" data-act="cinv" data-id="${c.id}">Tạo HĐ</button>
          ${String(c.id) !== "1" ? `<button class="btn gh" style="color:var(--dg)" data-act="cudel" data-id="${c.id}">Xóa</button>` : ""}
        </td>
      </tr>`;
    })
    .join("");

  return (
    pageHead(
      PAGES["khach-hang"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="cuq" value="${esc(
        state.cuq || ""
      )}" placeholder="Tìm theo tên, SĐT, địa chỉ" aria-label="Tìm khách hàng"></label>
        <a class="btn" href="#dia-chi">Tách địa chỉ</a>
        <button class="btn pri" data-act="cunew">${ic("plus")}Khách mới</button>
      </div>`
    ) +
    `<div class="pn tw">
      <table>
        <thead>
          <tr><th>Khách</th><th>SĐT</th><th>Địa chỉ mặc định</th><th class="r">Số hóa đơn</th><th class="r">Công nợ</th><th></th></tr>
        </thead>
        <tbody>${rows || `<tr><td colspan="6" class="empty-state">Không có khách hàng khớp.</td></tr>`}</tbody>
      </table>
    </div>`
  );
}

export function renderAddressParser() {
  const a = state.ap;
  return (
    pageHead(PAGES["dia-chi"], `<a class="btn" href="#khach-hang">← Danh sách khách</a>`) +
    `<div class="g g2">
      <div class="pn sec">
        <h3>Dán thông tin giao hàng thô</h3>
        <textarea class="in" id="ad" rows="7" style="height:auto;padding:10px 12px;resize:vertical" placeholder="Ví dụ: Nguyễn Văn A, +84 901 234 567, 123 Nguyễn Trãi, Quận 1, TP.HCM">${esc(
          state.ad || ""
        )}</textarea>
        <button class="btn pri" data-act="aparse">Phân tích</button>
      </div>
      <div class="pn sec">
        <h3>Kết quả ba dòng</h3>
        ${
          a
            ? `${a.flags.map((f) => `<div class="chip act">${esc(f)}</div>`).join("")}
              <label class="fl">Họ tên<input class="in" id="an" value="${esc(a.name)}" placeholder="Họ tên"></label>
              <label class="fl">Số điện thoại<input class="in" id="aph" value="${esc(
                a.ph
              )}" placeholder="Số điện thoại"></label>
              <label class="fl">Địa chỉ đầy đủ<input class="in" id="aa" value="${esc(
                a.addr
              )}" placeholder="Địa chỉ đầy đủ"></label>
              <div class="row">
                <button class="btn pri" data-act="acopy">${ic("copy")}Sao chép 3 dòng</button>
                <button class="btn" data-act="asave">Lưu vào danh bạ khách</button>
              </div>`
            : `<p class="mu">Kết quả hiển thị ở đây. Nội dung gốc luôn được giữ nguyên ở bên trái.</p>`
        }
      </div>
    </div>`
  );
}

export function registerCustomerActions(register, rerender) {
  register({
    cudet: (el) => {
      state.cuid = el.dataset.id || null;
      rerender();
    },
    cunew: () => openCustomerFormModal(),
    cuedit: (el) => openCustomerFormModal(el.dataset.id),

    cusave: async (el) => {
      const id = el.dataset.k;
      const n = $("#v1").value.trim();
      const p = $("#v2").value.replace(/[\s.]/g, "");
      const a = $("#v3").value.trim();
      const note = $("#v4").value.trim();

      if (!n) return setFormError("Nhập họ tên khách hàng.");
      if (p && !/^(0|\+84)\d{9,10}$/.test(p)) return setFormError("SĐT không hợp lệ.");

      const dup = p && db.data.cust.find((c) => !c.deleted && c.p === p && String(c.id) !== String(id));
      if (dup) return setFormError(`SĐT đã thuộc về khách hàng: ${dup.n}.`);

      if (id) {
        const c = db.findCustomer(id);
        if (!c) return;
        const prev = { n: c.n, p: c.p, a: c.a };
        c.n = n;
        c.p = p;
        c.a = a;
        c.note = note;
        c.addrs = Array.isArray(c.addrs) ? c.addrs : [];
        if (a && !c.addrs.includes(a)) c.addrs.unshift(a);
        db.logAudit(state.user.n, "Sửa khách hàng", c.n, prev, { n, p, a });
      } else {
        const created = { id: genId("CU"), n, p, a, note, addrs: a ? [a] : [] };
        db.data.cust.push(created);
        db.logAudit(state.user.n, "Thêm khách hàng", n, null, { p, a });
      }

      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu thông tin khách hàng", "ok");
    },

    cudel: (el) => {
      const c = db.findCustomer(el.dataset.id);
      if (!c) return;
      if (String(c.id) === "1") {
        return toast("Không thể xóa tài khoản Khách lẻ mặc định.", "dg");
      }
      const invCount = (db.data.inv || []).filter((v) => String(v.cust?.id) === String(c.id)).length;
      const msg =
        invCount > 0
          ? `<p>Khách hàng <b>${esc(c.n)}</b> đã phát sinh <b>${invCount} hóa đơn</b>.</p>
             <p class="mu">Hệ thống sẽ <b>xóa mềm</b> (ẩn khách khỏi danh sách hoạt động) và <b>giữ nguyên toàn bộ lịch sử hóa đơn & giao dịch liên quan</b>.</p>`
          : `<p>Bạn có chắc muốn xóa khách hàng <b>${esc(c.n)}</b> khỏi danh sách?</p>
             <p class="mu">Khách hàng này chưa phát sinh hóa đơn nào.</p>`;
      openModal(
        `Xóa khách hàng · ${c.n}`,
        `${msg}
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Hủy</button>
          <button class="btn dg" data-act="cudel2" data-id="${c.id}">${invCount > 0 ? "Xác nhận xóa mềm" : "Xác nhận xóa"}</button>
        </div>`
      );
    },

    cudel2: async (el) => {
      const c = db.findCustomer(el.dataset.id);
      if (!c || String(c.id) === "1") return;
      const invCount = (db.data.inv || []).filter((v) => String(v.cust?.id) === String(c.id)).length;
      if (invCount > 0) {
        c.deleted = true;
        c.deletedAt = Date.now();
        c.deletedBy = state.user.n;
        db.logAudit(state.user.n, "Xóa mềm khách hàng", c.n, { p: c.p, invCount }, { deleted: true });
      } else {
        db.data.cust = db.data.cust.filter((x) => String(x.id) !== String(c.id));
        db.logAudit(state.user.n, "Xóa khách hàng", c.n, { p: c.p }, null);
      }
      if (String(state.cuid) === String(c.id)) state.cuid = null;
      await db.persist();
      closeModal();
      rerender();
      toast(
        invCount > 0
          ? `Đã xóa mềm khách "${c.n}" (lịch sử ${invCount} hóa đơn vẫn được bảo toàn)`
          : `Đã xóa khách hàng "${c.n}"`,
        "ok"
      );
    },

    cuaddaddr: (el) =>
      openFormModal(
        "Thêm địa chỉ giao hàng",
        `<label class="fl">Địa chỉ mới *<input class="in" id="v1" placeholder="Số nhà, đường, phường, quận, thành phố"></label>`,
        "cuaddaddr2",
        el.dataset.id,
        "Thêm địa chỉ"
      ),

    cuaddaddr2: async (el) => {
      const c = db.findCustomer(el.dataset.k);
      const addr = $("#v1").value.trim();
      if (!c || !addr) return setFormError("Nhập địa chỉ.");
      c.addrs = Array.isArray(c.addrs) ? c.addrs : c.a ? [c.a] : [];
      if (!c.addrs.includes(addr)) c.addrs.push(addr);
      if (!c.a) c.a = addr;
      await db.persist();
      closeModal();
      rerender();
      toast("Đã thêm địa chỉ giao hàng", "ok");
    },

    cusetdef: async (el) => {
      const c = db.findCustomer(el.dataset.id);
      if (!c || !c.addrs) return;
      c.a = c.addrs[Number(el.dataset.i)] || c.a;
      await db.persist();
      rerender();
      toast("Đã đặt địa chỉ mặc định", "ok");
    },

    cudeladdr: async (el) => {
      const c = db.findCustomer(el.dataset.id);
      if (!c || !c.addrs) return;
      const removed = c.addrs.splice(Number(el.dataset.i), 1)[0];
      if (c.a === removed) c.a = c.addrs[0] || "";
      await db.persist();
      rerender();
      toast("Đã xóa địa chỉ", "ok");
    },

    "copy-addr": async (el) => {
      try {
        await copyText(el.dataset.t || "");
        toast("Đã sao chép địa chỉ giao hàng", "ok");
      } catch (_) {
        toast("Trình duyệt chặn sao chép tự động.", "dg");
      }
    },

    cinv: (el) => {
      const found = db.findCustomer(el.dataset.id);
      if (!found) return;
      state.cart = createEmptyCart(db);
      state.cart.cust = deepClone(found);
      saveCartDraftTemp();
      location.hash = "ban-hang";
    },

    aparse: () => {
      state.ad = $("#ad")?.value || "";
      state.ap = parseAddress(state.ad);
      rerender();
    },

    acopy: async () => {
      const text = [$("#an").value, $("#aph").value, $("#aa").value]
        .map((x) => x.trim())
        .filter(Boolean)
        .join("\n");
      try {
        await copyText(text);
        toast("Đã sao chép 3 dòng địa chỉ", "ok");
      } catch (_) {
        toast("Trình duyệt chặn sao chép.", "dg");
      }
    },

    asave: async () => {
      const n = $("#an").value.trim();
      const p = $("#aph").value.replace(/[\s.]/g, "");
      const a = $("#aa").value.trim();
      if (!n || !/^(0|\+84)\d{9,10}$/.test(p)) {
        return toast("Cần họ tên và số điện thoại hợp lệ để lưu khách.", "dg");
      }
      const existing = db.data.cust.find((c) => !c.deleted && c.p === p);
      if (existing) {
        existing.addrs = Array.isArray(existing.addrs) ? existing.addrs : existing.a ? [existing.a] : [];
        if (a && !existing.addrs.includes(a)) {
          existing.addrs.push(a);
          if (!existing.a) existing.a = a;
          await db.persist();
          return toast(`SĐT đã thuộc khách ${existing.n}: đã thêm địa chỉ mới vào hồ sơ khách này.`, "ok");
        }
        return toast(`SĐT đã có khách: ${existing.n} (địa chỉ đã tồn tại).`, "dg");
      }
      db.data.cust.push({ id: genId("CU"), n, p, a, addrs: a ? [a] : [] });
      db.logAudit(state.user.n, "Thêm khách từ tách địa chỉ", n, null, { p, a });
      await db.persist();
      toast("Đã lưu khách hàng mới", "ok");
    },
  });
}
