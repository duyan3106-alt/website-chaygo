import { PAGES } from "../config.js";
import { db } from "../db/database.js";
import { state } from "../state.js";
import { $, esc, fmtT, genId, copyText } from "../utils.js";
import { ic } from "../ui/icons.js";
import { openFormModal, setFormError, closeModal, toast } from "../ui/overlay.js";
import { pageHead } from "../navigation.js";

function getMyNotes() {
  const meId = String(state.user?.id || "");
  const all = db.data.personalNotes || [];
  return all.filter((n) => String(n.ownerId) === meId);
}

function openNoteModal(id = "") {
  const item = id ? getMyNotes().find((x) => String(x.id) === String(id)) : null;
  openFormModal(
    item ? "Sửa ghi chú cá nhân" : "Ghi chú cá nhân mới",
    `<label class="fl">Tiêu đề *
      <input class="in" id="nt_title" value="${esc(item?.title || "")}" placeholder="VD: Việc cần làm hôm nay, Link shop Taobao...">
    </label>
    <label class="fl">Nội dung
      <textarea class="in" id="nt_body" rows="6" style="height:auto;padding:10px 12px;resize:vertical" placeholder="Viết ghi chú tự do...">${esc(
        item?.body || ""
      )}</textarea>
    </label>
    <label class="row" style="margin-top:4px;cursor:pointer">
      <input type="checkbox" id="nt_pin" ${item?.pinned ? "checked" : ""}>
      <span>Ghim lên đầu danh sách</span>
    </label>`,
    "ntsave",
    String(id || ""),
    item ? "Lưu thay đổi" : "Lưu ghi chú"
  );
}

export function renderPersonalNotes() {
  const q = (state.ntq || "").toLowerCase();
  const mine = getMyNotes();
  const list = mine
    .filter((n) => !q || `${n.title} ${n.body}`.toLowerCase().includes(q))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.upd || b.at) - (a.upd || a.at));

  return (
    pageHead(
      PAGES["ghi-chu"],
      `<div class="row">
        <label class="srch">${ic("search")}<input id="ntq" value="${esc(
        state.ntq || ""
      )}" placeholder="Tìm trong ghi chú của bạn..." aria-label="Tìm ghi chú"></label>
        <button class="btn pri" data-act="ntnew">${ic("plus")}Ghi chú mới</button>
      </div>`
    ) +
    `<div class="pn" style="margin-bottom:16px">
      <h3>Ghi chú nhanh (${esc(state.user?.n || "Cá nhân")})</h3>
      <div class="row" style="margin-top:8px">
        <input class="in" id="nt_q_title" style="flex:1;min-width:160px" placeholder="Tiêu đề ngắn...">
        <input class="in" id="nt_q_body" style="flex:2;min-width:220px" placeholder="Nội dung ghi chú nhanh...">
        <button class="btn pri" data-act="ntquick">+ Lưu nhanh</button>
      </div>
      <div class="mu" style="font-size:12px;margin-top:6px">
        Ghi chú cá nhân chỉ hiển thị riêng cho tài khoản <b>${esc(state.user?.n || "")}</b> (${mine.length} ghi chú).
      </div>
    </div>` +
    (list.length
      ? `<div class="g g2">
          ${list
            .map(
              (n) => `<div class="pn" style="display:flex;flex-direction:column;gap:8px;${
                n.pinned ? "border-color:var(--ac)" : ""
              }">
                <div class="row" style="justify-content:space-between;flex-wrap:nowrap">
                  <div style="min-width:0">
                    ${n.pinned ? `<span class="chip ac" style="margin-right:6px">Đã ghim</span>` : ""}
                    <b>${esc(n.title)}</b>
                  </div>
                  <span class="mu" style="font-size:11px;white-space:nowrap">${fmtT(n.upd || n.at).slice(0, 10)}</span>
                </div>
                <div style="white-space:pre-wrap;font-size:13.5px;color:var(--tx);flex:1">${esc(n.body || "")}</div>
                <div class="row" style="justify-content:flex-end;border-top:1px dotted var(--bd);padding-top:8px;margin-top:4px">
                  <button class="btn gh" style="height:30px;font-size:12px" data-act="ntpin" data-id="${esc(n.id)}">${
                n.pinned ? "Bỏ ghim" : "Ghim"
              }</button>
                  <button class="btn gh" style="height:30px;font-size:12px" data-act="ntcopy" data-id="${esc(
                    n.id
                  )}">${ic("copy")}Copy</button>
                  <button class="btn gh" style="height:30px;font-size:12px" data-act="ntedit" data-id="${esc(
                    n.id
                  )}">Sửa</button>
                  <button class="btn gh" style="height:30px;font-size:12px;color:var(--dg)" data-act="ntdel" data-id="${esc(
                    n.id
                  )}">Xóa</button>
                </div>
              </div>`
            )
            .join("")}
        </div>`
      : `<div class="pn empty-state">Chưa có ghi chú cá nhân nào. Tạo nhanh ở khung trên hoặc bấm "Ghi chú mới".</div>`)
  );
}

