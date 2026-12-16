import { $, esc } from "../utils.js";
import { ic } from "./icons.js";

export function toast(message, tone = "") {
  const el = document.createElement("div");
  el.className = `toast ${tone}`.trim();
  el.textContent = message;
  el.setAttribute("role", "status");
  document.body.append(el);
  setTimeout(() => el.remove(), 2800);
}

export function closeModal() {
  const ov = $("#ov");
  if (ov) ov.remove();
}

export function openModal(title, bodyHTML) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "ov";
  ov.id = "ov";
  ov.innerHTML = `<div class="md" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="mh">
      <h2>${esc(title)}</h2>
      <button class="btn gh" data-act="close" aria-label="Đóng">${ic("x")}</button>
    </div>
    ${bodyHTML}
  </div>`;
  document.body.append(ov);
  const focusTarget = ov.querySelector("input,select,textarea,a,.btn:not([aria-label='Đóng'])");
  if (focusTarget) focusTarget.focus();
}

export function openFormModal(title, bodyHTML, actionName, key = "", submitLabel = "Lưu") {
  openModal(
    title,
    `${bodyHTML}
    <div class="err" id="fe" role="alert"></div>
    <button class="btn pri" data-act="${esc(actionName)}" data-k="${esc(key)}">${esc(submitLabel)}</button>`
  );
}

export function setFormError(message) {
  const el = $("#fe");
  if (el) el.textContent = message;
}
