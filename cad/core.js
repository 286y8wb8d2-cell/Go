// =============================================
// 도면 데이터 · 도형 계산 · 되돌리기 · 저장 (모든 화면이 같이 씀)
// - 단위: mm, 좌표: 오른쪽이 +x, 위쪽이 +y (오토캐드와 같음)
// - 도형 종류: line, rect, circle, arc, polyline, text, dim
// - 도형마다 붙일 수 있는 값: layer(층), height(3D 높이), z(바닥 높이),
//   (지름 치수 dimdia, 반지름 치수 dimrad: cx,cy,r,ang — 원 중심·반지름·지시선 각도)
//   층에는 선 종류 lt: "continuous"(실선) · "center"(중심선) · "hidden"(숨은선) · "phantom"(가상선)
//   v(전압, 전기장), i(전류 A, 자기장), t(온도, 열), wall(false면 유체 시뮬레이션에서 장애물 아님)
// =============================================
window.CAD = window.CAD || {};

(function () {
  const STORE_KEY = "cad-doc";
  const LAYER_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];

  function newDoc() {
    return {
      app: "web-cad",
      version: 1,
      fid: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), // 내 도면 목록에서 쓰는 이름표
      name: "새 도면",
      layers: [{ name: "0", color: "#888888" }],
      current: "0",
      meta: { number: "", author: "", material: "", note: "" }, // 표제란 정보
      entities: [],
      nextId: 1,
    };
  }

  const state = {
    doc: load() || newDoc(),
    selection: new Set(),
    undo: [],
    redo: [],
  };
  CAD.state = state;
  CAD.LAYER_COLORS = LAYER_COLORS;

  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE_KEY));
      if (d && Array.isArray(d.entities)) {
        d.meta = Object.assign({ number: "", author: "", material: "", note: "" }, d.meta || {});
        return d;
      }
    } catch (e) {}
    return null;
  }

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(state.doc));
      } catch (e) {}
    }, 200);
  }

  function changed() {
    save();
    document.dispatchEvent(new CustomEvent("cad-changed"));
  }

  // 바꾸기 전에 꼭 부름 (되돌리기용 사진 찍기)
  function checkpoint() {
    state.undo.push(JSON.stringify(state.doc));
    if (state.undo.length > 100) state.undo.shift();
    state.redo = [];
  }
  function undo() {
    if (!state.undo.length) return false;
    state.redo.push(JSON.stringify(state.doc));
    state.doc = JSON.parse(state.undo.pop());
    state.selection.clear();
    changed();
    return true;
  }
  function redo() {
    if (!state.redo.length) return false;
    state.undo.push(JSON.stringify(state.doc));
    state.doc = JSON.parse(state.redo.pop());
    state.selection.clear();
    changed();
    return true;
  }

  // ---------- 도형 만들기 / 고치기 ----------
  const NUM_FIELDS = {
    line: ["x1", "y1", "x2", "y2"],
    rect: ["x", "y", "w", "h"],
    circle: ["cx", "cy", "r"],
    arc: ["cx", "cy", "r", "a1", "a2"],
    text: ["x", "y", "size"],
    dim: ["x1", "y1", "x2", "y2", "off"],
    dimdia: ["cx", "cy", "r", "ang"],
    dimrad: ["cx", "cy", "r", "ang"],
    polyline: [],
  };

  // 다른 파일(shapes.js)이 도형 종류를 더함: { fields, normalize, outline, closed, bbox, distance, snap, transform, measure, prims }
  const EXT = {};
  function registerShape(type, def) { EXT[type] = def; NUM_FIELDS[type] = def.fields || []; }
  function pts2(arr, what) {
    if (!Array.isArray(arr) || arr.length < 2) throw new Error(what + "은 점이 2개 이상 필요");
    return arr.map(function (p) {
      const x = Number(Array.isArray(p) ? p[0] : p.x), y = Number(Array.isArray(p) ? p[1] : p.y);
      if (!isFinite(x) || !isFinite(y)) throw new Error(what + " 점 값이 숫자가 아님");
      return [x, y];
    });
  }

  // 입력이 올바른지 보고 다듬음 (AI가 만든 값도 여기를 지남). 잘못되면 오류 문구를 던짐
  function normalize(src) {
    if (!src || !NUM_FIELDS[src.type]) throw new Error("모르는 도형 종류: " + (src && src.type));
    const e = { type: src.type };
    NUM_FIELDS[src.type].forEach(function (k) {
      let v = src[k];
      if (v === undefined && k === "size") v = 5;
      if (v === undefined && k === "off") v = 10;
      if (v === undefined && k === "ang") v = 45;
      if (v === undefined && EXT[src.type] && EXT[src.type].defaults && k in EXT[src.type].defaults) v = EXT[src.type].defaults[k];
      v = Number(v);
      if (!isFinite(v)) throw new Error(src.type + "의 " + k + " 값이 숫자가 아님");
      e[k] = v;
    });
    if (src.type === "rect") {
      // 음수 폭/높이는 모서리를 옮겨서 양수로
      if (e.w < 0) { e.x += e.w; e.w = -e.w; }
      if (e.h < 0) { e.y += e.h; e.h = -e.h; }
    }
    if ((src.type === "circle" || src.type === "arc" || src.type === "dimdia" || src.type === "dimrad") && !(e.r > 0)) throw new Error("반지름은 0보다 커야 함");
    if (src.type === "polyline") {
      if (!Array.isArray(src.pts) || src.pts.length < 2) throw new Error("polyline은 점이 2개 이상 필요");
      e.pts = src.pts.map(function (p) {
        const x = Number(Array.isArray(p) ? p[0] : p.x);
        const y = Number(Array.isArray(p) ? p[1] : p.y);
        if (!isFinite(x) || !isFinite(y)) throw new Error("polyline 점 값이 숫자가 아님");
        return [x, y];
      });
      e.closed = Boolean(src.closed);
      // 곡선 구간: bulges[i] = 점 i → i+1 구간의 볼록 정도 (tan(호 각도/4), +면 반시계로 휨, 0은 직선)
      // 점에 세 번째 값([x,y,b])으로 줘도 됨
      let bl = Array.isArray(src.bulges) ? src.bulges : src.pts.map(function (p) { return Array.isArray(p) ? p[2] : p.b; });
      bl = e.pts.map(function (_, i) { const v = Number(bl[i]); return isFinite(v) ? Math.max(-1e3, Math.min(1e3, v)) : 0; });
      if (bl.some(function (v) { return Math.abs(v) > 1e-9; })) e.bulges = bl;
    }
    if (src.type === "text") {
      e.text = String(src.text == null ? "" : src.text);
      const an = Number(src.angle);
      if (isFinite(an) && Math.abs(an % 360) > 1e-9) e.angle = an; // 글자 회전(도)
    }
    if (EXT[src.type] && EXT[src.type].normalize) EXT[src.type].normalize(src, e);
    if (src.mat && MATERIALS[src.mat]) e.mat = src.mat;
    PHYS.forEach(function (k) {
      if (src[k] !== undefined && src[k] !== null && src[k] !== "") {
        const v = Number(src[k]);
        if (isFinite(v)) e[k] = v;
      }
    });
    if (src.wall === false) e.wall = false;
    // 3D 모델링: 회전체(rev 각도, axis 축 두 점) · 불리언(bop 연산, bto 대상 도형 id)
    if (Number(src.rev) > 0 && Array.isArray(src.axis) && src.axis.length === 4 && src.axis.every(function (v) { return isFinite(Number(v)); })) {
      e.rev = Math.min(360, Number(src.rev)); e.axis = src.axis.map(Number);
    }
    if (["union", "subtract", "intersect"].indexOf(src.bop) >= 0 && Number(src.bto) > 0) { e.bop = src.bop; e.bto = Number(src.bto); }
    // 오토캐드 도면 그대로: 도형마다 색·선 굵기(mm), 치수 글자·화살표 크기(mm)·소수 자리
    if (typeof src.color === "string" && /^#[0-9a-f]{6}$/i.test(src.color)) e.color = src.color.toLowerCase();
    if (Number(src.lw) > 0 && Number(src.lw) <= 3) e.lw = Number(src.lw);
    // v29: 도형마다 선 종류(lt) · 그룹 번호(grp) · 하이퍼링크(url)
    if (typeof src.lt === "string" && LINETYPES[src.lt]) e.lt = src.lt;
    if (Number(src.grp) > 0) e.grp = Math.round(Number(src.grp));
    if (typeof src.url === "string" && /^(https?:\/\/|mailto:)/i.test(src.url.trim())) e.url = src.url.trim().slice(0, 500);
    if (Number(src.ts) > 0) e.ts = Number(src.ts);
    if (Number(src.as) > 0) e.as = Number(src.as);
    if (src.dec !== undefined && src.dec !== null && src.dec !== "" && Number(src.dec) >= 0 && Number(src.dec) <= 8) e.dec = Math.round(Number(src.dec));
    // 치수: 가로·세로(회전) 치수의 방향 각도 dang(°), 치수 문자 바꾸기 txt ("<>" = 잰 값, 예: "Ø<> h7", "<>±0.1")
    if (e.type === "dim" && src.dang !== undefined && src.dang !== null && src.dang !== "" && isFinite(Number(src.dang))) e.dang = Number(src.dang);
    if (/^dim/.test(e.type) && src.insp) e.insp = true; // 검사 치수(DIMINSPECT)
    if (/^dim/.test(e.type) && typeof src.txt === "string" && src.txt.trim() && src.txt.trim() !== "<>") e.txt = src.txt.slice(0, 120);
    e.layer = src.layer && layerByName(src.layer) ? src.layer : state.doc.current;
    return e;
  }

  function add(src, noCheckpoint) {
    const e = normalize(src);
    if (!noCheckpoint) checkpoint();
    e.id = state.doc.nextId++;
    state.doc.entities.push(e);
    changed();
    return e;
  }

  function byId(id) {
    return state.doc.entities.find(function (e) {
      return e.id === Number(id);
    });
  }

  function remove(ids) {
    const set = new Set(ids.map(Number));
    state.doc.entities = state.doc.entities.filter(function (e) {
      return !set.has(e.id);
    });
    set.forEach(function (id) { state.selection.delete(id); });
    changed();
  }

  function layerByName(name) {
    return state.doc.layers.find(function (l) {
      return l.name === name;
    });
  }
  function isDim(e) {
    return e.type === "dim" || e.type === "dimdia" || e.type === "dimrad";
  }
  // 주석(글자·치수·해치·지시선·기호): 3D와 해석에서는 빼고 도면에만
  function isAnno(e) {
    return e.type === "text" || isDim(e) || Boolean(EXT[e.type] && EXT[e.type].anno);
  }

  const LINETYPES = { continuous: "실선", center: "중심선", hidden: "숨은선", dashed: "파선", phantom: "가상선", dot: "점선" };
  function layerLinetype(e) {
    if (e.lt && LINETYPES[e.lt]) return e.lt; // 도형에 정한 선 종류가 먼저
    const l = layerByName(e.layer);
    return (l && LINETYPES[l.lt] && l.lt) || "continuous";
  }

  function addLayer(name, color) {
    name = String(name || "").trim();
    if (!name) throw new Error("층 이름이 비었음");
    let l = layerByName(name);
    if (!l) {
      l = { name: name, color: color || LAYER_COLORS[(state.doc.layers.length - 1) % LAYER_COLORS.length] };
      state.doc.layers.push(l);
    } else if (color) l.color = color;
    return l;
  }
  function layerColor(e) {
    if (e.color) return e.color; // 도형에 따로 정한 색이 먼저
    const l = layerByName(e.layer);
    return l ? l.color : "#888888";
  }
  // 켜기(hidden)·동결(frozen): 둘 다 안 보이고 계산에서도 빠짐 / 잠금(locked): 보이지만 고를 수 없음 / 플롯(noplot): 출력에서 빠짐
  function layerVisible(e) {
    const l = layerByName(e.layer);
    return !l || (!l.hidden && !l.frozen);
  }
  function layerLocked(e) {
    const l = layerByName(e.layer);
    return Boolean(l && l.locked);
  }
  function layerPlots(e) {
    const l = layerByName(e.layer);
    return !l || !l.noplot;
  }

  // ---------- 도형 계산 ----------
  function isClosed(e) {
    if (EXT[e.type]) return Boolean(EXT[e.type].closed && EXT[e.type].closed(e));
    return e.type === "rect" || e.type === "circle" || (e.type === "polyline" && e.closed);
  }

  // 닫힌 도형의 외곽선 점들 (원은 잘게 나눠서)
  function outline(e, seg) {
    if (EXT[e.type]) return EXT[e.type].outline ? EXT[e.type].outline(e, seg) : [];
    if (e.type === "rect") return [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]];
    if (e.type === "circle") {
      const n = seg || 48, out = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        out.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]);
      }
      return out;
    }
    if (e.type === "polyline") return hasBulge(e) ? polyPoints(e, seg) : e.pts.slice();
    if (e.type === "arc") {
      const n = seg || 32, out = [];
      const sweep = arcSweep(e);
      for (let i = 0; i <= n; i++) {
        const a = ((e.a1 + (sweep * i) / n) * Math.PI) / 180;
        out.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]);
      }
      return out;
    }
    if (e.type === "line" || e.type === "dim") return [[e.x1, e.y1], [e.x2, e.y2]];
    if (e.type === "dimdia" || e.type === "dimrad") { const g = radGeometry(e); return [g.start, g.end]; }
    return [];
  }

  // 해석용 속성: 높이·바닥, 고정값(전압·전류·온도), 재질(비유전율 eps·열전도율 k·비투자율 mu), 발열 p
  const PHYS = ["height", "z", "v", "t", "i", "eps", "k", "mu", "p"];
  // 재질 목록 (값은 흔히 쓰는 대표값)
  const MATERIALS = {
    air: { name: "공기", eps: 1, k: 0.026, mu: 1 },
    water: { name: "물", eps: 80, k: 0.6, mu: 1 },
    fr4: { name: "FR4 기판", eps: 4.4, k: 0.3, mu: 1 },
    ptfe: { name: "테플론(PTFE)", eps: 2.1, k: 0.25, mu: 1 },
    glass: { name: "유리", eps: 5.5, k: 1, mu: 1 },
    alumina: { name: "알루미나 세라믹", eps: 9.8, k: 30, mu: 1 },
    silicon: { name: "실리콘(칩)", eps: 11.7, k: 150, mu: 1 },
    copper: { name: "구리", eps: 1, k: 400, mu: 1 },
    aluminum: { name: "알루미늄", eps: 1, k: 205, mu: 1 },
    steel: { name: "강철(전기강판)", eps: 1, k: 45, mu: 2000 },
    ferrite: { name: "페라이트", eps: 12, k: 4, mu: 2000 },
    graphite: { name: "흑연(Graphite)", eps: 1, k: 120, mu: 1 }, // 전기가 통함 → 도체처럼 ε 1. 열전도는 일반 인조 흑연 블록 값
    graphite_sheet: { name: "흑연 시트(면 방향)", eps: 1, k: 1500, mu: 1 }, // 방열용 얇은 시트의 면 방향 값 (두께 방향은 훨씬 낮음)
    plastic: { name: "플라스틱(ABS)", eps: 3, k: 0.17, mu: 1 },
  };
  // 해석 값이나 재질이 있어 속을 옅게 칠할 도형
  function isPhysical(e) {
    return Boolean(e.height || e.mat || ["v", "t", "i", "eps", "k", "mu", "p"].some(function (k) { return e[k] !== undefined; }));
  }

  function hasBulge(e) {
    return e.type === "polyline" && Array.isArray(e.bulges) && e.bulges.some(function (b) { return b && Math.abs(b) > 1e-9; });
  }
  // 두 점과 bulge로 호 정보: 중심, 반지름, 시작 각(라디안), 휘는 각(라디안, +면 반시계)
  function bulgeArc(a, b, bu) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
    const sweep = 4 * Math.atan(bu);
    const k = (1 - bu * bu) / (4 * bu); // 중심까지 = 현 길이 × k (현의 왼쪽)
    const cx = (a[0] + b[0]) / 2 - dy * k, cy = (a[1] + b[1]) / 2 + dx * k;
    const r = Math.hypot(a[0] - cx, a[1] - cy);
    return { cx: cx, cy: cy, r: r, start: Math.atan2(a[1] - cy, a[0] - cx), sweep: sweep, len: r * Math.abs(sweep) };
  }
  // 몇 번째 구간이 곡선인지 (닫힌 도형이면 마지막 점 → 첫 점 구간까지)
  function segBulge(e, i) { return (e.bulges && e.bulges[i]) || 0; }
  function polyPoints(e, seg) {
    const n = e.pts.length, out = [];
    const per = seg || 64;
    const last = e.closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const a = e.pts[i], b = e.pts[(i + 1) % n], bu = segBulge(e, i);
      out.push([a[0], a[1]]);
      if (Math.abs(bu) > 1e-9) {
        const g = bulgeArc(a, b, bu);
        const m = Math.max(2, Math.ceil((Math.abs(g.sweep) / (2 * Math.PI)) * per));
        for (let j = 1; j < m; j++) {
          const t = g.start + (g.sweep * j) / m;
          out.push([g.cx + g.r * Math.cos(t), g.cy + g.r * Math.sin(t)]);
        }
      }
    }
    if (!e.closed) out.push(e.pts[n - 1].slice(0, 2));
    return out;
  }

  function arcSweep(e) {
    let s = (e.a2 - e.a1) % 360;
    if (s <= 0) s += 360;
    return s;
  }

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function pointInside(e, x, y) {
    if (e.type === "rect") return x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h;
    if (e.type === "circle") return (x - e.cx) * (x - e.cx) + (y - e.cy) * (y - e.cy) <= e.r * e.r;
    if (e.type === "polyline" && e.closed) return pointInPoly(x, y, outline(e));
    if (EXT[e.type] && isClosed(e)) return pointInPoly(x, y, outline(e));
    return false;
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function polyDist(px, py, pts, closed) {
    let best = Infinity;
    const n = pts.length;
    for (let i = 0; i < n - (closed ? 0 : 1); i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      best = Math.min(best, segDist(px, py, a[0], a[1], b[0], b[1]));
    }
    return best;
  }

  // 점에서 도형 선까지 거리 (선택할 때)
  function distance(e, x, y) {
    if (EXT[e.type]) {
      if (EXT[e.type].distance) return EXT[e.type].distance(e, x, y);
      const o = outline(e, 96);
      return o.length > 1 ? polyDist(x, y, o, isClosed(e)) : Infinity;
    }
    switch (e.type) {
      case "line":
        return segDist(x, y, e.x1, e.y1, e.x2, e.y2);
      case "dimdia":
      case "dimrad": {
        const g = radGeometry(e);
        return segDist(x, y, g.start[0], g.start[1], g.end[0], g.end[1]);
      }
      case "dim": {
        const g = dimGeometry(e);
        return Math.min(segDist(x, y, g.a[0], g.a[1], g.b[0], g.b[1]), Math.hypot(x - g.mid[0], y - g.mid[1]));
      }
      case "rect":
        return polyDist(x, y, outline(e), true);
      case "circle":
        return Math.abs(Math.hypot(x - e.cx, y - e.cy) - e.r);
      case "arc": {
        let a = (Math.atan2(y - e.cy, x - e.cx) * 180) / Math.PI;
        let rel = (a - e.a1) % 360;
        if (rel < 0) rel += 360;
        if (rel <= arcSweep(e)) return Math.abs(Math.hypot(x - e.cx, y - e.cy) - e.r);
        const pts = outline(e, 2);
        return Math.min(Math.hypot(x - pts[0][0], y - pts[0][1]), Math.hypot(x - pts[2][0], y - pts[2][1]));
      }
      case "polyline":
        return polyDist(x, y, outline(e), e.closed);
      case "text": {
        const q = textBox(e);
        if (pointInPoly(x, y, q)) return 0;
        return polyDist(x, y, q, true);
      }
    }
    return Infinity;
  }

  // 치수선 모양: 측정 두 점 + 수직 방향으로 off만큼 띄운 선
  // 여러 줄 글자: 줄마다 아래로 1.6배 간격 (첫 줄 바닥이 기준점)
  const LINE_GAP = 1.6;
  function textLines(e) { const t = String(e.text); return (window.CAD && CAD.fieldText ? CAD.fieldText(t) : t).split("\n"); } // 필드({날짜} 등)는 그릴 때 바꿈
  function textBox(e) {
    const L = textLines(e), w = Math.max.apply(null, L.map(function (l) { return l.length; })) * e.size * 0.75, lo = -(L.length - 1) * e.size * LINE_GAP;
    const a = ((e.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    return [[0, lo], [w, lo], [w, e.size], [0, e.size]].map(function (v) { return [e.x + v[0] * c - v[1] * s, e.y + v[0] * s + v[1] * c]; });
  }
  function pointInPoly(x, y, q) {
    let inside = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) inside = !inside;
    }
    return inside;
  }
  // 글자 한 줄씩 [{x, y, text}] (회전 반영)
  function textRows(e) {
    const a = ((e.angle || 0) * Math.PI) / 180;
    return textLines(e).map(function (l, i) { const d = i * e.size * LINE_GAP; return { x: e.x + Math.sin(a) * d, y: e.y - Math.cos(a) * d, text: l }; });
  }
  function dimGeometry(e) {
    if (typeof e.dang === "number") {
      // 가로·세로(회전) 치수: dang 방향으로 잰 길이, 치수선은 그 방향과 나란히
      const r = (e.dang * Math.PI) / 180, ux = Math.cos(r), uy = Math.sin(r), nx = -uy, ny = ux;
      const t2 = (e.x2 - e.x1) * nx + (e.y2 - e.y1) * ny;
      const a = [e.x1 + nx * e.off, e.y1 + ny * e.off], b = [e.x2 + nx * (e.off - t2), e.y2 + ny * (e.off - t2)];
      let an = e.dang % 360;
      if (an > 180) an -= 360; if (an <= -180) an += 360;
      if (an > 90 || an <= -90) an += an > 0 ? -180 : 180;
      return { a: a, b: b, nx: nx, ny: ny, len: Math.abs((e.x2 - e.x1) * ux + (e.y2 - e.y1) * uy), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], angle: an };
    }
    const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const a = [e.x1 + nx * e.off, e.y1 + ny * e.off];
    const b = [e.x2 + nx * e.off, e.y2 + ny * e.off];
    let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (ang > 90 || ang <= -90) ang += 180; // 글자가 거꾸로 서지 않게
    return { a: a, b: b, nx: nx, ny: ny, len: Math.hypot(dx, dy), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], angle: ang };
  }

  // 치수 글자: 바꾼 문자(txt)가 있으면 "<>" 자리에 잰 값, %%c·%%p·%%d는 Ø·±·°
  function dimLabel(e, value) {
    if (!e.txt) return value;
    const t = e.txt.replace(/%%c/gi, "Ø").replace(/%%p/gi, "±").replace(/%%d/gi, "°");
    return t.indexOf("<>") >= 0 ? t.split("<>").join(value) : t;
  }
  // 지름/반지름 치수: 중심에서 ang 방향으로 지시선, 원 밖으로 조금 나와서 글자
  function radGeometry(e) {
    const a = (e.ang * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
    const dia = e.type === "dimdia";
    const out = Math.max(e.r * 0.35, 3);
    return {
      ux: ux, uy: uy, dia: dia,
      start: dia ? [e.cx - e.r * ux, e.cy - e.r * uy] : [e.cx, e.cy],
      tip: [e.cx + e.r * ux, e.cy + e.r * uy],
      tail: dia ? [e.cx - e.r * ux, e.cy - e.r * uy] : null,
      end: [e.cx + (e.r + out) * ux, e.cy + (e.r + out) * uy],
      label: dimLabel(e, (dia ? "Ø" : "R") + fmt(dia ? e.r * 2 : e.r, e.dec)),
      right: ux >= 0,
    };
  }

  // 선 굵기(mm): 도형 → 층 → 없음
  function entityLw(e) {
    if (e.lw) return e.lw;
    const l = layerByName(e.layer);
    return l && l.lw ? l.lw : 0;
  }
  function fmt(n, dec) {
    if (typeof dec === "number" && dec >= 0) return Number(n).toFixed(dec);
    const r = Math.round(n * 100) / 100;
    return String(r);
  }

  function bbox(e) {
    let pts;
    if (EXT[e.type] && EXT[e.type].bbox) return EXT[e.type].bbox(e);
    if (e.type === "circle") return [e.cx - e.r, e.cy - e.r, e.cx + e.r, e.cy + e.r];
    if (e.type === "text") {
      const q = textBox(e);
      const xs = q.map(function (v) { return v[0]; }), ys = q.map(function (v) { return v[1]; });
      return [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)];
    }
    if (e.type === "dim") {
      const g = dimGeometry(e);
      pts = [[e.x1, e.y1], [e.x2, e.y2], g.a, g.b];
    } else pts = outline(e);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (p) {
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]);
      x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    });
    return [x0, y0, x1, y1];
  }

  function extents(list) {
    list = list || state.doc.entities;
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(function (e) {
      const b = bbox(e);
      x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]);
      x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
    });
    return [x0, y0, x1, y1];
  }

  // 붙잡을 점 (끝점·중간점·중심·꼭짓점)
  function snapPoints(e) {
    const out = [];
    function p(x, y, kind) { out.push({ x: x, y: y, kind: kind }); }
    if (EXT[e.type]) return EXT[e.type].snap ? EXT[e.type].snap(e, p) || out : out;
    switch (e.type) {
      case "line":
        p(e.x1, e.y1, "end"); p(e.x2, e.y2, "end"); p((e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2, "mid");
        break;
      case "rect":
        outline(e).forEach(function (q) { p(q[0], q[1], "end"); });
        p(e.x + e.w / 2, e.y, "mid"); p(e.x + e.w / 2, e.y + e.h, "mid");
        p(e.x, e.y + e.h / 2, "mid"); p(e.x + e.w, e.y + e.h / 2, "mid");
        p(e.x + e.w / 2, e.y + e.h / 2, "center");
        break;
      case "circle":
        p(e.cx, e.cy, "center");
        p(e.cx + e.r, e.cy, "quad"); p(e.cx - e.r, e.cy, "quad"); p(e.cx, e.cy + e.r, "quad"); p(e.cx, e.cy - e.r, "quad");
        break;
      case "arc": {
        p(e.cx, e.cy, "center");
        const q = outline(e, 2);
        p(q[0][0], q[0][1], "end"); p(q[2][0], q[2][1], "end"); p(q[1][0], q[1][1], "mid");
        break;
      }
      case "polyline":
        e.pts.forEach(function (q) { p(q[0], q[1], "end"); });
        for (let i = 0; i < e.pts.length - (e.closed ? 0 : 1); i++) {
          const a = e.pts[i], b = e.pts[(i + 1) % e.pts.length], bu = segBulge(e, i);
          if (Math.abs(bu) > 1e-9) {
            const g = bulgeArc(a, b, bu), t = g.start + g.sweep / 2;
            p(g.cx + g.r * Math.cos(t), g.cy + g.r * Math.sin(t), "mid");
            p(g.cx, g.cy, "center");
          } else p((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "mid");
        }
        break;
      case "text":
        p(e.x, e.y, "end");
        break;
      case "dim":
        p(e.x1, e.y1, "end"); p(e.x2, e.y2, "end");
        break;
      case "dimdia":
      case "dimrad":
        break;
    }
    return out;
  }

  // 점 하나를 바꾸는 함수로 도형 전체를 변형 (이동·회전·크기·대칭에 같이 씀)
  function transform(e, fn, scale) {
    function tp(x, y) { return fn(x, y); }
    if (e.axis) { const a = fn(e.axis[0], e.axis[1]), b = fn(e.axis[2], e.axis[3]); e.axis = [a[0], a[1], b[0], b[1]]; }
    if (EXT[e.type]) {
      // 점 목록(pts)·고리(loops)·기준점(x,y / cx,cy)은 공통으로, 나머지는 각 도형이
      if (e.pts) e.pts = e.pts.map(function (q) { return tp(q[0], q[1]); });
      if (e.loops) e.loops = e.loops.map(function (l) { return l.map(function (q) { return tp(q[0], q[1]); }); });
      if (EXT[e.type].transform) EXT[e.type].transform(e, tp, scale);
      else if (e.x !== undefined) { const a = tp(e.x, e.y); e.x = a[0]; e.y = a[1]; if (scale && e.size) e.size *= scale.s; }
      return;
    }
    switch (e.type) {
      case "line":
      case "dim": {
        const a = tp(e.x1, e.y1), b = tp(e.x2, e.y2);
        if (typeof e.dang === "number") {
          const r = (e.dang * Math.PI) / 180, q = tp(e.x1 + Math.cos(r), e.y1 + Math.sin(r));
          e.dang = (Math.atan2(q[1] - a[1], q[0] - a[0]) * 180) / Math.PI;
        }
        e.x1 = a[0]; e.y1 = a[1]; e.x2 = b[0]; e.y2 = b[1];
        if (e.type === "dim" && scale) e.off *= scale.s * (scale.mirror ? -1 : 1);
        break;
      }
      case "rect": {
        // 회전하면 사각형이 아니게 되므로 polyline으로 바꿈
        const pts = outline(e).map(function (q) { return tp(q[0], q[1]); });
        const xs = pts.map(function (q) { return q[0]; }), ys = pts.map(function (q) { return q[1]; });
        const axis = pts.every(function (q, i) {
          const n = pts[(i + 1) % 4];
          return Math.abs(q[0] - n[0]) < 1e-9 || Math.abs(q[1] - n[1]) < 1e-9;
        });
        if (axis) {
          e.x = Math.min.apply(null, xs); e.y = Math.min.apply(null, ys);
          e.w = Math.max.apply(null, xs) - e.x; e.h = Math.max.apply(null, ys) - e.y;
        } else {
          delete e.x; delete e.y; delete e.w; delete e.h;
          e.type = "polyline"; e.pts = pts; e.closed = true;
        }
        break;
      }
      case "dimdia":
      case "dimrad": {
        const c = tp(e.cx, e.cy), t = tp(e.cx + e.r * Math.cos((e.ang * Math.PI) / 180), e.cy + e.r * Math.sin((e.ang * Math.PI) / 180));
        e.cx = c[0]; e.cy = c[1];
        if (scale) e.r *= scale.s;
        e.ang = (Math.atan2(t[1] - c[1], t[0] - c[0]) * 180) / Math.PI;
        break;
      }
      case "circle":
      case "arc": {
        const c = tp(e.cx, e.cy);
        if (e.type === "arc") {
          const q = outline(e, 2).map(function (r) { return tp(r[0], r[1]); });
          let a1 = (Math.atan2(q[0][1] - c[1], q[0][0] - c[0]) * 180) / Math.PI;
          let a2 = (Math.atan2(q[2][1] - c[1], q[2][0] - c[0]) * 180) / Math.PI;
          if (scale && scale.mirror) { const t = a1; a1 = a2; a2 = t; }
          e.a1 = a1; e.a2 = a2;
        }
        e.cx = c[0]; e.cy = c[1];
        if (scale) e.r *= scale.s;
        break;
      }
      case "polyline":
        e.pts = e.pts.map(function (q) { return tp(q[0], q[1]); });
        // 뒤집으면 곡선이 휘는 방향도 반대
        if (e.bulges && scale && scale.mirror) e.bulges = e.bulges.map(function (b) { return -b || 0; });
        break;
      case "text": {
        const r0 = ((e.angle || 0) * Math.PI) / 180;
        const a = tp(e.x, e.y), d = tp(e.x + Math.cos(r0), e.y + Math.sin(r0));
        let an = (Math.atan2(d[1] - a[1], d[0] - a[0]) * 180) / Math.PI;
        if (scale && scale.mirror) { an += 180; while (an > 90) an -= 180; while (an <= -90) an += 180; } // 대칭해도 글자는 바로 읽히게
        e.x = a[0]; e.y = a[1];
        if (Math.abs(an) > 1e-9) e.angle = an; else delete e.angle;
        if (scale) e.size *= scale.s;
        break;
      }
    }
  }

  function move(list, dx, dy) {
    list.forEach(function (e) {
      transform(e, function (x, y) { return [x + dx, y + dy]; });
    });
  }
  function rotate(list, cx, cy, deg) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    list.forEach(function (e) {
      transform(e, function (x, y) {
        const dx = x - cx, dy = y - cy;
        return [cx + dx * c - dy * s, cy + dx * s + dy * c];
      });
    });
  }
  function scaleBy(list, cx, cy, k) {
    list.forEach(function (e) {
      transform(e, function (x, y) { return [cx + (x - cx) * k, cy + (y - cy) * k]; }, { s: k });
    });
  }
  // 두 점을 지나는 선을 기준으로 뒤집기
  function mirror(list, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    list.forEach(function (e) {
      transform(e, function (x, y) {
        const t = ((x - ax) * dx + (y - ay) * dy) / l2;
        const px = ax + t * dx, py = ay + t * dy;
        return [2 * px - x, 2 * py - y];
      }, { s: 1, mirror: true });
    });
  }

  function clone(e) {
    const c = JSON.parse(JSON.stringify(e));
    c.id = state.doc.nextId++;
    return c;
  }

  // 면적·길이 (정보 표시용)
  function measure(e) {
    const out = {};
    if (EXT[e.type]) return EXT[e.type].measure ? EXT[e.type].measure(e) : out;
    if (e.type === "line") out.length = Math.hypot(e.x2 - e.x1, e.y2 - e.y1);
    if (e.type === "rect") { out.area = e.w * e.h; out.perimeter = 2 * (e.w + e.h); }
    if (e.type === "circle") { out.area = Math.PI * e.r * e.r; out.perimeter = 2 * Math.PI * e.r; }
    if (e.type === "arc") out.length = (Math.PI * e.r * arcSweep(e)) / 180;
    if (e.type === "polyline") {
      let L = 0, A = 0;
      const n = e.pts.length;
      for (let i = 0; i < n - (e.closed ? 0 : 1); i++) {
        const a = e.pts[i], b = e.pts[(i + 1) % n], bu = segBulge(e, i);
        A += (a[0] * b[1] - b[0] * a[1]) / 2;
        if (Math.abs(bu) > 1e-9) {
          // 곡선 구간: 호 길이, 면적은 현과 호 사이(활꼴)만큼 더하거나 뺌
          const g = bulgeArc(a, b, bu);
          L += g.len;
          A += (g.r * g.r / 2) * (g.sweep - Math.sin(g.sweep));
        } else L += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      out[e.closed ? "perimeter" : "length"] = L;
      if (e.closed) out.area = Math.abs(A);
    }
    return out;
  }

  // ---------- 모깎기(필렛)·합치기 ----------
  // 사각형은 꼭짓점을 다룰 수 있게 닫힌 폴리선으로 바꿈
  function toPolyline(e) {
    if (e.type !== "rect") return e;
    const pts = outline(e);
    delete e.x; delete e.y; delete e.w; delete e.h;
    e.type = "polyline"; e.pts = pts; e.closed = true;
    return e;
  }
  // 폴리선 꼭짓점 i를 반지름 r로 둥글게. 성공하면 true, 안 되면 이유 문구
  function filletVertex(e, i, r) {
    const n = e.pts.length;
    if (!e.closed && (i === 0 || i === n - 1)) return "끝점은 모깎기할 수 없어요";
    const ip = (i - 1 + n) % n, inx = (i + 1) % n;
    if (Math.abs(segBulge(e, ip)) > 1e-9 || Math.abs(segBulge(e, i)) > 1e-9) return "이미 곡선인 구간 옆이에요";
    const P = e.pts[i], A = e.pts[ip], B = e.pts[inx];
    const l1 = Math.hypot(A[0] - P[0], A[1] - P[1]), l2 = Math.hypot(B[0] - P[0], B[1] - P[1]);
    if (l1 < 1e-9 || l2 < 1e-9) return "겹친 점이에요";
    const u1 = [(A[0] - P[0]) / l1, (A[1] - P[1]) / l1], u2 = [(B[0] - P[0]) / l2, (B[1] - P[1]) / l2];
    const phi = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (phi < 1e-6 || Math.PI - phi < 1e-6) return "곧은 꼭짓점이에요";
    const t = r / Math.tan(phi / 2);
    // 옆 꼭짓점도 둥글게 할 수 있으니 구간의 절반까지만 (닫힌 사각형 모두 모깎기 대비)
    if (t > Math.min(l1, l2) + 1e-9) return "반지름이 너무 커요 (최대 R" + fmt(Math.min(l1, l2) * Math.tan(phi / 2)) + ")";
    const p1 = [P[0] + u1[0] * t, P[1] + u1[1] * t], p2 = [P[0] + u2[0] * t, P[1] + u2[1] * t];
    const turn = (-u1[0]) * u2[1] - (-u1[1]) * u2[0]; // + = 왼쪽으로 꺾임 = 반시계 호
    const bu = Math.sign(turn) * Math.tan((Math.PI - phi) / 4);
    const bl = e.bulges ? e.bulges.slice() : e.pts.map(function () { return 0; });
    e.pts.splice(i, 1, p1, p2);
    bl.splice(i, 0, bu);
    // 같은 자리 점이 생기면 정리 (변 길이만큼 깎은 경우)
    const pts = [], b2 = [];
    for (let k = 0; k < e.pts.length; k++) {
      const q = e.pts[k], prev = pts[pts.length - 1];
      if (prev && Math.hypot(q[0] - prev[0], q[1] - prev[1]) < 1e-9) { b2[b2.length - 1] = b2[b2.length - 1] || bl[k]; continue; }
      pts.push(q); b2.push(bl[k]);
    }
    if (e.closed && pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1e-9) {
      pts.pop(); const lb = b2.pop(); if (lb) b2[b2.length - 1] = lb;
    }
    e.pts = pts; e.bulges = b2;
    return true;
  }
  // 모든 꼭짓점 (가능한 것만). 바뀐 개수를 돌려줌
  function filletAll(e, r) {
    toPolyline(e);
    let count = 0;
    for (let i = e.pts.length - 1; i >= 0; i--) {
      // 각 꼭짓점이 양쪽 변의 절반까지만 쓰도록 미리 검사
      const n = e.pts.length;
      if (!e.closed && (i === 0 || i === n - 1)) continue;
      const P = e.pts[i], A = e.pts[(i - 1 + n) % n], B = e.pts[(i + 1) % n];
      const l = Math.min(Math.hypot(A[0] - P[0], A[1] - P[1]), Math.hypot(B[0] - P[0], B[1] - P[1]));
      const u1 = [A[0] - P[0], A[1] - P[1]], u2 = [B[0] - P[0], B[1] - P[1]];
      const phi = Math.acos(Math.max(-1, Math.min(1, (u1[0] * u2[0] + u1[1] * u2[1]) / (Math.hypot(u1[0], u1[1]) * Math.hypot(u2[0], u2[1]) || 1))));
      if (r / Math.tan(phi / 2) > l / 2 + 1e-9) continue;
      if (filletVertex(e, i, r) === true) count++;
    }
    return count;
  }
  function lineHit(a1, a2, b1, b2) {
    const d1 = [a2[0] - a1[0], a2[1] - a1[1]], d2 = [b2[0] - b1[0], b2[1] - b1[1]];
    const den = d1[0] * d2[1] - d1[1] * d2[0];
    if (Math.abs(den) < 1e-12) return null;
    const t = ((b1[0] - a1[0]) * d2[1] - (b1[1] - a1[1]) * d2[0]) / den;
    return [a1[0] + d1[0] * t, a1[1] + d1[1] * t];
  }
  // 선 두 개를 반지름 r로 이어 둥글게 (r=0이면 모서리로 맞춤). p1·p2 = 남길 쪽을 누른 점
  // 성공하면 새로 만들 호(또는 null), 실패하면 문구
  function filletLines(L1, L2, r, p1, p2) {
    const X = lineHit([L1.x1, L1.y1], [L1.x2, L1.y2], [L2.x1, L2.y1], [L2.x2, L2.y2]);
    if (!X) return "평행한 선이에요";
    function side(L, p) {
      const dx = L.x2 - L.x1, dy = L.y2 - L.y1, len = Math.hypot(dx, dy);
      let u = [dx / len, dy / len];
      if ((p[0] - X[0]) * u[0] + (p[1] - X[1]) * u[1] < 0) u = [-u[0], -u[1]];
      // 남길 쪽의 먼 끝점
      const d1 = (L.x1 - X[0]) * u[0] + (L.y1 - X[1]) * u[1], d2 = (L.x2 - X[0]) * u[0] + (L.y2 - X[1]) * u[1];
      return { u: u, far: d1 > d2 ? [L.x1, L.y1] : [L.x2, L.y2], farD: Math.max(d1, d2) };
    }
    const s1 = side(L1, p1), s2 = side(L2, p2);
    const phi = Math.acos(Math.max(-1, Math.min(1, s1.u[0] * s2.u[0] + s1.u[1] * s2.u[1])));
    const t = r > 0 ? r / Math.tan(phi / 2) : 0;
    if (t > s1.farD + 1e-9 || t > s2.farD + 1e-9) return "반지름이 너무 커요";
    const a = [X[0] + s1.u[0] * t, X[1] + s1.u[1] * t], b = [X[0] + s2.u[0] * t, X[1] + s2.u[1] * t];
    L1.x1 = s1.far[0]; L1.y1 = s1.far[1]; L1.x2 = a[0]; L1.y2 = a[1];
    L2.x1 = s2.far[0]; L2.y1 = s2.far[1]; L2.x2 = b[0]; L2.y2 = b[1];
    if (!(r > 0)) return null;
    const bis = [s1.u[0] + s2.u[0], s1.u[1] + s2.u[1]], bl = Math.hypot(bis[0], bis[1]);
    const dc = r / Math.sin(phi / 2);
    const c = [X[0] + (bis[0] / bl) * dc, X[1] + (bis[1] / bl) * dc];
    let a1 = (Math.atan2(a[1] - c[1], a[0] - c[0]) * 180) / Math.PI, a2 = (Math.atan2(b[1] - c[1], b[0] - c[0]) * 180) / Math.PI;
    let sw = (a2 - a1) % 360; if (sw < 0) sw += 360;
    if (sw > 180) { const tt = a1; a1 = a2; a2 = tt; }
    return { type: "arc", cx: c[0], cy: c[1], r: r, a1: a1, a2: a2, layer: L1.layer };
  }

  // 폴리선 간격띄우기 (곡선 구간은 같은 중심의 호로). p = 띄울 쪽을 누른 점
  function offsetPolyline(src, d, p) {
    const e = JSON.parse(JSON.stringify(src));
    toPolyline(e);
    const n = e.pts.length, m = e.closed ? n : n - 1;
    // 띄울 방향: 닫힌 도형은 안/밖, 열린 선은 가까운 구간의 왼쪽/오른쪽
    let area = 0;
    for (let i = 0; i < n; i++) { const a = e.pts[i], b = e.pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    let left;
    if (e.closed) left = pointInside(e, p[0], p[1]) === area > 0;
    else {
      let best = Infinity;
      for (let i = 0; i < m; i++) {
        const a = e.pts[i], b = e.pts[i + 1], dd = segDist(p[0], p[1], a[0], a[1], b[0], b[1]);
        if (dd < best) { best = dd; left = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0; }
      }
    }
    const k = left ? d : -d; // 왼쪽(진행 방향 기준)으로 k만큼
    const segs = [];
    for (let i = 0; i < m; i++) {
      const a = e.pts[i], b = e.pts[(i + 1) % n], bu = segBulge(e, i);
      if (Math.abs(bu) > 1e-9) {
        const g = bulgeArc(a, b, bu);
        const r2 = g.r + (bu > 0 ? -k : k); // 반시계 호는 왼쪽이 중심 쪽
        if (r2 <= 1e-9) return null;
        const t1 = g.start, t2 = g.start + g.sweep;
        segs.push({ a: [g.cx + r2 * Math.cos(t1), g.cy + r2 * Math.sin(t1)], b: [g.cx + r2 * Math.cos(t2), g.cy + r2 * Math.sin(t2)], bu: bu, arc: true });
      } else {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
        segs.push({ a: [a[0] + nx * k, a[1] + ny * k], b: [b[0] + nx * k, b[1] + ny * k], bu: 0 });
      }
    }
    const pts = [];
    for (let i = 0; i < m; i++) {
      const cur = segs[i], prev = e.closed ? segs[(i - 1 + m) % m] : segs[i - 1];
      if (!prev) { pts.push(cur.a); continue; }
      if (Math.hypot(prev.b[0] - cur.a[0], prev.b[1] - cur.a[1]) < 1e-7) pts.push(cur.a);
      else if (!prev.arc && !cur.arc) pts.push(lineHit(prev.a, prev.b, cur.a, cur.b) || cur.a);
      else pts.push([(prev.b[0] + cur.a[0]) / 2, (prev.b[1] + cur.a[1]) / 2]);
    }
    if (!e.closed) pts.push(segs[m - 1].b);
    const out = { type: "polyline", pts: pts, closed: e.closed, layer: e.layer };
    if (e.bulges) out.bulges = segs.map(function (s) { return s.bu; }).concat(e.closed ? [] : [0]);
    return out;
  }

  // 끝이 맞닿은 선·호·열린 폴리선을 하나의 폴리선으로. 고리가 되면 닫힌 폴리선
  // 돌려줌: [{ poly: 새 도형, used: [쓴 id...] }]
  function joinEntities(list) {
    function segsOf(e) {
      if (e.type === "line") return [{ a: [e.x1, e.y1], b: [e.x2, e.y2], bu: 0 }];
      if (e.type === "arc") {
        const q = outline(e, 2), sw = arcSweep(e);
        return [{ a: q[0], b: q[2], bu: Math.tan((sw * Math.PI) / 180 / 4) }];
      }
      if (e.type === "polyline" && !e.closed) {
        const out = [];
        for (let i = 0; i < e.pts.length - 1; i++) out.push({ a: e.pts[i].slice(0, 2), b: e.pts[i + 1].slice(0, 2), bu: segBulge(e, i) });
        return out;
      }
      return null;
    }
    function rev(segs) { return segs.slice().reverse().map(function (s) { return { a: s.b, b: s.a, bu: -s.bu || 0 }; }); }
    const ext = extents(list) || [0, 0, 1, 1];
    const tol = Math.max(1e-6, Math.hypot(ext[2] - ext[0], ext[3] - ext[1]) * 1e-6);
    const same = function (p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol; };
    const pool = list.map(function (e) { return { e: e, segs: segsOf(e) }; }).filter(function (x) { return x.segs; });
    const results = [];
    while (pool.length) {
      const first = pool.shift();
      let chain = first.segs.slice();
      const used = [first.e];
      let grew = true;
      while (grew) {
        grew = false;
        for (let k = 0; k < pool.length; k++) {
          const s = pool[k].segs, head = chain[0].a, tail = chain[chain.length - 1].b;
          if (same(tail, head) && chain.length > 1) break; // 이미 고리
          let add = null, front = false;
          if (same(tail, s[0].a)) add = s;
          else if (same(tail, s[s.length - 1].b)) add = rev(s);
          else if (same(head, s[s.length - 1].b)) { add = s; front = true; }
          else if (same(head, s[0].a)) { add = rev(s); front = true; }
          if (add) {
            chain = front ? add.concat(chain) : chain.concat(add);
            used.push(pool[k].e); pool.splice(k, 1); grew = true; break;
          }
        }
      }
      if (used.length < 2) continue;
      const closed = chain.length > 1 && same(chain[chain.length - 1].b, chain[0].a);
      const pts = chain.map(function (s) { return s.a; });
      if (!closed) pts.push(chain[chain.length - 1].b);
      const bulges = chain.map(function (s) { return s.bu; });
      if (!closed) bulges.push(0);
      const base = used[0];
      const poly = { type: "polyline", pts: pts, closed: closed, bulges: bulges, layer: base.layer };
      PHYS.concat(["mat"]).forEach(function (k) { if (base[k] !== undefined) poly[k] = base[k]; });
      results.push({ poly: poly, used: used.map(function (e) { return e.id; }) });
    }
    return results;
  }

  // 새 도면 / 통째로 바꾸기 (파일 열기)
  function replaceDoc(d) {
    checkpoint();
    state.doc = Object.assign(newDoc(), d);
    if (!state.doc.layers.length) state.doc.layers = [{ name: "0", color: "#888888" }];
    if (!layerByName(state.doc.current)) state.doc.current = state.doc.layers[0].name;
    state.doc.meta = Object.assign({ number: "", author: "", material: "", note: "" }, state.doc.meta || {});
    let maxId = 0;
    state.doc.entities.forEach(function (e) {
      if (!e.id) e.id = ++maxId + 100000;
      maxId = Math.max(maxId, e.id);
      if (!e.layer || !layerByName(e.layer)) e.layer = state.doc.layers[0].name;
    });
    state.doc.nextId = Math.max(state.doc.nextId || 1, maxId + 1);
    state.selection.clear();
    changed();
  }

  Object.assign(CAD, {
    newDoc: newDoc,
    changed: changed,
    checkpoint: checkpoint,
    undo: undo,
    redo: redo,
    normalize: normalize,
    add: add,
    byId: byId,
    remove: remove,
    layerByName: layerByName,
    addLayer: addLayer,
    layerColor: layerColor,
    entityLw: entityLw,
    layerVisible: layerVisible,
    layerLocked: layerLocked,
    layerPlots: layerPlots,
    isClosed: isClosed,
    outline: outline,
    arcSweep: arcSweep,
    pointInside: pointInside,
    distance: distance,
    dimGeometry: dimGeometry,
    registerShape: registerShape,
    shapeDef: function (t) { return EXT[t]; },
    pts2: pts2,
    isAnno: isAnno,
    lineHit: lineHit,
    polyDist: polyDist,
    pointInPoly: pointInPoly,
    radGeometry: radGeometry,
    isDim: isDim,
    LINETYPES: LINETYPES,
    hasBulge: hasBulge,
    PHYS: PHYS,
    MATERIALS: MATERIALS,
    isPhysical: isPhysical,
    toPolyline: toPolyline,
    filletVertex: filletVertex,
    filletAll: filletAll,
    filletLines: filletLines,
    joinEntities: joinEntities,
    offsetPolyline: offsetPolyline,
    bulgeArc: bulgeArc,
    segBulge: segBulge,
    layerLinetype: layerLinetype,
    fmt: fmt,
    bbox: bbox,
    extents: extents,
    dimLabel: dimLabel,
    textRows: textRows,
    textLines: textLines,
    snapPoints: snapPoints,
    move: move,
    rotate: rotate,
    scaleBy: scaleBy,
    mirror: mirror,
    clone: clone,
    measure: measure,
    replaceDoc: replaceDoc,
  });
})();
