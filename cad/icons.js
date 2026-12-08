// 도구 아이콘: 글자 기호 대신 같은 굵기의 선 그림(SVG, 24×24)으로 통일 — 무카 CAD·오토캐드처럼
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const P = {
    select: "M5 3l13 8-6 1.5L9 19z",
    line: "M4 20L20 4M4 20h0M20 4h0",
    pline: "M3 19l5-9 5 6 4-10 4 4",
    rect: "M4 6h16v12H4z",
    circle: "M12 4a8 8 0 1 0 0.01 0zM12 12h0",
    arc: "M4 18A9 9 0 0 1 20 18",
    ellipse: "M3 12a9 5.5 0 1 0 18 0a9 5.5 0 1 0-18 0",
    polygon: "M12 3l8 5v8l-8 5-8-5V8z",
    spline: "M3 17c3-10 6-10 9-5s6 5 9-5",
    hatch: "M4 4h16v16H4zM4 12l8-8M4 20L20 4M12 20l8-8",
    text: "M5 5h14M12 5v14M9 19h6",
    dim: "M4 6v12M20 6v12M4 12h16M4 12l3-2M4 12l3 2M20 12l-3-2M20 12l-3 2",
    dimr: "M12 4a8 8 0 1 0 0.01 0zM6 18L18 6M18 6l-1 3M18 6l-3 1",
    dimang: "M4 20L20 20M4 20L16 6M12 20a8 8 0 0 0-2.5-6",
    leader: "M4 20l9-9h7M4 20l1-4M4 20l4-1",
    fcf: "M3 8h18v8H3zM9 8v8M15 8v8M12 10v4M10 12h4",
    rough: "M3 12l4 7 6-15h8",
    block: "M4 4h16v16H4zM8 8h8v8H8z",
    insert: "M4 4h11v11H4zM9 20h11V9M13 13l6 6M19 15v4h-4",
    frame: "M3 4h18v16H3zM13 15h8M13 15v5M17 15v5",
    parts: "M12 3l2 2.5 3-.5.5 3L20 10l-1.5 2.5L20 15l-2.5 2-.5 3-3-.5L12 21l-2-2.5-3 .5-.5-3L4 14l1.5-2.5L4 9l2.5-2 .5-3 3 .5zM12 9a3 3 0 100 6 3 3 0 100-6z",
    detail: "M2 8a5 5 0 1010 0a5 5 0 10-10 0zM10.5 11.5l2.5 2M13 16a4.5 4.5 0 109 0a4.5 4.5 0 10-9 0z",
    dimal: "M4 14l10-10M7 17l10-10M5.5 15.5l10-10M5 13l-2 2 3 1zM16 6l2-2 1 3z",
    dimcont: "M2 6v12M9 6v12M16 6v12M22 6v12M2 10h20M4 9l-2 1 2 1M7 9l2 1-2 1M11 9l-2 1 2 1M14 9l2 1-2 1",
    dimbase: "M3 4v16M12 10v10M21 4v16M3 12h9M3 7h18M5 11l-2 1 2 1M10 11l2 1-2 1M5 6l-2 1 2 1M19 6l2 1-2 1",
    centermark: "M12 2v4M12 9v6M12 18v4M2 12h4M9 12h6M18 12h4M12 6a6 6 0 100 12 6 6 0 100-12z",
    centerline: "M3 5h18M3 19h18M2 12h4M8 12h2M12 12h4M18 12h4",
    table: "M3 4h18v16H3zM3 9h18M3 14.5h18M8 4v16M15 4v16",
    dimstyle: "M3 7h12M3 7l3-2M3 7l3 2M15 7l-3-2M15 7l-3 2M3 4v6M15 4v6M17 14a3 3 0 106 0 3 3 0 10-6 0M20 10v1M20 17v1M16.5 14h-1M24 14h-1M4 19h9",
    revcloud: "M6 17a3 3 0 010-6 4 4 0 017.5-2A3.5 3.5 0 0119 12a2.5 2.5 0 010 5z",
    xline: "M1 18L23 6M8 14.2a1.5 1.5 0 103 0 1.5 1.5 0 10-3 0",
    divide: "M3 18L21 6M7 15.3v.1M12 12v.1M17 8.7v.1",
    viewbase: "M3 13h8v8H3zM3 3h8v7H3zM14 13h7v8h-7zM14 3l4-1 3 2v5l-4 1-3-2z",
    dimrad: "M4 20a16 16 0 0 1 16-16M4 20l11-11M15 9l-1 3M15 9l-3 1M17 15h4",
    dimdia: "M12 4a8 8 0 1 0 0.01 0zM6.3 17.7L17.7 6.3M17.7 6.3l-1 3M17.7 6.3l-3 1M6.3 17.7l1-3M6.3 17.7l3-1",
    dimarc: "M4 18a10 10 0 0 1 16 0M2.5 13a13 13 0 0 1 19 0M2.5 13l1-2.6M2.5 13l2.7-.6M21.5 13l-1-2.6M21.5 13l-2.7-.6M9 6a4 4 0 0 1 6 0",
    dimjog: "M4 4l5 5-2 2 5 1 8 8M20 20l-1-3M20 20l-3-1",
    dimord: "M4 20h16M4 20V4M9 20v-8h4V5M16 20v-4h3V9",
    qdim: "M3 6v12M9 6v12M15 6v12M21 6v12M3 10h18M3 15h4M11 15h2M17 15h4",
    dimspace: "M3 5h18M3 11h18M3 17h18M3 3v4M21 3v4M3 9v4M21 9v4M3 15v4M21 15v4",
    datum: "M4 20h16M12 20l-3-5h6zM12 15v-3M8 4h8v8H8z",
    textedit: "M4 6h10M9 6v12M4 20l2-5 10-10 3 3-10 10z",
    find: "M10 4a6 6 0 1 0 0.01 0zM14.5 14.5L20 20",
    textstyle: "M4 20L10 4l6 16M6.5 14h7M17 10h4M19 8v12",
    move: "M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3",
    copy: "M8 8h12v12H8zM4 16V4h12",
    rotate: "M20 12a8 8 0 1 1-3-6.2M20 4v5h-5",
    scale: "M4 20h7v-7H4zM11 13l9-9M14 4h6v6",
    mirror: "M12 3v18M9 7L4 17h5zM15 7l5 10h-5z",
    offset: "M4 18L14 4M10 20L20 6",
    fillet: "M4 20V12a8 8 0 0 1 8-8h8",
    join: "M3 15l6-6M15 9l6-6M9 9l6 0",
    trim: "M6 4l12 16M6 20L18 4M4 12h5",
    extend: "M3 12h12M15 12l-3-3M15 12l-3 3M20 4v16",
    chamfer: "M4 20V10l6-6h10",
    array: "M5 5h3v3H5zM10.5 5h3v3h-3zM16 5h3v3h-3zM5 16h3v3H5zM10.5 16h3v3h-3zM16 16h3v3h-3z",
    stretch: "M4 4h8v16H4zM12 12h9M21 12l-3-3M21 12l-3 3",
    brk: "M3 12h7M14 12h7M9 16l6-8",
    explode: "M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3",
    dist: "M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2",
    erase: "M6 6l12 12M18 6L6 18",
    selall: "M4 4h4M10 4h4M16 4h4v4M20 10v4M20 16v4h-4M14 20h-4M8 20H4v-4M4 14v-4M4 8V4",
    fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    zoomPrev: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
    regen: "M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4",
    keys: "M3 7h18v10H3zM6 10h1M9 10h1M12 10h1M15 10h1M18 10h0M7 14h10",
    layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
    undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4",
    redo: "M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h4",
  };
  function svg(d) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function keyOf(b) {
    if (b.dataset.tool || b.dataset.tooldup) return b.dataset.tool || b.dataset.tooldup;
    const a = b.dataset.act, c = b.dataset.cmd;
    if (a === "erase" || a === "selall" || a === "fit" || a === "undo" || a === "redo") return a;
    if (c === "Z P") return "zoomPrev";
    if (c === "RE") return "regen";
    if (c === "?") return "keys";
    if (c === "U") return "undo";
    if (c === "REDO") return "redo";
    if (b.id === "rb-layers") return "layers";
    return null;
  }
  function apply(root) {
    (root || document).querySelectorAll(".toolbar.tools button, .ribbon button").forEach(function (b) {
      const k = keyOf(b), d = k && P[k];
      if (!d) return;
      const ic = b.querySelector(".ic");
      if (ic) ic.innerHTML = svg(d);
      else if (b.classList.contains("rb-undo") || b.id === "rb-layers") {
        const label = b.id === "rb-layers" ? " 층 관리" : "";
        b.innerHTML = '<span class="ic">' + svg(d) + "</span>" + label;
      }
    });
  }
  CAD.icons = { paths: P, svg: svg, apply: apply };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { apply(); });
  else apply();
})();
