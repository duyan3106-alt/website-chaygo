const PATHS = {
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  pos: "M3 4h2l2 11h11l2-8H6M9 20h.01M17 20h.01",
  doc: "M6 3h9l4 4v14H6zM9 12h7M9 16h7",
  box: "M3 7l9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10",
  tag: "M3 3h8l10 10-8 8L3 11z",
  calc: "M5 3h14v18H5zM8 7h8M8 12h2M12 12h2M8 16h2M12 16h2",
  coin: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v10M9 10h4.5a1.5 1.5 0 010 3H10",
  users: "M16 20v-1a4 4 0 00-8 0v1M12 12a3 3 0 100-6 3 3 0 000 6",
  gear: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
  menu: "M4 6h16M4 12h16M4 18h16",
  bell: "M6 16v-5a6 6 0 0112 0v5l2 2H4zM10 21h4",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5",
  plus: "M12 5v14M5 12h14",
  out: "M9 4H4v16h5M16 8l4 4-4 4M20 12H9",
  panel: "M3 4h18v16H3zM9 4v16",
  x: "M6 6l12 12M18 6L6 18",
  pal: "M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3 9 9 0 00-8-11z",
  copy: "M9 9h10v10H9zM5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z",
  truck: "M1 3h15v13H1zM16 8h4l3 3v5h-7V8zM5.5 18.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18.5 18.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  note: "M4 4h16v12l-4 4H4zM8 9h8M8 13h5",
  send: "M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z",
};

export function ic(name) {
  const path = PATHS[name] || "";
  return `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}
