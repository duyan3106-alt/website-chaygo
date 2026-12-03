import { PAGES } from "./config.js";
import { db } from "./db/database.js";
import { auth, hydrateCachedAdminAvatars } from "./auth.js";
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
    if (pwInput) pwInput.focus();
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

function bindGlobalEvents() {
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
      } else if (act === "login") {
        const pw = $("#pw")?.value || "";
        try {
          await auth.signIn(state.pick, pw);
          await startSyncIfReady();
          if (!state.mustChangePassword) {
            location.hash = "tong-quan";
          }
          render();
        } catch (err) {
          setLoginError(err.message);
        }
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
    if (e.target.id === "pw" && e.key === "Enter") {
      document.querySelector('[data-act="login"]')?.click();
    }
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

function handleLiveSearchInput(target) {
  if (!target) return;
  const id = target.id;

  if (target.dataset?.pc) {
    const selStart = target.selectionStart;
    handlePricingFieldChange(target, render);
    const nextEl = id ? $(`#${id}`) : document.querySelector(`[data-pc="${target.dataset.pc}"]`);
    if (nextEl) {
      nextEl.focus();
      const pos = selStart != null ? Math.min(selStart, nextEl.value.length) : nextEl.value.length;
      try {
        nextEl.setSelectionRange(pos, pos);
      } catch (_) {}
    }
    return;
  }

  if (!["pq", "iq", "cq", "sq", "oq", "cuq", "aq"].includes(id)) return;

  const selStart = target.selectionStart;
  if (id === "cq") {
    const selAct = target.dataset.selAct || "pc";
    openCustomerPickerModal(target.value, selAct);
  } else {
    state[id] = target.value;
    render();
  }

  const nextInput = $(`#${id}`);
  if (nextInput) {
    nextInput.focus();
    const pos = selStart != null ? Math.min(selStart, nextInput.value.length) : nextInput.value.length;
    nextInput.setSelectionRange(pos, pos);
  }
}

async function startSyncIfReady() {
  if (db.isSupabase && state.user && !state.mustChangePassword) {
    await db.startRealtimeSync((_ver, actorEmail) => {
      render();
      if (actorEmail && actorEmail.toLowerCase() !== String(state.user?.e || "").toLowerCase()) {
        toast("Dữ liệu vừa được đồng bộ từ admin khác", "ok");
      }
    });
  }
}

async function bootstrap() {
  loadUIState();
  await db.init();
  hydrateCachedAdminAvatars(db.users);
  restoreCartDraftTemp(db);
  state.pc = createDefaultPricing(db.cfg);
  await auth.restoreSession();
  await startSyncIfReady();

  registerPOSActions(registerActions, render, openPaymentModal, openReceiptModal);
  registerInvoiceActions(registerActions, render);
  registerOrderActions(registerActions, render);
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
