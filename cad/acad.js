// =============================================
// 오토캐드식 명령·단축키
// - LIMITS(도면 한계) · ZOOM(A 전체 / E 범위 / W 창 / P 이전) · PAN · ID · AREA · LIST · MATCHPROP · REGEN · LAYER · OSNAP
// - 복사/붙여넣기(Ctrl+C/V), 명령어 별칭(acad.pgp 기본값) 더하기, 단축키 표
// =============================================
(function () {
  const S = CAD.state, V = CAD._v2d, T = CAD.TOOLS;
  const msg = function (s) { CAD.message(s); };
  const f = function (v) { return CAD.fmt(v); };

  // ---------- 보기(줌) ----------
  const history = [];
  function saveView() {
    history.push({ cx: CAD.view.cx, cy: CAD.view.cy, scale: CAD.view.scale });
    if (history.length > 30) history.shift();
  }
  function fitBox(b, k) {
    const sz = CAD.canvasSize(), w = Math.max(b[2] - b[0], 1e-6), h = Math.max(b[3] - b[1], 1e-6);
    saveView();
    CAD.view.cx = (b[0] + b[2]) / 2;
    CAD.view.cy = (b[1] + b[3]) / 2;
    CAD.view.scale = Math.min((sz[0] * (k || 0.92)) / w, (sz[1] * (k || 0.92)) / h);
    CAD.draw();
  }
  // 전체(A): 도면 한계와 그린 것 모두 보이게
  function zoomAll() {
    const ex = CAD.extents(S.doc.entities.filter(CAD.layerVisible));
    const L = S.doc.limits;
    let b = L ? L.slice() : ex;
    if (L && ex) b = [Math.min(L[0], ex[0]), Math.min(L[1], ex[1]), Math.max(L[2], ex[2]), Math.max(L[3], ex[3])];
    if (!b) { saveView(); CAD.zoomExtents(); return; }
    fitBox(b);
  }
  function zoomExt() { saveView(); CAD.zoomExtents(); }
  function zoomPrev() {
    const v = history.pop();
    if (!v) { msg("이전 화면이 없어요"); return; }
    Object.assign(CAD.view, v);
    CAD.draw();
  }
  CAD.zoomAll = zoomAll;
  CAD.zoomPrevious = zoomPrev;

  function box(p, q) { return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; }
  function rectPreview(p, c) { return { type: "polyline", pts: [[p[0], p[1]], [c.x, p[1]], [c.x, c.y], [p[0], c.y]], closed: true }; }

  T.zoom = {
    label: "줌", alias: ["Z", "ZOOM"], noRepeat: true,
    start: function () { return { name: "zoom", pts: [], prompt: "줌: A=전체(도면 한계까지) · E=그린 것 전체 · W=창 · P=이전 — 또는 창의 첫 구석" }; },
    keyword: function (t, up) {
      if (up === "A" || up === "ALL") { zoomAll(); t.done = true; V.endTool(); return true; }
      if (up === "E" || up === "EXTENTS") { zoomExt(); V.endTool(); return true; }
      if (up === "P" || up === "PREVIOUS") { zoomPrev(); V.endTool(); return true; }
      if (up === "W" || up === "WINDOW") { t.prompt = "창의 첫 구석"; return true; }
      return false;
    },
    number: function (t, n) {
      if (!(n > 0)) return false;
      saveView(); CAD.view.scale *= n; CAD.draw(); V.endTool(); return true; // 2 = 2배 확대
    },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length === 1) { t.prompt = "창의 반대 구석"; return; }
      fitBox(box(t.pts[0], t.pts[1]), 0.98);
      V.endTool();
    },
    preview: function (t, c) { return t.pts.length === 1 ? rectPreview(t.pts[0], c) : null; },
  };

  T.pan = {
    label: "화면 이동", alias: ["P", "PAN"], noRepeat: true,
    start: function () { return { name: "pan", pts: [], prompt: "화면 이동: 잡을 점 → 옮길 점 (손가락 두 개로 끌어도 돼요)" }; },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length === 1) { t.prompt = "옮길 점"; return; }
      saveView();
      CAD.view.cx -= t.pts[1][0] - t.pts[0][0];
      CAD.view.cy -= t.pts[1][1] - t.pts[0][1];
      CAD.draw();
      V.endTool();
    },
    preview: function (t, c) { return t.pts.length === 1 ? { type: "rubber", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y } : null; },
  };

  // ---------- 도면 한계 LIMITS ----------
  function limPrompt(step) {
    const L = S.doc.limits || [0, 0, 420, 297];
    return step === 0
      ? "도면 한계: 왼쪽 아래 구석 <" + f(L[0]) + "," + f(L[1]) + "> (ON/OFF = 테두리 보이기/숨기기, 확인 = 그대로)"
      : "오른쪽 위 구석 <" + f(L[2]) + "," + f(L[3]) + "> (예: 297,210 = A4 가로)";
  }
  function setLimits(L) {
    CAD.checkpoint();
    S.doc.limits = [Math.min(L[0], L[2]), Math.min(L[1], L[3]), Math.max(L[0], L[2]), Math.max(L[1], L[3])];
    S.doc.limitsHidden = false;
    CAD.changed();
    msg("도면 한계 " + f(S.doc.limits[2] - S.doc.limits[0]) + " × " + f(S.doc.limits[3] - S.doc.limits[1]) + " · Z → A 로 전체 보기");
  }
  CAD.setLimits = setLimits;
  T.limits = {
    label: "도면 한계", alias: ["LIMITS", "LIM"],
    start: function () { return { name: "limits", pts: [], prompt: limPrompt(0) }; },
    keyword: function (t, up) {
      if (up !== "ON" && up !== "OFF") return false;
      CAD.checkpoint();
      S.doc.limitsHidden = up === "OFF";
      CAD.changed();
      t.done = true;
      V.endTool();
      return true;
    },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length === 1) { t.prompt = limPrompt(1); return; }
      setLimits([t.pts[0][0], t.pts[0][1], t.pts[1][0], t.pts[1][1]]);
      t.done = true;
      V.endTool();
    },
    finish: function (t) {
      if (t.done) return;
      const L = S.doc.limits || [0, 0, 420, 297];
      if (!t.pts.length) { t.pts.push([L[0], L[1]]); t.prompt = limPrompt(1); return "keep"; } // 기본값 받아들임
      setLimits([t.pts[0][0], t.pts[0][1], L[2], L[3]]);
    },
    preview: function (t, c) { return t.pts.length === 1 ? rectPreview(t.pts[0], c) : null; },
  };

  // ---------- 조회 ----------
  T.id = {
    label: "좌표 보기", alias: ["ID"],
    start: function () { return { name: "id", prompt: "좌표를 볼 점" }; },
    point: function (t, p) { msg("X = " + f(p[0]) + "   Y = " + f(p[1])); V.endTool(); },
  };
  T.area = {
    label: "면적", alias: ["AA", "AREA"],
    start: function () { return { name: "area", pts: [], prompt: "면적: 꼭짓점들을 차례로 누르고 확인 (O = 도형 하나 고르기)" }; },
    keyword: function (t, up) { if (up === "O" || up === "OBJECT") { t.obj = true; t.prompt = "면적을 잴 닫힌 도형을 누르세요"; return true; } return false; },
    point: function (t, p, sx, sy) {
      if (t.obj) {
        const e = sx == null ? null : V.pick(sx, sy);
        if (!e) return;
        const m = CAD.measure(e);
        msg(m.area != null ? "면적 " + f(m.area) + " mm²" + (m.perimeter != null ? " · 둘레 " + f(m.perimeter) + " mm" : "") : "닫힌 도형이 아니에요");
        t.done = true; V.endTool();
        return;
      }
      t.pts.push(p);
    },
    finish: function (t) {
      if (t.done || t.pts.length < 3) return;
      let A = 0, P = 0;
      t.pts.forEach(function (a, i) {
        const b = t.pts[(i + 1) % t.pts.length];
        A += (a[0] * b[1] - b[0] * a[1]) / 2;
        P += Math.hypot(b[0] - a[0], b[1] - a[1]);
      });
      msg("면적 " + f(Math.abs(A)) + " mm² · 둘레 " + f(P) + " mm");
    },
    preview: function (t, c) { return t.pts.length ? { type: "polyline", pts: t.pts.concat([[c.x, c.y]]), closed: t.pts.length > 1 } : null; },
  };
  function describe(e) {
    const keys = Object.keys(e).filter(function (k) { return k !== "id" && k !== "pts" && k !== "loops" && k !== "bulges"; });
    const m = CAD.measure(e) || {};
    const parts = keys.map(function (k) { const v = e[k]; return k + "=" + (typeof v === "number" ? f(v) : Array.isArray(v) ? "[" + v.map(f).join(",") + "]" : v); });
    if (m.length != null) parts.push("길이=" + f(m.length));
    if (m.area != null) parts.push("면적=" + f(m.area));
    return "#" + e.id + " " + parts.join(" · ");
  }
  T.list = {
    label: "정보", alias: ["LI", "LIST", "LS"],
    start: function () {
      const t = { name: "list", prompt: "정보를 볼 도형을 누르고 확인" };
      if (S.selection.size) t.pending = true; else t.picking = true;
      return t;
    },
    afterPick: function (t) {
      const list = V.selected();
      msg(list.slice(0, 3).map(describe).join("\n") + (list.length > 3 ? "\n… 외 " + (list.length - 3) + "개" : ""));
      V.endTool();
      return true;
    },
  };

  // ---------- 속성 복사 MATCHPROP ----------
  const MATCH = ["layer", "color", "lw", "height", "z", "mat", "eps", "k", "mu"];
  T.matchprop = {
    label: "속성 복사", alias: ["MA", "MATCHPROP", "PAINTER"],
    start: function () { return { name: "matchprop", src: null, prompt: "속성(층·두께·재질)을 가져올 도형을 누르세요" }; },
    point: function (t, p, sx, sy) {
      const e = sx == null ? null : V.pick(sx, sy);
      if (!e) return;
      if (!t.src) { t.src = e; t.prompt = "속성을 입힐 도형들을 누르세요 (확인 = 끝)"; return; }
      CAD.checkpoint();
      MATCH.forEach(function (k) { if (t.src[k] !== undefined) e[k] = t.src[k]; else if (k !== "layer") delete e[k]; });
      CAD.changed();
    },
  };

  // ---------- 복사·붙여넣기 ----------
  let clip = null;
  function copyClip(cut) {
    const list = V.selected();
    if (!list.length) { msg("복사할 도형을 먼저 고르세요"); return; }
    const ex = CAD.extents(list);
    clip = { base: [ex[0], ex[1]], ents: JSON.parse(JSON.stringify(list)) };
    if (cut) CAD.eraseSelection();
    msg(list.length + "개 " + (cut ? "잘라 냄" : "복사함") + " · Ctrl+V 로 붙여넣기");
  }
  CAD.copyClip = copyClip;
  T.paste = {
    label: "붙여넣기", alias: ["PASTECLIP", "PASTE"], noRepeat: true,
    start: function () { return { name: "paste", prompt: clip ? "붙여 넣을 위치 (왼쪽 아래 기준)" : "복사한 것이 없어요 (Ctrl+C 먼저)" }; },
    point: function (t, p) {
      if (!clip) return;
      CAD.checkpoint();
      S.selection.clear();
      clip.ents.forEach(function (src) {
        const k = CAD.clone(src);
        CAD.move([k], p[0] - clip.base[0], p[1] - clip.base[1]);
        S.doc.entities.push(k);
        S.selection.add(k.id);
      });
      CAD.changed();
      V.endTool();
    },
  };

  // ---------- 화면·창 열기 ----------
  T.regen = {
    label: "다시 그리기", alias: ["RE", "REGEN", "R", "REDRAW", "RA"], noRepeat: true,
    start: function () { setTimeout(function () { CAD.draw(); V.endTool(); }); return { name: "regen", prompt: "" }; },
  };
  function opener(name, label, alias, fn) {
    T[name] = { label: label, alias: alias, noRepeat: true, start: function () { setTimeout(function () { V.endTool(); fn(); }); return { name: name, prompt: "" }; } };
  }
  const click = function (id) { return function () { const b = document.getElementById(id); if (b) b.click(); }; };
  opener("layer", "도면층 특성 관리자", ["LA", "LAYER"], function () { CAD.showLayerManager(); });
  opener("osnap", "점 잡기 설정", ["OS", "OSNAP", "SE", "DS", "DSETTINGS"], click("btn-snaps"));
  opener("props", "속성 창", ["PR", "PROPERTIES", "CH", "MO", "PROPS"], click("props-toggle"));
  opener("lwt", "선 굵기 보기", ["LWT", "LWDISPLAY", "LW", "LWEIGHT"], function () { CAD.toggleOpt("lwt", true); });
  opener("keys", "단축키", ["?", "HELP", "KEYS", "단축키"], function () { showKeys(); });

  // ---------- 오토캐드 기본 별칭 더하기 (acad.pgp) ----------
  const MORE = {
    line: ["LINE"], circle: ["CIRCLE"], arc: ["ARC"], rect: ["RECTANGLE"], text: ["TEXT", "MTEXT", "DTEXT"],
    dim: ["DIMLINEAR", "DIMALIGNED", "DIMHOR", "DIMVER"], dimr: ["DIMRADIUS", "DIMDIAMETER", "DRA", "DDI", "DIMRAD", "DIMDIA"],
    move: ["MOVE"], copy: ["COPY"], rotate: ["ROTATE"], scale: ["SCALE"], mirror: ["MIRROR"], offset: ["OFFSET"],
    fillet: ["FILLET"], join: ["JOIN"], dist: ["DISTANCE", "DIST"], ellipse: ["ELLIPSE"], hatch: ["HATCH", "BHATCH"],
    leader: ["QLEADER", "LEAD"], dimang: ["DIMANGULAR"], polygon: ["POLYGON"], spline: ["SPLINE"],
  };
  Object.keys(MORE).forEach(function (k) {
    if (!T[k]) return;
    T[k].alias = (T[k].alias || []).concat(MORE[k].filter(function (a) { return (T[k].alias || []).indexOf(a) < 0; }));
  });

  // ---------- 단축키 표 ----------
  const KEYS = [
    ["Enter / Space", "명령 끝내기 · 빈 칸이면 마지막 명령 다시"],
    ["Esc", "취소"],
    ["Delete", "고른 도형 지우기 (E)"],
    ["F3", "점 잡기(OSNAP) 켜기/끄기"],
    ["F7", "격자 보이기"],
    ["F8", "직교(ORTHO)"],
    ["F9", "격자 스냅(SNAP)"],
    ["F10", "극좌표 추적(POLAR)"],
    ["F12", "동적 입력(커서 옆 길이·각도)"],
    ["Ctrl+Z / Ctrl+Y", "되돌리기 / 다시"],
    ["Ctrl+A", "모두 고르기"],
    ["Ctrl+C / Ctrl+X / Ctrl+V", "복사 / 잘라내기 / 붙여넣기"],
  ];
  function showKeys() {
    let el = document.getElementById("keys-sheet");
    if (!el) {
      el = document.createElement("aside");
      el.id = "keys-sheet";
      el.className = "sheet menu";
      document.body.appendChild(el);
    }
    const rows = Object.keys(T).filter(function (k) { return k !== "select" && (T[k].alias || []).length; }).map(function (k) {
      return "<tr><td>" + T[k].label + "</td><td><code>" + T[k].alias.join("</code> <code>") + "</code></td></tr>";
    }).join("");
    el.innerHTML = '<div class="sheet-head"><b>오토캐드 명령어·단축키</b><button type="button" class="ghost" data-close>닫기</button></div>' +
      '<div class="menu-body keys"><h3>자주 쓰는 순서 예</h3><p><code>LIMITS</code> → <code>0,0</code> → <code>297,210</code> → <code>Z</code> → <code>A</code> (A4 용지 크기로 도면 한계 정하고 전체 보기)</p>' +
      "<h3>키</h3><table>" + KEYS.map(function (r) { return "<tr><td><kbd>" + r[0] + "</kbd></td><td>" + r[1] + "</td></tr>"; }).join("") + "</table>" +
      "<h3>명령어 (명령 칸에 치고 Enter·Space)</h3><table>" + rows + "</table>" +
      "<h3>좌표 넣기</h3><p><code>100,50</code> 절대 좌표 · <code>@30,0</code> 마지막 점에서 상대 · <code>@50&lt;30</code> 길이 50, 각도 30° · 숫자만 = 커서 방향으로 그 길이</p></div>";
    el.hidden = false;
    el.querySelector("[data-close]").addEventListener("click", function () { el.hidden = true; });
  }
  CAD.showKeys = showKeys;

  // ── 오른쪽 클릭 바로 가기 메뉴 (컴퓨터) ──
  let ctxEl = null;
  function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
  function showCtx(x, y) {
    closeCtx();
    const items = [];
    const cur = CAD.currentTool(), last = CAD.lastCommand();
    const busy = cur && cur.name !== "select";
    if (busy) {
      items.push(["확인 (Enter)", function () { CAD.confirm(); }]);
      items.push(["취소 (Esc)", function () { CAD.cancel(); }]);
    } else {
      if (last && T[last]) items.push(["반복: " + (T[last].label || last), function () { CAD.setTool(last); }]);
      if (S.selection.size) {
        [["move", "이동"], ["copy", "복사"], ["rotate", "회전"], ["mirror", "대칭"], ["block", "블록 만들기"]].forEach(function (a) {
          if (T[a[0]]) items.push([a[1], function () { CAD.setTool(a[0]); }]);
        });
        items.push(["지우기 (Del)", function () { CAD.eraseSelection(); }]);
        items.push(["선택 해제", function () { CAD.cancel(); }]);
      }
    }
    items.push(null);
    items.push(["전체 보기 (Z A)", function () { zoomAll(); }]);
    items.push(["이전 화면 (Z P)", function () { zoomPrev(); }]);
    items.push(["되돌리기 (Ctrl+Z)", function () { CAD.undo(); }]);
    items.push(["다시 하기 (Ctrl+Y)", function () { CAD.redo(); }]);
    ctxEl = document.createElement("div");
    ctxEl.className = "ctx-menu";
    items.forEach(function (it) {
      if (!it) { const hr = document.createElement("hr"); ctxEl.appendChild(hr); return; }
      const b = document.createElement("button");
      b.type = "button"; b.textContent = it[0];
      b.addEventListener("click", function () { closeCtx(); it[1](); });
      ctxEl.appendChild(b);
    });
    document.body.appendChild(ctxEl);
    const w = ctxEl.offsetWidth, h = ctxEl.offsetHeight;
    ctxEl.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + "px";
    ctxEl.style.top = Math.max(4, Math.min(y, innerHeight - h - 4)) + "px";
  }
  CAD.showContextMenu = showCtx;
  document.addEventListener("cad-context", function (ev) { showCtx(ev.detail.x, ev.detail.y); });
  document.addEventListener("pointerdown", function (ev) { if (ctxEl && !ctxEl.contains(ev.target)) closeCtx(); }, true);
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") closeCtx(); });
})();
