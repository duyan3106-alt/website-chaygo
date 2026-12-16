import { PAGES } from "./config.js";
import { db } from "./db/database.js";
import { auth, hydrateCachedAdminAvatars, clearRememberedPassword } from "./auth.js";
import {
  state,
  loadUIState,
  setSidebarCollapsed,
  restoreCartDraftTemp,
  createDefaultPricing,
} from "./state.js";
import { $ } from "./utils.js";
import { closeModal, toast } from "./ui/overlay.js";
import {
  renderLoginView,
  renderForcePasswordChangeView,
  renderShell,
  openNotificationsModal,
  openMobileMenuModal,
  resolveCurrentRoute,
  isDevDebugEnabled,
} from "./navigation.js";
import { evaluatePasswordChecks } from "./core/password-policy.js";
import { renderDesignSystem } from "./modules/design-system.js";
import { renderDashboard } from "./modules/dashboard.js";
import {
  renderPOS,
  openCustomerPickerModal,
  registerPOSActions,
  handlePOSFieldChange,
} from "./modules/pos.js";
import {
  renderInvoices,
  openPaymentModal,
  openReceiptModal,
  registerInvoiceActions,
  handleInvoiceFilterChange,
  handlePaymentInputChange,
} from "./modules/invoices.js";
import {
  renderOrders,
  registerOrderActions,
  handleOrderFieldChange,
} from "./modules/orders.js";
import {
  renderTracking,
  registerTrackingActions,
  handleTrackingFieldChange,
} from "./modules/tracking.js";
import {
  renderPersonalNotes,
  registerPersonalNotesActions,
} from "./modules/notes.js";
import {
  renderRequests,
  registerRequestActions,
  handleRequestFieldChange,
} from "./modules/requests.js";
import {
  checkAndTriggerPushAlerts,
  markNotificationRead,
  markAllNotificationsRead,
  requestDevicePushPermission,
  syncPushSubscriptionIfGranted,
  flushPendingBackgroundPushes,
} from "./core/notifications.js";
import {
  renderProducts,
  registerProductActions,
  handleProductFilterChange,
} from "./modules/products.js";
import {
  renderCustomers,
  renderAddressParser,
  registerCustomerActions,
} from "./modules/customers.js";
import {
  renderPricing,
  registerPricingActions,
  handlePricingFieldChange,
} from "./modules/pricing.js";
import { renderFinance } from "./modules/finance.js";
import { renderTransactions, registerTransactionActions } from "./modules/transactions.js";
import { renderCashFunds, registerCashFundActions } from "./modules/cash-funds.js";
import { renderCapital, registerCapitalActions } from "./modules/capital.js";
import {
  renderProfitDistribution,
  registerProfitDistributionActions,
} from "./modules/profit-distribution.js";
import {
  renderSettings,
  registerSettingsActions,
  handleFinanceAndSettingsChange,
} from "./modules/settings.js";

const actions = {};
let isComposing = false;

export function registerActions(map) {
  Object.assign(actions, map);
}

function renderRouteContent(route) {
  switch (route) {
    case "tong-quan":
      return renderDashboard();
    case "ban-hang":
      return renderPOS();
    case "hoa-don":
      return renderInvoices();
    case "don-hang":
      return renderOrders();
    case "van-don":
      return renderTracking();
    case "ghi-chu":
      return renderPersonalNotes();
    case "phieu-yeu-cau":
      return renderRequests();
    case "san-pham":
      return renderProducts();
    case "khach-hang":
      return renderCustomers();
    case "dia-chi":
      return renderAddressParser();
    case "tinh-gia":
      return renderPricing();
    case "tai-chinh":
      return renderFinance();
    case "thu-chi":
      return renderTransactions();
    case "quy":
      return renderCashFunds();
    case "von-gop":
      return renderCapital();
    case "chia-loi-nhuan":
      return renderProfitDistribution();
    case "cai-dat":
      return renderSettings();
    case "design":
      return isDevDebugEnabled() ? renderDesignSystem() : renderDashboard();
    default:
      return renderDashboard();
  }
}

