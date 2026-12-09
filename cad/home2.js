// 홈 탭 더하기 (오토캐드 2017 홈 탭처럼)
// 도면층: 현재로 설정(LAYMCUR)·도면층 일치(LAYMCH)·끄기(LAYOFF)·분리(LAYISO)·분리 해제(LAYUNISO)·동결(LAYFRZ)·잠금(LAYLCK)·잠금 해제(LAYULK)·모두 켜기(LAYON)·모두 동결 해제(LAYTHW)
// 특성: 리본에서 색·선 종류·선 굵기 고르기 (고른 도형에 / 없으면 새 도형에)
// 그룹(GROUP·UNGROUP) · 클립보드(COPYCLIP·CUTCLIP) · 빠른 선택(QSELECT) · 계산기(QUICKCALC) · 그리기 순서(DRAWORDER)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  if (!T || !V) return;
  const msg = function (s) { CAD.message(s); };
  const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  // 고른 도형으로 하는 명령: 이미 골랐으면 바로, 아니면 고르고 Enter
  function selTool(name, label, alias, what, act) {
    return {
      label: label, alias: alias,
      start: function () {
        const t = { name: name, prompt: what + " 도형을 고르고 확인 (Enter)" };
        if (S.selection.size) t.pending = true; else t.picking = true;
        return t;
      },
      afterPick: function (t) {
        const list = V.selected();
        if (!list.length) return false;
        const r = act(list, t);
        if (r === "wait") return true;
        V.endTool();
        return true;
      },
    };
  }
  function layersOf(list) {
    const out = [];
    list.forEach(function (e) { if (out.indexOf(e.layer) < 0) out.push(e.layer); });
    return out;
  }
  function done(text) { CAD.changed(); msg(text); }

  // ---------- 도면층 도구 ----------
  T.laymcur = selTool("laymcur", "도면층 현재로 설정", ["LAYMCUR", "현재층"], "층을 현재로 만들", function (list) {
    S.doc.current = list[0].layer;
    S.selection.clear();
    done("현재 층: " + list[0].layer);
  });
  T.laymch = {
    label: "도면층 일치", alias: ["LAYMCH", "층일치"],
    start: function () {
      const t = { name: "laymch", prompt: "층을 바꿀 도형을 고르고 확인 (Enter)" };
      if (S.selection.size) t.pending = true; else t.picking = true;
      return t;
    },
    afterPick: function (t) {
      t.list = V.selected();
      if (!t.list.length) return false;
      t.picking = false; S.selection.clear(); CAD.changed();
      t.prompt = "목표 층의 도형을 누르세요"; V.setPrompt(t.prompt);
      return true;
    },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e) { msg("목표 층에 있는 도형을 눌러 주세요"); return; }
      CAD.checkpoint();
      t.list.forEach(function (x) { x.layer = e.layer; });
      done(t.list.length + "개를 '" + e.layer + "' 층으로 옮겼어요");
      V.endTool();
    },
  };
  function setFlag(list, flag, text) {
    const names = layersOf(list).filter(function (n) { return !(flag !== "locked" && n === S.doc.current); });
    if (!names.length) { msg("현재 층은 " + text + " 수 없어요. 다른 층을 현재로 바꾼 뒤 해 주세요"); return; }
    CAD.checkpoint();
    names.forEach(function (n) { const l = CAD.layerByName(n); if (l) l[flag] = true; });
    S.selection.clear();
    done("층 " + names.join(", ") + " " + text + "어요");
  }
  T.layoff = selTool("layoff", "도면층 끄기", ["LAYOFF", "층끄기"], "끌 층의", function (l) { setFlag(l, "hidden", "껐"); });
  T.layfrz = selTool("layfrz", "도면층 동결", ["LAYFRZ", "층동결"], "동결할 층의", function (l) { setFlag(l, "frozen", "동결했"); });
  T.laylck = selTool("laylck", "도면층 잠금", ["LAYLCK", "층잠금"], "잠글 층의", function (l) { setFlag(l, "locked", "잠갔"); });
  T.layulk = {
    label: "도면층 잠금 해제", alias: ["LAYULK", "잠금해제"],
    start: function () { return { name: "layulk", prompt: "잠긴 층의 도형을 누르세요" }; },
    point: function (t, p, sx, sy) {
      // 잠긴 도형은 고를 수 없으니 가장 가까운 도형을 직접 찾음
      const w = p, tol = 8 / V.scale();
      let best = null, bd = tol;
      S.doc.entities.forEach(function (e) { if (!CAD.layerVisible(e)) return; const d = CAD.distance(e, w[0], w[1]); if (d < bd) { bd = d; best = e; } });
      if (!best) { msg("도형을 눌러 주세요"); return; }
      const l = CAD.layerByName(best.layer);
      if (!l || !l.locked) { msg("'" + best.layer + "' 층은 잠겨 있지 않아요"); return; }
      CAD.checkpoint(); delete l.locked;
      done("층 '" + l.name + "' 잠금을 풀었어요");
      V.endTool();
    },
  };
  T.layiso = selTool("layiso", "도면층 분리", ["LAYISO", "층분리"], "남길 층의", function (list) {
    const keep = layersOf(list);
    CAD.checkpoint();
    const off = [];
    S.doc.layers.forEach(function (l) { if (keep.indexOf(l.name) < 0 && !l.hidden) { l.hidden = true; off.push(l.name); } });
    if (keep.indexOf(S.doc.current) < 0) S.doc.current = keep[0];
    S.doc.isoOff = off;
    S.selection.clear();
    done("층 " + keep.join(", ") + "만 보여요 (되돌리기: LAYUNISO)");
  });
  T.layuniso = {
    label: "도면층 분리 해제", alias: ["LAYUNISO", "분리해제"], noRepeat: true,
    start: function () {
      setTimeout(function () {
        V.endTool();
        const off = S.doc.isoOff || [];
        if (!off.length) { msg("분리한 층이 없어요"); return; }
        CAD.checkpoint();
        off.forEach(function (n) { const l = CAD.layerByName(n); if (l) delete l.hidden; });
        delete S.doc.isoOff;
        done("층 " + off.length + "개를 다시 켰어요");
      });
      return { name: "layuniso", prompt: "" };
    },
  };
  function allLayers(name, label, alias, flag, text) {
    return {
      label: label, alias: alias, noRepeat: true,
      start: function () {
        setTimeout(function () {
          V.endTool();
          CAD.checkpoint();
          let n = 0;
          S.doc.layers.forEach(function (l) { if (l[flag]) { delete l[flag]; n++; } });
          done(n ? "층 " + n + "개를 " + text : "이미 모두 " + text + " 있어요");
        });
        return { name: name, prompt: "" };
      },
    };
  }
  T.layon = allLayers("layon", "모든 도면층 켜기", ["LAYON", "모두켜기"], "hidden", "켰어요");
  T.laythw = allLayers("laythw", "모든 도면층 동결 해제", ["LAYTHW", "동결해제"], "frozen", "동결 해제했어요");

  // ---------- 그룹 ----------
  function nextGrp() {
    let m = 0;
    S.doc.entities.forEach(function (e) { if (e.grp > m) m = e.grp; });
    return m + 1;
  }
  T.group = selTool("group", "그룹", ["G", "GROUP", "그룹"], "묶을", function (list) {
    if (list.length < 2) { msg("2개 이상 골라 주세요"); return; }
    CAD.checkpoint();
    const g = nextGrp();
    list.forEach(function (e) { e.grp = g; });
    done(list.length + "개를 그룹으로 묶었어요 — 하나를 누르면 다 같이 골라져요");
  });
  T.ungroup = selTool("ungroup", "그룹 해제", ["UNGROUP", "UG", "그룹해제"], "그룹을 풀", function (list) {
    const gs = new Set(list.map(function (e) { return e.grp; }).filter(Boolean));
    if (!gs.size) { msg("그룹이 아니에요"); return; }
    CAD.checkpoint();
    S.doc.entities.forEach(function (e) { if (gs.has(e.grp)) delete e.grp; });
    S.selection.clear();
    done("그룹 " + gs.size + "개를 풀었어요");
  });
  CAD.groupPick = true;
  T.groupsel = {
    label: "그룹 선택 켜기·끄기", alias: ["PICKSTYLE", "그룹선택"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); CAD.groupPick = !CAD.groupPick; msg("그룹 선택 " + (CAD.groupPick ? "켬 (하나를 누르면 그룹 전체)" : "끔 (하나씩 고르기)")); }); return { name: "groupsel", prompt: "" }; },
  };
  // 고르기가 바뀌면 그룹 단위로 맞춤 (더한 도형의 그룹은 다 더하고, 뺀 도형의 그룹은 다 뺌)
  let prevSel = new Set(), shiftPick = false;
  // Shift+누르기로 뺄 때만 그룹째 빼고, 그냥 누르면 그룹째 고름 (오토캐드처럼)
  document.addEventListener("pointerdown", function (ev) { shiftPick = ev.shiftKey; }, true);
  document.addEventListener("cad-changed", function () {
    const sel = S.selection;
    if (CAD.groupPick) {
      const added = [], removed = [];
      sel.forEach(function (id) { if (!prevSel.has(id)) added.push(id); });
      prevSel.forEach(function (id) { if (!sel.has(id)) removed.push(id); });
      if (added.length || removed.length) {
        const byId = new Map(S.doc.entities.map(function (e) { return [e.id, e]; }));
        const addG = new Set(), remG = new Set();
        added.forEach(function (id) { const e = byId.get(id); if (e && e.grp) addG.add(e.grp); });
        removed.forEach(function (id) { const e = byId.get(id); if (e && e.grp) remG.add(e.grp); });
        if (sel.size && (addG.size || remG.size)) S.doc.entities.forEach(function (e) {
          if (remG.has(e.grp) && !addG.has(e.grp)) { if (shiftPick) sel.delete(e.id); else if (sel.has(e.id)) addG.add(e.grp); }
          else if (addG.has(e.grp) && CAD.layerVisible(e) && !CAD.layerLocked(e)) sel.add(e.id);
        });
      }
    }
    prevSel = new Set(sel);
  });

  // ---------- 클립보드 ----------
  T.copyclip = selTool("copyclip", "복사 (클립보드)", ["COPYCLIP", "복사하기"], "복사할", function () { CAD.copyClip(false); });
  T.cutclip = selTool("cutclip", "잘라내기", ["CUTCLIP", "잘라내기"], "잘라 낼", function () { CAD.copyClip(true); });

  // ---------- 그리기 순서 ----------
  function reorder(list, front) {
    const ids = new Set(list.map(function (e) { return e.id; }));
    const a = S.doc.entities.filter(function (e) { return ids.has(e.id); }), b = S.doc.entities.filter(function (e) { return !ids.has(e.id); });
    CAD.checkpoint();
    S.doc.entities = front ? b.concat(a) : a.concat(b);
    done(a.length + "개를 " + (front ? "맨 앞으로" : "맨 뒤로") + " 보냈어요");
  }
  T.tofront = selTool("tofront", "맨 앞으로", ["BRINGTOFRONT", "DR", "DRAWORDER", "맨앞"], "앞으로 보낼", function (l) { reorder(l, true); });
  T.toback = selTool("toback", "맨 뒤로", ["SENDTOBACK", "맨뒤"], "뒤로 보낼", function (l) { reorder(l, false); });
  T.texttofront = {
    label: "문자·치수 맨 앞으로", alias: ["TEXTTOFRONT"], noRepeat: true,
    start: function () {
      setTimeout(function () { V.endTool(); reorder(S.doc.entities.filter(function (e) { return CAD.isAnno(e) && e.type !== "hatch" && e.type !== "image"; }), true); });
      return { name: "texttofront", prompt: "" };
    },
  };

  // ---------- 특성: 색·선 종류·선 굵기 ----------
  const COLORS = [["", "도면층별 (ByLayer)"], ["#ff0000", "빨강"], ["#ffff00", "노랑"], ["#00ff00", "초록"], ["#00ffff", "하늘"], ["#0000ff", "파랑"], ["#ff00ff", "자홍"], ["#ffffff", "흰색"], ["#808080", "회색"], ["#ff8000", "주황"]];
  const LWS = [["", "도면층별 (ByLayer)"], ["0.13", "0.13 mm"], ["0.18", "0.18 mm"], ["0.25", "0.25 mm"], ["0.35", "0.35 mm"], ["0.5", "0.50 mm"], ["0.7", "0.70 mm"], ["1", "1.00 mm"]];
  function cur() { return S.doc.curProps || (S.doc.curProps = {}); }
  // 새 도형에 현재 특성 (도구로 그릴 때만, 직접 준 값이 먼저)
  const prevAdd = CAD.add;
  CAD.add = function (src, noCheckpoint) {
    const cp = S.doc.curProps, tl = CAD.currentTool && CAD.currentTool();
    if (src && cp && tl && tl.name !== "select" && (cp.color || cp.lt || cp.lw)) {
      const o = Object.assign({}, src);
      if (cp.color && !o.color) o.color = cp.color;
      if (cp.lw && !o.lw) o.lw = cp.lw;
      if (cp.lt && !o.lt && !/^dim|text|leader|table|hatch/.test(o.type)) o.lt = cp.lt;
      return prevAdd(o, noCheckpoint);
    }
    return prevAdd(src, noCheckpoint);
  };
  function propSel(kind) { return document.getElementById("rb-" + kind); }
  function fill() {
    const list = V.selected();
    const val = function (k) {
      if (list.length) {
        const vs = new Set(list.map(function (e) { return e[k] === undefined ? "" : String(e[k]); }));
        return vs.size === 1 ? vs.values().next().value : "*";
      }
      const v = cur()[k];
      return v === undefined ? "" : String(v);
    };
    const put = function (kind, opts) {
      const s = propSel(kind);
      if (!s || document.activeElement === s) return;
      const v = val(kind === "color" ? "color" : kind);
      let html = opts.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === v ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("");
      if (v === "*") html = '<option value="*" selected>(여러 값)</option>' + html;
      else if (!opts.some(function (o) { return o[0] === v; })) html += '<option value="' + esc(v) + '" selected>' + esc(v) + "</option>";
      s.innerHTML = html;
    };
    put("color", COLORS);
    put("lt", [["", "도면층별 (ByLayer)"]].concat(Object.keys(CAD.LINETYPES).map(function (k) { return [k, CAD.LINETYPES[k] + " (" + k + ")"]; })));
    put("lw", LWS);
  }
  function onPick(kind, value) {
    if (value === "*") return;
    const list = V.selected();
    const k = kind;
    const v = value === "" ? undefined : k === "lw" ? Number(value) : value;
    if (list.length) {
      CAD.checkpoint();
      list.forEach(function (e) { if (v === undefined) delete e[k]; else e[k] = v; });
      done(list.length + "개의 " + { color: "색", lt: "선 종류", lw: "선 굵기" }[k] + "을 바꿨어요");
      return;
    }
    if (v === undefined) delete cur()[k]; else cur()[k] = v;
    done("새로 그리는 도형의 " + { color: "색", lt: "선 종류", lw: "선 굵기" }[k] + ": " + (v === undefined ? "도면층별" : v));
  }
  function bind() {
    ["color", "lt", "lw"].forEach(function (k) {
      const s = propSel(k);
      if (s) s.addEventListener("change", function () { onPick(k, s.value); s.blur(); fill(); });
    });
    fill();
    document.addEventListener("cad-changed", fill);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();

  // ---------- 빠른 선택 ----------
  const TYPE_NAMES = { line: "선", polyline: "폴리선", rect: "사각형", circle: "원", arc: "호", text: "글자", dim: "치수", dimdia: "지름 치수", dimrad: "반지름 치수", hatch: "해치", insert: "블록", leader: "지시선", ellipse: "타원", spline: "스플라인", table: "표", point: "점", image: "그림" };
  let qd = null;
  function dlg(id, title, body) {
    const d = document.createElement("div");
    d.id = id; d.className = "lm-back"; d.hidden = true;
    d.innerHTML = '<div class="lm ds" role="dialog" aria-label="' + title + '"><div class="lm-head"><b>' + title + '</b><span class="grow"></span><button type="button" class="ghost" data-x="close">닫기</button></div><div class="ds-body">' + body + "</div></div>";
    document.body.appendChild(d);
    d.addEventListener("click", function (ev) { if (ev.target === d || (ev.target.closest("[data-x]") && ev.target.closest("[data-x]").dataset.x === "close")) d.hidden = true; });
    d.addEventListener("keydown", function (ev) { if (ev.key === "Escape") d.hidden = true; });
    return d;
  }
  CAD.makeDialog = dlg;
  function openQsel() {
    if (!qd) {
      qd = dlg("qsel-dlg", "빠른 선택",
        '<label>종류 <select data-q="type"></select></label>' +
        '<label>도면층 <select data-q="layer"></select></label>' +
        '<label>색 <select data-q="color"></select></label>' +
        '<label class="fd-chk"><input type="checkbox" data-q="add"> 지금 고른 것에 더하기</label>' +
        '<p class="lm-hint" data-q="info"></p>' +
        '<div class="ds-btns"><button type="button" class="primary" data-q="go">고르기</button></div>');
      qd.querySelector('[data-q="go"]').addEventListener("click", function () {
        const g = function (k) { return qd.querySelector('[data-q="' + k + '"]').value; };
        const list = qselect({ type: g("type"), layer: g("layer"), color: g("color") });
        if (!qd.querySelector('[data-q="add"]').checked) S.selection.clear();
        list.forEach(function (e) { S.selection.add(e.id); });
        CAD.changed();
        msg(list.length + "개를 골랐어요");
        qd.hidden = true;
      });
    }
    const types = [], lays = [], cols = [];
    S.doc.entities.forEach(function (e) {
      if (types.indexOf(e.type) < 0) types.push(e.type);
      if (lays.indexOf(e.layer) < 0) lays.push(e.layer);
      const c = CAD.layerColor(e);
      if (cols.indexOf(c) < 0) cols.push(c);
    });
    const opt = function (arr, name) { return '<option value="">(모두)</option>' + arr.map(function (v) { return '<option value="' + esc(v) + '">' + esc(name ? name(v) : v) + "</option>"; }).join(""); };
    qd.querySelector('[data-q="type"]').innerHTML = opt(types, function (t) { return (TYPE_NAMES[t] || t) + " (" + S.doc.entities.filter(function (e) { return e.type === t; }).length + ")"; });
    qd.querySelector('[data-q="layer"]').innerHTML = opt(lays);
    qd.querySelector('[data-q="color"]').innerHTML = opt(cols);
    qd.querySelector('[data-q="info"]').textContent = "도면에 도형 " + S.doc.entities.length + "개";
    qd.hidden = false;
  }
  function qselect(f) {
    return S.doc.entities.filter(function (e) {
      if (!CAD.layerVisible(e) || CAD.layerLocked(e)) return false;
      if (f.type && e.type !== f.type) return false;
      if (f.layer && e.layer !== f.layer) return false;
      if (f.color && CAD.layerColor(e) !== f.color) return false;
      return true;
    });
  }
  CAD.qselect = qselect;
  T.qselect = {
    label: "빠른 선택", alias: ["QSELECT", "QSE", "빠른선택"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); openQsel(); }); return { name: "qselect", prompt: "" }; },
  };

  // ---------- 계산기 ----------
  // 안전한 수식 계산 (eval 안 씀): + - * / ^ ( ) · sqrt sin cos tan asin acos atan(도) abs round · pi
  function calc(src) {
    const s = String(src).replace(/\s+/g, "").replace(/×/g, "*").replace(/÷/g, "/");
    let i = 0;
    const D = Math.PI / 180;
    const F = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, sin: function (x) { return Math.sin(x * D); }, cos: function (x) { return Math.cos(x * D); }, tan: function (x) { return Math.tan(x * D); }, asin: function (x) { return Math.asin(x) / D; }, acos: function (x) { return Math.acos(x) / D; }, atan: function (x) { return Math.atan(x) / D; }, log: Math.log10, ln: Math.log };
    function err() { throw new Error("수식을 읽을 수 없어요"); }
    function prim() {
      if (s[i] === "(") { i++; const v = add(); if (s[i] !== ")") err(); i++; return v; }
      if (s[i] === "-") { i++; return -pow(); }
      if (s[i] === "+") { i++; return pow(); }
      const m = /^(\d+\.?\d*|\.\d+)(e[-+]?\d+)?/i.exec(s.slice(i));
      if (m) { i += m[0].length; return Number(m[0]); }
      const w = /^[a-z]+/i.exec(s.slice(i));
      if (w) {
        const k = w[0].toLowerCase(); i += w[0].length;
        if (k === "pi") return Math.PI;
        if (!F[k]) err();
        if (s[i] !== "(") err();
        i++; const v = add(); if (s[i] !== ")") err(); i++;
        return F[k](v);
      }
      return err();
    }
    function pow() { const b = prim(); if (s[i] === "^") { i++; return Math.pow(b, pow()); } return b; }
    function mul() { let v = pow(); while (s[i] === "*" || s[i] === "/") { const o = s[i++]; const r = pow(); v = o === "*" ? v * r : v / r; } return v; }
    function add() { let v = mul(); while (s[i] === "+" || s[i] === "-") { const o = s[i++]; const r = mul(); v = o === "+" ? v + r : v - r; } return v; }
    const v = add();
    if (i < s.length || !isFinite(v)) err();
    return v;
  }
  CAD.calc = calc;
  let cd = null;
  function openCalc() {
    if (!cd) {
      cd = dlg("calc-dlg", "계산기",
        '<label>수식 <input type="text" data-c="in" autocomplete="off" placeholder="예: 2*pi*25 · sqrt(3^2+4^2) · 100*cos(30)"></label>' +
        '<p class="calc-out" data-c="out">= </p>' +
        '<p class="lm-hint">각도는 도(°)예요. 결과를 명령줄에 넣으면 길이·반지름 입력에 바로 쓸 수 있어요.</p>' +
        '<div class="ds-btns"><button type="button" data-c="sel">고른 도형 길이·면적</button><button type="button" class="primary" data-c="put">명령줄에 넣기</button></div>');
      const inp = cd.querySelector('[data-c="in"]'), out = cd.querySelector('[data-c="out"]');
      let last = null;
      inp.addEventListener("input", function () {
        try { last = calc(inp.value); out.textContent = "= " + CAD.fmt(Math.round(last * 1e6) / 1e6); } catch (e) { last = null; out.textContent = inp.value ? e.message : "= "; }
      });
      inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); cd.querySelector('[data-c="put"]').click(); } });
      cd.querySelector('[data-c="put"]').addEventListener("click", function () {
        if (last === null) return;
        const ci = document.getElementById("cmd-input");
        if (ci) { ci.value = String(Math.round(last * 1e6) / 1e6); ci.focus(); }
        cd.hidden = true;
      });
      cd.querySelector('[data-c="sel"]').addEventListener("click", function () {
        const list = V.selected();
        if (!list.length) { out.textContent = "먼저 도형을 고르세요"; return; }
        const m = CAD.measure(list[0]) || {};
        const k = Object.keys(m).find(function (x) { return /길이|둘레|면적|반지름/.test(x); });
        if (!k) { out.textContent = "길이를 잴 수 없는 도형이에요"; return; }
        inp.value = String(m[k]).replace(/[^0-9.\-e]/gi, "");
        inp.dispatchEvent(new Event("input"));
      });
    }
    cd.hidden = false;
    setTimeout(function () { cd.querySelector('[data-c="in"]').focus(); });
  }
  T.quickcalc = {
    label: "계산기", alias: ["QUICKCALC", "QC", "CAL", "계산기"], noRepeat: true,
    start: function () { setTimeout(function () { V.endTool(); openCalc(); }); return { name: "quickcalc", prompt: "" }; },
  };
})();
