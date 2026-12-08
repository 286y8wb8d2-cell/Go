// =============================================
// 도형 더하기: 타원 EL · 스플라인 SPL · 해치(빗금) H · 지시선 LE · 각도 치수 DAN · 기하공차 TOL · 표면 거칠기 SR · 정다각형 POL
// - 모든 도형은 "기본 조각(prims)"으로 바뀜: 선(lines) · 칠(fills) · 글자(texts)
//   화면·PDF·SVG·DXF가 이 조각을 그대로 그리므로 한 곳만 고치면 됨
// =============================================
(function () {
  const S = CAD.state;
  const D2R = Math.PI / 180;
  function str(v) { return v == null ? "" : String(v); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }

  // ---------- 타원 ----------
  function ellipsePts(e, n) {
    n = n || 96;
    const out = [], c = Math.cos(e.rot * D2R), s = Math.sin(e.rot * D2R);
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, x = e.rx * Math.cos(t), y = e.ry * Math.sin(t);
      out.push([e.cx + x * c - y * s, e.cy + x * s + y * c]);
    }
    return out;
  }
  CAD.registerShape("ellipse", {
    fields: ["cx", "cy", "rx", "ry", "rot"],
    defaults: { rot: 0 },
    normalize: function (src, e) {
      if (!(e.rx > 0) || !(e.ry > 0)) throw new Error("타원의 반지름은 0보다 커야 함");
    },
    closed: function () { return true; },
    outline: function (e, seg) { return ellipsePts(e, Math.max(48, seg || 96)); },
    snap: function (e, p) {
      p(e.cx, e.cy, "center");
      ellipsePts(e, 4).forEach(function (q) { p(q[0], q[1], "quad"); });
    },
    transform: function (e, tp, scale) {
      const c = Math.cos(e.rot * D2R), s = Math.sin(e.rot * D2R);
      const o = tp(e.cx, e.cy), a = tp(e.cx + e.rx * c, e.cy + e.rx * s), b = tp(e.cx - e.ry * s, e.cy + e.ry * c);
      e.cx = o[0]; e.cy = o[1];
      e.rx = Math.hypot(a[0] - o[0], a[1] - o[1]); e.ry = Math.hypot(b[0] - o[0], b[1] - o[1]);
      e.rot = Math.atan2(a[1] - o[1], a[0] - o[0]) / D2R;
    },
    measure: function (e) {
      const a = e.rx, b = e.ry, h = ((a - b) * (a - b)) / ((a + b) * (a + b));
      return { area: Math.PI * a * b, perimeter: Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))) };
    },
    prims: function (e) { return { lines: [{ pts: ellipsePts(e, 96), closed: true, geo: true }] }; },
  });

  // ---------- 스플라인 (지나는 점들을 부드럽게 잇는 곡선, 캣멀-롬) ----------
  function splinePts(e, per) {
    const P = e.pts, n = P.length;
    per = per || 12;
    if (n < 3) return P.map(function (q) { return q.slice(0, 2); });
    const out = [];
    const at = function (i) {
      if (e.closed) return P[((i % n) + n) % n];
      if (i < 0) return [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]];
      if (i >= n) return [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]];
      return P[i];
    };
    const segs = e.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
      for (let k = 0; k < per; k++) {
        const t = k / per, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(function (d) {
          return 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3);
        }));
      }
    }
    if (!e.closed) out.push(P[n - 1].slice(0, 2));
    return out;
  }
  CAD.registerShape("spline", {
    fields: [],
    normalize: function (src, e) { e.pts = CAD.pts2(src.pts, "스플라인"); e.closed = Boolean(src.closed) && e.pts.length >= 3; },
    closed: function (e) { return e.closed; },
    outline: function (e, seg) { return splinePts(e, seg && seg < 24 ? 6 : 12); },
    snap: function (e, p) { e.pts.forEach(function (q, i) { p(q[0], q[1], i === 0 || i === e.pts.length - 1 ? "end" : "mid"); }); },
    transform: function () {},
    measure: function (e) {
      const o = splinePts(e, 16), out = {};
      let L = 0, A = 0;
      for (let i = 0; i < o.length - (e.closed ? 0 : 1); i++) {
        const a = o[i], b = o[(i + 1) % o.length];
        L += Math.hypot(b[0] - a[0], b[1] - a[1]);
        A += (a[0] * b[1] - b[0] * a[1]) / 2;
      }
      out[e.closed ? "perimeter" : "length"] = L;
      if (e.closed) out.area = Math.abs(A);
      return out;
    },
    prims: function (e) { return { lines: [{ pts: splinePts(e, 12), closed: e.closed, geo: true }] }; },
  });
  // 자르기·연장 등에서 쓰는 경로 (잘게 나눈 직선들)
  CAD.curvePath = function (e) {
    const o = CAD.outline(e, 96), segs = [];
    const closed = CAD.isClosed(e);
    for (let i = 0; i < o.length - (closed ? 0 : 1); i++) {
      const a = o[i], b = o[(i + 1) % o.length];
      segs.push({ k: "L", a: a, b: b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) });
    }
    return { segs: segs, closed: closed };
  };

  // ---------- 해치 (빗금) ----------
  // 무늬: ansi31 = 45° 빗금(일반 단면), ansi37 = 엇갈린 빗금, line = 가로줄, solid = 꽉 채움
  const PATTERNS = { ansi31: [45], ansi37: [45, 135], line: [0], solid: [] };
  function hatchLines(loops, ang, gap, maxN) {
    const out = [];
    const c = Math.cos(ang * D2R), s = Math.sin(ang * D2R);
    // 무늬 방향이 가로가 되게 돌린 좌표에서 가로줄로 자름
    const R = loops.map(function (l) { return l.map(function (q) { return [q[0] * c + q[1] * s, -q[0] * s + q[1] * c]; }); });
    let y0 = Infinity, y1 = -Infinity;
    R.forEach(function (l) { l.forEach(function (q) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }); });
    if (!isFinite(y0)) return out;
    if ((y1 - y0) / gap > (maxN || 3000)) gap = (y1 - y0) / (maxN || 3000);
    for (let y = Math.ceil(y0 / gap) * gap; y <= y1; y += gap) {
      const xs = [];
      R.forEach(function (l) {
        for (let i = 0; i < l.length; i++) {
          const a = l[i], b = l[(i + 1) % l.length];
          if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
      });
      xs.sort(function (p, q) { return p - q; });
      for (let i = 0; i + 1 < xs.length; i += 2) {
        out.push([[xs[i] * c - y * s, xs[i] * s + y * c], [xs[i + 1] * c - y * s, xs[i + 1] * s + y * c]]);
      }
    }
    return out;
  }
  function loopsBox(loops) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    loops.forEach(function (l) { l.forEach(function (q) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }); });
    return [x0, y0, x1, y1];
  }
  function insideLoops(loops, x, y) {
    let n = 0;
    loops.forEach(function (l) { if (CAD.pointInPoly(x, y, l)) n++; });
    return n % 2 === 1;
  }
  CAD.registerShape("hatch", {
    anno: true,
    fields: ["hs", "ha"],
    defaults: { hs: 3, ha: 0 },
    normalize: function (src, e) {
      if (!Array.isArray(src.loops) || !src.loops.length) throw new Error("해치는 경계(loops)가 필요");
      e.loops = src.loops.map(function (l) { return CAD.pts2(l, "해치 경계"); });
      e.pattern = PATTERNS[src.pattern] ? src.pattern : "ansi31";
      if (!(e.hs > 0)) e.hs = 3;
    },
    closed: function () { return false; },
    outline: function (e) { return e.loops[0]; },
    bbox: function (e) { return loopsBox(e.loops); },
    distance: function (e, x, y) {
      if (insideLoops(e.loops, x, y)) return 0;
      return Math.min.apply(null, e.loops.map(function (l) { return CAD.polyDist(x, y, l, true); }));
    },
    transform: function (e, tp, scale) { if (scale) e.hs *= scale.s; },
    measure: function (e) {
      let A = 0;
      e.loops.forEach(function (l, k) {
        let a = 0;
        for (let i = 0; i < l.length; i++) { const p = l[i], q = l[(i + 1) % l.length]; a += (p[0] * q[1] - q[0] * p[1]) / 2; }
        A += k ? -Math.abs(a) : Math.abs(a);
      });
      return { area: A };
    },
    prims: function (e, o) {
      if (e.pattern === "solid") {
        if (o && o.noFill) { // DXF(R12)엔 칠이 없어 촘촘한 선으로
          const b = loopsBox(e.loops);
          return { lines: hatchLines(e.loops, 0, Math.max(b[3] - b[1], 1e-6) / 200, 400).map(function (p) { return { pts: p, thin: true }; }) };
        }
        return { fills: [{ loops: e.loops }] };
      }
      const lines = [];
      PATTERNS[e.pattern].forEach(function (a) {
        hatchLines(e.loops, a + (e.ha || 0), e.hs).forEach(function (p) { lines.push({ pts: p, thin: true }); });
      });
      return { lines: lines };
    },
  });

  // ---------- 화살표·글자 도우미 ----------
  function arrow(tip, from, L) {
    const dx = tip[0] - from[0], dy = tip[1] - from[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, w = L * 0.3;
    return { pts: [tip, [tip[0] - ux * L - uy * w, tip[1] - uy * L + ux * w], [tip[0] - ux * L + uy * w, tip[1] - uy * L - ux * w]] };
  }
  function textW(t, size) { return str(t).length * size * 0.62; }

  // ---------- 지시선 ----------
  CAD.registerShape("leader", {
    anno: true,
    fields: ["size"],
    normalize: function (src, e) { e.pts = CAD.pts2(src.pts, "지시선"); e.text = str(src.text); if (!(e.size > 0)) e.size = 5; },
    closed: function () { return false; },
    outline: function (e) { return e.pts; },
    bbox: function (e) {
      const b = loopsBox([e.pts]), q = e.pts[e.pts.length - 1], right = q[0] >= e.pts[e.pts.length - 2][0];
      const w = textW(e.text, e.size);
      return [Math.min(b[0], right ? q[0] : q[0] - w), b[1], Math.max(b[2], right ? q[0] + w : q[0]), Math.max(b[3], q[1] + e.size * 1.2)];
    },
    snap: function (e, p) { p(e.pts[0][0], e.pts[0][1], "end"); },
    transform: function (e, tp, scale) { if (scale) e.size *= scale.s; },
    prims: function (e) {
      const n = e.pts.length, q = e.pts[n - 1], prev = e.pts[n - 2];
      const right = q[0] >= prev[0], w = textW(e.text, e.size);
      return {
        lines: [{ pts: e.pts.concat([[q[0] + (right ? w : -w), q[1]]]), thin: true }],
        fills: [arrow(e.pts[0], e.pts[1], Math.min(e.size * 0.9, Math.hypot(e.pts[1][0] - e.pts[0][0], e.pts[1][1] - e.pts[0][1]) * 0.5))],
        texts: e.text ? [{ x: right ? q[0] : q[0] - w, y: q[1] + e.size * 0.25, size: e.size, text: e.text, angle: 0 }] : [],
      };
    },
  });

  // ---------- 각도 치수 ----------
  function sweepDeg(e) { let w = (e.a2 - e.a1) % 360; if (w <= 0) w += 360; return w; }
  CAD.registerShape("dimang", {
    anno: true,
    fields: ["cx", "cy", "r", "a1", "a2"],
    normalize: function (src, e) { if (!(e.r > 0)) throw new Error("각도 치수 반지름은 0보다 커야 함"); },
    closed: function () { return false; },
    outline: function (e) {
      const w = sweepDeg(e), n = Math.max(8, Math.round(w / 4)), out = [];
      for (let i = 0; i <= n; i++) { const t = (e.a1 + (w * i) / n) * D2R; out.push([e.cx + e.r * Math.cos(t), e.cy + e.r * Math.sin(t)]); }
      return out;
    },
    snap: function (e, p) { p(e.cx, e.cy, "center"); },
    transform: function (e, tp, scale) {
      const c = tp(e.cx, e.cy);
      const q1 = tp(e.cx + e.r * Math.cos(e.a1 * D2R), e.cy + e.r * Math.sin(e.a1 * D2R));
      const q2 = tp(e.cx + e.r * Math.cos(e.a2 * D2R), e.cy + e.r * Math.sin(e.a2 * D2R));
      let a1 = Math.atan2(q1[1] - c[1], q1[0] - c[0]) / D2R, a2 = Math.atan2(q2[1] - c[1], q2[0] - c[0]) / D2R;
      if (scale && scale.mirror) { const t = a1; a1 = a2; a2 = t; }
      e.cx = c[0]; e.cy = c[1]; e.a1 = a1; e.a2 = a2;
      if (scale) e.r *= scale.s;
    },
    prims: function (e) {
      const arc = CAD.outline(e), w = sweepDeg(e), size = Math.max(Math.min(e.r * 0.18, 10), 2.5);
      const L = Math.min(size * 0.9, ((e.r * w * D2R) / 2) * 0.4);
      const tm = (e.a1 + w / 2) * D2R, label = CAD.dimLabel(e, CAD.fmt(w, e.dec) + "°"), tw = textW(label, size);
      const mx = e.cx + (e.r + size * 0.6) * Math.cos(tm), my = e.cy + (e.r + size * 0.6) * Math.sin(tm);
      let ang = tm / D2R - 90;
      while (ang > 90) ang -= 180;
      while (ang <= -90) ang += 180;
      const a = ang * D2R;
      return {
        lines: [{ pts: arc, thin: true }],
        fills: [arrow(arc[0], arc[1], L), arrow(arc[arc.length - 1], arc[arc.length - 2], L)],
        texts: [{ x: mx - (Math.cos(a) * tw) / 2, y: my - (Math.sin(a) * tw) / 2, size: size, text: label, angle: ang }],
      };
    },
  });

  // ---------- 기하공차 틀 ----------
  const GDT = { 진직도: "⏤", 평면도: "⏥", 진원도: "○", 원통도: "⌭", 선의윤곽도: "⌒", 면의윤곽도: "⌓", 평행도: "∥", 직각도: "⊥", 경사도: "∠", 위치도: "⌖", 동심도: "◎", 동축도: "◎", 대칭도: "⌯", 원주흔들림: "↗", 온흔들림: "⌰" };
  CAD.GDT = GDT;
  CAD.registerShape("fcf", {
    anno: true,
    fields: ["x", "y", "size"],
    defaults: { size: 3.5 },
    normalize: function (src, e) {
      e.sym = GDT[str(src.sym)] || str(src.sym).slice(0, 2) || "⊥";
      e.tol = str(src.tol) || "0.05";
      e.dat = str(src.dat).trim();
      if (!(e.size > 0)) e.size = 3.5;
    },
    closed: function () { return false; },
    outline: function (e) { const b = fcfBox(e); return [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]; },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    prims: function (e) {
      const b = fcfBox(e), lines = [], texts = [];
      lines.push({ pts: [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]], closed: true, thin: true });
      b.cells.forEach(function (c, i) {
        if (i) lines.push({ pts: [[c.x, b.y0], [c.x, b.y1]], thin: true });
        texts.push({ x: c.x + (c.w - textW(c.t, e.size)) / 2, y: b.y0 + (b.y1 - b.y0 - e.size) / 2 + e.size * 0.1, size: e.size, text: c.t, angle: 0 });
      });
      return { lines: lines, texts: texts };
    },
  });
  function fcfBox(e) {
    const h = e.size * 1.8, parts = [e.sym, e.tol].concat(e.dat ? e.dat.split(/\s+/) : []);
    let x = e.x;
    const cells = parts.map(function (t, i) { const w = i === 0 ? h : Math.max(h, textW(t, e.size) + e.size); const c = { x: x, w: w, t: t }; x += w; return c; });
    return { x0: e.x, y0: e.y, x1: x, y1: e.y + h, cells: cells };
  }

  // ---------- 표면 거칠기 ----------
  CAD.registerShape("rough", {
    anno: true,
    fields: ["x", "y", "size"],
    defaults: { size: 3.5 },
    normalize: function (src, e) { e.ra = str(src.ra); if (!(e.size > 0)) e.size = 3.5; },
    closed: function () { return false; },
    outline: function (e) { const h = e.size * 1.6; return [[e.x - h * 0.6, e.y + h], [e.x, e.y], [e.x + h * 1.2, e.y + h * 2]]; },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    prims: function (e) {
      const h = e.size * 1.6, L = [e.x - h * 0.58, e.y + h], R = [e.x + h * 1.15, e.y + h * 2];
      const lines = [{ pts: [L, [e.x, e.y], R], thin: true }, { pts: [L, [e.x + h * 0.58, e.y + h]], thin: true }];
      const texts = [];
      if (e.ra) {
        lines.push({ pts: [R, [R[0] + textW(e.ra, e.size) + e.size * 0.4, R[1]]], thin: true });
        texts.push({ x: R[0] + e.size * 0.2, y: R[1] - e.size * 1.2, size: e.size, text: e.ra, angle: 0 });
      }
      return { lines: lines, texts: texts };
    },
  });

  // ---------- 기본 조각 ----------
  CAD.prims = function (e, o) {
    const d = CAD.shapeDef(e.type);
    if (!d || !d.prims) return null;
    const p = d.prims(e, o || {});
    return { lines: p.lines || [], fills: p.fills || [], texts: p.texts || [] };
  };

  // ---------- 도구 ----------
  const V = CAD._v2d, T = CAD.TOOLS;
  function msg(s) { CAD.message(s); }
  function add(o) { CAD.add(o); }

  T.ellipse = {
    label: "타원", alias: ["EL", "ELLIPSE"],
    start: function () { return { name: "ellipse", pts: [], prompt: "타원의 중심" }; },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length === 1) { t.prompt = "첫 축의 끝점 (방향과 반지름)"; return; }
      if (t.pts.length === 2) { t.prompt = "다른 축 길이: 점 또는 숫자(반지름)"; return; }
      finishEllipse(t, null);
    },
    number: function (t, n) { if (t.pts.length !== 2 || !(n > 0)) return false; finishEllipse(t, n); return true; },
    preview: function (t, c) {
      if (t.pts.length === 1) return { type: "rubber", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y };
      if (t.pts.length === 2) { const e = ellFrom(t, [c.x, c.y], null); return e; }
      return null;
    },
  };
  function ellFrom(t, p, n) {
    const o = t.pts[0], a = t.pts[1];
    const rx = Math.hypot(a[0] - o[0], a[1] - o[1]), rot = Math.atan2(a[1] - o[1], a[0] - o[0]) / D2R;
    let ry = n;
    if (ry == null) { const ux = Math.cos(rot * D2R), uy = Math.sin(rot * D2R); ry = Math.abs(-(p[0] - o[0]) * uy + (p[1] - o[1]) * ux); }
    return rx > 0 && ry > 0 ? { type: "ellipse", cx: o[0], cy: o[1], rx: rx, ry: ry, rot: rot } : null;
  }
  function finishEllipse(t, n) {
    const e = ellFrom(t, t.pts[2], n);
    if (e) add(e); else msg("타원 크기를 확인하세요");
    V.restart(t);
  }

  T.polygon = {
    label: "정다각형", alias: ["POL", "POLYGON"],
    start: function () { return { name: "polygon", pts: [], sides: lastSides, outside: false, prompt: polyPrompt(lastSides, false) }; },
    number: function (t, n) {
      if (t.pts.length === 1 && n > 0) { finishPolygon(t, n); return true; }
      if (t.pts.length || !(n >= 3 && n <= 1000)) return false;
      t.sides = lastSides = Math.round(n); t.prompt = polyPrompt(t.sides, t.outside); return true;
    },
    keyword: function (t, up) { if (up === "C" || up === "I") { t.outside = up === "C"; t.prompt = polyPrompt(t.sides, t.outside); return true; } return false; },
    point: function (t, p) {
      if (!t.pts.length) { t.pts.push(p); t.prompt = (t.outside ? "변의 가운데 점" : "꼭짓점") + " (또는 반지름 숫자)"; return; }
      finishPolygon(t, null, p);
    },
    preview: function (t, c) { return t.pts.length ? polyFrom(t, null, [c.x, c.y]) : null; },
  };
  let lastSides = 6;
  function polyPrompt(n, out) { return n + "각형 · " + (out ? "원에 외접(C)" : "원에 내접(I)") + " — 중심점 (숫자 = 변 개수, C/I = 외접/내접)"; }
  function polyFrom(t, r, p) {
    const o = t.pts[0];
    let a0 = 0;
    if (p) { r = Math.hypot(p[0] - o[0], p[1] - o[1]); a0 = Math.atan2(p[1] - o[1], p[0] - o[0]); }
    else a0 = Math.PI / 2;
    if (!(r > 0)) return null;
    const n = t.sides;
    let R = r;
    if (t.outside) { R = r / Math.cos(Math.PI / n); a0 += Math.PI / n; }
    const pts = [];
    for (let i = 0; i < n; i++) pts.push([o[0] + R * Math.cos(a0 + (i * 2 * Math.PI) / n), o[1] + R * Math.sin(a0 + (i * 2 * Math.PI) / n)]);
    return { type: "polyline", pts: pts, closed: true };
  }
  function finishPolygon(t, r, p) {
    const e = polyFrom(t, r, p);
    if (e) add(e);
    V.restart(t);
  }

  T.spline = {
    label: "스플라인", alias: ["SPL", "SPLINE"],
    start: function () { return { name: "spline", pts: [], prompt: "곡선이 지날 첫 점" }; },
    point: function (t, p) { t.pts.push(p); t.prompt = "다음 점 (확인=끝, C=닫기, U=되돌리기)"; },
    preview: function (t, c) { return t.pts.length ? { type: "spline", pts: t.pts.concat([[c.x, c.y]]) } : null; },
    finish: function (t) { if (t.pts.length >= 2) add({ type: "spline", pts: t.pts, closed: false }); },
    keyword: function (t, k) { if (k === "C" && t.pts.length >= 3) { add({ type: "spline", pts: t.pts, closed: true }); V.restart(t); return true; } return false; },
  };

  // 해치: 누른 점을 둘러싼 가장 작은 닫힌 도형 + 그 안의 섬(구멍)
  function regionAt(p) {
    const closed = S.doc.entities.filter(function (e) { return CAD.layerVisible(e) && CAD.isClosed(e) && e.type !== "hatch"; });
    const area = function (e) { const m = CAD.measure(e); return m.area || Infinity; };
    const around = closed.filter(function (e) { return CAD.pointInside(e, p[0], p[1]); }).sort(function (a, b) { return area(a) - area(b); });
    if (!around.length) return null;
    const outer = around[0];
    const outerPts = CAD.outline(outer, 96);
    // 섬: 바깥 도형 안에 완전히 들어 있고 누른 점은 품지 않는 닫힌 도형 (다른 섬 안의 것은 빼고)
    const islands = closed.filter(function (e) {
      if (e === outer || CAD.pointInside(e, p[0], p[1])) return false;
      return CAD.outline(e, 24).every(function (q) { return CAD.pointInPoly(q[0], q[1], outerPts); });
    });
    const top = islands.filter(function (e) {
      return !islands.some(function (o) { return o !== e && area(o) > area(e) && CAD.outline(e, 12).every(function (q) { return CAD.pointInside(o, q[0], q[1]); }); });
    });
    return [outerPts].concat(top.map(function (e) { return CAD.outline(e, 96); }));
  }
  CAD.hatchRegionAt = regionAt;
  let hatchOpts = { pattern: "ansi31", hs: 3 };
  function hatchPrompt() { return "빗금 칠할 곳(닫힌 도형 안쪽)을 누르세요 · 무늬 " + { ansi31: "45° 빗금", ansi37: "엇갈린 빗금", line: "가로줄", solid: "꽉 채움" }[hatchOpts.pattern] + " · 간격 " + CAD.fmt(hatchOpts.hs) + " (숫자=간격, A=빗금 X=엇갈림 L=가로줄 S=채움)"; }
  T.hatch = {
    label: "해치", alias: ["H", "HATCH", "BH"],
    start: function () { return { name: "hatch", prompt: hatchPrompt() }; },
    number: function (t, n) { if (!(n > 0)) return false; hatchOpts.hs = n; t.prompt = hatchPrompt(); return true; },
    keyword: function (t, up) {
      const m = { A: "ansi31", X: "ansi37", L: "line", S: "solid" }[up];
      if (!m) return false;
      hatchOpts.pattern = m; t.prompt = hatchPrompt(); return true;
    },
    point: function (t, p) {
      const loops = regionAt(p);
      if (!loops) { msg("닫힌 도형(사각형·원·닫힌 폴리선 등) 안쪽을 눌러 주세요"); return; }
      add({ type: "hatch", loops: loops, pattern: hatchOpts.pattern, hs: hatchOpts.hs, ha: 0 });
    },
  };

  T.leader = {
    label: "지시선", alias: ["LE", "LEADER", "MLD", "MLEADER"],
    start: function () { return { name: "leader", pts: [], prompt: "화살표 끝(가리킬 곳)" }; },
    point: function (t, p) {
      t.pts.push(p);
      t.prompt = t.pts.length === 1 ? "글자를 놓을 쪽 점" : "다음 꺾임 점 또는 확인(글자 입력)";
      if (t.pts.length === 2 && !t.multi) t.prompt = "확인 = 글자 입력 (꺾으려면 점을 더 누르세요)";
    },
    finish: function (t) {
      if (t.pts.length < 2) return;
      const s = window.prompt("지시선 글자 (예: 4-Ø10 관통, C2)", "");
      add({ type: "leader", pts: t.pts, text: s || "", size: CAD.opts.textSize * 0.5 });
    },
    preview: function (t, c) { return t.pts.length ? { type: "leader", pts: t.pts.concat([[c.x, c.y]]), text: "", size: CAD.opts.textSize * 0.5 } : null; },
  };

  // 각도 치수: 선 두 개(또는 호 하나) → 위치
  T.dimang = {
    label: "각도 치수", alias: ["DAN", "DIMANG", "DIMANGULAR"],
    start: function () { return { name: "dimang", picks: [], prompt: "첫째 선(또는 호)을 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (t.geo) {
        const g = t.geo, a = Math.atan2(p[1] - g.cy, p[0] - g.cx) / D2R;
        const r = Math.hypot(p[0] - g.cx, p[1] - g.cy);
        const sec = sectorOf(g.rays, a);
        add({ type: "dimang", cx: g.cx, cy: g.cy, r: r, a1: sec[0], a2: sec[1], layer: V.dimLayer() });
        V.restart(t);
        return;
      }
      const e = V.pick(sx, sy);
      if (!e) { msg("선이나 호를 눌러 주세요"); return; }
      if (e.type === "arc" && !t.picks.length) {
        t.geo = { cx: e.cx, cy: e.cy, rays: [e.a1, e.a2], arc: true };
        t.prompt = "치수 호를 놓을 위치";
        return;
      }
      if (e.type !== "line") { msg("선을 눌러 주세요"); return; }
      t.picks.push(e);
      S.selection.add(e.id);
      if (t.picks.length === 1) { t.prompt = "둘째 선을 누르세요"; return; }
      const L1 = t.picks[0], L2 = t.picks[1];
      const X = CAD.lineHit([L1.x1, L1.y1], [L1.x2, L1.y2], [L2.x1, L2.y1], [L2.x2, L2.y2]);
      S.selection.clear();
      if (!X) { msg("평행한 선이에요"); V.restart(t); return; }
      const ang = function (L) { return Math.atan2(L.y2 - L.y1, L.x2 - L.x1) / D2R; };
      const a = ang(L1), b = ang(L2);
      t.geo = { cx: X[0], cy: X[1], rays: [a, a + 180, b, b + 180] };
      t.prompt = "치수 호를 놓을 위치 (어느 쪽 각을 잴지 그쪽을 누르세요)";
    },
    preview: function (t, c) {
      if (!t.geo) return null;
      const g = t.geo, a = Math.atan2(c.y - g.cy, c.x - g.cx) / D2R, sec = sectorOf(g.rays, a);
      const r = Math.hypot(c.x - g.cx, c.y - g.cy);
      return r > 0 ? { type: "dimang", cx: g.cx, cy: g.cy, r: r, a1: sec[0], a2: sec[1] } : null;
    },
  };
  // 반직선 각도들(도) 중 a를 품는 이웃한 두 각 (호 하나면 그 호)
  function sectorOf(rays, a) {
    if (rays.length === 2) return rays;
    const n = function (x) { return ((x % 360) + 360) % 360; };
    const r = rays.map(n).sort(function (p, q) { return p - q; });
    const A = n(a);
    for (let i = 0; i < r.length; i++) {
      const lo = r[i], hi = i + 1 < r.length ? r[i + 1] : r[0] + 360;
      if ((A >= lo && A <= hi) || (A + 360 >= lo && A + 360 <= hi)) return [lo, hi];
    }
    return [r[0], r[1]];
  }

  T.fcf = {
    label: "기하공차", alias: ["TOL", "TOLERANCE", "GDT"],
    start: function () { return { name: "fcf", prompt: "기하공차 틀을 놓을 위치 (왼쪽 아래)" }; },
    point: function (t, p) {
      const s = window.prompt("기하공차: 기호 공차 데이텀\n예) 직각도 0.05 A  /  위치도 Ø0.1 A B  /  ⊥ 0.02 A\n기호: " + Object.keys(GDT).join(" · "), "직각도 0.05 A");
      if (!s) return;
      const w = s.trim().split(/\s+/);
      add({ type: "fcf", x: p[0], y: p[1], sym: w[0], tol: w[1] || "", dat: w.slice(2).join(" "), size: CAD.opts.textSize * 0.35, layer: V.dimLayer() });
    },
  };
  T.rough = {
    label: "거칠기", alias: ["SR", "ROUGH", "SURF"],
    start: function () { return { name: "rough", prompt: "표면 거칠기 기호를 놓을 면 위의 점" }; },
    point: function (t, p) {
      const s = window.prompt("표면 거칠기 값 (예: Ra 1.6, Ra 3.2, Rz 6.3)", "Ra 1.6");
      if (s == null) return;
      add({ type: "rough", x: p[0], y: p[1], ra: s, size: CAD.opts.textSize * 0.35, layer: V.dimLayer() });
    },
  };
})();
