import { APP_NAME, BOTTOM_NAV_IDS, BRAND_LOGO_PATH, NAV_ITEMS, PAGES } from "./config.js";
import { db } from "./db/database.js";
import { state } from "./state.js";
import { esc, fm } from "./utils.js";
import { ic } from "./ui/icons.js";
import { renderAdminAvatar } from "./ui/avatar.js";
import { openModal } from "./ui/overlay.js";
import { calcInvoiceSummary } from "./core/calculations.js";
import { PASSWORD_RULE_DEFS } from "./core/password-policy.js";

export function pageHead(page, extraHTML = "") {
  return `<div class="ph">
    <div>
      ${page.g ? `<div class="mu">${esc(page.g)}</div>` : ""}
      <h1>${esc(page.t)}</h1>
      ${page.d ? `<p class="mu">${esc(page.d)}</p>` : ""}
    </div>
    ${extraHTML}
  </div>`;
}

export function renderPasswordRulesList(prefix = "force") {
  return `<ul class="pw-rules" id="${esc(prefix)}-pw-rules" aria-live="polite">
    ${PASSWORD_RULE_DEFS.map(
      (rule) => `<li class="pw-rule" data-pw-rule="${esc(rule.key)}">
        <span class="pw-mark" aria-hidden="true">○</span>
        <span>${esc(rule.label)}</span>
      </li>`
    ).join("")}
  </ul>`;
}

/**
 * Giao diện đăng nhập 2 bước trước khi xác thực:
 * - Bước 1 (!state.pick): CHỈ hiển thị danh sách 3 Admin (Avatar, Tên Admin, Email).
 * - Bước 2 (state.pick): Nhập mật khẩu cho Admin đã chọn.
 */
export function renderLoginView() {
  const picked = state.pick
    ? db.users.find((u) => Number(u.id) === Number(state.pick))
    : null;

  if (!picked) {
    return `<div class="lg">
      <section class="lgf">
        <div class="brand-lockup center">
          <img class="brand-logo lg-size" src="${BRAND_LOGO_PATH}" alt="Logo CHAYGO.ORDER" width="72" height="72">
          <div class="brand">CHAYGO<em>.</em>ORDER</div>
        </div>
        <div style="text-align:center">
          <h1>Chọn tài khoản quản trị</h1>
        </div>
        <div class="who" role="list" aria-label="Danh sách quản trị viên">
          ${db.users
            .map(
              (u) => `<button class="who-b" role="listitem" data-act="pick" data-id="${u.id}" ${
                u.st === "off" ? "disabled" : ""
              }>
                ${renderAdminAvatar(u, "lg")}
                <span class="who-info">
                  <b>${esc(u.n)}</b>
                  <span class="mu">${esc(u.e)}</span>
                </span>
              </button>`
            )
            .join("")}
        </div>
      </section>
    </div>`;
  }

  return `<div class="lg">
    <section class="lgf">
      <div class="brand-lockup center">
        <img class="brand-logo lg-size" src="${BRAND_LOGO_PATH}" alt="Logo CHAYGO.ORDER" width="72" height="72">
        <div class="brand">CHAYGO<em>.</em>ORDER</div>
      </div>
      <div class="who-selected">
        ${renderAdminAvatar(picked, "lg")}
        <span class="who-info">
          <b>${esc(picked.n)}</b>
          <span class="mu">${esc(picked.e)}</span>
        </span>
      </div>
      <label class="fl">Mật khẩu
        <input class="in" id="pw" type="password" autocomplete="current-password" placeholder="Nhập mật khẩu của bạn">
      </label>
      <div id="lgerr" class="err" role="alert"></div>
      <button class="btn pri" data-act="login">Đăng nhập</button>
      <button class="btn gh" data-act="unpick">← Chọn tài khoản khác</button>
    </section>
  </div>`;
}

/**
 * Bước 3 – Đổi mật khẩu bắt buộc lần đầu (không thể bỏ qua).
 */
export function renderForcePasswordChangeView() {
  const me = state.user;
  return `<div class="lg">
    <section class="lgf">
      <div class="brand-lockup center">
        <img class="brand-logo lg-size" src="${BRAND_LOGO_PATH}" alt="Logo CHAYGO.ORDER" width="72" height="72">
        <div class="brand">CHAYGO<em>.</em>ORDER</div>
      </div>
      <div class="who-selected">
        ${renderAdminAvatar(me, "md")}
        <span class="who-info">
          <b>${esc(me.n)}</b>
          <span class="mu">${esc(me.e)}</span>
        </span>
      </div>
      <div>
        <h1>Đổi mật khẩu lần đầu</h1>
        <p class="mu">Bạn cần đổi mật khẩu mặc định trước khi truy cập hệ thống.</p>
      </div>
      <label class="fl">Mật khẩu mới
        <input class="in" id="npw1" type="password" autocomplete="new-password" placeholder="Nhập mật khẩu mới">
      </label>
      ${renderPasswordRulesList("force")}
      <label class="fl">Xác nhận mật khẩu mới
        <input class="in" id="npw2" type="password" autocomplete="new-password" placeholder="Nhập lại mật khẩu mới">
      </label>
      <div id="force-pw-match" class="pw-match" aria-live="polite"></div>
      <div id="pwerr" class="err" role="alert"></div>
      <button class="btn pri" id="btn-force-pw-save" data-act="force-pw-save" disabled>Lưu mật khẩu mới</button>
      <button class="btn gh" data-act="logout">Đăng xuất</button>
    </section>
  </div>`;
}

