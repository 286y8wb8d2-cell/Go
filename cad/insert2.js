// 삽입·주석 탭 더하기 (오토캐드 2017처럼)
// 그림 부착(IMAGEATTACH) · 하이퍼링크(HYPERLINK, Ctrl+클릭으로 열기) · 필드(FIELD: {날짜} 등)
// 블록 속성(ATTDEF·ATTEDIT) · 데이터 추출(DATAEXTRACTION: 블록 개수 표) · 가리기(WIPEOUT)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  const str = function (v) { return v === undefined || v === null ? "" : String(v); };
  const D2R = Math.PI / 180;

  // ---------- 그림 (래스터 이미지) ----------
  // x,y: 왼쪽 아래 · w,h: 도면 mm 크기 · rot: 각도 · src: JPEG data URL · pw,ph: 그림 픽셀
  function imgCorners(e) {
    const a = (e.rot || 0) * D2R, c = Math.cos(a), s = Math.sin(a);
    return [[0, 0], [e.w, 0], [e.w, e.h], [0, e.h]].map(function (v) { return [e.x + v[0] * c - v[1] * s, e.y + v[0] * s + v[1] * c]; });
  }
  CAD.registerShape("image", {
    anno: true,
    fields: ["x", "y", "w", "h", "rot"],
    defaults: { rot: 0 },
    normalize: function (src, e) {
      if (!(e.w > 0) || !(e.h > 0)) throw new Error("그림 크기는 0보다 커야 함");
      e.src = /^data:image\/jpeg;base64,/.test(str(src.src)) ? src.src : "";
      e.pw = Number(src.pw) > 0 ? Math.round(src.pw) : 1;
      e.ph = Number(src.ph) > 0 ? Math.round(src.ph) : 1;
      if (src.name) e.name = str(src.name).slice(0, 80);
      if (!e.rot) e.rot = 0;
    },
    closed: function () { return true; },
    outline: function (e) { return imgCorners(e); },
    snap: function (e, p) { imgCorners(e).forEach(function (q) { p(q[0], q[1], "end"); }); },
    transform: function (e, tp, scale) {
      const o = tp(e.x, e.y), d = tp(e.x + Math.cos((e.rot || 0) * D2R), e.y + Math.sin((e.rot || 0) * D2R));
      e.x = o[0]; e.y = o[1];
      e.rot = Math.atan2(d[1] - o[1], d[0] - o[0]) / D2R;
      if (scale) { e.w *= scale.s; e.h *= scale.s; }
    },
    measure: function (e) { return { 그림: e.name || "그림", 크기: CAD.fmt(e.w) + " × " + CAD.fmt(e.h) }; },
    // DXF·인쇄용 테두리 (그림 자체는 화면·PDF에서만)
    prims: function (e) { return { lines: S.doc.imageFrame === false ? [] : [{ pts: imgCorners(e), closed: true, thin: true }] }; },
  });
  const imgCache = new Map();
  function imgOf(e) {
    const key = e.src.length + ":" + e.src.slice(-48);
    let im = imgCache.get(key);
    if (!im) {
      im = new Image();
      im.onload = function () { if (CAD.draw) CAD.draw(); };
      im.src = e.src;
      imgCache.set(key, im);
    }
    return im;
  }
  CAD.drawImageEnt = function (c, e, tS, scale, selected) {
    if (!e.src) return false;
    const im = imgOf(e), p = tS(e.x, e.y);
    c.save();
    c.translate(p[0], p[1]);
    c.rotate(-(e.rot || 0) * D2R);
    if (im.complete && im.naturalWidth) c.drawImage(im, 0, -e.h * scale, e.w * scale, e.h * scale);
    if (selected || S.doc.imageFrame !== false) {
      c.setLineDash(selected ? [6, 4] : []);
      c.lineWidth = selected ? 2 : 1;
      c.strokeRect(0, -e.h * scale, e.w * scale, e.h * scale);
    }
    c.restore();
    return true;
  };
  // PDF에 넣을 JPEG 바이트
  CAD.imageJpeg = function (e) {
    if (!e.src) return null;
    const bin = atob(e.src.split(",")[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { w: e.pw, h: e.ph, data: bytes };
  };
  // 파일 → 줄인 JPEG (긴 쪽 1600px, 저장 공간 아끼기)
  function loadImageFile(file, cb) {
    const r = new FileReader();
    r.onload = function () {
      const im = new Image();
      im.onload = function () {
        const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
        const cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(im.naturalWidth * k)); cv.height = Math.max(1, Math.round(im.naturalHeight * k));
        const cx = cv.getContext("2d");
        cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
        cx.drawImage(im, 0, 0, cv.width, cv.height);
        cb({ src: cv.toDataURL("image/jpeg", 0.82), pw: cv.width, ph: cv.height, name: file.name });
      };
      im.onerror = function () { CAD.message("그림 파일을 읽을 수 없어요 (JPG·PNG·GIF·WEBP)"); };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  }
  CAD.loadImageFile = loadImageFile;

  if (!T || !V) return;
  const msg = function (s) { CAD.message(s); };

  let pendingImg = null;
  T.imageattach = {
    label: "그림 부착", alias: ["IMAGEATTACH", "IAT", "ATTACH", "IMAGE", "그림"], noRepeat: true,
    start: function () {
      setTimeout(function () {
        V.endTool();
        const inp = document.createElement("input");
        inp.type = "file"; inp.accept = "image/*";
        inp.addEventListener("change", function () {
          const f = inp.files && inp.files[0];
          if (!f) return;
          loadImageFile(f, function (img) { pendingImg = img; CAD.setTool("imageplace"); });
        });
        inp.click();
      });
      return { name: "imageattach", prompt: "" };
    },
  };
  CAD.attachImage = function (img) { pendingImg = img; CAD.setTool("imageplace"); };
  T.imageplace = {
    label: "그림 놓기", alias: [],
    start: function () { return { name: "imageplace", prompt: pendingImg ? "그림 왼쪽 아래 점" : "먼저 그림을 고르세요 (IMAGEATTACH)" }; },
    point: function (t, p) {
      if (!pendingImg) return;
      if (!t.at) { t.at = p; t.prompt = "오른쪽 끝 점 또는 숫자(가로 길이 mm)"; return; }
      T.imageplace.place(t, Math.max(Math.abs(p[0] - t.at[0]), 1e-3));
    },
    number: function (t, n) { if (!t.at || !(n > 0)) return false; T.imageplace.place(t, n); return true; },
    place: function (t, w) {
      CAD.add(Object.assign({ type: "image", x: t.at[0], y: t.at[1], w: w, h: (w * pendingImg.ph) / pendingImg.pw, rot: 0 }, pendingImg));
      msg("그림을 넣었어요 — 맨 뒤로(SENDTOBACK) 보내면 위에 따라 그리기 좋아요");
      pendingImg = null;
      V.endTool();
    },
    preview: function (t, c) {
      if (!pendingImg || !t.at) return null;
      const w = Math.max(Math.abs(c.x - t.at[0]), 1e-3);
      return { type: "rect", x: t.at[0], y: t.at[1], w: w, h: (w * pendingImg.ph) / pendingImg.pw };
    },
  };
  T.imageframe = {
    label: "그림 테두리 켜기·끄기", alias: ["IMAGEFRAME", "FRAMES"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); S.doc.imageFrame = S.doc.imageFrame === false; CAD.changed(); msg("그림·가리기 테두리 " + (S.doc.imageFrame === false ? "끔" : "켬")); }); return { name: "imageframe", prompt: "" }; },
  };

  // ---------- 가리기 (WIPEOUT): 뒤에 있는 것을 바탕색으로 덮음 ----------
  CAD.registerShape("wipeout", {
    anno: true,
    fields: [],
    normalize: function (src, e) { e.pts = CAD.pts2(src.pts, "가리기"); if (e.pts.length < 3) throw new Error("가리기는 점이 3개 이상 필요"); },
    closed: function () { return true; },
    outline: function (e) { return e.pts; },
    snap: function (e, p) { e.pts.forEach(function (q) { p(q[0], q[1], "end"); }); },
    measure: function (e) { return { 가리기: e.pts.length + "점" }; },
    prims: function (e) {
      return { lines: S.doc.imageFrame === false ? [] : [{ pts: e.pts, closed: true, thin: true }], fills: [{ pts: e.pts, bg: true }] };
    },
  });
  T.wipeout = {
    label: "가리기", alias: ["WIPEOUT", "WO", "가리기"],
    start: function () { return { name: "wipeout", pts: [], prompt: "가릴 영역의 첫 점 (F = 테두리 켜기·끄기)" }; },
    point: function (t, p) { t.pts.push(p); t.prompt = "다음 점 (Enter = 닫고 끝)"; },
    keyword: function (t, up) { if (up !== "F") return false; S.doc.imageFrame = S.doc.imageFrame === false; CAD.changed(); t.prompt = "테두리 " + (S.doc.imageFrame === false ? "끔" : "켬") + " — " + t.prompt; return true; },
    finish: function (t) {
      if (t.pts.length >= 3) { CAD.add({ type: "wipeout", pts: t.pts }); msg("가리기를 넣었어요 — 위에 글자를 쓰면 뒤 선이 가려져요"); }
    },
    preview: function (t, c) { return t.pts.length ? { type: "polyline", pts: t.pts.concat([[c.x, c.y]]), closed: t.pts.length >= 2 } : null; },
  };

  // ---------- 하이퍼링크 ----------
  T.hyperlink = {
    label: "하이퍼링크", alias: ["HYPERLINK", "링크"],
    start: function () {
      const t = { name: "hyperlink", prompt: "링크를 달 도형을 고르고 확인 (Enter)" };
      if (S.selection.size) t.pending = true; else t.picking = true;
      return t;
    },
    afterPick: function (t) {
      t.list = V.selected();
      if (!t.list.length) return false;
      t.picking = false;
      const u = t.list[0].url;
      t.prompt = "주소를 입력하세요 (https://… · 비우고 Enter = 링크 지우기)" + (u ? " · 지금: " + u : "");
      V.setPrompt(t.prompt);
      return true;
    },
    text: function (t, s) {
      if (!t.list) return false;
      const u = s.trim();
      if (u && !/^(https?:\/\/|mailto:)/i.test(u)) { t.prompt = "https:// 로 시작하는 주소를 넣어 주세요"; return true; }
      CAD.checkpoint();
      t.list.forEach(function (e) { if (u) e.url = u; else delete e.url; });
      CAD.changed();
      msg(u ? t.list.length + "개에 링크를 달았어요 — Ctrl(⌘)+클릭으로 열려요" : "링크를 지웠어요");
      V.endTool();
      return true;
    },
    finish: function (t) {
      if (!t.list) return;
      CAD.checkpoint();
      t.list.forEach(function (e) { delete e.url; });
      CAD.changed(); msg("링크를 지웠어요");
    },
  };
  // Ctrl(⌘)+클릭: 링크 열기
  document.addEventListener("pointerdown", function (ev) {
    const cv = document.getElementById("cad-canvas");
    if (ev.target !== cv || !(ev.ctrlKey || ev.metaKey)) return;
    const r = cv.getBoundingClientRect(), e = V.pick(ev.clientX - r.left, ev.clientY - r.top);
    if (e && e.url) { ev.preventDefault(); ev.stopPropagation(); window.open(e.url, "_blank", "noopener"); }
  }, true);
  // 링크 있는 도형을 고르면 알려 줌
  let lastUrlId = null;
  document.addEventListener("cad-changed", function () {
    if (S.selection.size !== 1) { lastUrlId = null; return; }
    const id = S.selection.values().next().value;
    if (id === lastUrlId) return;
    const e = S.doc.entities.find(function (x) { return x.id === id; });
    lastUrlId = id;
    if (e && e.url) msg("링크: " + e.url + " (Ctrl·⌘+클릭으로 열기)");
  });

  // ---------- 필드: 글자 안의 {날짜} 등을 그릴 때 바꿈 ----------
  const FIELDS = [
    ["날짜", function () { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }],
    ["시각", function () { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); }],
    ["도면이름", function () { return S.doc.name || "도면"; }],
    ["도면번호", function () { return (S.doc.meta || {}).number || "-"; }],
    ["재질", function () { return (S.doc.meta || {}).material || "-"; }],
    ["작성자", function () { return (S.doc.meta || {}).author || "-"; }],
    ["도형수", function () { return String(S.doc.entities.length); }],
  ];
  CAD.FIELDS = FIELDS;
  CAD.fieldText = function (t) {
    if (t.indexOf("{") < 0) return t;
    return t.replace(/\{([^{}]{1,10})\}/g, function (all, k) { const f = FIELDS.find(function (x) { return x[0] === k; }); return f ? f[1]() : all; });
  };
  T.field = {
    label: "필드", alias: ["FIELD", "필드"],
    start: function () { return { name: "field", prompt: "넣을 필드 번호: " + FIELDS.map(function (f, i) { return (i + 1) + " " + f[0]; }).join(" · ") }; },
    number: function (t, n) {
      const f = FIELDS[Math.round(n) - 1];
      if (!f) return false;
      t.f = f[0]; t.prompt = "{" + f[0] + "} 놓을 곳 (지금 값: " + f[1]() + ")";
      return true;
    },
    point: function (t, p) {
      if (!t.f) { t.prompt = "먼저 번호를 입력하세요 — " + T.field.start().prompt; return; }
      CAD.add({ type: "text", x: p[0], y: p[1], text: "{" + t.f + "}", size: CAD.opts.textSize });
      msg("필드를 넣었어요 — 값이 바뀌면 글자도 저절로 바뀌어요");
      V.endTool();
    },
  };

  // ---------- 블록 속성 ----------
  // attdef: x,y,size · tag(이름표) · prompt(물어볼 말) · def(기본값). 블록 안에 넣으면 블록을 넣을 때마다 값을 적음
  CAD.registerShape("attdef", {
    anno: true,
    fields: ["x", "y", "size"],
    defaults: { size: 3.5 },
    normalize: function (src, e) {
      e.tag = str(src.tag).trim().toUpperCase().replace(/\s+/g, "_").slice(0, 30) || "TAG";
      e.prompt = str(src.prompt).slice(0, 80) || e.tag;
      e.def = str(src.def).slice(0, 200);
      if (!(e.size > 0)) e.size = 3.5;
    },
    closed: function () { return false; },
    outline: function (e) { const w = e.tag.length * e.size * 0.62; return [[e.x, e.y], [e.x + w, e.y], [e.x + w, e.y + e.size], [e.x, e.y + e.size]]; },
    distance: function (e, x, y) { const w = e.tag.length * e.size * 0.62; return x >= e.x && x <= e.x + w && y >= e.y && y <= e.y + e.size ? 0 : Infinity; },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    measure: function (e) { return { 속성: e.tag, 질문: e.prompt, 기본값: e.def }; },
    prims: function (e) { return { texts: [{ x: e.x, y: e.y, size: e.size, text: e.tag, angle: 0 }] }; },
  });
  T.attdef = {
    label: "속성 정의", alias: ["ATTDEF", "ATT", "속성정의"],
    start: function () { return { name: "attdef", step: 0, prompt: "속성 이름표 (예: 품번, 도면번호)" }; },
    text: function (t, s) {
      if (t.step === 0) { if (!s.trim()) return true; t.tag = s.trim(); t.step = 1; t.prompt = "넣을 때 물어볼 말 (Enter = '" + t.tag + "')"; return true; }
      if (t.step === 1) { t.ask = s.trim() || t.tag; t.step = 2; t.prompt = "기본값 (Enter = 없음)"; return true; }
      if (t.step === 2) { t.def = s; t.step = 3; t.prompt = "놓을 곳"; return true; }
      return false;
    },
    finish: function (t) {
      if (t.step === 1) { t.ask = t.tag; t.step = 2; t.prompt = "기본값 (Enter = 없음)"; return "keep"; }
      if (t.step === 2) { t.def = ""; t.step = 3; t.prompt = "놓을 곳"; return "keep"; }
    },
    point: function (t, p) {
      if (t.step < 3) { msg("먼저 이름표를 입력하세요"); return; }
      CAD.add({ type: "attdef", x: p[0], y: p[1], tag: t.tag, prompt: t.ask, def: t.def, size: CAD.opts.textSize * 0.35 });
      msg("속성 '" + t.tag + "'을 넣었어요 — 다른 도형과 함께 블록(B)으로 만들면 넣을 때마다 값을 물어봐요");
      V.endTool();
    },
  };
  function attdefsOf(name) {
    const b = (S.doc.blocks || {})[name];
    return b ? b.ents.filter(function (c) { return c.type === "attdef"; }) : [];
  }
  CAD.blockAttdefs = attdefsOf;
  // 속성 값 적기 창
  let ad = null;
  function editAttrs(ins, isNew) {
    const defs = attdefsOf(ins.name);
    if (!defs.length) { msg("이 블록에는 속성이 없어요 (ATTDEF로 만들어요)"); return false; }
    if (!ad) {
      ad = CAD.makeDialog("attr-dlg", "블록 속성 값", '<div data-a="rows"></div><div class="ds-btns"><button type="button" class="primary" data-a="ok">확인</button></div>');
      ad.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); ad.querySelector('[data-a="ok"]').click(); } });
      ad.querySelector('[data-a="ok"]').addEventListener("click", function () {
        const e = ad._ins, vals = {};
        ad.querySelectorAll("[data-tag]").forEach(function (i) { vals[i.dataset.tag] = i.value; });
        if (!ad._new) CAD.checkpoint();
        e.attrs = vals;
        ad.hidden = true;
        CAD.changed();
        msg("속성 값을 적었어요");
      });
    }
    ad._ins = ins; ad._new = isNew;
    ad.querySelector('[data-a="rows"]').innerHTML = defs.map(function (d) {
      const v = ins.attrs && ins.attrs[d.tag] !== undefined ? ins.attrs[d.tag] : d.def;
      return '<label>' + d.prompt.replace(/[<>&]/g, "") + ' <input type="text" data-tag="' + d.tag + '" value="' + String(v).replace(/"/g, "&quot;") + '"></label>';
    }).join("");
    ad.hidden = false;
    setTimeout(function () { const f = ad.querySelector("input"); if (f) { f.focus(); f.select(); } });
    return true;
  }
  CAD.editAttrs = editAttrs;
  // 블록 넣기 뒤에 속성이 있으면 값을 물어봄
  if (T.insert) {
    const basePoint = T.insert.point;
    T.insert.point = function (t, p) {
      const n = S.doc.entities.length;
      basePoint.call(this, t, p);
      const e = S.doc.entities[S.doc.entities.length - 1];
      if (S.doc.entities.length > n && e.type === "insert" && attdefsOf(e.name).length) editAttrs(e, true);
    };
  }
  T.attedit = {
    label: "속성 편집", alias: ["ATTEDIT", "EATTEDIT", "ATE", "속성편집"],
    start: function () { return { name: "attedit", prompt: "속성이 있는 블록을 누르세요" }; },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e || e.type !== "insert") { msg("블록을 눌러 주세요"); return; }
      if (editAttrs(e, false)) V.endTool();
    },
  };

  // ---------- 데이터 추출: 블록 개수(와 속성 값) 표 ----------
  function extractRows() {
    const map = new Map(), tags = [];
    S.doc.entities.forEach(function (e) {
      if (e.type !== "insert" || e.frame) return;
      const at = e.attrs || {};
      Object.keys(at).forEach(function (k) { if (tags.indexOf(k) < 0) tags.push(k); });
      const key = e.name + "\u0000" + JSON.stringify(at);
      const r = map.get(key);
      if (r) r.n++; else map.set(key, { name: e.name, at: at, n: 1 });
    });
    const rows = Array.from(map.values()).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    return { tags: tags, rows: rows };
  }
  CAD.extractData = extractRows;
  T.dataextract = {
    label: "데이터 추출", alias: ["DATAEXTRACTION", "DX", "EATTEXT", "데이터추출"],
    start: function () {
      const d = extractRows();
      return { name: "dataextract", d: d, prompt: d.rows.length ? "블록 " + d.rows.length + "종류 · 표 놓을 곳 (왼쪽 위)" : "도면에 블록이 없어요 (블록넣기 I 뒤에 써요)" };
    },
    point: function (t, p) {
      const d = t.d;
      if (!d.rows.length) { V.endTool(); return; }
      const head = ["블록 이름", "개수"].concat(d.tags);
      const cells = [head].concat(d.rows.map(function (r) { return [r.name, String(r.n)].concat(d.tags.map(function (k) { return str(r.at[k]); })); }));
      const sz = CAD.opts.textSize * 0.35;
      CAD.add({ type: "table", x: p[0], y: p[1], rh: sz * 2.3, size: sz, cw: head.map(function (h, i) { return i === 0 ? sz * 12 : i === 1 ? sz * 5 : sz * 9; }), cells: cells });
      msg("블록 개수 표를 넣었어요");
      V.endTool();
    },
  };
})();
