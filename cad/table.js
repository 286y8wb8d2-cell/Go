// 표·부품표 (오토캐드 TABLE처럼): 칸을 두 번 누르면 그 자리에서 글자 고치기, Tab = 다음 칸
// 표 도형: x,y(왼쪽 위) · cw(열 너비들) · rh(줄 높이) · size(글자 높이) · cells(줄마다 칸 글자)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  const str = function (v) { return v == null ? "" : String(v).slice(0, 200); };

  // 글자 폭 어림: 한글·한자는 1칸, 나머지는 0.6칸
  function textW(t, size) { let w = 0; for (const ch of t) w += /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1 : 0.6; return w * size; }
  function totalW(e) { return e.cw.reduce(function (a, b) { return a + b; }, 0); }
  function box(e) { return [e.x, e.y - e.rh * e.cells.length, e.x + totalW(e), e.y]; }

  CAD.registerShape("table", {
    anno: true,
    fields: ["x", "y", "rh", "size"],
    defaults: { rh: 8, size: 3.5 },
    normalize: function (src, e) {
      const cw = Array.isArray(src.cw) ? src.cw.map(Number).filter(function (v) { return v > 0; }) : [];
      e.cw = cw.length ? cw.slice(0, 30) : [20, 40];
      const rows = Array.isArray(src.cells) && src.cells.length ? src.cells.slice(0, 200) : [["", ""]];
      e.cells = rows.map(function (r) { const a = Array.isArray(r) ? r : []; return e.cw.map(function (_, i) { return str(a[i]); }); });
      if (!(e.rh > 0)) e.rh = 8;
      if (!(e.size > 0)) e.size = Math.min(3.5, e.rh * 0.45);
    },
    closed: function () { return true; },
    outline: function (e) { const b = box(e); return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]; },
    bbox: box,
    // 표 안을 누르면 표가 골라짐 (칸 고치기·옮기기 쉽게)
    distance: function (e, x, y) {
      const b = box(e);
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return 0;
      return Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
    },
    snap: function (e, p) {
      const b = box(e);
      [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]].forEach(function (q) { p(q[0], q[1], "end"); });
    },
    transform: function (e, tp, scale) {
      const a = tp(e.x, e.y);
      e.x = a[0]; e.y = a[1];
      if (scale && scale.s !== 1) { e.cw = e.cw.map(function (w) { return w * scale.s; }); e.rh *= scale.s; e.size *= scale.s; }
    },
    measure: function (e) { return { 표: e.cells.length + "줄 × " + e.cw.length + "칸" }; },
    prims: function (e) {
      const b = box(e), lines = [], texts = [];
      lines.push({ pts: [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]], closed: true });
      for (let r = 1; r < e.cells.length; r++) { const y = e.y - r * e.rh; lines.push({ pts: [[b[0], y], [b[2], y]], thin: r !== 1 }); }
      let x = e.x;
      e.cw.forEach(function (w, i) { if (i) lines.push({ pts: [[x, b[1]], [x, b[3]]], thin: true }); x += w; });
      e.cells.forEach(function (row, r) {
        let cx = e.x;
        row.forEach(function (t, i) {
          if (t) {
            const tw = textW(t, e.size), w = e.cw[i];
            const left = r === 0 || tw > w - e.size * 0.6 ? cx + e.size * 0.3 : cx + (w - tw) / 2; // 머리줄·긴 글은 왼쪽, 나머지는 가운데
            texts.push({ x: left, y: e.y - (r + 1) * e.rh + (e.rh - e.size) / 2, size: e.size, text: t, angle: 0 });
          }
          cx += e.cw[i];
        });
      });
      return { lines: lines, texts: texts };
    },
  });

  // 어느 칸인지: [줄, 칸] (밖이면 null)
  function cellAt(e, x, y) {
    const r = Math.floor((e.y - y) / e.rh);
    if (r < 0 || r >= e.cells.length) return null;
    let cx = e.x;
    for (let i = 0; i < e.cw.length; i++) { if (x >= cx && x <= cx + e.cw[i]) return [r, i]; cx += e.cw[i]; }
    return null;
  }

  // 칸 고치기 (Tab = 다음 칸, Shift+Tab = 앞 칸)
  function editCell(e, r, c) {
    if (!CAD.textEditor) return;
    let cx = e.x;
    for (let i = 0; i < c; i++) cx += e.cw[i];
    const sp = CAD.toScreen(cx + e.size * 0.3, e.y - (r + 1) * e.rh + (e.rh - e.size) / 2);
    CAD.textEditor.open(sp[0], sp[1], e.size * CAD.view.scale, e.cells[r][c], "칸 글자 (Tab 다음 칸)", function (s, how) {
      if (s !== null && s !== e.cells[r][c]) { CAD.checkpoint(); e.cells[r][c] = s.replace(/\n/g, " "); CAD.changed(); }
      if (how === "tab" || how === "backtab") {
        let k = r * e.cw.length + c + (how === "tab" ? 1 : -1);
        if (k >= e.cells.length * e.cw.length) { CAD.checkpoint(); e.cells.push(e.cw.map(function () { return ""; })); CAD.changed(); } // 마지막 칸에서 Tab = 줄 더하기
        k = Math.max(0, k);
        setTimeout(function () { editCell(e, Math.floor(k / e.cw.length), k % e.cw.length); });
      }
    }, { tab: true });
  }

  // 부품표: 넣은 표준 부품을 미리 채움 (수량은 넣은 횟수)
  const BOM_HEAD = ["품번", "품명", "재질", "수량", "비고"], BOM_W = [15, 45, 25, 15, 35];
  function bomCells() {
    const rows = [BOM_HEAD.slice()];
    (S.doc.partsLog || []).forEach(function (p, i) { rows.push([String(i + 1), p.name, p.mat || "", String(p.n), p.std || ""]); });
    while (rows.length < 5) rows.push(["", "", "", "", ""]);
    return rows;
  }

  if (T && V) {
    T.table = {
      label: "표", alias: ["TABLE", "TAB", "표", "BOM", "부품표", "PARTSLIST"],
      start: function () { return { name: "table", kind: "bom", cols: 5, rows: 5, prompt: tPrompt("bom") }; },
      point: function (t, p) {
        const o = t.kind === "bom" ? { cw: BOM_W, cells: bomCells() } : { cw: new Array(t.cols).fill(25), cells: Array.from({ length: t.rows }, function () { return new Array(t.cols).fill(""); }) };
        const e = CAD.add(Object.assign({ type: "table", x: p[0], y: p[1], rh: 8, size: 3.5 }, o));
        V.endTool();
        const tb = e && e.id ? e : S.doc.entities[S.doc.entities.length - 1];
        CAD.message((t.kind === "bom" ? "부품표" : "표") + "를 넣었어요 · 칸을 두 번 누르면 글자 고치기 (Tab 다음 칸)");
        if (tb && tb.type === "table") editCell(tb, t.kind === "bom" && (S.doc.partsLog || []).length ? 1 : t.kind === "bom" ? 1 : 0, t.kind === "bom" ? 1 : 0);
      },
      keyword: function (t, up) {
        const m = /^(\d+)[X×*](\d+)$/.exec(up);
        if (m) { t.kind = "grid"; t.cols = Math.max(1, Math.min(30, Number(m[1]))); t.rows = Math.max(1, Math.min(200, Number(m[2]))); t.prompt = tPrompt("grid", t); return true; }
        if (up === "B") { t.kind = "bom"; t.prompt = tPrompt("bom"); return true; }
        return false;
      },
      preview: function (t, c) {
        const o = t.kind === "bom" ? { cw: BOM_W, cells: bomCells() } : { cw: new Array(t.cols).fill(25), cells: Array.from({ length: t.rows }, function () { return new Array(t.cols).fill(""); }) };
        return Object.assign({ type: "table", x: c.x, y: c.y, rh: 8, size: 3.5 }, o);
      },
    };
  }
  function tPrompt(kind, t) {
    return (kind === "bom" ? "부품표(품번·품명·재질·수량·비고)" : "표 " + t.cols + "칸 × " + t.rows + "줄") + " 놓을 곳(왼쪽 위) · 4x3처럼 쓰면 빈 표 · B = 부품표";
  }

  CAD.tableCellAt = cellAt;
  CAD.editTableCell = editCell;
})();
