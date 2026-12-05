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

  // 입력이 올바른지 보고 다듬음 (AI가 만든 값도 여기를 지남). 잘못되면 오류 문구를 던짐
  function normalize(src) {
    if (!src || !NUM_FIELDS[src.type]) throw new Error("모르는 도형 종류: " + (src && src.type));
    const e = { type: src.type };
    NUM_FIELDS[src.type].forEach(function (k) {
      let v = src[k];
      if (v === undefined && k === "size") v = 5;
      if (v === undefined && k === "off") v = 10;
      if (v === undefined && k === "ang") v = 45;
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
    }
    if (src.type === "text") e.text = String(src.text == null ? "" : src.text);
    ["height", "z", "v", "t", "i"].forEach(function (k) {
      if (src[k] !== undefined && src[k] !== null && src[k] !== "") {
        const v = Number(src[k]);
        if (isFinite(v)) e[k] = v;
      }
    });
    if (src.wall === false) e.wall = false;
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

  const LINETYPES = { continuous: "실선", center: "중심선", hidden: "숨은선", phantom: "가상선" };
  function layerLinetype(e) {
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
    const l = layerByName(e.layer);
    return l ? l.color : "#888888";
  }
  function layerVisible(e) {
    const l = layerByName(e.layer);
    return !l || !l.hidden;
  }

  // ---------- 도형 계산 ----------
  function isClosed(e) {
    return e.type === "rect" || e.type === "circle" || (e.type === "polyline" && e.closed);
  }

  // 닫힌 도형의 외곽선 점들 (원은 잘게 나눠서)
  function outline(e, seg) {
    if (e.type === "rect") return [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]];
    if (e.type === "circle") {
      const n = seg || 48, out = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        out.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]);
      }
      return out;
    }
    if (e.type === "polyline") return e.pts.slice();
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
    if (e.type === "polyline" && e.closed) return pointInPoly(x, y, e.pts);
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
        return polyDist(x, y, e.pts, e.closed);
      case "text": {
        const w = e.text.length * e.size * 0.75, h = e.size;
        if (x >= e.x && x <= e.x + w && y >= e.y && y <= e.y + h) return 0;
        return polyDist(x, y, [[e.x, e.y], [e.x + w, e.y], [e.x + w, e.y + h], [e.x, e.y + h]], true);
      }
    }
    return Infinity;
  }

  // 치수선 모양: 측정 두 점 + 수직 방향으로 off만큼 띄운 선
  function dimGeometry(e) {
    const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const a = [e.x1 + nx * e.off, e.y1 + ny * e.off];
    const b = [e.x2 + nx * e.off, e.y2 + ny * e.off];
    let ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (ang > 90 || ang <= -90) ang += 180; // 글자가 거꾸로 서지 않게
    return { a: a, b: b, nx: nx, ny: ny, len: Math.hypot(dx, dy), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], angle: ang };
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
      label: (dia ? "Ø" : "R") + fmt(dia ? e.r * 2 : e.r),
      right: ux >= 0,
    };
  }

  function fmt(n) {
    const r = Math.round(n * 100) / 100;
    return String(r);
  }

  function bbox(e) {
    let pts;
    if (e.type === "circle") return [e.cx - e.r, e.cy - e.r, e.cx + e.r, e.cy + e.r];
    if (e.type === "text") return [e.x, e.y, e.x + e.text.length * e.size * 0.75, e.y + e.size];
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
          const a = e.pts[i], b = e.pts[(i + 1) % e.pts.length];
          p((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "mid");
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
    switch (e.type) {
      case "line":
      case "dim": {
        const a = tp(e.x1, e.y1), b = tp(e.x2, e.y2);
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
        break;
      case "text": {
        const a = tp(e.x, e.y);
        e.x = a[0]; e.y = a[1];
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
    if (e.type === "line") out.length = Math.hypot(e.x2 - e.x1, e.y2 - e.y1);
    if (e.type === "rect") { out.area = e.w * e.h; out.perimeter = 2 * (e.w + e.h); }
    if (e.type === "circle") { out.area = Math.PI * e.r * e.r; out.perimeter = 2 * Math.PI * e.r; }
    if (e.type === "arc") out.length = (Math.PI * e.r * arcSweep(e)) / 180;
    if (e.type === "polyline") {
      let L = 0, A = 0;
      const n = e.pts.length;
      for (let i = 0; i < n - (e.closed ? 0 : 1); i++) {
        const a = e.pts[i], b = e.pts[(i + 1) % n];
        L += Math.hypot(b[0] - a[0], b[1] - a[1]);
        A += a[0] * b[1] - b[0] * a[1];
      }
      out[e.closed ? "perimeter" : "length"] = L;
      if (e.closed) out.area = Math.abs(A) / 2;
    }
    return out;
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
    layerVisible: layerVisible,
    isClosed: isClosed,
    outline: outline,
    arcSweep: arcSweep,
    pointInside: pointInside,
    distance: distance,
    dimGeometry: dimGeometry,
    radGeometry: radGeometry,
    isDim: isDim,
    LINETYPES: LINETYPES,
    layerLinetype: layerLinetype,
    fmt: fmt,
    bbox: bbox,
    extents: extents,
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
