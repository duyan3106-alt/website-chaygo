import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, ym, sA, todayISO, genId, parseVNDateNoon } from "../utils.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcAccountBalance, calcCapitalBalance, isPeriodLocked } from "../core/ledger.js";

const accountName = (id) => (db.data.acc.find((a) => a.id === id) || { n: id }).n;
const adminName = (id) => (db.users.find((u) => u.id === id) || { n: `Admin ${id}` }).n;

export function renderCapital() {
  const capSummary = (admId) => ({
    inAmt: sA((db.data.cap || []).filter((c) => c.adm === admId && c.kind === "in"), (c) => c.amt),
    outAmt: sA((db.data.cap || []).filter((c) => c.adm === admId && c.kind === "out"), (c) => c.amt),
  });
  const totalCap = sA(db.users, (u) => calcCapitalBalance(db.data, u.id));

  return (
    pageHead(
      PAGES["von-gop"],
      `<div class="row">
        <button class="btn pri" data-act="capn" data-k="in">+ Góp vốn</button>
        <button class="btn" data-act="capn" data-k="out">Rút vốn</button>
      </div>`
    ) +
    `<div class="pn" style="margin-bottom:16px">
      <h3>Tổng vốn góp ròng của 3 admin</h3>
      <div class="kv num" style="font-size:28px">${fm(totalCap)}</div>
      <div class="mu" style="font-size:12px">Góp vốn làm tăng số dư quỹ nhưng không phải doanh thu hay lợi nhuận. Chia lợi nhuận không làm giảm vốn góp.</div>
    </div>
    <div class="g g3" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
      ${db.users
        .map((u) => {
          const c = capSummary(u.id);
          return `<div class="pn">
            <h3>${esc(u.n)}</h3>
            <div class="kv num">${fm(calcCapitalBalance(db.data, u.id))}</div>
            <div class="sm">
              <div><span class="mu">Đã góp</span><span class="num">${fm(c.inAmt)}</span></div>
              <div><span class="mu">Đã rút</span><span class="num">${fm(c.outAmt)}</span></div>
            </div>
          </div>`;
        })
        .join("")}
    </div>
    <div class="pn">
      <h3>Lịch sử góp và rút vốn</h3>
      ${
        (db.data.cap || []).length
          ? db.data.cap
              .slice()
              .sort((a, b) => b.at - a.at)
              .map(
                (c) => `<div class="t">
                  <span class="mu">${fmtT(c.at)}</span>
                  <span style="flex:1">${esc(adminName(c.adm))} · ${
                  c.kind === "in" ? "Góp vào" : "Rút ra"
                } · ${esc(accountName(c.acct))}${c.note ? ` · ${esc(c.note)}` : ""}</span>
                  <span class="num" style="color:var(--${c.kind === "in" ? "ok" : "dg"})">${
                  c.kind === "in" ? "+" : "−"
                }${fm(c.amt)}</span>
                </div>`
              )
              .join("")
          : `<p class="mu">Chưa có giao dịch góp hoặc rút vốn.</p>`
      }
    </div>`
  );
}

export function registerCapitalActions(register, rerender) {
  register({
    capn: (el) => {
      const kind = el.dataset.k;
      openFormModal(
        kind === "in" ? "Ghi nhận góp vốn" : "Ghi nhận rút vốn",
        `<label class="fl">Quản trị viên
          <select class="in" id="v1">${db.users
            .map((u) => `<option value="${u.id}">${esc(u.n)}</option>`)
            .join("")}</select>
        </label>
        <label class="fl">Ngày<input class="in" id="v2" type="date" value="${todayISO()}"></label>
        <label class="fl">Số tiền (VND)<input class="in num" id="v3" inputmode="numeric"></label>
        <label class="fl">${kind === "in" ? "Vào quỹ" : "Lấy từ quỹ"}
          <select class="in" id="v4">${(db.data.acc || [])
            .map((a) => `<option value="${esc(a.id)}">${esc(a.n)}</option>`)
            .join("")}</select>
        </label>
        <label class="fl">${kind === "in" ? "Ghi chú" : "Lý do rút vốn (bắt buộc)"}<input class="in" id="v5"></label>`,
        "cap2",
        kind
      );
    },

    cap2: async (el) => {
      const kind = el.dataset.k;
      const adm = Number($("#v1").value);
      const dateStr = $("#v2").value;
      const amt = num($("#v3").value);
      const acct = $("#v4").value;
      const note = $("#v5").value.trim();

      const at = parseVNDateNoon(dateStr);
      if (!dateStr || Number.isNaN(at)) return setFormError("Chọn ngày hợp lệ.");
      if (isPeriodLocked(db.data, ym(at))) {
        return setFormError(`Kỳ ${ym(at)} đã chốt, hãy chọn ngày trong kỳ đang mở.`);
      }
      if (amt <= 0) return setFormError("Số tiền phải lớn hơn 0.");

      if (kind === "out") {
        if (!note) return setFormError("Cần nhập lý do rút vốn.");
        const admBal = calcCapitalBalance(db.data, adm);
        if (amt > admBal) {
          return setFormError(`Vượt quá số dư vốn của ${adminName(adm)} (${fm(admBal)} VND).`);
        }
        const fundBal = calcAccountBalance(db.data, db.getLedger(), acct);
        if (fundBal < amt) {
          return setFormError(`Quỹ ${accountName(acct)} không đủ tiền (${fm(fundBal)} VND).`);
        }
      }

      db.data.cap.push({
        id: genId("V"),
        at,
        adm,
        amt,
        acct,
        note,
        kind,
        by: state.user.n,
      });
      db.logAudit(state.user.n, kind === "in" ? "Góp vốn" : "Rút vốn", adminName(adm), null, {
        amt,
        acct,
        note,
      });
      await db.persist();
      closeModal();
      rerender();
      toast(kind === "in" ? "Đã ghi nhận góp vốn (không tính là doanh thu)" : "Đã ghi nhận rút vốn", "ok");
    },
  });
}
