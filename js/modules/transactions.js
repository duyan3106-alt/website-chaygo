import { EXPENSE_CATEGORIES, PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, ym, todayISO, genId, parseVNDateNoon } from "../utils.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcAccountBalance, isPeriodLocked } from "../core/ledger.js";
import { renderPeriodSelect } from "./finance.js";

const accountName = (id) => (db.data.acc.find((a) => a.id === id) || { n: id }).n;

export function openTransferModal() {
  const accs = db.data.acc || [];
  if (accs.length < 2) {
    return toast("Cần ít nhất 2 tài khoản quỹ để chuyển quỹ nội bộ.", "dg");
  }
  openFormModal(
    "Chuyển quỹ nội bộ",
    `<label class="fl">Từ quỹ
      <select class="in" id="v1">${accs.map((a) => `<option value="${esc(a.id)}">${esc(a.n)}</option>`).join("")}</select>
    </label>
    <label class="fl">Đến quỹ
      <select class="in" id="v2">${accs
        .map((a, idx) => `<option value="${esc(a.id)}" ${idx === 1 ? "selected" : ""}>${esc(a.n)}</option>`)
        .join("")}</select>
    </label>
    <label class="fl">Số tiền (VND)<input class="in num" id="v3" inputmode="numeric"></label>
    <label class="fl">Ghi chú<input class="in" id="v4" placeholder="Không bắt buộc"></label>
    <p class="mu" style="font-size:12px">Chuyển quỹ không làm thay đổi tổng tiền mặt, không tính là doanh thu hay chi phí.</p>`,
    "xfer2",
    "",
    "Xác nhận chuyển quỹ"
  );
}

export function renderTransactions() {
  const per = state.fp || ym(Date.now());
  const accFilter = state.txacc || "all";
  const dirFilter = state.txdir || "all";

  const list = db.getLedger().filter((e) => {
    if (per !== "all" && ym(e.at) !== per) return false;
    if (accFilter !== "all" && e.acct !== accFilter) return false;
    if (dirFilter === "in" && e.dir <= 0) return false;
    if (dirFilter === "out" && e.dir >= 0) return false;
    return true;
  });

  const totalIn = list.filter((e) => e.dir > 0).reduce((s, e) => s + e.amt, 0);
  const totalOut = list.filter((e) => e.dir < 0).reduce((s, e) => s + e.amt, 0);

  return (
    pageHead(
      PAGES["thu-chi"],
      `<div class="row">
        ${renderPeriodSelect("fp", true)}
        <select class="in" style="width:auto;height:38px" data-pf="txacc" aria-label="Lọc theo quỹ">
          <option value="all" ${accFilter === "all" ? "selected" : ""}>Tất cả quỹ</option>
          ${(db.data.acc || [])
            .map((a) => `<option value="${esc(a.id)}" ${accFilter === a.id ? "selected" : ""}>${esc(a.n)}</option>`)
            .join("")}
        </select>
        <select class="in" style="width:auto;height:38px" data-pf="txdir" aria-label="Lọc thu/chi">
          <option value="all" ${dirFilter === "all" ? "selected" : ""}>Thu & Chi</option>
          <option value="in" ${dirFilter === "in" ? "selected" : ""}>Chỉ tiền vào (+)</option>
          <option value="out" ${dirFilter === "out" ? "selected" : ""}>Chỉ tiền ra (−)</option>
        </select>
        <button class="btn" data-act="txn" data-k="in">+ Thu</button>
        <button class="btn" data-act="txn" data-k="out">+ Chi</button>
        <button class="btn" data-act="xfer">Chuyển quỹ</button>
      </div>`
    ) +
    `<div class="kp">
      <div><div class="mu">Tổng tiền vào (theo lọc)</div><div class="kv num" style="color:var(--ok)">+${fm(totalIn)}</div></div>
      <div><div class="mu">Tổng tiền ra (theo lọc)</div><div class="kv num" style="color:var(--dg)">−${fm(totalOut)}</div></div>
      <div><div class="mu">Chênh lệch dòng tiền</div><div class="kv num">${fm(totalIn - totalOut)}</div></div>
    </div>
    <div class="pn tw">
      <table>
        <thead>
          <tr><th>Mã</th><th>Ngày</th><th>Danh mục</th><th>Mô tả</th><th>Quỹ</th><th>Hóa đơn</th><th class="r">Số tiền</th><th></th></tr>
        </thead>
        <tbody>
          ${
            list.length
              ? list
                  .map(
                    (e) => `<tr>
                      <td class="mu">${esc(String(e.id).slice(-8))}</td>
                      <td>${fmtT(e.at)}</td>
                      <td>
                        ${esc(e.cat)}
                        ${e.auto ? ` <span class="chip">Tự động</span>` : ""}
                        ${e.rvd ? ` <span class="chip dg">Đã đảo</span>` : ""}
                      </td>
                      <td class="mu" style="white-space:normal;min-width:150px">${esc(e.d || "")}</td>
                      <td>${esc(accountName(e.acct))}</td>
                      <td>${
                        e.inv
                          ? `<button class="btn gh" style="height:26px;padding:0 4px" data-act="vi2" data-c="${esc(
                              e.inv
                            )}">${esc(e.inv)}</button>`
                          : "—"
                      }</td>
                      <td class="r num" style="color:var(--${e.dir > 0 ? "ok" : "dg"})">${
                      e.dir > 0 ? "+" : "−"
                    }${fm(e.amt)}</td>
                      <td>${
                        !e.auto && e.k === "op" && !e.rvd && !e.rev
                          ? `<button class="btn gh" data-act="rvs" data-k="${esc(e.id)}">Đảo</button>`
                          : ""
                      }</td>
                    </tr>`
                  )
                  .join("")
              : `<tr><td colspan="8" class="empty-state">Chưa có giao dịch trong kỳ.</td></tr>`
          }
        </tbody>
      </table>
    </div>
    <p class="mu" style="font-size:12px;margin-top:12px">Khoản thu từ khách, hoàn tiền và chi mua hàng các sàn được đồng bộ tự động từ Hóa đơn và Đơn hàng. Giao dịch thủ công không xóa cứng, chỉ đảo bút toán kèm lý do.</p>`
  );
}