export function render() {
  const root = $("#root");
  if (!root) return;

  if (!state.user) {
    resolveCurrentRoute();
    root.innerHTML = renderLoginView();
    const pwInput = $("#pw");
    const loginBtn = $("#btn-login");
    if (pwInput) {
      if (pwInput.value && loginBtn) loginBtn.focus();
      else pwInput.focus();
    }
    return;
  }

  if (state.mustChangePassword) {
    document.title = "Đổi mật khẩu lần đầu · CHAYGO.ORDER";
    root.innerHTML = renderForcePasswordChangeView();
    const npw1 = $("#npw1");
    if (npw1) npw1.focus();
    return;
  }

  const route = resolveCurrentRoute();
  const prevMain = $("#ct");
  const prevScrollTop = prevMain ? prevMain.scrollTop : 0;

  root.innerHTML = renderShell(renderRouteContent(route));

  const nextMain = $("#ct");
  if (nextMain && prevScrollTop > 0) {
    nextMain.scrollTop = prevScrollTop;
  }
}

function setLoginError(msg) {
  const errEl = $("#lgerr");
  const pwEl = $("#pw");
  if (errEl) errEl.textContent = msg;
  if (pwEl) pwEl.classList.add("bad");
}

/**
 * Cập nhật live trạng thái 5 điều kiện mật khẩu (tick xanh / xám) và trạng thái nút Lưu
 * trực tiếp trên DOM để không mất focus khi đang nhập.
 */
function updatePasswordChecklistUI(prefix, pw1Id, pw2Id, btnId, prevPw = "", requireCurId = "") {
  const listEl = $(`#${prefix}-pw-rules`);
  if (!listEl) return;

  const pw1 = $(`#${pw1Id}`)?.value || "";
  const pw2 = $(`#${pw2Id}`)?.value || "";
  const curVal = requireCurId ? $(`#${requireCurId}`)?.value || "" : "";
  const effectivePrev = requireCurId ? curVal : prevPw;
  const check = evaluatePasswordChecks(pw1, pw2, effectivePrev);

  listEl.querySelectorAll("[data-pw-rule]").forEach((li) => {
    const key = li.dataset.pwRule;
    const ok = Boolean(check[key]);
    li.classList.toggle("ok", ok);
    const mark = li.querySelector(".pw-mark");
    if (mark) mark.textContent = ok ? "✓" : "○";
  });

  const matchEl = $(`#${prefix}-pw-match`);
  if (matchEl) {
    if (!pw2) {
      matchEl.textContent = "";
      matchEl.className = "pw-match";
    } else if (check.matchesConfirm) {
      matchEl.textContent = "✓ Mật khẩu xác nhận trùng khớp";
      matchEl.className = "pw-match ok";
    } else {
      matchEl.textContent = "Mật khẩu xác nhận chưa trùng khớp";
      matchEl.className = "pw-match dg";
    }
  }

  const errEl = prefix === "force" ? $("#pwerr") : $("#fe");
  if (errEl && pw1 && !check.notSameAsPrev) {
    errEl.textContent = "Mật khẩu mới không được trùng với mật khẩu mặc định / hiện tại.";
  } else if (errEl && check.notSameAsPrev) {
    errEl.textContent = "";
  }

  const btn = $(`#${btnId}`);
  if (btn) {
    const hasCurrent = !requireCurId || curVal.length > 0;
    btn.disabled = !(check.allValid && hasCurrent);
  }
}

let isLoggingIn = false;
async function submitLoginForm() {
  if (isLoggingIn) return;
  isLoggingIn = true;
  const btn = $("#btn-login");
  if (btn) btn.disabled = true;
  const pw = $("#pw")?.value || "";
  const remember = $("#rem-pw") ? Boolean($("#rem-pw").checked) : true;
  try {
    await auth.signIn(state.pick, pw, remember);
    await startSyncIfReady();
    if (!state.mustChangePassword) {
      location.hash = "tong-quan";
    }
    render();
  } catch (err) {
    setLoginError(err.message);
  } finally {
    isLoggingIn = false;
    const b = $("#btn-login");
    if (b) b.disabled = false;
  }
}