function renderNavLink(item) {
  return `<a class="ni" href="#${item.id}" ${
    state.route === item.id ? 'aria-current="page"' : ""
  } title="${esc(item.t)}">${item.i ? ic(item.i) : ""}<span class="lb">${esc(item.t)}</span></a>`;
}

export function renderShell(contentHTML) {
  const page = PAGES[state.route] || PAGES["tong-quan"];
  const me = state.user;
  const modeInfo = db.getModeInfo();

  const sideHTML = NAV_ITEMS.map((item) => {
    const showSub = item.sub && (state.route === item.id || item.sub.includes(state.route));
    const subHTML = showSub
      ? `<div class="sub">${item.sub
          .map(
            (subId) =>
              `<a class="ni" href="#${subId}" ${
                state.route === subId ? 'aria-current="page"' : ""
              }>${esc(PAGES[subId].t)}</a>`
          )
          .join("")}</div>`
      : "";
    return renderNavLink(item) + subHTML;
  }).join("");

  const bottomHTML =
    BOTTOM_NAV_IDS.map((id) => {
      const n = NAV_ITEMS.find((x) => x.id === id);
      return `<a href="#${id}" ${state.route === id ? 'aria-current="page"' : ""}>${ic(n.i)}<span>${esc(
        n.s || n.t
      )}</span></a>`;
    }).join("") +
    `<button data-act="menu" ${BOTTOM_NAV_IDS.includes(state.route) ? "" : 'aria-current="page"'}>${ic(
      "menu"
    )}<span>Tùy chọn</span></button>`;

  return `<div class="app ${state.col ? "col" : ""}">
    <aside class="sb">
      <a class="logo" href="#tong-quan" title="CHAYGO.ORDER">
        <img class="brand-logo sb-size" src="${BRAND_LOGO_PATH}" alt="Logo CHAYGO.ORDER" width="34" height="34">
        <span class="lb">CHAYGO<em>.</em>ORDER</span>
      </a>
      ${sideHTML}
      <div class="sf">
        <button class="ni" data-act="col" aria-label="Thu gọn thanh bên" title="Thu gọn">${ic(
          "panel"
        )}<span class="lb">Thu gọn</span></button>
        <button class="ni" data-act="my-avatar" title="Tùy chỉnh avatar">
          ${renderAdminAvatar(me, "sm")}
          <span class="lb">${esc(me.n)}</span>
        </button>
        <button class="ni" data-act="logout" title="Đăng xuất">${ic("out")}<span class="lb">Đăng xuất</span></button>
      </div>
    </aside>
    <div class="mn">
      <header class="tb">
        <div class="mob mob-brand grow">
          <img class="brand-logo mob-size" src="${BRAND_LOGO_PATH}" alt="Logo CHAYGO.ORDER" width="28" height="28">
          <h2>${esc(page.t)}</h2>
        </div>
        <label class="srch dsk">${ic("search")}<input id="q" placeholder="Tìm trang (nhấn Enter)" aria-label="Tìm kiếm trang"></label>
        <span class="grow dsk"></span>
        ${
          modeInfo.synced
            ? modeInfo.syncStatus === "syncing"
              ? `<span class="chip ac dsk">Đang đồng bộ...</span>`
              : modeInfo.syncStatus === "error"
              ? `<button class="btn gh dsk" style="height:28px;color:var(--dg)" data-act="sb-sync" title="${esc(
                  modeInfo.lastSyncError || "Lỗi đồng bộ"
                )}">Lỗi đồng bộ · Thử lại</button>`
              : `<span class="chip ok dsk" title="Đồng bộ realtime qua Supabase">Đã đồng bộ</span>`
            : `<span class="chip act dsk" title="Chưa kết nối Supabase — chỉ lưu trên máy này">Cục bộ</span>`
        }
        ${navigator.onLine === false ? `<span class="chip dg">Ngoại tuyến</span>` : ""}
        <button class="btn gh" data-act="bell" aria-label="Thông báo">${ic("bell")}</button>
        <a class="btn pri dsk" href="#ban-hang">${ic("plus")}Tạo hóa đơn</a>
      </header>
      <main class="ct" id="ct" tabindex="-1">${contentHTML}</main>
      <nav class="bn" aria-label="Điều hướng chính">${bottomHTML}</nav>
    </div>
  </div>`;
}

export function openNotificationsModal() {
  const saved = (db.data.inv || []).filter((v) => v.st !== "draft" && v.ord !== "Khách hủy");
  const unpaid = saved.filter((v) => {
    const c = calcInvoiceSummary(v);
    return v.ord !== "Khách đã nhận hàng" && c.gross <= 0 && c.cod <= 0;
  });
  const notOrdered = saved.filter((v) => v.ord === "Chưa đặt hàng");
  const codPending = saved.filter((v) => calcInvoiceSummary(v).cod > 0);
  const overpaid = saved.filter((v) => calcInvoiceSummary(v).overpaid > 0);
  const lowStock = (db.data.prod || []).filter(
    (p) => !p.deleted && !p.arch && (Number(p.stock) || 0) <= (Number(p.min) || 0)
  );
  const pendingReset = db.getPendingResetRequest();

  const items = [
    ...(pendingReset
      ? [
          [
            1,
            "dg",
            "Reset",
            `Yêu cầu Reset Data đang chờ xác nhận (${(pendingReset.approvals || []).length}/3 Admin)`,
            "go-reset-tab",
            true,
          ],
        ]
      : []),
    [unpaid.length, "dg", "Cọc", `${unpaid.length} hóa đơn chưa thu cọc`, "hoa-don", false],
    [notOrdered.length, "act", "Đơn", `${notOrdered.length} đơn chưa đặt mua hàng`, "don-hang", false],
    [codPending.length, "act", "COD", `${codPending.length} hóa đơn có COD chờ đối soát`, "hoa-don", false],
    [overpaid.length, "ac", "Dư", `${overpaid.length} hóa đơn thanh toán dư cần hoàn/cấn trừ`, "hoa-don", false],
    [lowStock.length, "dg", "Kho", `${lowStock.length} sản phẩm âm kho / hết / sắp hết`, "san-pham", false],
  ].filter((x) => x[0] > 0);

  const html = items.length
    ? items
        .map(([, tone, tag, text, target, isAct]) =>
          isAct
            ? `<div class="t"><span class="chip ${tone}">${tag}</span><button class="btn gh" style="flex:1;justify-content:flex-start;padding:0;height:auto;text-align:left" data-act="${esc(
                target
              )}">${esc(text)}</button></div>`
            : `<div class="t"><span class="chip ${tone}">${tag}</span><a href="#${target}" data-act="close" style="color:inherit;flex:1">${esc(
                text
              )}</a></div>`
        )
        .join("")
    : `<p class="mu">Không có việc cần xử lý ngay.</p>`;

  openModal("Thông báo hệ thống", html);
}

