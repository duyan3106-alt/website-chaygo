import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, num, ym, sA, genId } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcAccountBalance, calcPeriodMetrics, calcTotalCash } from "../core/ledger.js";
import { renderPeriodSelect } from "./finance.js";

export function renderCashFunds() {
  const per = state.fp || ym(Date.now());
  const inPeriod = (e) => per === "all" || ym(e.at) === per;
  const ledger = db.getLedger();
  const totalCash = calcTotalCash(db.data, ledger);
  const allMetrics = calcPeriodMetrics(db.data, ledger, "all");

  return (
    pageHead(
      PAGES.quy,
      `<div class="row">
        ${renderPeriodSelect("fp", true)}
        <button class="btn" data-act="xfer">Chuyển quỹ</button>
        <button class="btn" data-act="opn">Số dư đầu kỳ</button>
        <button class="btn pri" data-act="accnew">${ic("plus")}Thêm quỹ</button>
      </div>`
    ) +
    `<div class="pn" style="margin-bottom:16px">
      <h3>Tổng số dư quỹ hiện tại</h3>
      <div class="kv num" style="font-size:30px">${fm(totalCash)}</div>
      <div class="mu">COD chờ đối soát (${fm(
        allMetrics.cod
      )} VND) chưa nằm trong số dư quỹ. Chuyển khoản chưa xác nhận cũng chưa tính.</div>
    </div>
    <div class="g g2">
      ${(db.data.acc || [])
        .map((a) => {
          const entries = ledger.filter((e) => e.acct === a.id && inPeriod(e));
          const inflow = sA(entries.filter((e) => e.dir > 0), (e) => e.amt);
          const outflow = sA(entries.filter((e) => e.dir < 0), (e) => e.amt);
          const curBal = calcAccountBalance(db.data, ledger, a.id);
          return `<div class="pn">
            <div class="row" style="justify-content:space-between">
              <h3>${esc(a.n)}</h3>
              <button class="btn gh" style="height:28px;font-size:12px" data-act="accren" data-id="${esc(
                a.id
              )}">Đổi tên</button>
            </div>
            <div class="kv num">${fm(curBal)}</div>
            <div class="sm">
              <div><span class="mu">Số dư đầu kỳ</span><span class="num">${fm(a.open || 0)}</span></div>
              <div><span class="mu">Tiền vào trong kỳ</span><span class="num" style="color:var(--ok)">+${fm(inflow)}</span></div>
              <div><span class="mu">Tiền ra trong kỳ</span><span class="num" style="color:var(--dg)">−${fm(outflow)}</span></div>
            </div>
          </div>`;
        })
        .join("")}
    </div>
    <p class="mu" style="font-size:12px">Công thức quỹ: Số dư = Số dư đầu kỳ + Tiền vào đã xác nhận − Tiền ra đã xác nhận. Chuyển quỹ giữa các tài khoản làm đổi từng số dư nhưng không tính là thu hay chi.</p>`
  );
}

export function registerCashFundActions(register, rerender) {
  register({
    opn: () =>
      openFormModal(
        "Cập nhật số dư đầu kỳ",
        (db.data.acc || [])
          .map(
            (a) =>
              `<label class="fl">${esc(a.n)}<input class="in num" data-o="${esc(
                a.id
              )}" inputmode="numeric" value="${a.open || 0}"></label>`
          )
          .join("") +
          `<p class="mu" style="font-size:12px">Nhập số dư thật tại thời điểm bắt đầu theo dõi hệ thống.</p>`,
        "opn2",
        "",
        "Cập nhật số dư đầu kỳ"
      ),

    opn2: async () => {
      const prev = db.data.acc.map((a) => ({ id: a.id, open: a.open }));
      document.querySelectorAll("[data-o]").forEach((inp) => {
        const acc = db.data.acc.find((a) => a.id === inp.dataset.o);
        if (acc) acc.open = num(inp.value);
      });
      const next = db.data.acc.map((a) => ({ id: a.id, open: a.open }));
      db.logAudit(state.user.n, "Cập nhật số dư đầu kỳ", "Quỹ kinh doanh", prev, next);
      await db.persist();
      closeModal();
      rerender();
      toast("Đã cập nhật số dư đầu kỳ", "ok");
    },

    accnew: () =>
      openFormModal(
        "Thêm tài khoản quỹ",
        `<label class="fl">Tên tài khoản quỹ *<input class="in" id="v1" placeholder="Ví dụ: Ví MoMo, Techcombank..."></label>
        <label class="fl">Số dư đầu kỳ (VND)<input class="in num" id="v2" inputmode="numeric" value="0"></label>`,
        "accnew2",
        "",
        "Thêm quỹ"
      ),

    accnew2: async () => {
      const name = $("#v1").value.trim();
      const open = num($("#v2").value);
      if (!name) return setFormError("Nhập tên tài khoản quỹ.");
      const created = { id: genId("acc_"), n: name, open };
      db.data.acc.push(created);
      db.logAudit(state.user.n, "Thêm tài khoản quỹ", name, null, { open });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã thêm tài khoản quỹ mới", "ok");
    },

    accren: (el) => {
      const acc = db.data.acc.find((a) => a.id === el.dataset.id);
      if (!acc) return;
      openFormModal(
        "Đổi tên quỹ",
        `<label class="fl">Tên mới *<input class="in" id="v1" value="${esc(acc.n)}"></label>`,
        "accren2",
        acc.id,
        "Lưu tên mới"
      );
    },

    accren2: async (el) => {
      const acc = db.data.acc.find((a) => a.id === el.dataset.k);
      const name = $("#v1").value.trim();
      if (!acc || !name) return setFormError("Nhập tên quỹ.");
      const prev = acc.n;
      acc.n = name;
      db.logAudit(state.user.n, "Đổi tên quỹ", acc.id, { n: prev }, { n: name });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã đổi tên quỹ", "ok");
    },
  });
}
