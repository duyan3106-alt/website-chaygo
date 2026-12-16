const COL_KEY = "cg_c";
const CART_KEY = "cg_cart_tmp";

export const state = {
  user: null,
  pick: null,
  mustChangePassword: false,
  lastLoginPasswordTemp: "",
  col: false,
  route: "tong-quan",
  // POS & Invoices
  cart: null,
  pq: "",
  iq: "",
  ist: "all",
  ifrom: "",
  ito: "",
  vi: null,
  pay: null,
  editInvCode: null,
  // Orders
  oq: "",
  ost: "all",
  oplat: "all",
  od: null,
  ot: "tq",
  // Tracking Notes
  tkq: "",
  tkst: "all",
  tkplat: "all",
  // Personal Notes
  ntq: "",
  // Request Slips
  rqf: "all",
  rqq: "",
  // Products
  sq: "",
  pst: "all",
  sa: false,
  mt: "in",
  // Customers & Address
  cuq: "",
  cuid: null,
  ad: "",
  ap: null,
  // Pricing
  pc: null,
  // Finance & Settings filters
  fp: null,
  txacc: "all",
  txdir: "all",
  dp: null,
  dacct: "bank",
  rsv: null,
  st: "bk",
  au: "all",
  aq: "",
  pendingImport: null,
  pendingAvatarData: "",
  avatarChanged: false,
  // Web Push (background banner notifications)
  pushConfig: {
    vapidPublicKey: "",
    myDevices: 0,
    totalDevices: 0,
    subscribedAdmins: [],
  },
  devicePushSubscribed: false,
  // PWA install prompt event
  installPrompt: null,
};

export function loadUIState() {
  try {
    state.col = localStorage.getItem(COL_KEY) === "1";
  } catch (_) {}
}

export function setSidebarCollapsed(collapsed) {
  state.col = Boolean(collapsed);
  try {
    localStorage.setItem(COL_KEY, state.col ? "1" : "0");
  } catch (_) {}
}

export function createEmptyCart(db) {
  return {
    id: null,
    cust: (db.data?.cust || []).find((c) => !c.deleted && (String(c.id) === "1" || c.n === "Khách lẻ")) || { id: 1, n: "Khách lẻ", p: "", a: "", addrs: [] },
    items: [],
    pct: 0,
    disc: 0,
    ship: db.cfg.ship ?? 25000,
    chg: [],
    costs: [],
    note: "",
    dep: db.cfg.dep ?? 50,
    depMode: "pct", // "pct" | "cod" | "manual"
    depManual: 0,
    pays: [],
    refunds: [],
    tb: [],
    st: "draft",
    log: [],
  };
}

export function createDefaultPricing(cfg) {
  return {
    price: 10,
    addCny: cfg.cnAdd ?? 1,
    rate: cfg.cny ?? 4100,
    fixedFee: cfg.cnFixedFee ?? 12000,
    mk: cfg.mk ?? 30,
  };
}

export function saveCartDraftTemp() {
  try {
    if (state.cart) {
      sessionStorage.setItem(CART_KEY, JSON.stringify(state.cart));
    }
  } catch (_) {}
}

export function restoreCartDraftTemp(db) {
  try {
    const raw = JSON.parse(sessionStorage.getItem(CART_KEY) || "null");
    if (raw && Array.isArray(raw.items) && (raw.items.length > 0 || raw.id)) {
      state.cart = raw;
      return;
    }
  } catch (_) {}
  state.cart = createEmptyCart(db);
}

export function clearCartDraftTemp(db) {
  state.cart = createEmptyCart(db);
  try {
    sessionStorage.removeItem(CART_KEY);
  } catch (_) {}
}
