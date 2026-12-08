// 상세도 (오토캐드 VIEWDETAIL·무카 "상세도"처럼): 원으로 둘러싼 부분을 확대해 옆에 그림 → 한 장에 여러 축척
// 선·원·호는 정확히 잘라 그대로 선·원·호로, 나머지(폴리선·타원·스플라인·해치·블록)는 잘게 나눠 폴리선으로
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;
  const TAU = Math.PI * 2;

  function d2r(a) { return (a * Math.PI) / 180; }
  function normA(a) { a %= TAU; return a < 0 ? a + TAU : a; }
  function inside(p, C, R) { return Math.hypot(p[0] - C[0], p[1] - C[1]) <= R + 1e-9; }

  // 선분 a→b 중 원 안에 든 구간 [t0, t1] (없으면 null)
  function segClip(a, b, C, R) {
    const dx = b[0] - a[0], dy = b[1] - a[1], fx = a[0] - C[0], fy = a[1] - C[1];
    const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), Cc = fx * fx + fy * fy - R * R;
    if (A < 1e-18) return inside(a, C, R) ? [0, 1] : null;
    const D = B * B - 4 * A * Cc;
    if (D <= 0) return null;
    const s = Math.sqrt(D), t0 = Math.max(0, (-B - s) / (2 * A)), t1 = Math.min(1, (-B + s) / (2 * A));
    return t1 - t0 > 1e-9 ? [t0, t1] : null;
  }
  // 원(중심 c, 반지름 r)의 각도 구간 중 자르는 원 안쪽 부분 → [[a0, a1], ...] (라디안, a0<a1)
  function circleClip(c, r, C, R) {
    const d = Math.hypot(c[0] - C[0], c[1] - C[1]);
    if (d + r <= R + 1e-9) return [[0, TAU]]; // 통째로 안
    if (d >= R + r || d + R <= r) return []; // 밖이거나 자르는 원을 감쌈
    const base = Math.atan2(C[1] - c[1], C[0] - c[0]), h = Math.acos(Math.max(-1, Math.min(1, (d * d + r * r - R * R) / (2 * d * r))));
    return [[base - h, base + h]];
  }
  // 각도 구간 두 개의 겹침 (호 a1→a2, 반시계)
  function arcOverlap(s0, s1, k0, k1) {
    const out = [], sw = s1 - s0;
    [-TAU, 0, TAU].forEach(function (o) {
      const a = Math.max(s0, k0 + o), b = Math.min(s1, k1 + o);
      if (b - a > 1e-9) out.push([a, b]);
    });
    if (sw >= TAU - 1e-9 && out.length > 1) return [[k0, k1]];
    return out;
  }

  function pieces(e) {
    if (e.type === "insert") return [];
    const P = CAD.prims(e);
    if (P) return P.lines;
    const seg = e.type === "arc" ? Math.max(8, Math.round(CAD.arcSweep(e) / 3)) : 96;
    return [{ pts: CAD.outline(e, seg), closed: CAD.isClosed(e) }];
  }

  // 한 도형 → 잘라서 확대한 새 도형들
  function clipEntity(e, C, R, T, s, out) {
    const base = { layer: e.layer };
    if (e.color) base.color = e.color;
    if (e.lw) base.lw = e.lw;
    if (e.type === "line") {
      const t = segClip([e.x1, e.y1], [e.x2, e.y2], C, R);
      if (!t) return;
      const p = function (k) { return T([e.x1 + (e.x2 - e.x1) * k, e.y1 + (e.y2 - e.y1) * k]); };
      const a = p(t[0]), b = p(t[1]);
      out.push(Object.assign({ type: "line", x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, base));
      return;
    }
    if (e.type === "circle" || e.type === "arc") {
      const c = [e.cx, e.cy], ivs = circleClip(c, e.r, C, R), cc = T(c);
      ivs.forEach(function (iv) {
        if (e.type === "circle" && iv[1] - iv[0] >= TAU - 1e-9) { out.push(Object.assign({ type: "circle", cx: cc[0], cy: cc[1], r: e.r * s }, base)); return; }
        let s0, s1;
        if (e.type === "arc") { s0 = normA(d2r(e.a1)); s1 = s0 + (normA(d2r(e.a2) - s0) || TAU); } else { s0 = 0; s1 = TAU; }
        const parts = e.type === "arc" ? arcOverlap(s0, s1, iv[0], iv[1]) : [iv];
        parts.forEach(function (q) {
          if (q[1] - q[0] >= TAU - 1e-9) { out.push(Object.assign({ type: "circle", cx: cc[0], cy: cc[1], r: e.r * s }, base)); return; }
          out.push(Object.assign({ type: "arc", cx: cc[0], cy: cc[1], r: e.r * s, a1: (q[0] * 180) / Math.PI, a2: (q[1] * 180) / Math.PI }, base));
        });
      });
      return;
    }
    if (e.type === "insert") {
      (CAD.expandInsert(e) || []).forEach(function (k) { clipEntity(k, C, R, T, s, out); });
      return;
    }
    // 나머지: 점 목록으로 바꿔 선분마다 자름 → 이어지는 것끼리 폴리선
    pieces(e).forEach(function (ln) {
      const pts = ln.closed ? ln.pts.concat([ln.pts[0]]) : ln.pts;
      let run = null;
      const flush = function () {
        if (run && run.length >= 2) {
          if (run.length === 2) out.push(Object.assign({ type: "line", x1: run[0][0], y1: run[0][1], x2: run[1][0], y2: run[1][1] }, base));
          else out.push(Object.assign({ type: "polyline", pts: run, closed: false }, base));
        }
        run = null;
      };
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i], b = pts[i + 1], t = segClip(a, b, C, R);
        if (!t) { flush(); continue; }
        const pa = T([a[0] + (b[0] - a[0]) * t[0], a[1] + (b[1] - a[1]) * t[0]]), pb = T([a[0] + (b[0] - a[0]) * t[1], a[1] + (b[1] - a[1]) * t[1]]);
        if (!run || t[0] > 1e-9) { flush(); run = [pa]; }
        run.push(pb);
        if (t[1] < 1 - 1e-9) flush();
      }
      flush();
    });
  }

  function nextLetter() {
    const used = new Set();
    S.doc.entities.forEach(function (e) { if (e.type === "text") { const m = /^상세 ([A-Z])/.exec(e.text); if (m) used.add(m[1]); } });
    for (let i = 0; i < 26; i++) { const L = String.fromCharCode(65 + i); if (!used.has(L)) return L; }
    return "Z";
  }
  function scaleLabel(s) { return s >= 1 ? CAD.fmt(s) + ":1" : "1:" + CAD.fmt(1 / s); }
  function thinLayer() {
    if (!CAD.layerByName("가는선")) { const l = CAD.addLayer("가는선", "#c0c0c0"); l.lw = 0.18; }
    if (!CAD.layerByName("글자")) { const l = CAD.addLayer("글자", "#00ff00"); l.lw = 0.18; }
  }

  // 상세도 만들기: 원(C, R) 안을 s배로 at에
  function makeDetail(C, R, s, at, letter) {
    letter = letter || nextLetter();
    const src = S.doc.entities.filter(function (e) {
      if (!CAD.layerVisible(e) || CAD.isDim(e) || e.type === "text" || (e.type === "insert" && e.frame)) return false;
      const b = CAD.bbox(e);
      return b && b[0] <= C[0] + R && b[2] >= C[0] - R && b[1] <= C[1] + R && b[3] >= C[1] - R;
    });
    const T = function (p) { return [at[0] + (p[0] - C[0]) * s, at[1] + (p[1] - C[1]) * s]; };
    const made = [];
    src.forEach(function (e) { clipEntity(e, C, R, T, s, made); });
    if (!made.length) return null;
    thinLayer();
    CAD.checkpoint();
    const ts = Math.max(2.5, Math.min(10, R * s * 0.12)), ts0 = Math.max(2.5, Math.min(7, R * 0.3));
    made.push({ type: "circle", cx: C[0], cy: C[1], r: R, layer: "가는선" });
    made.push({ type: "text", x: C[0] + R * 0.75, y: C[1] + R * 0.75, text: letter, size: ts0, layer: "글자" });
    made.push({ type: "circle", cx: at[0], cy: at[1], r: R * s, layer: "가는선" });
    const lab = "상세 " + letter + " (" + scaleLabel(s) + ")";
    made.push({ type: "text", x: at[0] - lab.length * ts * 0.4, y: at[1] - R * s - ts * 1.8, text: lab, size: ts, layer: "글자" });
    const ids = [];
    made.forEach(function (e) { const n = CAD.normalize(e); n.id = S.doc.nextId++; S.doc.entities.push(n); ids.push(n.id); });
    S.selection.clear();
    CAD.changed();
    return { letter: letter, count: made.length - 4, ids: ids };
  }

  // 명령: DETAIL / 상세도 — 중심 → 반지름 → (숫자=배율) → 놓을 곳
  let lastScale = 2;
  if (CAD.TOOLS) {
    CAD.TOOLS.detail = {
      label: "상세도", alias: ["DETAIL", "VIEWDETAIL", "DV", "상세도", "상세"], noRepeat: true,
      start: function () { return { name: "detail", pts: [], prompt: "확대할 곳의 중심" }; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "둘러쌀 원의 반지름 (점 또는 숫자)"; return; }
        if (!t.r) { t.r = Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]); if (!(t.r > 0)) return; t.prompt = dPrompt(); return; }
        const r = makeDetail(t.pts[0], t.r, lastScale, p);
        CAD.message(r ? "상세 " + r.letter + " (" + scaleLabel(lastScale) + ")를 만들었어요 (선 " + r.count + "개)" : "원 안에 도형이 없어요");
        CAD._v2d.endTool();
      },
      number: function (t, n) {
        if (!(n > 0)) return false;
        if (t.pts.length && !t.r) { t.r = n; t.prompt = dPrompt(); return true; }
        if (t.r) { lastScale = n; t.prompt = dPrompt(); return true; }
        return false;
      },
      keyword: function (t, up) {
        const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(up);
        if (m && t.r) { lastScale = Number(m[1]) / Number(m[2]); t.prompt = dPrompt(); return true; }
        return false;
      },
      preview: function (t, c) {
        if (!t.pts.length) return null;
        const C = t.pts[0];
        if (!t.r) return { type: "circle", cx: C[0], cy: C[1], r: Math.max(1e-6, Math.hypot(c.x - C[0], c.y - C[1])) };
        return [{ type: "circle", cx: C[0], cy: C[1], r: t.r }, { type: "circle", cx: c.x, cy: c.y, r: t.r * lastScale }];
      },
    };
  }
  function dPrompt() { return "상세도 놓을 곳 · 배율 " + scaleLabel(lastScale) + " (숫자 또는 5:1처럼 입력해 바꾸기)"; }

  CAD.makeDetail = makeDetail;
})();