function bindGlobalEvents() {
  document.addEventListener("submit", async (e) => {
    if (e.target && e.target.id === "login-form") {
      e.preventDefault();
      await submitLoginForm();
    }
  });
  document.addEventListener("compositionstart", () => {
    isComposing = true;
  });
  document.addEventListener("compositionend", (e) => {
    isComposing = false;
    handleLiveSearchInput(e.target);
  });

  document.addEventListener("click", async (e) => {
    if (e.target.id === "ov") return closeModal();
    const el = e.target.closest("[data-act]");
    if (!el) return;

    const act = el.dataset.act;
    try {
      if (act === "pick") {
        state.pick = Number(el.dataset.id);
        render();
      } else if (act === "unpick") {
        state.pick = null;
        render();
      } else if (act === "forget-pw") {
        clearRememberedPassword(state.pick);
        const pwInput = $("#pw");
        if (pwInput) pwInput.value = "";
        render();
        toast("Đã xóa mật khẩu đã lưu trên máy này", "ok");
      } else if (act === "login") {
        await submitLoginForm();
      } else if (act === "force-pw-save") {
        const n1 = $("#npw1")?.value || "";
        const n2 = $("#npw2")?.value || "";
        try {
          await auth.changePassword(n1, n2);
          await startSyncIfReady();
          location.hash = "tong-quan";
          render();
          toast("Đổi mật khẩu thành công. Chào mừng bạn vào CHAYGO.ORDER.", "ok");
        } catch (err) {
          const errEl = $("#pwerr");
          if (errEl) errEl.textContent = err.message;
        }
      } else if (act === "logout") {
        await auth.signOut();
        closeModal();
        render();
      } else if (act === "col") {
        setSidebarCollapsed(!state.col);
        render();
      } else if (act === "close") {
        closeModal();
      } else if (act === "bell") {
        openNotificationsModal();
      } else if (act === "enable-push") {
        try {
          const res = await requestDevicePushPermission();
          render();
          if ($("#ov")) openNotificationsModal();
          toast(
            res?.backgroundPush
              ? "Đã bật thông báo đẩy nền dạng Banner thành công!"
              : "Đã bật thông báo trong app (nhập VAPID Key trong Cài đặt → Dữ liệu để nhận Banner ngoài app).",
            "ok"
          );
        } catch (err) {
          toast(err.message || "Không thể bật thông báo đẩy.", "dg");
        }
      } else if (act === "notif-read-all") {
        if (markAllNotificationsRead(db.data, state.user?.id) > 0) {
          await db.persist();
        }
        render();
        openNotificationsModal();
      } else if (act === "notif-open") {
        const nid = el.dataset.id;
        const targetRoute = el.dataset.route || "tong-quan";
        const refId = el.dataset.ref || "";
        if (markNotificationRead(db.data, nid, state.user?.id)) {
          await db.persist();
        }
        closeModal();
        if (targetRoute === "don-hang" && refId) {
          state.od = refId;
          state.ot = "tq";
        }
        if (location.hash === `#${targetRoute}`) render();
        else location.hash = targetRoute;
      } else if (act === "menu") {
        openMobileMenuModal();
      } else if (act === "t-ok") {
        toast("Đã lưu thay đổi", "ok");
      } else if (act === "t-dg") {
        toast("Không lưu được: kiểm tra lại dữ liệu đầu vào", "dg");
      } else if (actions[act]) {
        await actions[act](el);
      }
    } catch (err) {
      toast(err?.message || "Đã xảy ra lỗi khi xử lý thao tác.", "dg");
    }
  });

  document.addEventListener("change", async (e) => {
    const t = e.target;
    if (handlePOSFieldChange(t, render)) return;
    if (handlePaymentInputChange(t)) return;
    if (handleInvoiceFilterChange(t, render)) return;
    if (await handleOrderFieldChange(t, render)) return;
    if (await handleTrackingFieldChange(t, render)) return;
    if (handleRequestFieldChange(t, render)) return;
    if (handleProductFilterChange(t, render)) return;
    if (handlePricingFieldChange(t, render)) return;
    if (await handleFinanceAndSettingsChange(t, render)) return;
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t?.id === "npw1" || t?.id === "npw2") {
      updatePasswordChecklistUI("force", "npw1", "npw2", "btn-force-pw-save", state.lastLoginPasswordTemp);
      return;
    }
    if (t?.id === "cpw0" || t?.id === "cpw1" || t?.id === "cpw2") {
      updatePasswordChecklistUI("chg", "cpw1", "cpw2", "btn-chg-pw-save", "", "cpw0");
      return;
    }
    if (isComposing) return;
    handleLiveSearchInput(t);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();

    if ((e.target.id === "npw1" || e.target.id === "npw2") && e.key === "Enter") {
      const btn = $("#btn-force-pw-save");
      if (btn && !btn.disabled) btn.click();
    }
    if (e.target.id === "q" && e.key === "Enter") {
      const kw = e.target.value.trim().toLowerCase();
      const hit = Object.keys(PAGES).find(
        (k) => (k !== "design" || isDevDebugEnabled()) && PAGES[k].t.toLowerCase().includes(kw)
      );
      if (kw && hit) {
        location.hash = hit;
      } else {
        toast("Không có trang khớp với từ khóa", "dg");
      }
    }
  });

  window.addEventListener("hashchange", render);
  window.addEventListener("online", async () => {
    if (state.user) {
      if (db.isSupabase) {
        try {
          await db.reloadFromServer();
        } catch (_) {}
      }
      render();
    }
  });
  window.addEventListener("offline", () => state.user && render());
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "visible" && state.user && !state.mustChangePassword) {
      if (db.isSupabase) {
        try {
          await db.reloadFromServer();
        } catch (_) {}
      }
      render();
      await checkAndTriggerPushAlerts(false);
    }
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.installPrompt = e;
    if (state.user && state.route === "cai-dat") render();
  });
  window.addEventListener("appinstalled", () => {
    state.installPrompt = null;
    toast("Đã cài đặt ứng dụng", "ok");
  });
}