export function registerPersonalNotesActions(register, rerender) {
  register({
    ntnew: () => openNoteModal(),
    ntedit: (el) => openNoteModal(el.dataset.id),

    ntquick: async () => {
      const title = ($("#nt_q_title")?.value || "").trim();
      const body = ($("#nt_q_body")?.value || "").trim();
      if (!title && !body) return toast("Nhập tiêu đề hoặc nội dung ghi chú.", "dg");

      db.data.personalNotes = db.data.personalNotes || [];
      const now = Date.now();
      db.data.personalNotes.unshift({
        id: genId("NT"),
        ownerId: state.user?.id,
        ownerName: state.user?.n || "Admin",
        title: title || body.slice(0, 40),
        body,
        pinned: false,
        at: now,
        upd: now,
      });
      await db.persist();
      rerender();
      toast("Đã lưu ghi chú cá nhân", "ok");
    },

    ntsave: async (el) => {
      const id = el.dataset.k;
      const title = ($("#nt_title")?.value || "").trim();
      const body = ($("#nt_body")?.value || "").trim();
      const pinned = Boolean($("#nt_pin")?.checked);

      if (!title) return setFormError("Vui lòng nhập tiêu đề ghi chú.");

      db.data.personalNotes = db.data.personalNotes || [];
      const now = Date.now();
      if (id) {
        const item = getMyNotes().find((x) => String(x.id) === String(id));
        if (!item) return;
        Object.assign(item, { title, body, pinned, upd: now });
      } else {
        db.data.personalNotes.unshift({
          id: genId("NT"),
          ownerId: state.user?.id,
          ownerName: state.user?.n || "Admin",
          title,
          body,
          pinned,
          at: now,
          upd: now,
        });
      }
      await db.persist();
      closeModal();
      rerender();
      toast("Đã lưu ghi chú cá nhân", "ok");
    },

    ntpin: async (el) => {
      const item = getMyNotes().find((x) => String(x.id) === String(el.dataset.id));
      if (!item) return;
      item.pinned = !item.pinned;
      item.upd = Date.now();
      await db.persist();
      rerender();
    },

    ntcopy: async (el) => {
      const item = getMyNotes().find((x) => String(x.id) === String(el.dataset.id));
      if (!item) return;
      const text = item.body ? `${item.title}\n${item.body}` : item.title;
      try {
        await copyText(text);
        toast("Đã sao chép ghi chú", "ok");
      } catch (_) {
        toast("Không sao chép được.", "dg");
      }
    },

    ntdel: async (el) => {
      const id = el.dataset.id;
      const meId = String(state.user?.id || "");
      db.data.personalNotes = (db.data.personalNotes || []).filter(
        (x) => !(String(x.id) === String(id) && String(x.ownerId) === meId)
      );
      await db.persist();
      rerender();
      toast("Đã xóa ghi chú", "ok");
    },
  });
}