export function registerTransactionActions(register, rerender) {
  register({
    txn: (el) => {
      const k = el.dataset.k;
      const cats = k === "in" ? ["Thu khác", "Hoàn phí sàn", "Bút toán điều chỉnh"] : EXPENSE_CATEGORIES;
      openFormModal(
        k === "in" ? "Ghi nhận thu thủ công" : "Ghi nhận chi thủ công",
        `<label class="fl">Ngày<input class="in" id="v1" type="date" value="${todayISO()}"></label>
        <label class="fl">Danh mục
          <select class="in" id="v2">${cats.map((c) => `<option>${esc(c)}</option>`).join("")}</select>
        </label>
        <label class="fl">Số tiền (VND)<input class="in num" id="v4" inputmode="numeric"></label>
        <label class="fl">Tài khoản quỹ
          <select class="in" id="v3">${(db.data.acc || [])
            .map((a) => `<option value="${esc(a.id)}">${esc(a.n)}</option>`)
            .join("")}</select>
        </label>
        <label class="fl">Mô tả<input class="in" id="v5"></label>
        <label class="fl">Mã hóa đơn liên quan (nếu có)<input class="in" id="v6" placeholder="Để trống nếu là chi phí chung"></label>
        ${
          k === "out"
            ? `<p class="mu" style="font-size:12px">Chi mua hàng Pinduoduo/Taobao... đã tự động ghi từ tab Đơn mua hàng, không cần nhập trùng. Danh mục "Mua hàng" không trừ vào lợi nhuận để tránh tính 2 lần.</p>`
            : ""
        }`,
        "tx2",
        k
      );
    },

    tx2: async (el) => {
      const k = el.dataset.k;
      const dateStr = $("#v1").value;
      const cat = $("#v2").value;
      const acct = $("#v3").value;
      const amt = num($("#v4").value);
      const desc = $("#v5").value.trim();
      const invCode = $("#v6").value.trim();

      if (!dateStr) return setFormError("Chọn ngày giao dịch.");
      const at = parseVNDateNoon(dateStr);
      if (isPeriodLocked(db.data, ym(at))) {
        return setFormError(`Kỳ ${ym(at)} đã chốt. Hãy ghi bút toán điều chỉnh vào kỳ đang mở.`);
      }
      if (amt <= 0) return setFormError("Số tiền phải lớn hơn 0.");
      if (invCode && !db.findInvoice(invCode)) {
        return setFormError(`Không tìm thấy hóa đơn ${invCode}.`);
      }
      if (k === "out") {
        const curBal = calcAccountBalance(db.data, db.getLedger(), acct);
        if (curBal < amt) {
          return setFormError(`Quỹ ${accountName(acct)} không đủ tiền (hiện còn ${fm(curBal)} VND).`);
        }
      }

      const entry = {
        id: genId("M"),
        at,
        dir: k === "in" ? 1 : -1,
        cat,
        amt,
        acct,
        inv: invCode,
        d: desc,
        by: state.user.n,
        k: "op",
      };
      db.data.ft.push(entry);
      db.logAudit(state.user.n, k === "in" ? "Thu thủ công" : "Chi thủ công", entry.id, null, {
        cat,
        amt,
        acct,
        inv: invCode,
      });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã ghi nhận giao dịch", "ok");
    },

    rvs: (el) => {
      const orig = db.data.ft.find((t) => t.id === el.dataset.k);
      if (!orig) return;
      const origMonth = ym(orig.at);
      const defaultDate = isPeriodLocked(db.data, origMonth)
        ? todayISO()
        : new Date(orig.at + 7 * 3600 * 1000).toISOString().slice(0, 10);

      openFormModal(
        "Đảo bút toán",
        `<p class="mu">Giao dịch gốc (${esc(orig.cat)} · ${fm(orig.amt)} VND) được giữ nguyên. Hệ thống tạo thêm một bút toán ngược dấu.</p>
        <label class="fl">Ngày ghi nhận bút toán đảo<input class="in" id="v2" type="date" value="${defaultDate}"></label>
        <label class="fl">Lý do đảo bút toán (bắt buộc)<input class="in" id="v1"></label>`,
        "rvs2",
        orig.id,
        "Xác nhận đảo bút toán"
      );
    },

    rvs2: async (el) => {
      const reason = $("#v1").value.trim();
      const dateStr = $("#v2").value || todayISO();
      const orig = db.data.ft.find((t) => t.id === el.dataset.k);
      if (!orig) return;
      if (!reason) return setFormError("Cần nhập lý do đảo bút toán.");

      const at = parseVNDateNoon(dateStr);
      if (isPeriodLocked(db.data, ym(at))) {
        return setFormError(`Kỳ ${ym(at)} đã chốt. Chọn ngày trong kỳ đang mở.`);
      }

      orig.rvd = 1;
      const revEntry = {
        id: genId("M"),
        at,
        dir: -orig.dir,
        cat: `Đảo: ${orig.cat}`,
        bc: orig.bc || orig.cat,
        amt: orig.amt,
        acct: orig.acct,
        inv: orig.inv || "",
        d: `Đảo ${String(orig.id).slice(-6)}: ${reason}`,
        by: state.user.n,
        k: orig.k || "op",
        rev: orig.id,
      };
      db.data.ft.push(revEntry);
      db.logAudit(state.user.n, "Đảo bút toán", orig.id, { amt: orig.amt, cat: orig.cat }, { reason, revId: revEntry.id });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã tạo bút toán đảo", "ok");
    },

    xfer: () => openTransferModal(),

    xfer2: async () => {
      const fromId = $("#v1").value;
      const toId = $("#v2").value;
      const amt = num($("#v3").value);
      const note = ($("#v4")?.value || "").trim();

      if (fromId === toId) return setFormError("Chọn hai tài khoản quỹ khác nhau.");
      if (amt <= 0) return setFormError("Số tiền chuyển phải lớn hơn 0.");

      const fromBal = calcAccountBalance(db.data, db.getLedger(), fromId);
      if (fromBal < amt) {
        return setFormError(`Quỹ nguồn không đủ tiền (hiện còn ${fm(fromBal)} VND).`);
      }

      const now = Date.now();
      const baseId = genId("X");
      db.data.ft.push(
        {
          id: `${baseId}a`,
          at: now,
          dir: -1,
          cat: "Chuyển quỹ",
          amt,
          acct: fromId,
          d: `Đến ${accountName(toId)}${note ? ` · ${note}` : ""}`,
          by: state.user.n,
          k: "xfer",
        },
        {
          id: `${baseId}b`,
          at: now,
          dir: 1,
          cat: "Chuyển quỹ",
          amt,
          acct: toId,
          d: `Từ ${accountName(fromId)}${note ? ` · ${note}` : ""}`,
          by: state.user.n,
          k: "xfer",
        }
      );
      db.logAudit(state.user.n, "Chuyển quỹ nội bộ", `${accountName(fromId)} → ${accountName(toId)}`, null, {
        amt,
        note,
      });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã chuyển quỹ nội bộ", "ok");
    },
  });
}