function patchLiveSearchDOM(id, target) {
  // 1) Modal chọn khách hàng (#cq): chỉ thay danh sách #cust-pick-list, giữ nguyên ô #cq
  if (id === "cq") {
    const selAct = target.dataset.selAct || "pc";
    const listWrap = $("#cust-pick-list");
    if (!listWrap) {
      openCustomerPickerModal(target.value, selAct);
      return;
    }
    const q = String(target.value || "").toLowerCase();
    const list = (db.data.cust || []).filter(
      (c) => !c.deleted && `${c.n} ${c.p || ""} ${c.a || ""}`.toLowerCase().includes(q)
    );
    const escStr = (v) =>
      String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
    listWrap.innerHTML = list.length
      ? list
          .map(
            (c) => `<button class="pk" data-act="${escStr(selAct)}" data-id="${c.id}">
              <span class="av">${escStr((c.n || "?")[0])}</span>
              <span style="flex:1;min-width:0">
                <b>${escStr(c.n)}</b><br>
                <span class="mu" style="font-size:12px">${escStr(c.p || "Chưa có SĐT")}${
              c.a ? ` · ${escStr(c.a.slice(0, 48))}` : ""
            }</span>
              </span>
            </button>`
          )
          .join("")
      : `<p class="mu" style="padding:8px 0">Không có khách khớp. Tạo khách mới bên dưới.</p>`;
    return;
  }

  const tmp = document.createElement("div");
  tmp.innerHTML = renderRouteContent(state.route);

  // 2) Tìm sản phẩm POS (#pq): chỉ cập nhật #pos-prod-list
  if (id === "pq") {
    const cur = $("#pos-prod-list");
    const next = tmp.querySelector("#pos-prod-list");
    if (cur && next) {
      cur.innerHTML = next.innerHTML;
      return;
    }
  }

  // 3) Tìm nhật ký Cài đặt (#aq): chỉ cập nhật #audit-log-list
  if (id === "aq") {
    const cur = $("#audit-log-list");
    const next = tmp.querySelector("#audit-log-list");
    if (cur && next) {
      cur.innerHTML = next.innerHTML;
      return;
    }
  }

  // 4) Tất cả trang có thanh tìm kiếm trong .ph (#tkq, #oq, #iq, #sq, #cuq, #ntq, #rqq):
  //    Giữ nguyên hoàn toàn phần tử .ph (và ô input đang focus) để bàn phím số iPhone KHÔNG bị nhảy về chữ!
  const mainEl = $("#ct");
  const headerEl = mainEl?.firstElementChild;
  if (mainEl && headerEl && headerEl.contains(target)) {
    while (headerEl.nextSibling) {
      headerEl.nextSibling.remove();
    }
    const nextChildren = [...tmp.children].slice(1);
    nextChildren.forEach((node) => mainEl.appendChild(node));
    return;
  }

  // Fallback an toàn nếu không khớp layout chuẩn
  const selStart = target.selectionStart;
  render();
  const nextInput = $(`#${id}`);
  if (nextInput) {
    nextInput.focus();
    const pos = selStart != null ? Math.min(selStart, nextInput.value.length) : nextInput.value.length;
    nextInput.setSelectionRange(pos, pos);
  }
}