export function openMobileMenuModal() {
  const rest = [
    ["hoa-don", "Hóa đơn"],
    ["tinh-gia", "Công cụ tính giá"],
    ["tai-chinh", "Tài chính"],
    ["thu-chi", "Thu chi"],
    ["quy", "Quỹ kinh doanh"],
    ["von-gop", "Vốn góp"],
    ["chia-loi-nhuan", "Chia lợi nhuận"],
    ["khach-hang", "Khách hàng"],
    ["dia-chi", "Phân tích địa chỉ"],
    ["cai-dat", "Cài đặt"],
  ];

  openModal(
    "Tùy chọn",
    `<div class="who-selected" style="justify-content:space-between">
      <div class="row" style="flex-wrap:nowrap;min-width:0">
        ${renderAdminAvatar(state.user, "md")}
        <span class="who-info">
          <b>${esc(state.user.n)}</b>
          <span class="mu" style="font-size:12px">${esc(state.user.e)}</span>
        </span>
      </div>
      <button class="btn" style="height:32px;padding:0 10px;font-size:12px" data-act="my-avatar">Đổi avatar</button>
    </div>
    <div>${rest
      .map(
        ([id, label]) =>
          `<a class="ni" href="#${id}" data-act="close" style="height:44px">${esc(label)}</a>`
      )
      .join("")}</div>
    <button class="btn dg" data-act="logout">${ic("out")}Đăng xuất</button>`
  );
}

export function isDevDebugEnabled() {
  return typeof window !== "undefined" && window.__CHAYGO_DEV_DEBUG__ === true;
}

export function resolveCurrentRoute() {
  const hash = location.hash.slice(1);
  if (hash === "design" && !isDevDebugEnabled()) {
    state.route = "tong-quan";
  } else {
    state.route = PAGES[hash] ? hash : "tong-quan";
  }
  document.title = state.user ? `${PAGES[state.route].t} · ${APP_NAME}` : `Đăng nhập · ${APP_NAME}`;
  return state.route;
}

export function formatCurrencyHint(n) {
  return fm(n);
}
