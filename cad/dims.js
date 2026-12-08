// 기계 도면 치수·중심선 (오토캐드처럼)
// DIM/DLI: 끄는 방향 따라 가로·세로 치수 (H·V·A로 고정) · DAL: 기울어진(정렬) 치수
// DCO: 연속 치수 · DBA: 기준선 치수 · CM: 원·호 중심 표시 · CL: 두 선 사이 중심선
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  if (!T || !V) return;
  const D2R = Math.PI / 180;
  let lastDim = null; // 연속·기준선 치수의 기준

  function centerLayer() {
    if (!CAD.layerByName("중심선")) { const l = CAD.addLayer("중심선", "#ff0000"); l.lt = "center"; l.lw = 0.18; }
    return "중심선";
  }
  function addDim(o) {
    const e = CAD.add(Object.assign({ layer: V.dimLayer() }, o));
    lastDim = e && e.id ? e.id : (S.doc.entities[S.doc.entities.length - 1] || {}).id;
    return e;
  }
  function getLast() { return lastDim ? S.doc.entities.find(function (e) { return e.id === lastDim && e.type === "dim"; }) : null; }

  // 두 점 a·b와 치수선 위치 p → 치수 (mode: auto·h·v·a)
  function linearDim(a, b, p, mode) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    let m = mode || "auto";
    if (m === "auto") {
      if (Math.abs(dx) < 1e-9 || Math.abs(dy) < 1e-9) m = "a";
      else {
        const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
        const ox = p[0] < x0 ? x0 - p[0] : p[0] > x1 ? p[0] - x1 : 0, oy = p[1] < y0 ? y0 - p[1] : p[1] > y1 ? p[1] - y1 : 0;
        m = oy >= ox ? "h" : "v";
      }
    }
    if (m === "a") {
      const len = Math.hypot(dx, dy) || 1;
      return { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], off: ((p[0] - a[0]) * -dy + (p[1] - a[1]) * dx) / len };
    }
    if (m === "h") return { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], dang: 0, off: p[1] - a[1] };
    return { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], dang: 90, off: -(p[0] - a[0]) };
  }
  const MODE_NAME = { auto: "끄는 방향대로", h: "가로", v: "세로", a: "정렬(기울기)" };

  function dimTool(name, label, alias, fixed) {
    return {
      label: label, alias: alias,
      start: function () { return { name: name, pts: [], mode: fixed || "auto", prompt: "첫 점 (치수 보조선 시작)" }; },
      point: function (t, p) {
        t.pts.push(p);
        if (t.pts.length === 1) { t.prompt = "둘째 점"; return; }
        if (t.pts.length === 2) { t.prompt = "치수선 위치 · " + MODE_NAME[t.mode] + (fixed ? "" : " (H 가로 · V 세로 · A 정렬)") + " · 계속하려면 DCO 연속 · DBA 기준선"; return; }
        addDim(linearDim(t.pts[0], t.pts[1], p, t.mode));
        V.restart(t);
      },
      keyword: function (t, up) {
        if (fixed || t.pts.length < 2) return false;
        const m = { H: "h", V: "v", A: "a" }[up];
        if (!m) return false;
        t.mode = t.mode === m ? "auto" : m;
        t.prompt = "치수선 위치 · " + MODE_NAME[t.mode];
        return true;
      },
      preview: function (t, c) {
        if (t.pts.length === 1) return { type: "rubber", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y };
        if (t.pts.length === 2) return Object.assign({ layer: V.dimLayer() }, linearDim(t.pts[0], t.pts[1], [c.x, c.y], t.mode));
        return null;
      },
    };
  }
  T.dim = dimTool("dim", "치수", ["DIM", "DLI", "DIMLINEAR", "DIMHOR", "DIMVER"]);
  T.dimal = dimTool("dimal", "정렬 치수", ["DAL", "DIMALIGNED"], "a");

  // 연속·기준선: 기준 치수와 같은 방향·같은 줄(기준선은 한 칸씩 바깥)로
  function baseInfo(b) {
    const ang = typeof b.dang === "number" ? b.dang : Math.atan2(b.y2 - b.y1, b.x2 - b.x1) / D2R;
    const r = ang * D2R;
    return { ang: ang, n: [-Math.sin(r), Math.cos(r)] };
  }
  function nextDim(t, p) {
    const b = t.base, I = baseInfo(b), n = I.n;
    if (t.name === "dimcont") {
      const off = b.off - ((b.x2 - b.x1) * n[0] + (b.y2 - b.y1) * n[1]);
      return { type: "dim", x1: b.x2, y1: b.y2, x2: p[0], y2: p[1], dang: I.ang, off: off, ts: b.ts, as: b.as, dec: b.dec };
    }
    const step = Math.max(7, (b.ts || 3.5) * 2.2) * (b.off < 0 ? -1 : 1);
    return { type: "dim", x1: b.x1, y1: b.y1, x2: p[0], y2: p[1], dang: I.ang, off: b.off + step, ts: b.ts, as: b.as, dec: b.dec };
  }
  function chainTool(name, label, alias, what) {
    return {
      label: label, alias: alias,
      start: function () {
        const b = getLast();
        return { name: name, base: b ? JSON.parse(JSON.stringify(b)) : null, prompt: b ? what + " 다음 점 (Enter 끝)" : "기준이 될 치수를 누르세요" };
      },
      point: function (t, p, sx, sy) {
        if (!t.base) {
          const e = sx !== undefined ? V.pick(sx, sy) : null;
          if (!e || e.type !== "dim") { CAD.message("가로·세로·정렬 치수를 눌러 주세요"); return; }
          t.base = JSON.parse(JSON.stringify(e));
          t.prompt = what + " 다음 점 (Enter 끝)";
          return;
        }
        const e = addDim(nextDim(t, p));
        t.base = JSON.parse(JSON.stringify(getLast() || e));
      },
      preview: function (t, c) { return t.base ? Object.assign({ layer: V.dimLayer() }, nextDim(t, [c.x, c.y])) : null; },
      finish: function () {},
    };
  }
  T.dimcont = chainTool("dimcont", "연속 치수", ["DCO", "DIMCONTINUE"], "연속 치수");
  T.dimbase = chainTool("dimbase", "기준선 치수", ["DBA", "DIMBASELINE"], "기준선 치수");

  // 중심 표시: 원·호를 누르면 십자 중심선 (반지름 + 3mm까지)
  T.centermark = {
    label: "중심 표시", alias: ["CM", "CENTERMARK", "DCE", "DIMCENTER"],
    start: function () { return { name: "centermark", prompt: "원이나 호를 누르세요 (계속 누를 수 있어요)" }; },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e || (e.type !== "circle" && e.type !== "arc")) { CAD.message("원이나 호를 눌러 주세요"); return; }
      const L = centerLayer(), r = e.r + Math.max(2, Math.min(5, e.r * 0.15));
      CAD.checkpoint();
      [[e.cx - r, e.cy, e.cx + r, e.cy], [e.cx, e.cy - r, e.cx, e.cy + r]].forEach(function (q) { CAD.add({ type: "line", x1: q[0], y1: q[1], x2: q[2], y2: q[3], layer: L }, true); });
    },
  };
  // 중심선: 나란한 두 선(구멍·축의 양쪽 선) 사이 가운데에, 양 끝 3mm 더 길게
  T.centerline = {
    label: "중심선", alias: ["CL", "CENTERLINE"],
    start: function () { return { name: "centerline", first: null, prompt: "첫째 선을 누르세요" }; },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e || e.type !== "line") { CAD.message("선을 눌러 주세요"); return; }
      if (!t.first) { t.first = e; t.prompt = "둘째 선을 누르세요"; return; }
      const A = t.first;
      let a2 = [e.x1, e.y1], b2 = [e.x2, e.y2];
      const u1 = [A.x2 - A.x1, A.y2 - A.y1];
      if (u1[0] * (b2[0] - a2[0]) + u1[1] * (b2[1] - a2[1]) < 0) { const k = a2; a2 = b2; b2 = k; }
      const s = [(A.x1 + a2[0]) / 2, (A.y1 + a2[1]) / 2], f = [(A.x2 + b2[0]) / 2, (A.y2 + b2[1]) / 2];
      const len = Math.hypot(f[0] - s[0], f[1] - s[1]) || 1, ux = (f[0] - s[0]) / len, uy = (f[1] - s[1]) / len, ex = 3;
      CAD.add({ type: "line", x1: s[0] - ux * ex, y1: s[1] - uy * ex, x2: f[0] + ux * ex, y2: f[1] + uy * ex, layer: centerLayer() });
      V.restart(t);
    },
  };

  CAD.linearDim = linearDim;
})();