function handleLiveSearchInput(target) {
  if (!target) return;
  const id = target.id;

  if (target.dataset?.pc) {
    handlePricingFieldChange(target, render);
    return;
  }

  if (!["pq", "iq", "cq", "sq", "oq", "cuq", "aq", "tkq", "ntq", "rqq"].includes(id)) return;

  if (id !== "cq") {
    state[id] = target.value;
  }
  patchLiveSearchDOM(id, target);
}

async function startSyncIfReady() {
  if (state.user && !state.mustChangePassword) {
    await syncPushSubscriptionIfGranted();
    await checkAndTriggerPushAlerts(true);
  }
  if (db.isSupabase && state.user && !state.mustChangePassword) {
    await db.startRealtimeSync(async (_ver, actorEmail) => {
      // Bảo toàn ô nhập nhanh đang gõ nếu có admin khác vừa đồng bộ
      const activeId = document.activeElement?.id || "";
      const keepDraftIds = ["tk_q_code", "tk_q_prod", "nt_q_title", "nt_q_body"];
      const savedDrafts = {};
      keepDraftIds.forEach((k) => {
        const el = $(`#${k}`);
        if (el && el.value) savedDrafts[k] = el.value;
      });
      const isEditingQuick = keepDraftIds.includes(activeId) || ["tkq", "oq", "iq", "sq", "cuq", "ntq", "rqq", "pq", "aq"].includes(activeId);

      if (isEditingQuick) {
        if (["tkq", "oq", "iq", "sq", "cuq", "ntq", "rqq", "pq", "aq"].includes(activeId)) {
          patchLiveSearchDOM(activeId, document.activeElement);
        }
      } else {
        render();
        Object.entries(savedDrafts).forEach(([k, val]) => {
          const el = $(`#${k}`);
          if (el) el.value = val;
        });
      }

      await checkAndTriggerPushAlerts(false);
      if (actorEmail && actorEmail.toLowerCase() !== String(state.user?.e || "").toLowerCase()) {
        toast("Dữ liệu vừa được đồng bộ từ admin khác", "ok");
      }
    });
  }
}

async function bootstrap() {
  loadUIState();
  db.onAfterPersist(() => {
    flushPendingBackgroundPushes().catch(() => {});
  });
  await db.init();
  hydrateCachedAdminAvatars(db.users);
  restoreCartDraftTemp(db);
  state.pc = createDefaultPricing(db.cfg);
  await auth.restoreSession();
  await startSyncIfReady();

  registerPOSActions(registerActions, render, openPaymentModal, openReceiptModal);
  registerInvoiceActions(registerActions, render);
  registerOrderActions(registerActions, render);
  registerTrackingActions(registerActions, render);
  registerPersonalNotesActions(registerActions, render);
  registerRequestActions(registerActions, render);
  registerProductActions(registerActions, render);
  registerCustomerActions(registerActions, render);
  registerPricingActions(registerActions, render);
  registerTransactionActions(registerActions, render);
  registerCashFundActions(registerActions, render);
  registerCapitalActions(registerActions, render);
  registerProfitDistributionActions(registerActions, render);
  registerSettingsActions(registerActions, render);

  bindGlobalEvents();
  render();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (isLocalHost) {
    // Tự động gỡ Service Worker & cache cũ khi chạy local để luôn nhận bản code mới nhất
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if (window.caches?.keys) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
    return;
  }
  if (location.protocol !== "https:") return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(() => {});
  });
}

registerServiceWorker();
bootstrap();
