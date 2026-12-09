// 주석 더하기 (오토캐드 주석 탭처럼)
// 치수: 반지름(DRA)·지름(DDI)·호 길이(DAR)·꺾기 반지름(DJO)·세로좌표(DOR)·빠른 치수(QDIM)·치수 간격(DIMSPACE)
// 기호: 데이텀(DATUM) · 문자: 문자 편집(ED)·찾기·바꾸기(FIND)·문자 스타일(ST) · 리본의 치수 스타일 고르기
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  const D2R = Math.PI / 180;
  const str = function (v) { return v === undefined || v === null ? "" : String(v); };

  // ---------- 도우미 ----------
  function tsz(e) { return e.ts || ((CAD.opts && CAD.opts.textSize) || 10) * 0.35; }
  function asz(e) { return e.as || tsz(e) * 0.85; }
  function textW(t, size) {
    let w = 0;
    for (const ch of str(t)) w += /[ᄀ-ᇿ　-鿿가-힯]/.test(ch) ? 1 : /[0-9]/.test(ch) ? 0.56 : /[.,: ]/.test(ch) ? 0.28 : 0.62;
    return w * size;
  }
  function arrow(tip, from, L) {
    const dx = tip[0] - from[0], dy = tip[1] - from[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, w = L * 0.3;
    return { pts: [tip, [tip[0] - ux * L - uy * w, tip[1] - uy * L + ux * w], [tip[0] - ux * L + uy * w, tip[1] - uy * L - ux * w]] };
  }
  // 글자가 거꾸로 서지 않게 각도를 -90~90으로
  function upright(deg) { while (deg > 90) deg -= 180; while (deg <= -90) deg += 180; return deg; }
  // 가운데 (mx,my)에 오는 글자 (왼쪽 아래 기준점으로 바꿔 줌). above: 그 점 위로 띄우기
  function centered(mx, my, label, size, deg, above) {
    const a = deg * D2R, tw = textW(label, size), ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
    const lift = above ? size * 0.35 : -size * 0.5;
    return { x: mx - (ux * tw) / 2 + nx * lift, y: my - (uy * tw) / 2 + ny * lift, size: size, text: label, angle: deg };
  }
  function arcPts(cx, cy, r, a1, sweep) {
    const n = Math.max(8, Math.round(Math.abs(sweep) / 4)), out = [];
    for (let i = 0; i <= n; i++) { const t = (a1 + (sweep * i) / n) * D2R; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    return out;
  }
  function sweepOf(a1, a2) { let w = (a2 - a1) % 360; if (w <= 0) w += 360; return w; }
  function boxOf(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (q) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); });
    return [x0, y0, x1, y1];
  }
  function primsBox(e) {
    const P = CAD.prims(e), pts = [];
    P.lines.forEach(function (l) { l.pts.forEach(function (q) { pts.push(q); }); });
    P.texts.forEach(function (t) {
      const a = (t.angle || 0) * D2R, w = textW(t.text, t.size);
      pts.push([t.x, t.y], [t.x + Math.cos(a) * w, t.y + Math.sin(a) * w], [t.x - Math.sin(a) * t.size, t.y + Math.cos(a) * t.size]);
    });
    return boxOf(pts);
  }

  // ---------- 호 길이 치수 ----------
  // cx,cy,r: 잰 호 · a1,a2: 호 시작·끝 각도(반시계) · R: 치수선(호) 반지름
  function arcDimGeo(e) {
    const w = sweepOf(e.a1, e.a2), sz = tsz(e), out = e.R >= e.r ? 1 : -1, gap = sz * 0.2, exe = sz * 0.35;
    return { w: w, sz: sz, out: out, gap: gap, exe: exe, arc: arcPts(e.cx, e.cy, e.R, e.a1, w) };
  }
  CAD.registerShape("dimarc", {
    anno: true,
    fields: ["cx", "cy", "r", "a1", "a2", "R"],
    normalize: function (src, e) { if (!(e.r > 0) || !(e.R > 0)) throw new Error("호 길이 치수 반지름은 0보다 커야 함"); },
    closed: function () { return false; },
    outline: function (e) { return arcDimGeo(e).arc; },
    bbox: function (e) { return primsBox(e); },
    snap: function (e, p) { p(e.cx, e.cy, "center"); },
    transform: function (e, tp, scale) {
      const c = tp(e.cx, e.cy);
      const q1 = tp(e.cx + Math.cos(e.a1 * D2R), e.cy + Math.sin(e.a1 * D2R)), q2 = tp(e.cx + Math.cos(e.a2 * D2R), e.cy + Math.sin(e.a2 * D2R));
      let a1 = Math.atan2(q1[1] - c[1], q1[0] - c[0]) / D2R, a2 = Math.atan2(q2[1] - c[1], q2[0] - c[0]) / D2R;
      if (scale && scale.mirror) { const t = a1; a1 = a2; a2 = t; }
      e.cx = c[0]; e.cy = c[1]; e.a1 = a1; e.a2 = a2;
      if (scale) { e.r *= scale.s; e.R *= scale.s; }
    },
    measure: function (e) { return { "호 길이": CAD.fmt(e.r * sweepOf(e.a1, e.a2) * D2R, e.dec) }; },
    prims: function (e) {
      const g = arcDimGeo(e), lines = [], texts = [];
      [e.a1, e.a2].forEach(function (a) {
        const ux = Math.cos(a * D2R), uy = Math.sin(a * D2R), r0 = e.r + g.out * g.gap, r1 = e.R + g.out * g.exe;
        lines.push({ pts: [[e.cx + r0 * ux, e.cy + r0 * uy], [e.cx + r1 * ux, e.cy + r1 * uy]], thin: true });
      });
      lines.push({ pts: g.arc, thin: true });
      const L = Math.min(asz(e), (e.R * g.w * D2R) * 0.3);
      const n = g.arc.length;
      const label = CAD.dimLabel(e, CAD.fmt(e.r * g.w * D2R, e.dec));
      const tm = (e.a1 + g.w / 2) * D2R, deg = upright(tm / D2R - 90);
      const rr = e.R + g.sz * 0.35 + g.sz * 0.5;
      const t = centered(e.cx + rr * Math.cos(tm), e.cy + rr * Math.sin(tm), label, g.sz, deg, false);
      texts.push(t);
      // 호 길이 기호 ⌒: 글자 위에 작은 호
      const tw = textW(label, g.sz), a = deg * D2R, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      const sc = [t.x + (ux * tw) / 2 + nx * g.sz * 1.1, t.y + (uy * tw) / 2 + ny * g.sz * 1.1], sr = g.sz * 0.45;
      const sym = [];
      for (let i = 0; i <= 10; i++) {
        const th = Math.PI * (0.15 + 0.7 * (i / 10)), lx = Math.cos(th) * sr, ly = (Math.sin(th) - 0.82) * sr * 0.9;
        sym.push([sc[0] + ux * lx + nx * ly, sc[1] + uy * lx + ny * ly]);
      }
      lines.push({ pts: sym, thin: true });
      return { lines: lines, fills: [arrow(g.arc[0], g.arc[1], L), arrow(g.arc[n - 1], g.arc[n - 2], L)], texts: texts };
    },
  });

  // ---------- 꺾기 반지름 치수 (중심이 도면 밖에 있는 큰 호) ----------
  // cx,cy,r: 원·호 · ang: 화살표가 닿는 방향 · jx,jy: 중심 대신 쓰는 점
  function jogGeo(e) {
    const ux = Math.cos(e.ang * D2R), uy = Math.sin(e.ang * D2R), nx = -uy, ny = ux, sz = tsz(e);
    const dx = e.jx - e.cx, dy = e.jy - e.cy, along = dx * ux + dy * uy, side = dx * nx + dy * ny;
    const tip = [e.cx + e.r * ux, e.cy + e.r * uy];
    const h = Math.max(Math.min(Math.abs(side), Math.max(e.r - Math.max(along, 0), sz) * 0.6), sz * 0.4);
    const mid = Math.max(along, 0) + (e.r - Math.max(along, 0)) * 0.5;
    const A = [e.cx + ux * (mid - h / 2) + nx * side, e.cy + uy * (mid - h / 2) + ny * side];
    const B = [e.cx + ux * (mid + h / 2), e.cy + uy * (mid + h / 2)];
    return { path: [[e.jx, e.jy], A, B, tip], tip: tip, B: B, sz: sz };
  }
  CAD.registerShape("dimjog", {
    anno: true,
    fields: ["cx", "cy", "r", "ang", "jx", "jy"],
    normalize: function (src, e) { if (!(e.r > 0)) throw new Error("반지름은 0보다 커야 함"); },
    closed: function () { return false; },
    outline: function (e) { return jogGeo(e).path; },
    bbox: function (e) { return primsBox(e); },
    snap: function (e, p) { p(e.jx, e.jy, "end"); },
    transform: function (e, tp, scale) {
      const c = tp(e.cx, e.cy), j = tp(e.jx, e.jy), q = tp(e.cx + Math.cos(e.ang * D2R), e.cy + Math.sin(e.ang * D2R));
      e.cx = c[0]; e.cy = c[1]; e.jx = j[0]; e.jy = j[1]; e.ang = Math.atan2(q[1] - c[1], q[0] - c[0]) / D2R;
      if (scale) e.r *= scale.s;
    },
    measure: function (e) { return { 반지름: CAD.fmt(e.r, e.dec) }; },
    prims: function (e) {
      const g = jogGeo(e), label = CAD.dimLabel(e, "R" + CAD.fmt(e.r, e.dec));
      const deg = upright(e.ang);
      const m = [(g.B[0] + g.tip[0]) / 2, (g.B[1] + g.tip[1]) / 2];
      return {
        lines: [{ pts: g.path, thin: true }],
        fills: [arrow(g.tip, g.B, Math.min(asz(e), Math.hypot(g.tip[0] - g.B[0], g.tip[1] - g.B[1]) * 0.4))],
        texts: [centered(m[0], m[1], label, g.sz, deg, true)],
      };
    },
  });

  // ---------- 세로좌표 치수 (원점에서 X 또는 Y 거리) ----------
  // x,y: 잰 점 · lx,ly: 지시선 끝 · ox,oy: 원점 · oax: "x"(X값, 세로 지시선) / "y"(Y값, 가로 지시선)
  function ordGeo(e) {
    const sz = tsz(e), gap = sz * 0.3, X = e.oax !== "y";
    const val = X ? e.x - e.ox : e.y - e.oy;
    let pts;
    if (X) {
      const s = e.ly >= e.y ? 1 : -1, st = [e.x, e.y + s * gap];
      pts = Math.abs(e.lx - e.x) < 1e-9 ? [st, [e.lx, e.ly]] : [st, [e.x, e.y + (e.ly - e.y) * 0.45], [e.lx, e.y + (e.ly - e.y) * 0.7], [e.lx, e.ly]];
    } else {
      const s = e.lx >= e.x ? 1 : -1, st = [e.x + s * gap, e.y];
      pts = Math.abs(e.ly - e.y) < 1e-9 ? [st, [e.lx, e.ly]] : [st, [e.x + (e.lx - e.x) * 0.45, e.y], [e.x + (e.lx - e.x) * 0.7, e.ly], [e.lx, e.ly]];
    }
    return { sz: sz, gap: gap, X: X, val: val, pts: pts };
  }
  CAD.registerShape("dimord", {
    anno: true,
    fields: ["x", "y", "lx", "ly", "ox", "oy"],
    defaults: { ox: 0, oy: 0 },
    normalize: function (src, e) { e.oax = src.oax === "y" ? "y" : "x"; },
    closed: function () { return false; },
    outline: function (e) { return ordGeo(e).pts; },
    bbox: function (e) { return primsBox(e); },
    snap: function (e, p) { p(e.x, e.y, "end"); p(e.lx, e.ly, "end"); },
    transform: function (e, tp) {
      const a = tp(e.x, e.y), b = tp(e.lx, e.ly), o = tp(e.ox, e.oy);
      e.x = a[0]; e.y = a[1]; e.lx = b[0]; e.ly = b[1]; e.ox = o[0]; e.oy = o[1];
    },
    measure: function (e) { const g = ordGeo(e); return { 세로좌표: (g.X ? "X " : "Y ") + CAD.fmt(g.val, e.dec) }; },
    prims: function (e) {
      const g = ordGeo(e), label = CAD.dimLabel(e, CAD.fmt(g.val, e.dec)), tw = textW(label, g.sz), t = { size: g.sz, text: label };
      if (g.X) {
        t.angle = 90; t.x = e.lx + g.sz / 2;
        t.y = e.ly >= e.y ? e.ly + g.gap : e.ly - g.gap - tw;
      } else {
        t.angle = 0; t.y = e.ly - g.sz / 2;
        t.x = e.lx >= e.x ? e.lx + g.gap : e.lx - g.gap - tw;
      }
      return { lines: [{ pts: g.pts, thin: true }], texts: [t] };
    },
  });

  // ---------- 데이텀 기호 ----------
  // x,y: 붙는 점(면 위) · lx,ly: 네모 가운데 · letter: 글자
  function datumGeo(e) {
    const h = e.size * 1.8, dx = e.lx - e.x, dy = e.ly - e.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const w = h * 0.38, tri = [[e.x - uy * w, e.y + ux * w], [e.x + uy * w, e.y - ux * w], [e.x + ux * w * 1.6, e.y + uy * w * 1.6]];
    // 네모 가장자리에서 멈추는 연결선
    const k = Math.min(Math.abs(ux) > 1e-9 ? h / 2 / Math.abs(ux) : Infinity, Math.abs(uy) > 1e-9 ? h / 2 / Math.abs(uy) : Infinity);
    const edge = [e.lx - ux * k, e.ly - uy * k];
    const box = [[e.lx - h / 2, e.ly - h / 2], [e.lx + h / 2, e.ly - h / 2], [e.lx + h / 2, e.ly + h / 2], [e.lx - h / 2, e.ly + h / 2]];
    return { h: h, tri: tri, edge: edge, box: box, apex: tri[2] };
  }
  CAD.registerShape("datum", {
    anno: true,
    fields: ["x", "y", "lx", "ly", "size"],
    defaults: { size: 3.5 },
    normalize: function (src, e) { e.letter = str(src.letter).trim().slice(0, 3) || "A"; if (!(e.size > 0)) e.size = 3.5; },
    closed: function () { return false; },
    outline: function (e) { const g = datumGeo(e); return [[e.x, e.y], g.edge].concat(g.box, [g.box[0]]); },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    transform: function (e, tp, scale) {
      const a = tp(e.x, e.y), b = tp(e.lx, e.ly);
      e.x = a[0]; e.y = a[1]; e.lx = b[0]; e.ly = b[1];
      if (scale) e.size *= scale.s;
    },
    measure: function (e) { return { 데이텀: e.letter }; },
    prims: function (e) {
      const g = datumGeo(e);
      return {
        lines: [{ pts: [g.apex, g.edge], thin: true }, { pts: g.box, closed: true, thin: true }],
        fills: [{ pts: g.tri }],
        texts: [centered(e.lx, e.ly, e.letter, e.size, 0, false)],
      };
    },
  });

  if (!T || !V) return;
  const msg = function (s) { CAD.message(s); };

  // 도구로 치수·기호를 넣을 때 "치수" 층이 없고 지금 층이 기본(0)이면 하늘색 치수 층을 만들어 거기에 (오토캐드 습관)
  const ANNO_RE = /^(dim|leader$|fcf$|rough$|datum$)/;
  const prevAdd = CAD.add;
  CAD.add = function (src, noCheckpoint) {
    const tl = CAD.currentTool && CAD.currentTool();
    if (src && ANNO_RE.test(src.type) && tl && tl.name !== "select" && !CAD.layerByName("치수") && !S.doc.dimLayer && S.doc.current === "0" && (!src.layer || src.layer === "0")) {
      const l = CAD.addLayer("치수", "#00ffff");
      l.lw = 0.18; l.desc = "치수·지시선";
      src = Object.assign({}, src, { layer: "치수" });
    }
    else if (src && ANNO_RE.test(src.type) && tl && tl.name !== "select" && !src.layer && !S.doc.dimLayer && CAD.layerByName("치수")) src = Object.assign({}, src, { layer: "치수" });
    return prevAdd(src, noCheckpoint);
  };
  function dimLayer() { return V.dimLayer(); }
  function pickAt(t, sx, sy, kinds, what) {
    const e = sx !== undefined ? V.pick(sx, sy) : null;
    if (!e || kinds.indexOf(e.type) < 0) { msg(what + "를 눌러 주세요"); return null; }
    return e;
  }

  // ---------- 반지름·지름 치수 (원·호 아무거나) ----------
  function radTool(kind, label, alias) {
    return {
      label: label, alias: alias,
      start: function () { return { name: kind, prompt: "원이나 호를 누르세요" }; },
      point: function (t, p, sx, sy) {
        if (!t.ent) {
          const e = pickAt(t, sx, sy, ["circle", "arc"], "원이나 호");
          if (!e) return;
          t.ent = { cx: e.cx, cy: e.cy, r: e.r };
          t.prompt = "치수 위치 (지시선 방향)";
          return;
        }
        CAD.add(this.make(t, p));
        V.restart(t);
      },
      make: function (t, p) {
        return { type: kind, cx: t.ent.cx, cy: t.ent.cy, r: t.ent.r, ang: Math.round(Math.atan2(p[1] - t.ent.cy, p[0] - t.ent.cx) / D2R * 10) / 10, layer: dimLayer() };
      },
      preview: function (t, c) { return t.ent ? this.make(t, [c.x, c.y]) : null; },
    };
  }
  T.dimrad = radTool("dimrad", "반지름 치수", ["DRA", "DIMRADIUS", "DIMRAD", "반지름"]);
  T.dimdia = radTool("dimdia", "지름 치수", ["DDI", "DIMDIAMETER", "DIMDIA", "지름"]);
  // 예전 Ø치수(dimr) 명령 이름은 새 도구로 넘김
  if (T.dimr) T.dimr.alias = (T.dimr.alias || []).filter(function (a) { return ["DDI", "DIMDIA", "DRA", "DIMRAD", "DIMRADIUS", "DIMDIAMETER"].indexOf(a) < 0; });

  // ---------- 호 길이 ----------
  T.dimarc = {
    label: "호 길이 치수", alias: ["DAR", "DIMARC", "호길이"],
    start: function () { return { name: "dimarc", prompt: "호를 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (!t.ent) {
        const e = pickAt(t, sx, sy, ["arc"], "호");
        if (!e) return;
        t.ent = { cx: e.cx, cy: e.cy, r: e.r, a1: e.a1, a2: e.a2 };
        t.prompt = "치수선(호) 위치";
        return;
      }
      CAD.add(T.dimarc.make(t, p));
      V.restart(t);
    },
    make: function (t, p) { return Object.assign({ type: "dimarc", R: Math.max(Math.hypot(p[0] - t.ent.cx, p[1] - t.ent.cy), 0.1), layer: dimLayer() }, t.ent); },
    preview: function (t, c) { return t.ent ? T.dimarc.make(t, [c.x, c.y]) : null; },
  };

  // ---------- 꺾기 반지름 ----------
  T.dimjog = {
    label: "꺾기 반지름 치수", alias: ["DJO", "DIMJOGGED", "JOG", "꺾기"],
    start: function () { return { name: "dimjog", prompt: "큰 원이나 호를 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (!t.ent) {
        const e = pickAt(t, sx, sy, ["circle", "arc"], "원이나 호");
        if (!e) return;
        t.ent = { cx: e.cx, cy: e.cy, r: e.r };
        t.prompt = "중심 대신 쓸 점 (지시선이 시작하는 곳)";
        return;
      }
      if (!t.j) { t.j = p; t.prompt = "화살표 방향 (호 위의 점)"; return; }
      CAD.add(T.dimjog.make(t, p));
      V.restart(t);
    },
    make: function (t, p) {
      return { type: "dimjog", cx: t.ent.cx, cy: t.ent.cy, r: t.ent.r, jx: t.j[0], jy: t.j[1], ang: Math.atan2(p[1] - t.ent.cy, p[0] - t.ent.cx) / D2R, layer: dimLayer() };
    },
    preview: function (t, c) {
      if (!t.ent) return null;
      if (!t.j) return { type: "rubber", x1: t.ent.cx, y1: t.ent.cy, x2: c.x, y2: c.y };
      return T.dimjog.make(t, [c.x, c.y]);
    },
  };

  // ---------- 세로좌표 ----------
  function ordOrigin() { const o = S.doc.ordOrigin; return Array.isArray(o) && o.length === 2 ? o : [0, 0]; }
  function ordPrompt(t) {
    const o = ordOrigin();
    if (t.setO) return "새 원점을 누르세요";
    if (!t.p) return "잴 점 (원점 " + CAD.fmt(o[0]) + "," + CAD.fmt(o[1]) + " · O 원점 바꾸기)";
    return "지시선 끝 · " + (t.ax ? (t.ax === "x" ? "X값 고정" : "Y값 고정") : "위아래로 끌면 X값, 옆으로 끌면 Y값") + " (X · Y)";
  }
  T.dimord = {
    label: "세로좌표 치수", alias: ["DOR", "DIMORDINATE", "세로좌표"],
    start: function () { const t = { name: "dimord", ax: null }; t.prompt = ordPrompt(t); return t; },
    point: function (t, p) {
      if (t.setO) { CAD.checkpoint(); S.doc.ordOrigin = [p[0], p[1]]; CAD.changed(); t.setO = false; t.prompt = ordPrompt(t); return; }
      if (!t.p) { t.p = p; t.prompt = ordPrompt(t); return; }
      CAD.add(T.dimord.make(t, p));
      const ax = t.ax;
      V.restart(t);
      t.ax = ax; t.prompt = ordPrompt(t);
    },
    keyword: function (t, up) {
      if (up === "O") { t.setO = true; t.prompt = ordPrompt(t); return true; }
      if (up === "X" || up === "Y") { const a = up.toLowerCase(); t.ax = t.ax === a ? null : a; t.prompt = ordPrompt(t); return true; }
      return false;
    },
    make: function (t, p) {
      const o = ordOrigin(), ax = t.ax || (Math.abs(p[1] - t.p[1]) >= Math.abs(p[0] - t.p[0]) ? "x" : "y");
      return { type: "dimord", x: t.p[0], y: t.p[1], lx: p[0], ly: p[1], ox: o[0], oy: o[1], oax: ax, layer: dimLayer() };
    },
    preview: function (t, c) { return t.p && !t.setO ? T.dimord.make(t, [c.x, c.y]) : null; },
  };

  // ---------- 빠른 치수: 고른 도형의 끝점들을 한 줄로 이어서 ----------
  function keyPoints(list) {
    const out = [];
    list.forEach(function (e) {
      if (e.type === "circle" || e.type === "arc") { out.push([e.cx, e.cy]); if (e.type === "arc") CAD.snapPoints && CAD.snapPoints(e).forEach(function (s) { if (s.kind === "end") out.push([s.x, s.y]); }); return; }
      if (e.type === "line") { out.push([e.x1, e.y1], [e.x2, e.y2]); return; }
      if (e.type === "rect") { out.push([e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]); return; }
      if (e.type === "polyline") { e.pts.forEach(function (q) { out.push([q[0], q[1]]); }); return; }
      if (/^dim|text|leader|table|hatch|fcf|rough|datum/.test(e.type)) return;
      const o = CAD.outline(e);
      if (o && o.length) { out.push(o[0], o[o.length - 1]); }
    });
    return out;
  }
  function qdims(list, p, mode, base) {
    const pts = keyPoints(list);
    if (pts.length < 2) return [];
    const b = boxOf(pts);
    let dir = mode.dir;
    if (!dir) {
      const ox = p[0] < b[0] ? b[0] - p[0] : p[0] > b[2] ? p[0] - b[2] : 0, oy = p[1] < b[1] ? b[1] - p[1] : p[1] > b[3] ? p[1] - b[3] : 0;
      dir = oy >= ox ? "h" : "v";
    }
    const k = dir === "h" ? 0 : 1, o = 1 - k;
    // 같은 자리(가로면 X)마다 치수선 쪽에 가장 가까운 점 하나
    const by = new Map();
    pts.forEach(function (q) {
      const key = Math.round(q[k] * 1e4) / 1e4, cur = by.get(key);
      if (!cur || Math.abs(q[o] - p[o]) < Math.abs(cur[o] - p[o])) by.set(key, q);
    });
    const sorted = Array.from(by.keys()).sort(function (a, c) { return a - c; }).map(function (kk) { return by.get(kk); });
    if (sorted.length < 2) return [];
    const out = [], step = base || 7, side = p[o] >= (b[o] + b[o + 2]) / 2 ? 1 : -1;
    for (let i = 1; i < sorted.length; i++) {
      const a = mode.base ? sorted[0] : sorted[i - 1], c = sorted[i];
      const line = mode.base ? p[o] + (i - 1) * step * side : p[o];
      if (dir === "h") out.push({ type: "dim", x1: a[0], y1: a[1], x2: c[0], y2: c[1], dang: 0, off: line - a[1] });
      else out.push({ type: "dim", x1: a[0], y1: a[1], x2: c[0], y2: c[1], dang: 90, off: -(line - a[0]) });
    }
    return out;
  }
  function qPrompt(t) { return "치수선 위치 · " + (t.mode.base ? "기준선" : "연속") + (t.mode.dir ? (t.mode.dir === "h" ? " · 가로" : " · 세로") : "") + " (C 연속 · B 기준선 · H 가로 · V 세로)"; }
  T.qdim = {
    label: "빠른 치수", alias: ["QDIM", "QD", "빠른치수"],
    start: function () {
      const t = { name: "qdim", mode: { base: false, dir: null }, prompt: "치수를 넣을 도형들을 고르고 확인 (Enter)" };
      if (S.selection.size) t.pending = true; else t.picking = true;
      return t;
    },
    afterPick: function (t) {
      t.list = V.selected().filter(function (e) { return !CAD.isAnno(e); });
      if (keyPoints(t.list).length < 2) { msg("선·원·폴리선 같은 도형을 골라 주세요"); return false; }
      t.picking = false; t.prompt = qPrompt(t); V.setPrompt(t.prompt);
      return true;
    },
    keyword: function (t, up) {
      if (t.picking) return false;
      if (up === "C") t.mode.base = false; else if (up === "B") t.mode.base = true;
      else if (up === "H" || up === "V") { const d = up.toLowerCase(); t.mode.dir = t.mode.dir === d ? null : d; }
      else return false;
      t.prompt = qPrompt(t); return true;
    },
    point: function (t, p) {
      if (t.picking || !t.list) return;
      const st = S.doc.dimStyle || {}, list = qdims(t.list, p, t.mode, Math.max(7, (st.ts || 3.5) * 2.2));
      if (!list.length) { msg("치수를 넣을 점이 2개 이상 있어야 해요"); return; }
      CAD.checkpoint();
      list.forEach(function (d) { CAD.add(Object.assign({ layer: dimLayer() }, d), true); });
      S.selection.clear();
      CAD.changed();
      msg("치수 " + list.length + "개를 넣었어요");
      V.endTool();
    },
    preview: function (t, c) {
      if (t.picking || !t.list) return null;
      return qdims(t.list, [c.x, c.y], t.mode, 7).map(function (d) { return Object.assign({ layer: dimLayer() }, d); });
    },
  };
  CAD.quickDims = function (list, p, mode) { return qdims(list, p, mode || { base: false, dir: null }); };

  // ---------- 치수 간격 맞추기 ----------
  function dimNormal(e) {
    const ang = typeof e.dang === "number" ? e.dang : Math.atan2(e.y2 - e.y1, e.x2 - e.x1) / D2R;
    return { ang: ((ang % 180) + 180) % 180, n: [-Math.sin(ang * D2R), Math.cos(ang * D2R)] };
  }
  // 치수선이 지나는 자리 (법선 방향 좌표)
  function linePos(e, n) { const g = CAD.dimGeometry(e); return g.a[0] * n[0] + g.a[1] * n[1]; }
  function spaceDims(base, others, step) {
    const I = dimNormal(base), n = I.n, p0 = linePos(base, n);
    const same = others.filter(function (e) { return e.type === "dim" && e !== base && Math.abs(dimNormal(e).ang - I.ang) < 0.5; });
    if (!same.length) return 0;
    const side = Math.sign(same.reduce(function (s, e) { return s + (linePos(e, n) - p0); }, 0)) || 1;
    same.sort(function (a, b) { return Math.abs(linePos(a, n) - p0) - Math.abs(linePos(b, n) - p0); });
    same.forEach(function (e, i) {
      const g = CAD.dimGeometry(e), want = p0 + side * step * (i + 1), cur = g.a[0] * n[0] + g.a[1] * n[1];
      // 치수 자체의 법선(정렬 치수는 반대일 수 있음)과 맞춰서 off를 옮김
      const en = [g.nx, g.ny], dot = en[0] * n[0] + en[1] * n[1];
      e.off += (want - cur) * (dot >= 0 ? 1 : -1);
    });
    return same.length;
  }
  T.dimspace = {
    label: "치수 간격", alias: ["DIMSPACE", "DSP", "치수간격"],
    start: function () { return { name: "dimspace", step: null, prompt: "기준 치수를 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (t.picking) return;
      const e = pickAt(t, sx, sy, ["dim"], "가로·세로·정렬 치수");
      if (!e) return;
      t.base = e; S.selection.clear(); t.picking = true;
      t.prompt = "간격을 맞출 치수들을 고르고 확인 (숫자 = 간격 mm, 비우면 자동)";
      V.setPrompt(t.prompt);
    },
    number: function (t, n) { if (n > 0) { t.step = n; t.prompt = "간격 " + CAD.fmt(n) + "mm — 치수들을 고르고 확인"; } return true; },
    afterPick: function (t) {
      const st = t.step || Math.max(7, (t.base.ts || (S.doc.dimStyle || {}).ts || 3.5) * 2.2);
      CAD.checkpoint();
      const n = spaceDims(t.base, V.selected(), st);
      S.selection.clear();
      CAD.changed();
      msg(n ? "치수 " + n + "개를 " + CAD.fmt(st) + "mm 간격으로 맞췄어요" : "기준 치수와 같은 방향의 치수가 없어요");
      V.endTool();
      return true;
    },
  };
  CAD.spaceDims = spaceDims;

  // ---------- 데이텀 ----------
  let nextLetter = "A";
  T.datum = {
    label: "데이텀", alias: ["DATUM", "DAT", "데이텀"],
    start: function () { return { name: "datum", letter: nextLetter, prompt: "데이텀 " + nextLetter + " — 붙일 면(선) 위의 점 (글자를 치면 바꿈)" }; },
    point: function (t, p) {
      if (!t.p) { t.p = p; t.prompt = "네모 위치"; return; }
      CAD.add(T.datum.make(t, p));
      const c = t.letter.charCodeAt(0);
      nextLetter = t.letter.length === 1 && c >= 65 && c < 90 ? String.fromCharCode(c + 1) : t.letter;
      V.restart(t);
    },
    keyword: function (t, up) {
      if (!/^[A-Z]{1,2}$/.test(up)) return false;
      t.letter = up; nextLetter = up;
      t.prompt = "데이텀 " + up + (t.p ? " — 네모 위치" : " — 붙일 면(선) 위의 점");
      return true;
    },
    make: function (t, p) { return { type: "datum", x: t.p[0], y: t.p[1], lx: p[0], ly: p[1], letter: t.letter, size: (CAD.opts.textSize || 10) * 0.35, layer: dimLayer() }; },
    preview: function (t, c) { return t.p ? T.datum.make(t, [c.x, c.y]) : null; },
  };

  // ---------- 문자 편집 ----------
  T.textedit = {
    label: "문자 편집", alias: ["ED", "DDEDIT", "TEXTEDIT", "문자편집"],
    start: function () { return { name: "textedit", prompt: "고칠 글자·치수·지시선을 누르세요" }; },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e) { msg("글자나 치수를 눌러 주세요"); return; }
      if (e.type === "table" && CAD.tableCellAt) {
        const c = CAD.tableCellAt(e, p[0], p[1]);
        if (c) { CAD.editTableCell(e, c[0], c[1]); return; }
      }
      if (!CAD.textEditor || !CAD.textEditor.edit(e)) msg("글자로 고칠 수 없는 도형이에요");
    },
  };

  // ---------- 찾기·바꾸기 ----------
  // 글자 모음: [{e, get, set}]
  function textSlots() {
    const out = [];
    S.doc.entities.forEach(function (e) {
      if (e.type === "text" || e.type === "leader") out.push({ e: e, get: function () { return e.text || ""; }, set: function (v) { e.text = v; } });
      else if (e.type === "datum") out.push({ e: e, get: function () { return e.letter; }, set: function (v) { e.letter = v.slice(0, 3) || e.letter; } });
      else if (/^dim/.test(e.type) && e.txt) out.push({ e: e, get: function () { return e.txt; }, set: function (v) { if (v.trim() && v.trim() !== "<>") e.txt = v; else delete e.txt; } });
      else if (e.type === "table") e.cells.forEach(function (row, r) { row.forEach(function (_, c) { out.push({ e: e, get: function () { return e.cells[r][c]; }, set: function (v) { e.cells[r][c] = v; } }); }); });
      else if (e.type === "fcf") ["tol", "dat"].forEach(function (k) { out.push({ e: e, get: function () { return e[k] || ""; }, set: function (v) { e[k] = v; } }); });
      else if (e.type === "rough") out.push({ e: e, get: function () { return e.ra || ""; }, set: function (v) { e.ra = v; } });
    });
    return out;
  }
  function findText(q, o) {
    if (!q) return [];
    const cs = o && o.caseSensitive, qq = cs ? q : q.toLowerCase();
    return textSlots().filter(function (s) { const v = s.get(); return (cs ? v : v.toLowerCase()).indexOf(qq) >= 0; });
  }
  function replaceText(q, r, o) {
    const hits = findText(q, o);
    if (!hits.length) return 0;
    const cs = o && o.caseSensitive, re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), cs ? "g" : "gi");
    CAD.checkpoint();
    hits.forEach(function (s) { s.set(s.get().replace(re, function () { return r; })); });
    CAD.changed();
    return hits.length;
  }
  CAD.findText = function (q, o) { return findText(q, o).map(function (s) { return s.e; }); };
  CAD.replaceText = replaceText;

  function zoomTo(b) {
    const cv = document.getElementById("cad-canvas"), v = CAD.view;
    if (!cv || !v || !cv.clientWidth) return;
    const w = Math.max(b[2] - b[0], 1), h = Math.max(b[3] - b[1], 1);
    v.cx = (b[0] + b[2]) / 2; v.cy = (b[1] + b[3]) / 2;
    v.scale = Math.min(v.scale, (cv.clientWidth * 0.6) / w, (cv.clientHeight * 0.6) / h);
    CAD.changed();
  }
  let fd = null;
  function buildFind() {
    fd = document.createElement("div");
    fd.id = "find-dlg";
    fd.className = "lm-back";
    fd.hidden = true;
    fd.innerHTML =
      '<div class="lm ds" role="dialog" aria-label="찾기 및 바꾸기">' +
      '<div class="lm-head"><b>찾기 및 바꾸기</b><span class="grow"></span><button type="button" class="ghost" data-fd="close">닫기</button></div>' +
      '<div class="ds-body">' +
      '<label>찾을 글자 <input type="text" data-fdf="q" autocomplete="off"></label>' +
      '<label>바꿀 글자 <input type="text" data-fdf="r" autocomplete="off"></label>' +
      '<label class="fd-chk"><input type="checkbox" data-fdf="cs"> 대소문자 구분</label>' +
      '<p class="lm-hint" data-fd="info">글자·지시선·표 칸·치수 문자·공차 기호에서 찾아요.</p>' +
      '<div class="ds-btns"><button type="button" data-fd="find" class="primary">찾기 (모두 선택)</button><button type="button" data-fd="all">모두 바꾸기</button></div>' +
      "</div></div>";
    document.body.appendChild(fd);
    const val = function (k) { return fd.querySelector('[data-fdf="' + k + '"]'); };
    function run(a) {
      const q = val("q").value, o = { caseSensitive: val("cs").checked }, info = fd.querySelector('[data-fd="info"]');
      if (!q) { info.textContent = "찾을 글자를 넣어 주세요"; return; }
      if (a === "find") {
        const list = CAD.findText(q, o);
        S.selection = new Set(list.map(function (e) { return e.id; }));
        CAD.changed();
        info.textContent = list.length ? list.length + "개를 찾아서 선택했어요" : "찾는 글자가 없어요";
        if (list.length) {
          let b = null;
          list.forEach(function (e) { const k = CAD.bbox(e); b = b ? [Math.min(b[0], k[0]), Math.min(b[1], k[1]), Math.max(b[2], k[2]), Math.max(b[3], k[3])] : k.slice(); });
          zoomTo(b);
        }
        return;
      }
      const n = replaceText(q, val("r").value, o);
      info.textContent = n ? n + "곳을 바꿨어요" : "찾는 글자가 없어요";
      CAD.message(info.textContent);
    }
    fd.addEventListener("click", function (ev) {
      if (ev.target === fd) return closeFind();
      const b = ev.target.closest("[data-fd]");
      if (!b || b.dataset.fd === "info") return;
      if (b.dataset.fd === "close") return closeFind();
      run(b.dataset.fd);
    });
    fd.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") { ev.preventDefault(); run("find"); }
      if (ev.key === "Escape") closeFind();
    });
  }
  function openFind() {
    if (!fd) buildFind();
    fd.hidden = false;
    const q = fd.querySelector('[data-fdf="q"]');
    setTimeout(function () { q.focus(); q.select(); });
  }
  function closeFind() { if (fd) fd.hidden = true; }
  T.find = {
    label: "찾기·바꾸기", alias: ["FIND", "찾기", "바꾸기"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); openFind(); }); return { name: "find", prompt: "" }; },
  };
  CAD.showFind = openFind;

  // ---------- 문자 스타일: 기본 글자 높이 ----------
  let sd = null;
  function buildStyle() {
    sd = document.createElement("div");
    sd.id = "textstyle-dlg";
    sd.className = "lm-back";
    sd.hidden = true;
    sd.innerHTML =
      '<div class="lm ds" role="dialog" aria-label="문자 스타일">' +
      '<div class="lm-head"><b>문자 스타일</b><span class="grow"></span><button type="button" class="ghost" data-sd="close">닫기</button></div>' +
      '<div class="ds-body">' +
      '<label>글자 높이 mm <input type="number" step="any" min="0" data-sdf="h"></label>' +
      '<p class="lm-hint">새로 쓰는 글자 높이예요. 지시선·기호는 이 높이의 절반쯤으로 그려져요. KS 기계 제도는 3.5·5·7mm, 1:100 건축이면 250~350.</p>' +
      '<div class="ds-btns"><button type="button" data-sd="new" class="primary">새 글자에 적용</button><button type="button" data-sd="all">모든 글자에 적용</button></div>' +
      "</div></div>";
    document.body.appendChild(sd);
    sd.addEventListener("click", function (ev) {
      if (ev.target === sd) return closeStyle();
      const b = ev.target.closest("[data-sd]");
      if (!b) return;
      if (b.dataset.sd === "close") return closeStyle();
      const h = Number(sd.querySelector('[data-sdf="h"]').value);
      if (!(h > 0)) { CAD.message("글자 높이를 넣어 주세요"); return; }
      CAD.opts.textSize = h;
      let n = 0;
      if (b.dataset.sd === "all") {
        CAD.checkpoint();
        S.doc.entities.forEach(function (e) { if (e.type === "text") { e.size = h; n++; } });
        CAD.changed();
      }
      try { localStorage.setItem("cad.textSize", String(h)); } catch (err) { /* */ }
      CAD.message(b.dataset.sd === "all" ? "글자 " + n + "개 높이를 " + CAD.fmt(h) + "mm로 바꿨어요" : "새 글자 높이: " + CAD.fmt(h) + "mm");
      closeStyle();
    });
    sd.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeStyle(); });
  }
  function openStyle() {
    if (!sd) buildStyle();
    sd.querySelector('[data-sdf="h"]').value = CAD.opts.textSize;
    sd.hidden = false;
  }
  function closeStyle() { if (sd) sd.hidden = true; }
  T.textstyle = {
    label: "문자 스타일", alias: ["ST", "STYLE", "문자스타일"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); openStyle(); }); return { name: "textstyle", prompt: "" }; },
  };
  CAD.showTextStyle = openStyle;


  // ---------- 치수 검사·업데이트 ----------
  function pickDims(name, label, alias, act) {
    return {
      label: label, alias: alias,
      start: function () {
        const t = { name: name, prompt: "치수를 고르고 확인 (Enter)" };
        if (S.selection.size) t.pending = true; else t.picking = true;
        return t;
      },
      afterPick: function () {
        const list = V.selected().filter(function (e) { return /^dim/.test(e.type); });
        if (!list.length) { msg("치수를 골라 주세요"); return false; }
        CAD.checkpoint(); const r = act(list); S.selection.clear(); CAD.changed(); msg(r);
        V.endTool();
        return true;
      },
    };
  }
  T.diminspect = pickDims("diminspect", "검사 치수", ["DIMINSPECT", "검사치수"], function (list) {
    const on = !list.every(function (e) { return e.insp; });
    list.forEach(function (e) { if (on) e.insp = true; else delete e.insp; });
    return "치수 " + list.length + "개 검사 표시 " + (on ? "켬 (꼭 재야 하는 치수)" : "끔");
  });
  T.dimupdate = pickDims("dimupdate", "치수 업데이트", ["DIMUPDATE", "-DIMSTYLE", "치수업데이트"], function (list) {
    const st = S.doc.dimStyle || {};
    list.forEach(function (e) { ["ts", "as", "dec"].forEach(function (k) { if (st[k] !== undefined) e[k] = st[k]; else delete e[k]; }); });
    return "치수 " + list.length + "개를 지금 치수 스타일로 바꿨어요";
  });

  // ---------- 리본: 치수 층 · 글자 높이 · 문자 찾기 ----------
  function fillDimLayer() {
    const sel = document.getElementById("rb-dimlayer");
    if (!sel || document.activeElement === sel) return;
    const v = S.doc.dimLayer || "";
    sel.innerHTML = '<option value="">자동 (치수 층)</option><option value="*">현재 층 사용</option>' +
      S.doc.layers.map(function (l) { const n = l.name.replace(/[<>&"]/g, ""); return '<option value="' + n + '">' + n + "</option>"; }).join("");
    sel.value = v;
  }
  function bindText() {
    const dl = document.getElementById("rb-dimlayer");
    if (dl) dl.addEventListener("change", function () { if (dl.value) S.doc.dimLayer = dl.value; else delete S.doc.dimLayer; CAD.changed(); msg("새 치수 층: " + (dl.value === "*" ? "현재 층" : dl.value || "자동(치수)")); dl.blur(); });
    const th = document.getElementById("rb-th");
    if (th) {
      th.value = CAD.opts.textSize;
      th.addEventListener("change", function () {
        const h = Number(th.value);
        if (!(h > 0)) { th.value = CAD.opts.textSize; return; }
        CAD.opts.textSize = h;
        try { localStorage.setItem("cad.textSize", String(h)); } catch (err) { /* */ }
        const list = V.selected().filter(function (e) { return e.type === "text"; });
        if (list.length) { CAD.checkpoint(); list.forEach(function (e) { e.size = h; }); CAD.changed(); msg("글자 " + list.length + "개 높이 " + CAD.fmt(h)); }
        else msg("새 글자 높이: " + CAD.fmt(h));
      });
      document.addEventListener("cad-changed", function () { if (document.activeElement !== th) th.value = CAD.opts.textSize; });
    }
    const fi = document.getElementById("rb-find");
    if (fi) fi.addEventListener("keydown", function (ev) {
      if (ev.key !== "Enter") return;
      ev.preventDefault();
      const list = CAD.findText(fi.value);
      S.selection = new Set(list.map(function (e) { return e.id; }));
      CAD.changed();
      if (list.length) { let b = null; list.forEach(function (e) { const k = CAD.bbox(e); b = b ? [Math.min(b[0], k[0]), Math.min(b[1], k[1]), Math.max(b[2], k[2]), Math.max(b[3], k[3])] : k.slice(); }); zoomTo(b); }
      msg(fi.value ? (list.length ? "'" + fi.value + "' " + list.length + "개 찾음" : "'" + fi.value + "'을 못 찾았어요") : "찾을 글자를 넣어 주세요");
    });
    fillDimLayer();
    document.addEventListener("cad-changed", fillDimLayer);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindText); else bindText();

  // ---------- 리본: 치수 스타일 고르기 ----------
  const PRESETS = [
    ["auto", "자동 (화면 크기)", null],
    ["iso25", "ISO-25", { ts: 2.5, as: 2.5 }],
    ["ks", "KS 기계 (3.5)", { ts: 3.5, as: 3 }],
    ["big", "큰 글씨 (5)", { ts: 5, as: 4 }],
    ["a50", "건축 1:50", { ts: 125, as: 100, dec: 0 }],
    ["a100", "건축 1:100", { ts: 250, as: 200, dec: 0 }],
  ];
  CAD.dimPresets = PRESETS;
  function presetKey() {
    const st = S.doc.dimStyle;
    if (!st) return "auto";
    const hit = PRESETS.find(function (p) { return p[2] && p[2].ts === st.ts && p[2].as === st.as && (p[2].dec === undefined ? st.dec === undefined : p[2].dec === st.dec); });
    return hit ? hit[0] : "custom";
  }
  function applyPreset(key) {
    const p = PRESETS.find(function (x) { return x[0] === key; });
    if (!p) return;
    CAD.checkpoint();
    if (p[2]) S.doc.dimStyle = Object.assign({}, p[2]); else delete S.doc.dimStyle;
    // 고른 치수가 있으면 그 치수도 바꿈 (오토캐드처럼)
    let n = 0;
    S.doc.entities.forEach(function (e) {
      if (!S.selection.has(e.id) || !/^dim/.test(e.type)) return;
      ["ts", "as", "dec"].forEach(function (k) { if (p[2] && p[2][k] !== undefined) e[k] = p[2][k]; else delete e[k]; });
      n++;
    });
    CAD.changed();
    msg("치수 스타일: " + p[1] + (n ? " · 고른 치수 " + n + "개도 바꿨어요" : " — 새 치수에 써요"));
  }
  CAD.applyDimPreset = applyPreset;
  function fillSelect() {
    const sel = document.getElementById("rb-dimstyle");
    if (!sel) return;
    const k = presetKey();
    sel.innerHTML = PRESETS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === k ? " selected" : "") + ">" + p[1] + "</option>"; }).join("") +
      (k === "custom" ? '<option value="custom" selected>사용자 지정</option>' : "");
  }
  function bindSelect() {
    const sel = document.getElementById("rb-dimstyle");
    if (!sel) return;
    sel.addEventListener("change", function () { if (sel.value !== "custom") applyPreset(sel.value); fillSelect(); });
    fillSelect();
    document.addEventListener("cad-changed", fillSelect);
  }
  try { const h = Number(localStorage.getItem("cad.textSize")); if (h > 0 && CAD.opts) CAD.opts.textSize = h; } catch (err) { /* */ }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindSelect); else bindSelect();
  CAD.fillDimStyleSelect = fillSelect;
})();
