// =============================================
// 블록(자주 쓰는 모양 묶음) · 도곽(도면 테두리 + 표제란)
// - 블록 정의: doc.blocks[이름] = { ents: [...] } (기준점이 (0,0)이 되게 옮겨 저장)
// - 블록 넣기: insert { name, x, y, s(배율), rot(각도), mx(1 또는 -1, 뒤집힘) }
// - 도곽: 용지 크기(mm) 그대로 그린 블록을 축척 배율 s로 넣음 → PDF는 도곽마다 한 장
// =============================================
(function () {
  const S = CAD.state;
  const D2R = Math.PI / 180;
  function blocks() { return S.doc.blocks || (S.doc.blocks = {}); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }

  // 블록 안 도형을 실제 위치로 (배율 → 뒤집기 → 회전 → 이동)
  const cache = new Map();
  function expand(e) {
    const b = blocks()[e.name];
    if (!b) return [];
    const key = e.name + "|" + (b.ver || 0) + "|" + [e.x, e.y, e.s, e.rot, e.mx].join(",") + "|" + (e.attrs ? JSON.stringify(e.attrs) : "");
    const hit = cache.get(e.id);
    if (hit && hit.key === key) return hit.list;
    const list = b.ents.map(function (c) {
      let k = copy(c);
      // 블록 속성(ATTDEF): 넣을 때 적은 값(없으면 기본값)을 글자로
      if (k.type === "attdef") {
        const v = e.attrs && e.attrs[k.tag] !== undefined ? e.attrs[k.tag] : k.def || "";
        k = { type: "text", x: k.x, y: k.y, size: k.size, text: String(v), color: k.color };
        if (c.angle) k.angle = c.angle;
      }
      k.layer = e.layer;
      if (e.mx < 0) CAD.mirror([k], 0, 0, 1, 0);
      if (e.s !== 1) CAD.scaleBy([k], 0, 0, e.s);
      if (e.rot) CAD.rotate([k], 0, 0, e.rot);
      CAD.move([k], e.x, e.y);
      return k;
    });
    if (cache.size > 500) cache.clear();
    cache.set(e.id, { key: key, list: list });
    return list;
  }
  CAD.expandInsert = expand;

  // 아무 도형이나 선·칠·글자 조각으로
  function piecesOf(c) {
    const P = CAD.prims(c);
    if (P) return P;
    if (c.type === "text") return { lines: [], fills: [], texts: [{ x: c.x, y: c.y, size: c.size, text: c.text, angle: c.angle || 0 }] };
    if (CAD.isDim(c)) return { lines: [], fills: [], texts: [] };
    const seg = c.type === "arc" ? Math.max(8, Math.round(CAD.arcSweep(c) / 3)) : 96;
    return { lines: [{ pts: CAD.outline(c, seg), closed: CAD.isClosed(c), geo: true }], fills: [], texts: [] };
  }

  CAD.registerShape("insert", {
    anno: true, // 3D·해석에서는 빠짐 (쓰려면 분해)
    fields: ["x", "y", "s", "rot"],
    defaults: { s: 1, rot: 0 },
    normalize: function (src, e) {
      e.name = String(src.name || "");
      if (!(e.s > 0)) e.s = 1;
      e.rot = e.rot || 0;
      e.mx = src.mx < 0 ? -1 : 1;
      if (src.attrs && typeof src.attrs === "object") {
        e.attrs = {};
        Object.keys(src.attrs).slice(0, 50).forEach(function (k) { e.attrs[String(k).slice(0, 40)] = String(src.attrs[k] == null ? "" : src.attrs[k]).slice(0, 200); });
      }
      if (src.frame) e.frame = { paper: String(src.frame.paper || "A3"), portrait: Boolean(src.frame.portrait) };
    },
    closed: function () { return false; },
    outline: function (e) { const b = CAD.bbox(e); return [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]; },
    bbox: function (e) {
      const list = expand(e);
      return list.length ? CAD.extents(list) : [e.x, e.y, e.x, e.y];
    },
    distance: function (e, x, y) {
      let d = Math.hypot(x - e.x, y - e.y);
      expand(e).forEach(function (c) { d = Math.min(d, CAD.distance(c, x, y)); });
      return d;
    },
    snap: function (e, p) {
      p(e.x, e.y, "end");
      expand(e).forEach(function (c) { CAD.snapPoints(c).forEach(function (q) { p(q.x, q.y, q.kind); }); });
    },
    transform: function (e, tp, scale) {
      const o = tp(e.x, e.y), d = tp(e.x + Math.cos(e.rot * D2R), e.y + Math.sin(e.rot * D2R));
      e.x = o[0]; e.y = o[1];
      e.rot = Math.atan2(d[1] - o[1], d[0] - o[0]) / D2R;
      if (scale) { e.s *= scale.s; if (scale.mirror) e.mx = -(e.mx || 1); }
    },
    measure: function (e) { return { 블록: e.name, 배율: e.s }; },
    prims: function (e, o) {
      const out = { lines: [], fills: [], texts: [] };
      expand(e).forEach(function (c) {
        const P = c.type === "hatch" || CAD.shapeDef(c.type) ? CAD.prims(c, o) : piecesOf(c);
        if (!P) return;
        // 색: 도형 자체 색 → (0층이 아니면) 그 층 색 → 블록(삽입) 색을 따름
        const lay = c.layer && c.layer !== "0" && CAD.layerByName ? CAD.layerByName(c.layer) : null;
        const col = c.color || (lay && lay.color) || null;
        const tag = function (x) { return col && !x.color ? Object.assign({}, x, { color: col }) : x; };
        out.lines = out.lines.concat(P.lines.map(tag));
        out.fills = out.fills.concat(P.fills.map(tag));
        out.texts = out.texts.concat(P.texts.map(tag));
      });
      return out;
    },
  });

  // 블록 정의: 고른 도형들을 기준점 기준으로 저장하고 그 자리에 블록 하나로 바꿈
  function defineBlock(name, list, base, keep) {
    name = String(name || "").trim();
    if (!name) return "블록 이름이 필요해요";
    const ents = list.filter(function (e) { return !CAD.isDim(e); }).map(function (e) {
      const k = copy(e);
      delete k.id;
      CAD.move([k], -base[0], -base[1]);
      return k;
    });
    if (!ents.length) return "블록에 넣을 도형이 없어요 (치수는 빼고 넣어요)";
    CAD.checkpoint();
    const old = blocks()[name];
    blocks()[name] = { ents: ents, ver: ((old && old.ver) || 0) + 1 };
    if (!keep) {
      const ids = new Set(list.filter(function (e) { return !CAD.isDim(e); }).map(function (e) { return e.id; }));
      S.doc.entities = S.doc.entities.filter(function (e) { return !ids.has(e.id); });
      const ins = CAD.normalize({ type: "insert", name: name, x: base[0], y: base[1], s: 1, rot: 0, layer: list[0].layer });
      ins.id = S.doc.nextId++;
      S.doc.entities.push(ins);
    }
    S.selection.clear();
    CAD.changed();
    return null;
  }
  // 블록 분해: 안의 도형을 낱개로 꺼냄
  function explodeInsert(e) {
    const list = expand(e).map(copy);
    const i = S.doc.entities.indexOf(e);
    if (i < 0) return 0;
    list.forEach(function (k) { k.id = S.doc.nextId++; delete k.frame; });
    S.doc.entities.splice.apply(S.doc.entities, [i, 1].concat(list));
    return list.length;
  }
  CAD.defineBlock = defineBlock;
  CAD.explodeInsert = explodeInsert;
  CAD.blockNames = function () { return Object.keys(blocks()); };

  // ---------- 도곽 ----------
  const PAPER = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
  const SCALES = [0.1, 0.2, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  function scaleLabel(s) { return s >= 1 ? "1:" + CAD.fmt(s) : CAD.fmt(1 / s) + ":1"; }
  function today() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function paperSize(paper, portrait) {
    const p = PAPER[paper] || PAPER.A3;
    return portrait ? [p[1], p[0]] : p;
  }
  // 용지 mm 크기로 테두리·표제란 블록 만들기 (표제란 글자는 도면 정보에서)
  function frameBlock(paper, portrait, s) {
    const sz = paperSize(paper, portrait), W = sz[0], H = sz[1], m = 10;
    const meta = S.doc.meta || {};
    const tw = Math.min(180, W - 2 * m), th = 32, x0 = W - m - tw, y0 = m;
    const L = function (a, b) { return { type: "line", x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; };
    const T = function (x, y, size, text) { return { type: "text", x: x, y: y, size: size, text: String(text) }; };
    const ents = [
      { type: "rect", x: 0, y: 0, w: W, h: H }, // 용지 가장자리
      { type: "rect", x: m, y: m, w: W - 2 * m, h: H - 2 * m }, // 테두리
      { type: "rect", x: x0, y: y0, w: tw, h: th }, // 표제란
      L([x0, y0 + 16], [x0 + tw, y0 + 16]),
      L([x0, y0 + 8], [x0 + tw, y0 + 8]),
    ];
    // 위 칸: 도면 이름 / 가운데 칸: 도면번호·재질·작성 / 아래 칸: 축척·날짜·용지
    const c = [x0, x0 + tw * 0.4, x0 + tw * 0.7, x0 + tw];
    [c[1], c[2]].forEach(function (x) { ents.push(L([x, y0], [x, y0 + 16])); });
    ents.push(T(x0 + 3, y0 + 21, 5, S.doc.name || "도면"));
    ents.push(T(x0 + 3, y0 + 10.5, 2.5, "도면번호 " + (meta.number || "-")));
    ents.push(T(c[1] + 2, y0 + 10.5, 2.5, "재질 " + (meta.material || "-")));
    ents.push(T(c[2] + 2, y0 + 10.5, 2.5, "작성 " + (meta.author || "-")));
    ents.push(T(x0 + 3, y0 + 2.5, 2.5, "축척 " + scaleLabel(s)));
    ents.push(T(c[1] + 2, y0 + 2.5, 2.5, "날짜 " + today()));
    ents.push(T(c[2] + 2, y0 + 2.5, 2.5, paper + " · mm · 3각법"));
    if (meta.note) ents.push(T(x0 + 3, y0 + th + 2, 2.5, meta.note));
    return { ents: ents, W: W, H: H, usable: [m + 3, m + th + 3, W - m - 3, H - m - 3] };
  }
  // 도면에 맞는 축척 고르기 (표준 축척 중 꽉 차는 것)
  function fitScale(ex, paper, portrait) {
    const f = frameBlock(paper, portrait, 1), u = f.usable;
    const need = Math.max((ex[2] - ex[0]) / (u[2] - u[0]), (ex[3] - ex[1]) / (u[3] - u[1]), 1e-9);
    return SCALES.find(function (k) { return k >= need; }) || Math.ceil(need);
  }
  function placeFrame(paper, portrait, s, at) {
    const others = S.doc.entities.filter(function (e) { return !(e.type === "insert" && e.frame) && CAD.layerVisible(e); });
    const ex = CAD.extents(others) || [0, 0, 100, 100];
    if (!(s > 0)) s = fitScale(ex, paper, portrait);
    const f = frameBlock(paper, portrait, s);
    let x, y;
    if (at) { x = at[0]; y = at[1]; }
    else {
      // 도면이 쓸 수 있는 칸 가운데 오게
      const u = f.usable;
      x = (ex[0] + ex[2]) / 2 - ((u[0] + u[2]) / 2) * s;
      y = (ex[1] + ex[3]) / 2 - ((u[1] + u[3]) / 2) * s;
    }
    const name = "도곽 " + paper + (portrait ? " 세로 " : " 가로 ") + scaleLabel(s);
    CAD.checkpoint();
    const old = blocks()[name];
    blocks()[name] = { ents: f.ents, ver: ((old && old.ver) || 0) + 1 };
    if (!CAD.layerByName("도곽")) CAD.addLayer("도곽", "#9aa0a6");
    const ins = CAD.normalize({ type: "insert", name: name, x: x, y: y, s: s, rot: 0, layer: "도곽", frame: { paper: paper, portrait: portrait } });
    ins.id = S.doc.nextId++;
    S.doc.entities.push(ins);
    CAD.changed();
    return ins;
  }
  CAD.placeFrame = placeFrame;
  CAD.frames = function () { return S.doc.entities.filter(function (e) { return e.type === "insert" && e.frame && CAD.layerVisible(e); }); };
  CAD.frameSize = function (e) { return paperSize(e.frame.paper, e.frame.portrait); };

  // ---------- 도구 ----------
  const V = CAD._v2d, T = CAD.TOOLS;
  T.block = {
    label: "블록", alias: ["B", "BLOCK"],
    start: function () {
      const t = { name: "block", pts: [], prompt: "블록으로 묶을 도형을 누르고 확인" };
      if (!V.selected().length) t.picking = true;
      else t.prompt = "기준점(넣을 때 손잡이가 될 점)";
      return t;
    },
    point: function (t, p) {
      const list = V.selected();
      if (!list.length) { CAD.message("먼저 도형을 고르세요"); return; }
      const n = Object.keys(blocks()).filter(function (k) { return k.indexOf("도곽") !== 0; }).length + 1;
      const name = window.prompt("블록 이름 (예: 볼트 M8, 표면 기호)", "블록" + n);
      if (!name) { V.endTool(); return; }
      const err = defineBlock(name, list, p, false);
      CAD.message(err || "블록 '" + name.trim() + "' 만듦 · 블록넣기(I)로 여러 번 쓸 수 있어요");
      V.endTool();
    },
  };
  T.insert = {
    label: "블록넣기", alias: ["I", "INSERT"],
    start: function () {
      const names = Object.keys(blocks()).filter(function (k) { return k.indexOf("도곽") !== 0; });
      const t = { name: "insert", pts: [], blk: lastBlock && blocks()[lastBlock] ? lastBlock : names[names.length - 1], s: 1, rot: 0 };
      t.prompt = t.blk ? insPrompt(t) : "블록이 없어요. 먼저 도형을 고르고 블록(B)으로 만드세요";
      return t;
    },
    number: function (t, n) { if (!(n > 0)) return false; t.s = n; t.prompt = insPrompt(t); return true; },
    keyword: function (t, up) {
      if (up === "N") {
        const names = Object.keys(blocks());
        const s = window.prompt("넣을 블록 이름:\n" + names.join(" · "), t.blk || "");
        if (s && blocks()[s.trim()]) { t.blk = s.trim(); t.prompt = insPrompt(t); }
        return true;
      }
      if (up === "R") {
        const s = window.prompt("회전 각도(도)", String(t.rot));
        if (s != null && isFinite(Number(s))) { t.rot = Number(s); t.prompt = insPrompt(t); }
        return true;
      }
      return false;
    },
    point: function (t, p) {
      if (!t.blk) return;
      lastBlock = t.blk;
      CAD.add({ type: "insert", name: t.blk, x: p[0], y: p[1], s: t.s, rot: t.rot });
    },
    preview: function (t, c) { return t.blk ? { type: "insert", name: t.blk, x: c.x, y: c.y, s: t.s, rot: t.rot, id: -1 } : null; },
  };
  let lastBlock = null;
  function insPrompt(t) { return "'" + t.blk + "' 놓을 곳 (숫자=배율 " + CAD.fmt(t.s) + ", R=회전 " + CAD.fmt(t.rot) + "°, N=다른 블록)"; }

  let lastPaper = "A3", lastPortrait = false;
  T.frame = {
    label: "도곽", alias: ["TB", "FRAME", "TITLEBLOCK", "도곽"],
    start: function () { return { name: "frame", pts: [], paper: lastPaper, portrait: lastPortrait, s: 0, prompt: framePrompt(lastPaper, lastPortrait, 0) }; },
    keyword: function (t, up) {
      if (PAPER[up]) t.paper = lastPaper = up;
      else if (up === "P") t.portrait = lastPortrait = true;
      else if (up === "L") t.portrait = lastPortrait = false;
      else return false;
      t.prompt = framePrompt(t.paper, t.portrait, t.s);
      return true;
    },
    number: function (t, n) { if (!(n > 0)) return false; t.s = n; t.prompt = framePrompt(t.paper, t.portrait, t.s); return true; },
    point: function (t, p) { placeFrame(t.paper, t.portrait, t.s, p); t.done = true; V.endTool(); },
    finish: function (t) { if (!t.done) { const f = placeFrame(t.paper, t.portrait, t.s, null); CAD.message("도곽 " + t.paper + " · 축척 " + scaleLabel(f.s) + " · PDF로 내보내면 도곽마다 한 장"); } },
    preview: function (t, c) {
      const sz = paperSize(t.paper, t.portrait), s = t.s || 1;
      return { type: "rect", x: c.x, y: c.y, w: sz[0] * s, h: sz[1] * s };
    },
  };
  function framePrompt(paper, portrait, s) {
    return "도곽 " + paper + (portrait ? " 세로" : " 가로") + " · 축척 " + (s ? scaleLabel(s) : "자동") +
      " — 확인 = 도면에 맞춰 자동 배치 · 점 = 왼쪽 아래 (A4/A3/A2/A1, P 세로, L 가로, 숫자 = 축척 2 → 1:2)";
  }
  CAD.frameScaleLabel = scaleLabel;
})();
