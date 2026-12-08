// 3D → 2D 도면 자동 생성 (오토캐드 VIEWBASE·무카 "도면 만들기"처럼)
// 입체(삼각형)를 정면·평면·우측면(KS 3각법)과 등각으로 투영하고, 깊이 지도(Z-버퍼)로 보이는 선·숨은선을 가름
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;

  // 보는 방향: u(오른쪽), v(위), d(보는 사람 쪽으로 오는 방향 = 깊이가 작을수록 가까움 → depth = -dot(p, d))
  const VIEWS = {
    front: { name: "정면도", u: [1, 0, 0], v: [0, 0, 1], d: [0, -1, 0] },
    top: { name: "평면도", u: [1, 0, 0], v: [0, 1, 0], d: [0, 0, 1] },
    right: { name: "우측면도", u: [0, 1, 0], v: [0, 0, 1], d: [1, 0, 0] },
    left: { name: "좌측면도", u: [0, -1, 0], v: [0, 0, 1], d: [-1, 0, 0] },
    iso: { name: "등각도", u: norm([1, 1, 0]), v: norm([-1, 1, 2]), d: norm([1, -1, 1]) },
  };
  // 등각: 보는 방향 (1,-1,1)에 맞춘 u·v (서로 수직)
  (function () {
    const d = VIEWS.iso.d, u = norm([1, 1, 0]);
    VIEWS.iso.u = u;
    VIEWS.iso.v = norm(cross(d, u));
  })();
  function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }

  function allTris() {
    if (!CAD.meshTriangles) return [];
    const out = [];
    CAD.meshTriangles().forEach(function (m) { m.tris.forEach(function (t) { out.push(t); }); });
    return out;
  }

  // 모서리: 같은 점을 묶어 이웃 면을 찾음 → 꺾인 모서리(25°↑)·경계는 항상, 곡면은 보는 방향의 윤곽선만
  function edgeTable(tris) {
    let ext = 0;
    tris.forEach(function (t) { t.forEach(function (p) { ext = Math.max(ext, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])); }); });
    const q = Math.max(1e-6, ext * 1e-6);
    const key = function (p) { return Math.round(p[0] / q) + "," + Math.round(p[1] / q) + "," + Math.round(p[2] / q); };
    const edges = new Map();
    tris.forEach(function (t) {
      const n = norm(cross(sub(t[1], t[0]), sub(t[2], t[0])));
      if (!isFinite(n[0]) || (n[0] === 0 && n[1] === 0 && n[2] === 0)) return;
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3], ka = key(a), kb = key(b);
        if (ka === kb) continue;
        const k = ka < kb ? ka + "|" + kb : kb + "|" + ka;
        let e = edges.get(k);
        if (!e) { e = { a: a, b: b, ns: [] }; edges.set(k, e); }
        e.ns.push(n);
      }
    });
    return Array.from(edges.values());
  }

  function pickEdges(edges, V) {
    const cosF = Math.cos((25 * Math.PI) / 180);
    return edges.filter(function (e) {
      if (e.ns.length !== 2) return true; // 경계·비다양체
      const c = dot(e.ns[0], e.ns[1]);
      if (c < cosF) return true; // 꺾인 모서리
      // 곡면 윤곽: 한쪽 면은 보이고 다른 쪽은 등을 돌림
      const s0 = dot(e.ns[0], V.d), s1 = dot(e.ns[1], V.d);
      return (s0 > 1e-9 && s1 < -1e-9) || (s0 < -1e-9 && s1 > 1e-9);
    });
  }

  // 깊이 지도: 화면 격자에 가장 가까운 깊이
  function zbuffer(tris, V, box, N) {
    const W = N, H = Math.max(1, Math.round((N * (box[3] - box[1])) / Math.max(1e-9, box[2] - box[0]))), Wd = W + 2, Hd = H + 2;
    const sx = (W - 1) / Math.max(1e-9, box[2] - box[0]), sy = (H - 1) / Math.max(1e-9, box[3] - box[1]), s = Math.min(sx, sy);
    const zb = new Float32Array(Wd * Hd).fill(Infinity);
    const P = function (p) { return [(dot(p, V.u) - box[0]) * s + 1, (dot(p, V.v) - box[1]) * s + 1, -dot(p, V.d)]; };
    tris.forEach(function (t) {
      const a = P(t[0]), b = P(t[1]), c = P(t[2]);
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(area) < 1e-12) return;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(Wd - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(Hd - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const w0 = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
          const w1 = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const z = w0 * a[2] + w1 * b[2] + w2 * c[2], k = y * Wd + x;
          if (z < zb[k]) zb[k] = z;
        }
      }
    });
    return { zb: zb, Wd: Wd, Hd: Hd, P: P, s: s };
  }

  // 한 방향 투영 → { vis: [[p,q]...], hid: [...] } (2D 좌표, 모형 mm)
  function project(tris, V, opts) {
    const edges = pickEdges(edgeTable(tris), V);
    let box = [Infinity, Infinity, -Infinity, -Infinity], dmin = Infinity, dmax = -Infinity;
    tris.forEach(function (t) { t.forEach(function (p) {
      const u = dot(p, V.u), v = dot(p, V.v), d = -dot(p, V.d);
      box = [Math.min(box[0], u), Math.min(box[1], v), Math.max(box[2], u), Math.max(box[3], v)];
      dmin = Math.min(dmin, d); dmax = Math.max(dmax, d);
    }); });
    if (!isFinite(box[0])) return { vis: [], hid: [], box: [0, 0, 0, 0] };
    if (opts.box) box = opts.box.slice(); // 단면도: 원래 입체 크기에 맞춰 다른 그림과 줄 맞춤
    const N = opts.res || 900;
    const Z = zbuffer(tris, V, box, N);
    const eps = Math.max(1e-6, (dmax - dmin) * 0.004) + 1.5 / Z.s;
    const vis = [], hid = [];
    edges.forEach(function (e) {
      const A = Z.P(e.a), B = Z.P(e.b);
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      const n = Math.max(2, Math.ceil(len * 1.5));
      let runVis = null, start = 0;
      const ua = [dot(e.a, V.u), dot(e.a, V.v)], ub = [dot(e.b, V.u), dot(e.b, V.v)];
      const at = function (t) { return [ua[0] + (ub[0] - ua[0]) * t, ua[1] + (ub[1] - ua[1]) * t]; };
      if (len < 0.3) {
        // 보는 방향과 나란한 모서리(점으로 보임)는 건너뜀
        return;
      }
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t, z = A[2] + (B[2] - A[2]) * t;
        const xi = Math.round(x), yi = Math.round(y);
        let far = -Infinity; // 주변 3×3 중 가장 먼 깊이 (모서리 위의 점이 옆 면에 가려지지 않게)
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = xi + dx, yy = yi + dy;
          if (xx < 0 || yy < 0 || xx >= Z.Wd || yy >= Z.Hd) continue;
          const zz = Z.zb[yy * Z.Wd + xx];
          if (zz !== Infinity && zz > far) far = zz;
        }
        const v = far === -Infinity || z <= far + eps;
        if (runVis === null) { runVis = v; start = 0; continue; }
        if (v !== runVis || i === n) {
          const tEnd = v !== runVis ? (i - 0.5) / n : 1;
          (runVis ? vis : hid).push([at(start), at(tEnd)]);
          if (v !== runVis && i === n) (v ? vis : hid).push([at(tEnd), at(1)]);
          runVis = v; start = tEnd;
        }
      }
    });
    return { vis: vis, hid: opts.hidden === false ? [] : dropCovered(hid, vis, Z.s), box: box };
  }

  // 보이는 선과 겹치는 숨은선 부분은 지움 (앞뒤 모서리가 같은 자리로 투영될 때)
  function dropCovered(hid, vis, s) {
    const cell = 2 / s, ink = new Set();
    const k = function (x, y) { return Math.round(x / cell) + "," + Math.round(y / cell); };
    vis.forEach(function (sg) {
      const L = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]), n = Math.max(1, Math.ceil(L / (cell * 0.5)));
      for (let i = 0; i <= n; i++) { const t = i / n; ink.add(k(sg[0][0] + (sg[1][0] - sg[0][0]) * t, sg[0][1] + (sg[1][1] - sg[0][1]) * t)); }
    });
    const out = [];
    hid.forEach(function (sg) {
      const L = Math.hypot(sg[1][0] - sg[0][0], sg[1][1] - sg[0][1]), n = Math.max(1, Math.ceil(L / (cell * 0.5)));
      let run = null;
      for (let i = 0; i <= n; i++) {
        const t = i / n, p = [sg[0][0] + (sg[1][0] - sg[0][0]) * t, sg[0][1] + (sg[1][1] - sg[0][1]) * t];
        const covered = ink.has(k(p[0], p[1]));
        if (!covered) { if (!run) run = [p, p]; else run[1] = p; }
        if ((covered || i === n) && run) { if (Math.hypot(run[1][0] - run[0][0], run[1][1] - run[0][1]) > cell) out.push(run); run = null; }
      }
    });
    return out;
  }

  // 조각 선들을 끝점끼리 이어 폴리선으로 (곧은 구간은 점 줄이기)
  function chain(segs, tol) {
    const used = new Array(segs.length).fill(false), out = [];
    const key = function (p) { return Math.round(p[0] / tol) + "," + Math.round(p[1] / tol); };
    const ends = new Map();
    segs.forEach(function (s, i) {
      [0, 1].forEach(function (j) { const k = key(s[j]); if (!ends.has(k)) ends.set(k, []); ends.get(k).push([i, j]); });
    });
    function next(p) {
      const l = ends.get(key(p)) || [];
      for (let q = 0; q < l.length; q++) if (!used[l[q][0]]) return l[q];
      return null;
    }
    segs.forEach(function (s, i) {
      if (used[i]) return;
      used[i] = true;
      const pts = [s[0], s[1]];
      let n;
      while ((n = next(pts[pts.length - 1]))) { used[n[0]] = true; pts.push(segs[n[0]][1 - n[1]]); }
      while ((n = next(pts[0]))) { used[n[0]] = true; pts.unshift(segs[n[0]][1 - n[1]]); }
      out.push(simplify(pts, tol));
    });
    return out;
  }
  function simplify(pts, tol) {
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1], b = pts[i], c = pts[i + 1];
      const cr = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      if (L > 0 && cr / L < tol * 0.5) continue; // 거의 일직선
      out.push(b);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  // 단면: 보는 쪽(앞)을 평면으로 잘라 내고, 잘린 면의 테두리 고리(2D)를 돌려줌
  function sectionCut(tris, V, s0) {
    const keep = [], cuts = [];
    const f = function (p) { return dot(p, V.d) - s0; }; // > 0 = 평면보다 앞(잘라 냄)
    const lerp = function (a, b, fa, fb) { const t = fa / (fa - fb); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
    tris.forEach(function (t) {
      const fs = t.map(f);
      if (fs[0] <= 0 && fs[1] <= 0 && fs[2] <= 0) { keep.push(t); return; }
      if (fs[0] > 0 && fs[1] > 0 && fs[2] > 0) return;
      const poly = [], hit = [];
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3], fa = fs[i], fb = fs[(i + 1) % 3];
        if (fa <= 0) poly.push(a);
        if ((fa <= 0) !== (fb <= 0)) { const q = lerp(a, b, fa, fb); poly.push(q); hit.push(q); }
      }
      for (let i = 1; i + 1 < poly.length; i++) keep.push([poly[0], poly[i], poly[i + 1]]);
      if (hit.length === 2) cuts.push([[dot(hit[0], V.u), dot(hit[0], V.v)], [dot(hit[1], V.u), dot(hit[1], V.v)]]);
    });
    return { tris: keep, cuts: cuts };
  }
  // 잘린 선분들을 닫힌 고리로
  function loopsOf(segs, tol) {
    return chain(segs, tol).filter(function (pts) {
      return pts.length > 3 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < tol * 3;
    }).map(function (pts) { return pts.slice(0, -1); });
  }

  function ensureLayers() {
    if (!CAD.layerByName("외형선")) { const l = CAD.addLayer("외형선", "#ffffff"); l.lw = 0.5; l.desc = "보이는 윤곽"; }
    if (!CAD.layerByName("숨은선")) { const l = CAD.addLayer("숨은선", "#ffff00"); l.lt = "hidden"; l.lw = 0.25; l.desc = "보이지 않는 윤곽"; }
    if (!CAD.layerByName("글자")) { const l = CAD.addLayer("글자", "#00ff00"); l.lw = 0.18; }
    if (!CAD.layerByName("가는선")) { const l = CAD.addLayer("가는선", "#c0c0c0"); l.lw = 0.18; l.desc = "해칭·가는 실선"; }
    if (!CAD.layerByName("중심선")) { const l = CAD.addLayer("중심선", "#ff0000"); l.lt = "center"; l.lw = 0.18; }
  }

  // 도면 만들기: 정면도를 기준점 p(왼쪽 아래)에 두고 3각법으로 평면도(위)·우측면도(오른쪽)·등각도(오른쪽 위)
  function makeViews(opts) {
    opts = Object.assign({ scale: 1, hidden: true, iso: true, at: null, views: ["front", "top", "right"] }, opts || {});
    const tris = allTris();
    if (!tris.length) throw new Error("3D 입체가 없어요. 도형에 두께(높이)를 넣거나 회전체(REV)를 먼저 만드세요");
    const sc = opts.scale > 0 ? opts.scale : 1;
    const list = opts.views.slice();
    if (opts.iso) list.push("iso");
    const res = {};
    list.forEach(function (k) { res[k] = project(tris, VIEWS[k], { hidden: k === "iso" ? false : opts.hidden }); });
    // 정면도를 단면 A-A로: 입체 가운데(앞뒤)에서 잘라 뒤쪽만 그리고, 잘린 면은 빗금 (단면도에는 숨은선을 안 그림)
    let secY = null;
    if (opts.section && res.front) {
      const F = VIEWS.front;
      let lo = Infinity, hi = -Infinity;
      tris.forEach(function (t) { t.forEach(function (p) { const v = dot(p, F.d); lo = Math.min(lo, v); hi = Math.max(hi, v); }); });
      const s0 = typeof opts.section === "number" ? -opts.section : (lo + hi) / 2;
      const cut = sectionCut(tris, F, s0), fb = res.front.box;
      const r = project(cut.tris, F, { hidden: false, box: fb });
      r.loops = loopsOf(cut.cuts, Math.max(1e-4, Math.max(fb[2] - fb[0], fb[3] - fb[1]) * 1e-4));
      res.front = r;
      secY = -s0; // 평면도에서 자르는 선의 위치 (y)
    }
    const sz = function (k) { const b = res[k].box; return [(b[2] - b[0]) * sc, (b[3] - b[1]) * sc]; };
    const fr = sz("front"), gap = Math.max(15, Math.max(fr[0], fr[1]) * 0.35);
    let at = opts.at;
    if (!at) {
      const others = S.doc.entities.filter(CAD.layerVisible);
      const ex = CAD.extents(others);
      at = ex ? [ex[2] + gap * 2, ex[1]] : [0, 0];
    }
    // 각 그림의 왼쪽 아래 위치 (정면도 기준으로 위·오른쪽 정렬)
    const place = { front: [at[0], at[1]] };
    if (res.top) place.top = [at[0], at[1] + fr[1] + gap];
    if (res.right) place.right = [at[0] + fr[0] + gap, at[1]];
    if (res.left) place.left = [at[0] - gap - sz("left")[0], at[1]];
    if (res.iso) place.iso = [at[0] + fr[0] + gap, at[1] + fr[1] + gap];
    ensureLayers();
    CAD.checkpoint();
    const made = [], tol = Math.max(1e-4, Math.max(fr[0], fr[1]) * 2e-4);
    const add = function (e) { const n = CAD.normalize(e); n.id = S.doc.nextId++; S.doc.entities.push(n); made.push(n.id); };
    Object.keys(res).forEach(function (k) {
      const r = res[k], b = r.box, o = place[k];
      const T = function (p) { return [o[0] + (p[0] - b[0]) * sc, o[1] + (p[1] - b[1]) * sc]; };
      [[r.vis, "외형선"], [r.hid, "숨은선"]].forEach(function (pair) {
        chain(pair[0].map(function (sg) { return [T(sg[0]), T(sg[1])]; }), tol).forEach(function (pts) {
          if (pts.length === 2) add({ type: "line", x1: pts[0][0], y1: pts[0][1], x2: pts[1][0], y2: pts[1][1], layer: pair[1] });
          else {
            const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < tol * 2;
            const ring = closed ? pts.slice(0, -1) : pts, c = closed ? fitCircle(ring, tol) : null;
            if (c) add({ type: "circle", cx: c[0], cy: c[1], r: c[2], layer: pair[1] });
            else add({ type: "polyline", pts: ring, closed: closed, layer: pair[1] });
          }
        });
      });
      const w = (b[2] - b[0]) * sc, ts = Math.max(2.5, Math.min(7, gap * 0.18));
      if (r.loops && r.loops.length) add({ type: "hatch", loops: r.loops.map(function (l) { return l.map(T); }), pattern: "ansi31", hs: Math.max(1.5, Math.max(fr[0], fr[1]) / 40), layer: "가는선" });
      if (k === "top" && secY !== null) {
        // 자르는 선 (가는 1점 쇄선, 양 끝에 A)
        const a = T([b[0], secY]), c = T([b[2], secY]), ex = Math.max(4, ts);
        add({ type: "line", x1: a[0] - ex, y1: a[1], x2: c[0] + ex, y2: c[1], layer: "중심선" });
        add({ type: "text", x: a[0] - ex - ts * 0.9, y: a[1] + ts * 0.4, text: "A", size: ts, layer: "글자" });
        add({ type: "text", x: c[0] + ex + ts * 0.2, y: c[1] + ts * 0.4, text: "A", size: ts, layer: "글자" });
      }
      const nm = k === "front" && secY !== null ? "단면 A-A" : VIEWS[k].name;
      add({ type: "text", x: o[0] + w / 2 - nm.length * ts * 0.45, y: o[1] - ts * 2.2, text: nm + (sc !== 1 ? "  S=" + scaleLabel(sc) : ""), size: ts, layer: "글자" });
    });
    S.selection.clear();
    made.forEach(function (id) { S.selection.add(id); });
    CAD.changed();
    return { count: made.length, views: Object.keys(res).map(function (k) { return k === "front" && secY !== null ? "단면 A-A" : VIEWS[k].name; }), at: at };
  }
  // 닫힌 점 모음이 원이면 [cx, cy, r] (곡면 원기둥·구멍이 다각형 대신 진짜 원으로)
  function fitCircle(pts, tol) {
    if (pts.length < 10) return null;
    let cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= pts.length; cy /= pts.length;
    let r = 0;
    pts.forEach(function (p) { r += Math.hypot(p[0] - cx, p[1] - cy); });
    r /= pts.length;
    const lim = Math.max(tol * 4, r * 0.01);
    for (let i = 0; i < pts.length; i++) if (Math.abs(Math.hypot(pts[i][0] - cx, pts[i][1] - cy) - r) > lim) return null;
    return [cx, cy, r];
  }
  function scaleLabel(s) { return s >= 1 ? CAD.fmt(s) + ":1" : "1:" + CAD.fmt(1 / s); }

  // 명령: VIEWBASE / VB / 도면 — 위치를 누르거나 Enter(자동 위치), 숫자 = 축척, H = 숨은선 켜고 끄기, I = 등각도
  const drawOpts = { scale: 1, hidden: true, iso: true, section: false };
  function dPrompt() {
    return "도면(정면·평면·우측면) 놓을 곳을 누르세요 · Enter=자동 위치 · 숫자=축척(지금 " + scaleLabel(drawOpts.scale) + ") · H 숨은선 " + (drawOpts.hidden ? "켬" : "끔") + " · I 등각도 " + (drawOpts.iso ? "켬" : "끔") + " · S 정면을 단면(A-A)으로 " + (drawOpts.section ? "켬" : "끔");
  }
  function run(at) {
    try {
      const r = makeViews(Object.assign({}, drawOpts, { at: at }));
      CAD.message(r.views.join("·") + "를 만들었어요 (선 " + r.count + "개, 지금 골라져 있어요)");
      if (!at && CAD.zoomExtents) CAD.zoomExtents();
    } catch (err) { CAD.message(err.message); }
  }
  if (CAD.TOOLS) {
    CAD.TOOLS.viewbase = {
      label: "도면 만들기", alias: ["VIEWBASE", "VB", "도면", "BASE", "VIEWS"], noRepeat: true,
      start: function () { return { name: "viewbase", prompt: dPrompt() }; },
      point: function (t, p) { run([p[0], p[1]]); CAD._v2d.endTool(); },
      number: function (t, n) { if (n > 0) drawOpts.scale = n; t.prompt = dPrompt(); return true; },
      keyword: function (t, up) {
        if (up === "H") { drawOpts.hidden = !drawOpts.hidden; t.prompt = dPrompt(); return true; }
        if (up === "I") { drawOpts.iso = !drawOpts.iso; t.prompt = dPrompt(); return true; }
        if (up === "S") { drawOpts.section = !drawOpts.section; t.prompt = dPrompt(); return true; }
        const m = up.match(/^1:(\d+(\.\d+)?)$/) || null;
        if (m) { drawOpts.scale = 1 / Number(m[1]); t.prompt = dPrompt(); return true; }
        return false;
      },
      finish: function () { run(null); },
    };
  }
  CAD.makeViews = makeViews;
  CAD.projectView = function (name, opts) { return project(allTris(), VIEWS[name], opts || {}); };
})();
