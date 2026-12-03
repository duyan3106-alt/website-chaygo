import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fm, fmtT, num, dec, ym, genId } from "../utils.js";
import { openModal, openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";
import { calcAccountBalance, calcDistribution } from "../core/ledger.js";
import { renderPeriodSelect } from "./finance.js";

export function renderProfitDistribution() {
  const per = state.dp || ym(Date.now());
  const x = calcDistribution(db.data, db.getLedger(), per, state.rsv);
  const m = x.m;
  const hasEst = m.estN > 0;

  const row = (label, val, bold = false) =>
    `<div><span class="${bold ? "" : "mu"}">${label}</span><span class="num">${
      bold ? `<b>${val}</b>` : val
    }</span></div>`;

  return (
    pageHead(PAGES["chia-loi-nhuan"], `<div class="row">${renderPeriodSelect("dp", false)}</div>`) +
    `<div class="g g2">
      <div class="pn">
        <h3>Cách tính cho kỳ ${esc(x.per)}</h3>
        <div class="sm">
          ${row(`Doanh thu ghi nhận (${m.recN} đơn đã giao)`, fm(m.rev))}
          ${row(`Giá vốn${hasEst ? " (có ước tính)" : ""}`, `−${fm(m.cogs)}`)}
          ${row("Chi phí nội bộ", `−${fm(m.costs)}`)}
          ${row("Thu chi hoạt động ròng", fm(m.opx))}
          ${row("Lợi nhuận thực tế trong kỳ", fm(m.profit), true)}
          <div style="border-top:1px dotted var(--bd);margin-top:6px"></div>
          ${row("Tiền quỹ hiện có", fm(x.cash))}
          ${row(`Dự phòng hiện có${state.rsv != null ? " (nhập tay)" : ""}`, fm(x.res))}
          ${row("Mức giữ lại tối thiểu trong quỹ", fm(x.tg))}
          ${row("Cần giữ thêm từ lợi nhuận", fm(x.need))}
          ${row("Số tiền chia được", fm(x.dd), true)}
        </div>
        <div class="row" style="margin-top:12px">
          ${[500000, 650000, 800000]
            .map(
              (t) =>
                `<button class="btn ${db.data.target === t ? "pri" : ""}" style="height:34px" data-act="tgt" data-v="${t}">${fm(
                  t
                )}</button>`
            )
            .join("")}
          <input class="in num" style="width:120px;height:34px" data-pf="target" inputmode="numeric" value="${
            db.data.target
          }" aria-label="Mức giữ lại tùy chọn">
        </div>
        <label class="fl" style="margin-top:8px">Dự phòng hiện có, nhập tay (để trống để tự tính)
          <input class="in num" data-pf="rsv" inputmode="numeric" value="${state.rsv != null ? state.rsv : ""}">
        </label>
        <p class="mu" style="font-size:12px;margin-top:8px">Nguyên tắc: giữ tối thiểu ${fm(
          x.tg
        )} VND trong quỹ. Khoản khách chưa thanh toán không trừ trước; khi khách chuyển tiền sẽ tự cập nhật vào quỹ.</p>
      </div>

      <div class="pn">
        <h3>Phần chia của 3 admin</h3>
        <div class="sm">
          ${db.users.map((u, i) => row(`${esc(u.n)} (${db.data.ratio[i]}%)`, fm(x.sh[i]))).join("")}
        </div>
        <div class="row" style="margin-top:10px">
          <button class="btn" data-act="ratio">Sửa tỷ lệ chia</button>
        </div>
        <label class="fl" style="margin-top:12px">Chi lợi nhuận từ quỹ
          <select class="in" data-pf="dacct">
            ${(db.data.acc || [])
              .map(
                (a) =>
                  `<option value="${esc(a.id)}" ${(state.dacct || "bank") === a.id ? "selected" : ""}>${esc(
                    a.n
                  )} (còn ${fm(calcAccountBalance(db.data, db.getLedger(), a.id))})</option>`
              )
              .join("")}
          </select>
        </label>
        ${x.block ? `<p class="err" style="margin-top:12px">${esc(x.block)}</p>` : ""}
        ${
          hasEst && !x.block
            ? `<label class="row" style="margin-top:12px;flex-wrap:nowrap">
                <input type="checkbox" id="apr">
                <span>Tôi duyệt chia lợi nhuận có ${m.estN} đơn dùng giá vốn ước tính${
                m.missN ? `, ${m.missN} đơn thiếu giá vốn` : ""
              }.</span>
              </label>`
            : ""
        }
        <button class="btn pri" style="margin-top:12px;width:100%" data-act="dprev" ${
          x.block ? "disabled" : ""
        }>Xem trước và chốt kỳ</button>
      </div>
    </div>
    <div class="pn">
      <h3>Các kỳ đã chốt</h3>
      ${
        (db.data.dist || []).length
          ? db.data.dist
              .slice()
              .reverse()
              .map(
                (d) => `<div class="t" style="flex-wrap:wrap">
                  <b>${esc(d.period)}</b>
                  <span style="flex:1;min-width:200px" class="mu">Lợi nhuận ${fm(d.profit)} · giữ lại ${fm(
                  d.retain
                )} · bởi ${esc(d.by)} · ${fmtT(d.at)}</span>
                  <span class="num"><b>Chia ${fm(d.distr)}</b></span>
                </div>`
              )
              .join("")
          : `<p class="mu">Chưa có kỳ nào được chốt.</p>`
      }
    </div>`
  );
}

export function registerProfitDistributionActions(register, rerender) {
  register({
    tgt: async (el) => {
      const prev = db.data.target;
      db.data.target = Number(el.dataset.v);
      db.logAudit(state.user.n, "Đổi mức giữ quỹ tối thiểu", "Chia lợi nhuận", { target: prev }, { target: db.data.target });
      await db.persist();
      rerender();
    },

    ratio: () =>
      openFormModal(
        "Tỷ lệ chia lợi nhuận (%)",
        db.users
          .map(
            (u, i) =>
              `<label class="fl">${esc(u.n)}<input class="in num" data-r="${i}" inputmode="decimal" value="${
                db.data.ratio[i]
              }"></label>`
          )
          .join("") + `<p class="mu" style="font-size:12px">Tổng tỷ lệ của 3 admin phải đúng 100%.</p>`,
        "ratio2",
        "",
        "Lưu tỷ lệ"
      ),

    ratio2: async () => {
      const r = [...document.querySelectorAll("[data-r]")].map((i) => dec(i.value));
      if (r.some((x) => x < 0) || Math.abs(r[0] + r[1] + r[2] - 100) > 0.0002) {
        return setFormError("Tổng tỷ lệ 3 người phải bằng 100%.");
      }
      const prev = [...db.data.ratio];
      db.data.ratio = r;
      db.logAudit(state.user.n, "Đổi tỷ lệ chia lợi nhuận", "Tài chính", { ratio: prev }, { ratio: r });
      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu tỷ lệ chia lợi nhuận", "ok");
    },

    dprev: () => {
      const per = state.dp || ym(Date.now());
      const x = calcDistribution(db.data, db.getLedger(), per, state.rsv);
      if (x.block) return;
      if (x.m.estN > 0 && !$("#apr")?.checked) {
        return toast("Cần tích xác nhận duyệt chia lợi nhuận có chi phí ước tính.", "dg");
      }
      const acctId = state.dacct || "bank";
      const acctBal = calcAccountBalance(db.data, db.getLedger(), acctId);
      if (acctBal < x.dd) {
        return toast(`Quỹ được chọn không đủ tiền để chi chia lợi nhuận (hiện còn ${fm(acctBal)} VND).`, "dg");
      }

      openModal(
        `Chốt kỳ ${x.per}`,
        `<p class="mu">Sau khi chốt, kỳ này bị khóa và không thể tính lại. Điều chỉnh sau chốt thực hiện bằng bút toán ở Thu chi.</p>
        <div class="sm">
          <div><span class="mu">Lợi nhuận kỳ</span><span class="num">${fm(x.m.profit)}</span></div>
          <div><span class="mu">Giữ lại trong quỹ</span><span class="num">${fm(x.m.profit - x.dd)}</span></div>
          <div><span class="mu">Số dư quỹ sau chia</span><span class="num">${fm(x.cash - x.dd)}</span></div>
          ${db.users.map((u, i) => `<div><span>${esc(u.n)}</span><b class="num">${fm(x.sh[i])}</b></div>`).join("")}
        </div>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" data-act="close">Quay lại</button>
          <button class="btn pri" data-act="dconf" data-p="${esc(x.per)}" data-e="${x.m.estN > 0 ? 1 : 0}">Xác nhận chia và chốt kỳ</button>
        </div>`
      );
    },

    dconf: async (el) => {
      const per = state.dp || ym(Date.now());
      const x = calcDistribution(db.data, db.getLedger(), per, state.rsv);
      if (x.per !== el.dataset.p || x.block) {
        return toast("Số liệu đã thay đổi, hãy kiểm tra lại.", "dg");
      }
      const acct = state.dacct || "bank";
      const record = {
        id: genId("D"),
        at: Date.now(),
        period: x.per,
        profit: x.m.profit,
        cash: x.cash,
        target: x.tg,
        retain: x.m.profit - x.dd,
        distr: x.dd,
        shares: x.sh,
        acct,
        by: state.user.n,
        est: Number(el.dataset.e),
      };
      db.data.dist.push(record);
      db.logAudit(state.user.n, "Chốt kỳ & chia lợi nhuận", x.per, null, {
        profit: x.m.profit,
        distr: x.dd,
        shares: x.sh,
        acct,
      });
      await db.persist();
      closeModal();
      rerender();
      toast(`Đã chốt kỳ ${x.per}`, "ok");
    },
  });
}
