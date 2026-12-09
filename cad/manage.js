// 파라메트릭·뷰·관리·출력 탭 더하기 (오토캐드 2017처럼)
// 파라메트릭: 한 번 맞추기 — 수평·수직·평행·직각·동일선상·동심·같은 크기·길이 정하기
// 뷰: 명명된 뷰(VIEW) · UCS 아이콘(UCSICON)
// 관리: 스크립트 실행(SCRIPT) · 동작 기록·재생(ACTRECORD·ACTPLAY) · 단축키 편집(ALIASEDIT) · 도면층 변환기(LAYTRANS) · 도면 점검(AUDIT)·중복 지우기(OVERKILL)
// 출력: 플롯 미리보기(PREVIEW) · 페이지 설정(PAGESETUP)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  if (!T || !V) return;
  const msg = function (s) { CAD.message(s); };
  const D2R = Math.PI / 180;
  const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function opener(name, label, alias, fn) {
    T[name] = { label: label, alias: alias, noRepeat: true, start: function () { setTimeout(function () { V.endTool(); fn(); }); return { name: name, prompt: "" }; } };
  }

  // ---------- 파라메트릭: 한 번 맞추기 ----------
  // (오토캐드 구속조건은 계속 지켜지지만, 여기서는 누를 때 한 번 맞춰요)
  function pickEnt(sx, sy, kinds, what) {
    const e = sx !== undefined ? V.pick(sx, sy) : null;
    if (!e || kinds.indexOf(e.type) < 0) { msg(what + "을 눌러 주세요"); return null; }
    return e;
  }
  function lineDir(e) { const dx = e.x2 - e.x1, dy = e.y2 - e.y1, L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L, L]; }
  // 선을 가운데 기준으로 방향 u, 길이 L로
  function setLine(e, u, L) {
    const mx = (e.x1 + e.x2) / 2, my = (e.y1 + e.y2) / 2, cur = lineDir(e);
    if (u[0] * cur[0] + u[1] * cur[1] < 0) u = [-u[0], -u[1]]; // 원래 방향과 가까운 쪽으로
    e.x1 = mx - (u[0] * L) / 2; e.y1 = my - (u[1] * L) / 2; e.x2 = mx + (u[0] * L) / 2; e.y2 = my + (u[1] * L) / 2;
  }
  function oneLine(name, label, alias, fix) {
    return {
      label: label, alias: alias,
      start: function () { return { name: name, prompt: label + " — 선을 누르세요" }; },
      point: function (t, p, sx, sy) {
        const e = pickEnt(sx, sy, ["line"], "선");
        if (!e) return;
        CAD.checkpoint(); fix(e); CAD.changed();
        msg(label + "으로 맞췄어요");
      },
    };
  }
  T.gchorizontal = oneLine("gchorizontal", "수평", ["GCHORIZONTAL", "GCH", "수평"], function (e) { setLine(e, [1, 0], lineDir(e)[2]); });
  T.gcvertical = oneLine("gcvertical", "수직", ["GCVERTICAL", "GCV", "수직"], function (e) { setLine(e, [0, 1], lineDir(e)[2]); });
  // 두 개를 누르는 맞추기: 첫째 = 기준, 둘째 = 바뀌는 것
  function twoPick(name, label, alias, kinds, what, fix) {
    return {
      label: label, alias: alias,
      start: function () { return { name: name, prompt: label + " — 기준 " + what + "을 누르세요" }; },
      point: function (t, p, sx, sy) {
        const e = pickEnt(sx, sy, kinds, what);
        if (!e) return;
        if (!t.ref) { t.ref = e; t.prompt = label + " — 바꿀 " + what + "을 누르세요"; return; }
        if (e === t.ref) { msg("다른 " + what + "을 눌러 주세요"); return; }
        CAD.checkpoint();
        const r = fix(t.ref, e, p);
        CAD.changed();
        msg(r || label + "으로 맞췄어요");
        t.ref = null; t.prompt = label + " — 기준 " + what + "을 누르세요";
      },
    };
  }
  T.gcparallel = twoPick("gcparallel", "평행", ["GCPARALLEL", "GCPA", "평행"], ["line"], "선", function (a, b) { const u = lineDir(a); setLine(b, [u[0], u[1]], lineDir(b)[2]); });
  T.gcperpendicular = twoPick("gcperpendicular", "직각", ["GCPERPENDICULAR", "GCPE", "직각"], ["line"], "선", function (a, b) { const u = lineDir(a); setLine(b, [-u[1], u[0]], lineDir(b)[2]); });
  T.gccollinear = twoPick("gccollinear", "동일선상", ["GCCOLLINEAR", "GCCOL", "동일선상"], ["line"], "선", function (a, b) {
    const u = lineDir(a);
    const proj = function (x, y) { const t = (x - a.x1) * u[0] + (y - a.y1) * u[1]; return [a.x1 + u[0] * t, a.y1 + u[1] * t]; };
    const p1 = proj(b.x1, b.y1), p2 = proj(b.x2, b.y2);
    b.x1 = p1[0]; b.y1 = p1[1]; b.x2 = p2[0]; b.y2 = p2[1];
  });
  T.gcconcentric = twoPick("gcconcentric", "동심", ["GCCONCENTRIC", "GCCON", "동심"], ["circle", "arc", "ellipse"], "원·호", function (a, b) { b.cx = a.cx; b.cy = a.cy; });
  T.gcequal = twoPick("gcequal", "같은 크기", ["GCEQUAL", "GCE", "같게"], ["line", "circle", "arc"], "선이나 원", function (a, b) {
    if (a.type === "line" && b.type === "line") { const u = lineDir(b); setLine(b, [u[0], u[1]], lineDir(a)[2]); return "길이를 " + CAD.fmt(lineDir(a)[2]) + "로 맞췄어요"; }
    if (a.type !== "line" && b.type !== "line") { b.r = a.r; return "반지름을 " + CAD.fmt(a.r) + "로 맞췄어요"; }
    return "선은 선끼리, 원은 원끼리 맞춰요";
  });
  // 치수 구속처럼: 선 길이·원 지름을 숫자로
  T.gclength = {
    label: "치수로 크기 정하기", alias: ["DIMCONSTRAINT", "DCLINEAR", "DCDIAMETER", "DCRADIUS", "크기정하기"],
    start: function () { return { name: "gclength", prompt: "크기를 정할 선·원·호를 누르세요" }; },
    point: function (t, p, sx, sy) {
      const e = pickEnt(sx, sy, ["line", "circle", "arc"], "선이나 원");
      if (!e) return;
      t.e = e;
      t.prompt = e.type === "line" ? "새 길이 (지금 " + CAD.fmt(lineDir(e)[2]) + ", 첫 점은 그대로)" : "새 지름 (지금 Ø" + CAD.fmt(e.r * 2) + ")";
    },
    number: function (t, n) {
      if (!t.e || !(n > 0)) return false;
      CAD.checkpoint();
      if (t.e.type === "line") { const u = lineDir(t.e); t.e.x2 = t.e.x1 + u[0] * n; t.e.y2 = t.e.y1 + u[1] * n; } else t.e.r = n / 2;
      CAD.changed();
      msg((t.e.type === "line" ? "길이 " : "지름 Ø") + CAD.fmt(n) + "로 바꿨어요");
      t.e = null; t.prompt = "크기를 정할 선·원·호를 누르세요";
      return true;
    },
  };

  // ---------- 명명된 뷰 ----------
  function views() { return S.doc.views || (S.doc.views = []); }
  let vd = null;
  function renderViews() {
    const box = vd.querySelector('[data-v="list"]'), L = views();
    box.innerHTML = L.length ? L.map(function (v, i) {
      return '<div class="vw-row"><b>' + esc(v.name) + '</b><span class="grow"></span><button type="button" data-v="go" data-i="' + i + '">복원</button><button type="button" class="ghost" data-v="del" data-i="' + i + '">지우기</button></div>';
    }).join("") : '<p class="lm-hint">저장한 뷰가 없어요. 지금 보이는 화면을 이름 붙여 저장해 두면 한 번에 돌아올 수 있어요.</p>';
  }
  function restoreView(v) { const w = CAD.view; w.cx = v.cx; w.cy = v.cy; w.scale = v.scale; if (CAD.draw) CAD.draw(); }
  CAD.saveView = function (name) {
    const w = CAD.view, L = views(), i = L.findIndex(function (v) { return v.name === name; });
    const v = { name: name, cx: w.cx, cy: w.cy, scale: w.scale };
    CAD.checkpoint();
    if (i >= 0) L[i] = v; else L.push(v);
    CAD.changed();
    return v;
  };
  CAD.restoreView = function (name) { const v = views().find(function (x) { return x.name === name; }); if (v) restoreView(v); return Boolean(v); };
  function openViews() {
    if (!vd) {
      vd = CAD.makeDialog("view-dlg", "명명된 뷰",
        '<label>이름 <input type="text" data-v="name" placeholder="예: 정면도 확대"></label>' +
        '<div class="ds-btns"><button type="button" class="primary" data-v="save">지금 화면 저장</button></div><div data-v="list"></div>');
      vd.addEventListener("click", function (ev) {
        const b = ev.target.closest("[data-v]");
        if (!b) return;
        const a = b.dataset.v, i = Number(b.dataset.i);
        if (a === "save") {
          const inp = vd.querySelector('[data-v="name"]'), n = inp.value.trim() || "뷰" + (views().length + 1);
          CAD.saveView(n); inp.value = ""; renderViews(); msg("뷰 '" + n + "'을 저장했어요");
        } else if (a === "go") { restoreView(views()[i]); vd.hidden = true; msg("뷰 '" + views()[i].name + "'"); }
        else if (a === "del") { CAD.checkpoint(); views().splice(i, 1); CAD.changed(); renderViews(); }
      });
    }
    renderViews();
    vd.hidden = false;
  }
  opener("view", "명명된 뷰", ["VIEW", "V", "뷰"], openViews);

  // ---------- UCS 아이콘 (왼쪽 아래 X·Y 화살표) ----------
  let ucsOn = true;
  try { ucsOn = localStorage.getItem("cad.ucsicon") !== "0"; } catch (e) { /* */ }
  CAD.overlay = function (c, W, H) {
    if (!ucsOn) return;
    const x = 22, y = H - 22, L = 34;
    c.save();
    c.lineWidth = 1.5; c.font = "11px sans-serif";
    c.strokeStyle = c.fillStyle = "rgba(227,73,72,0.9)";
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + L, y); c.lineTo(x + L - 6, y - 3); c.moveTo(x + L, y); c.lineTo(x + L - 6, y + 3); c.stroke();
    c.fillText("X", x + L + 4, y + 4);
    c.strokeStyle = c.fillStyle = "rgba(27,175,122,0.95)";
    c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - L); c.lineTo(x - 3, y - L + 6); c.moveTo(x, y - L); c.lineTo(x + 3, y - L + 6); c.stroke();
    c.fillText("Y", x - 4, y - L - 5);
    c.strokeStyle = "rgba(255,255,255,0.6)"; c.strokeRect(x - 3, y - 3, 6, 6);
    c.restore();
  };
  opener("ucsicon", "UCS 아이콘 켜기·끄기", ["UCSICON", "UCS아이콘"], function () {
    ucsOn = !ucsOn;
    try { localStorage.setItem("cad.ucsicon", ucsOn ? "1" : "0"); } catch (e) { /* */ }
    if (CAD.draw) CAD.draw();
    msg("UCS 아이콘 " + (ucsOn ? "켬" : "끔"));
  });

  // ---------- 스크립트 실행 ----------
  // .scr: 오토캐드처럼 칸(빈칸·줄바꿈)마다 Enter. 빈 줄 = Enter, ; 로 시작 = 설명
  function scriptTokens(text) {
    const out = [];
    String(text).replace(/\r/g, "").split("\n").forEach(function (line) {
      if (/^\s*;/.test(line)) return;
      if (!line.trim()) { out.push(""); return; }
      line.trim().split(/\s+/).forEach(function (w) { out.push(w); });
    });
    return out;
  }
  const COORD = /^@?\s*[-+.\d]+\s*(,|<)\s*[-+.\d]+$/;
  let playing = false;
  function runTokens(list) {
    playing = true;
    let n = 0;
    try {
      list.forEach(function (s) {
        n++;
        if (s && typeof s === "object" && s.pt) { if (!CAD.feedWorldPoint(s.pt)) CAD.runInput(s.pt[0] + "," + s.pt[1]); return; }
        // 절대 좌표는 화면 점처럼 넣어서 도형 고르기도 되게
        if (COORD.test(s) && s[0] !== "@" && s.indexOf("<") < 0) {
          const m = s.split(",").map(Number);
          if (CAD.feedWorldPoint([m[0], m[1]])) return;
        }
        CAD.runInput(s);
      });
    } finally { playing = false; }
    return n;
  }
  CAD.runScript = function (text) { return runTokens(scriptTokens(text)); };
  opener("script", "스크립트 실행", ["SCRIPT", "SCR", "스크립트"], function () {
    const inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".scr,.txt";
    inp.addEventListener("change", function () {
      const f = inp.files && inp.files[0];
      if (!f) return;
      f.text().then(function (txt) { const n = CAD.runScript(txt); msg("스크립트 '" + f.name + "' 실행: 입력 " + n + "개"); });
    });
    inp.click();
  });

  // ---------- 동작 기록·재생 ----------
  let rec = null;
  let macro = [];
  try { macro = JSON.parse(localStorage.getItem("cad.macro") || "[]"); } catch (e) { macro = []; }
  CAD.recordInput = function (s) { if (rec && !playing) rec.push(s); };
  CAD.recordPoint = function (p) { if (rec && !playing) rec.push({ pt: [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4] }); };
  function setRecBtn() { document.querySelectorAll('[data-tooldup="actrecord"]').forEach(function (b) { b.classList.toggle("rec-on", Boolean(rec)); }); }
  opener("actrecord", "동작 기록 시작·끝", ["ACTRECORD", "ACTSTOP", "기록"], function () {
    if (!rec) { rec = []; setRecBtn(); msg("● 기록 중 — 명령과 누른 점을 기록해요. 다시 누르면 끝 (도형을 하나씩 눌러 고르는 것은 기록 안 돼요)"); return; }
    // 끝낼 때 마지막 '기록' 명령 입력은 빼기
    macro = rec.filter(function (s) { return !(typeof s === "string" && /^(ACTRECORD|ACTSTOP|기록)$/i.test(s)); });
    rec = null; setRecBtn();
    try { localStorage.setItem("cad.macro", JSON.stringify(macro)); } catch (e) { /* */ }
    msg("기록 끝: 입력 " + macro.length + "개 — 재생(ACTPLAY)으로 되풀이해요");
  });
  opener("actplay", "동작 재생", ["ACTPLAY", "재생"], function () {
    if (!macro.length) { msg("기록한 동작이 없어요 (ACTRECORD로 기록)"); return; }
    runTokens(macro.slice());
    msg("동작 " + macro.length + "개를 재생했어요");
  });
  opener("actsave", "동작을 스크립트로 저장", ["ACTSAVE"], function () {
    if (!macro.length) { msg("기록한 동작이 없어요"); return; }
    const txt = macro.map(function (s) { return typeof s === "object" ? s.pt[0] + "," + s.pt[1] : s; }).join("\n") + "\n";
    CAD.download((S.doc.name || "동작") + ".scr", txt, "text/plain");
  });
  CAD.macro = function () { return macro.slice(); };

  // ---------- 단축키 편집 ----------
  const baseAlias = {};
  Object.keys(T).forEach(function (k) { baseAlias[k] = (T[k].alias || []).slice(); });
  function resolveTool(w) {
    const up = w.toUpperCase();
    if (T[w]) return w;
    return Object.keys(T).find(function (k) { return (T[k].alias || []).indexOf(up) >= 0 || T[k].label === w; }) || null;
  }
  function applyAliases(text) {
    const bad = [], ok = [];
    String(text).split("\n").forEach(function (line) {
      const m = line.match(/^\s*([^=\s]+)\s*=\s*(\S+)\s*$/);
      if (!m) { if (line.trim() && !/^\s*[;#]/.test(line)) bad.push(line.trim()); return; }
      const k = resolveTool(m[2]);
      if (!k) { bad.push(line.trim()); return; }
      const a = m[1].toUpperCase();
      Object.keys(T).forEach(function (x) { if (x !== k && T[x].alias) T[x].alias = T[x].alias.filter(function (y) { return y !== a; }); });
      if ((T[k].alias || []).indexOf(a) < 0) T[k].alias = [a].concat(T[k].alias || []);
      ok.push(a + "=" + k);
    });
    return { ok: ok, bad: bad };
  }
  CAD.applyAliases = applyAliases;
  let myAliases = "";
  try { myAliases = localStorage.getItem("cad.aliases") || ""; } catch (e) { /* */ }
  // 다른 파일의 도구가 다 만들어진 뒤에 적용
  setTimeout(function () { if (myAliases) applyAliases(myAliases); });
  let ae = null;
  opener("aliasedit", "단축키 편집", ["ALIASEDIT", "단축키편집"], function () {
    if (!ae) {
      ae = CAD.makeDialog("alias-dlg", "단축키 편집 (acad.pgp처럼)",
        '<p class="lm-hint">한 줄에 하나씩 <code>단축키=명령</code> 으로 적어요. 예: <code>QQ=LINE</code> · <code>ㅊ=CIRCLE</code> · <code>DD=치수</code></p>' +
        '<textarea data-ae="txt" rows="8" spellcheck="false"></textarea><p class="lm-hint" data-ae="info"></p>' +
        '<div class="ds-btns"><button type="button" class="primary" data-ae="save">저장</button></div>');
      ae.querySelector('[data-ae="save"]').addEventListener("click", function () {
        const txt = ae.querySelector('[data-ae="txt"]').value;
        Object.keys(baseAlias).forEach(function (k) { if (T[k]) T[k].alias = baseAlias[k].slice(); });
        const r = applyAliases(txt);
        myAliases = txt;
        try { localStorage.setItem("cad.aliases", txt); } catch (e) { /* */ }
        ae.querySelector('[data-ae="info"]').textContent = "적용 " + r.ok.length + "개" + (r.bad.length ? " · 모르는 줄: " + r.bad.join(", ") : "");
        msg("단축키 " + r.ok.length + "개를 저장했어요");
      });
    }
    ae.querySelector('[data-ae="txt"]').value = myAliases;
    ae.querySelector('[data-ae="info"]').textContent = "";
    ae.hidden = false;
  });

  // ---------- 도면층 변환기 ----------
  const STD = [["외형선", "#ffffff", "continuous", 0.5], ["중심선", "#ff0000", "center", 0.18], ["숨은선", "#ffff00", "hidden", 0.25], ["치수", "#00ffff", "continuous", 0.18], ["글자", "#00ff00", "continuous", 0.18], ["가상선", "#ff00ff", "phantom", 0.18], ["해치", "#808080", "continuous", 0.13]];
  const GUESS = [[/cen|중심|축|axis/i, "중심선"], [/hid|숨은|파선|dash/i, "숨은선"], [/dim|치수/i, "치수"], [/text|txt|글|문자|note/i, "글자"], [/hat|해치/i, "해치"], [/phan|가상/i, "가상선"], [/out|외형|obj|shape|윤곽|^0$/i, "외형선"]];
  function guessStd(name) { const g = GUESS.find(function (x) { return x[0].test(name); }); return g ? g[1] : ""; }
  function layTrans(map) {
    let moved = 0;
    Object.keys(map).forEach(function (from) {
      const to = map[from];
      if (!to || to === from) return;
      const st = STD.find(function (x) { return x[0] === to; });
      if (!CAD.layerByName(to)) { const l = CAD.addLayer(to, st ? st[1] : undefined); if (st) { if (st[2] !== "continuous") l.lt = st[2]; l.lw = st[3]; } }
      S.doc.entities.forEach(function (e) { if (e.layer === from) { e.layer = to; moved++; } });
      if (S.doc.current === from) S.doc.current = to;
      if (from !== "0") S.doc.layers = S.doc.layers.filter(function (l) { return l.name !== from; });
    });
    return moved;
  }
  CAD.layTrans = function (map) { CAD.checkpoint(); const n = layTrans(map); CAD.changed(); return n; };
  CAD.guessStdLayer = guessStd;
  let lt = null;
  opener("laytrans", "도면층 변환기", ["LAYTRANS", "층변환"], function () {
    if (!lt) {
      lt = CAD.makeDialog("laytrans-dlg", "도면층 변환기 — 표준(KS 기계) 층으로 맞추기",
        '<p class="lm-hint">남이 보낸 도면의 층 이름을 우리 표준 층으로 바꿔요. 이름을 보고 짐작해 채웠으니 확인만 하세요. 비워 두면 그대로.</p><div data-lt="rows" class="lt-rows"></div>' +
        '<div class="ds-btns"><button type="button" class="primary" data-lt="go">변환</button></div>');
      lt.querySelector('[data-lt="go"]').addEventListener("click", function () {
        const map = {};
        lt.querySelectorAll("select[data-from]").forEach(function (s) { if (s.value) map[s.dataset.from] = s.value; });
        const n = CAD.layTrans(map);
        lt.hidden = true;
        msg("층 " + Object.keys(map).length + "개를 변환했어요 (도형 " + n + "개 옮김)");
      });
    }
    const names = STD.map(function (x) { return x[0]; });
    lt.querySelector('[data-lt="rows"]').innerHTML = S.doc.layers.filter(function (l) { return names.indexOf(l.name) < 0; }).map(function (l) {
      const g = guessStd(l.name);
      return "<label>" + esc(l.name) + ' <select data-from="' + esc(l.name) + '"><option value="">그대로</option>' + names.map(function (n) { return '<option' + (n === g ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></label>";
    }).join("") || '<p class="lm-hint">바꿀 층이 없어요 (이미 표준 층만 있어요)</p>';
    lt.hidden = false;
  });

  // ---------- 도면 점검 · 중복 지우기 ----------
  function keyOf(e) {
    const k = JSON.parse(JSON.stringify(e));
    delete k.id; delete k.grp;
    const r = function (o) {
      if (Array.isArray(o)) return o.map(r);
      if (o && typeof o === "object") { const z = {}; Object.keys(o).sort().forEach(function (x) { z[x] = r(o[x]); }); return z; }
      return typeof o === "number" ? Math.round(o * 1e4) / 1e4 : o;
    };
    // 선은 방향이 반대여도 같은 선
    if (k.type === "line" && (k.x1 > k.x2 || (k.x1 === k.x2 && k.y1 > k.y2))) { const a = [k.x1, k.y1]; k.x1 = k.x2; k.y1 = k.y2; k.x2 = a[0]; k.y2 = a[1]; }
    return JSON.stringify(r(k));
  }
  function audit() {
    const seen = new Map(), dup = [], zero = [], empty = [], noLayer = [];
    S.doc.entities.forEach(function (e) {
      if ((e.type === "line" && Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < 1e-6) || ((e.type === "circle" || e.type === "arc") && !(e.r > 1e-9))) zero.push(e);
      if ((e.type === "text" && !String(e.text).trim())) empty.push(e);
      if (!CAD.layerByName(e.layer)) noLayer.push(e);
      const k = keyOf(e);
      if (seen.has(k)) dup.push(e); else seen.set(k, e);
    });
    return { dup: dup, zero: zero, empty: empty, noLayer: noLayer };
  }
  CAD.audit = audit;
  function overkill() {
    const r = audit(), gone = new Set(r.dup.concat(r.zero, r.empty).map(function (e) { return e.id; }));
    if (!gone.size && !r.noLayer.length) return 0;
    CAD.checkpoint();
    S.doc.entities = S.doc.entities.filter(function (e) { return !gone.has(e.id); });
    r.noLayer.forEach(function (e) { CAD.addLayer(e.layer); });
    S.selection.clear();
    CAD.changed();
    return gone.size;
  }
  CAD.overkill = overkill;
  opener("overkill", "중복 지우기", ["OVERKILL", "OK", "중복"], function () {
    const n = overkill();
    msg(n ? "겹친·길이 0·빈 도형 " + n + "개를 지웠어요" : "지울 중복 도형이 없어요");
  });
  let au = null;
  opener("audit", "도면 점검", ["AUDIT", "CHECKSTANDARDS", "점검"], function () {
    if (!au) {
      au = CAD.makeDialog("audit-dlg", "도면 점검", '<div data-au="out"></div><div class="ds-btns"><button type="button" data-au="sel">문제 도형 고르기</button><button type="button" class="primary" data-au="fix">고치기</button></div>');
      au.querySelector('[data-au="fix"]').addEventListener("click", function () { const n = overkill(); au.hidden = true; msg("점검: " + n + "개를 지우고 고쳤어요"); });
      au.querySelector('[data-au="sel"]').addEventListener("click", function () {
        const r = audit();
        S.selection = new Set(r.dup.concat(r.zero, r.empty).map(function (e) { return e.id; }));
        CAD.changed(); au.hidden = true; msg(S.selection.size + "개를 골랐어요");
      });
    }
    const r = audit(), n = r.dup.length + r.zero.length + r.empty.length + r.noLayer.length;
    const std = S.doc.layers.filter(function (l) { return l.name !== "0" && !STD.some(function (x) { return x[0] === l.name; }); }).map(function (l) { return l.name; });
    au.querySelector('[data-au="out"]').innerHTML =
      "<ul class=\"au-list\"><li>도형 " + S.doc.entities.length + "개 · 층 " + S.doc.layers.length + "개</li>" +
      "<li>겹친(같은) 도형: <b>" + r.dup.length + "</b></li><li>길이·반지름 0: <b>" + r.zero.length + "</b></li><li>빈 글자: <b>" + r.empty.length + "</b></li><li>없는 층에 있는 도형: <b>" + r.noLayer.length + "</b></li>" +
      "<li>표준(KS 기계) 아닌 층: " + (std.length ? esc(std.join(", ")) + " — 도면층 변환기(LAYTRANS)로 맞출 수 있어요" : "없음") + "</li></ul>" +
      '<p class="lm-hint">' + (n ? "고치기를 누르면 겹친·0·빈 도형을 지우고 없는 층을 만들어요." : "문제가 없어요 👍") + "</p>";
    au.hidden = false;
  });

  // ---------- 출력 ----------
  function pdfOpts() {
    const g = function (id) { return document.getElementById(id); };
    return { paper: g("pdf-paper") ? g("pdf-paper").value : "A4", orientation: g("pdf-orient") ? g("pdf-orient").value : "landscape", mono: g("pdf-mono") ? g("pdf-mono").checked : false, scale: g("pdf-scale") ? Number(g("pdf-scale").value) : 0 };
  }
  opener("preview", "플롯 미리보기", ["PREVIEW", "PRE", "미리보기"], function () {
    if (!S.doc.entities.length) { msg("도면이 비었어요"); return; }
    const r = CAD.makePdf(pdfOpts());
    const url = URL.createObjectURL(new Blob([r.bytes], { type: "application/pdf" }));
    const w = window.open(url, "_blank");
    msg(w ? "미리보기를 새 창에 열었어요 · 축척 " + r.label + " · " + r.pages + "장" : "팝업이 막혔어요. PDF 출력으로 받아 보세요");
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  });
  opener("pagesetup", "페이지 설정", ["PAGESETUP", "페이지설정"], function () {
    const b = document.querySelector('[data-mb="menu"]');
    if (b) b.click();
    setTimeout(function () { const p = document.getElementById("pdf-paper"); if (p) { p.scrollIntoView({ block: "center" }); p.focus(); } }, 60);
    msg("용지·방향·축척·흑백을 고른 뒤 PDF 만들기를 누르세요");
  });
  opener("plot", "플롯 (PDF)", ["PLOT", "PRINT", "플롯", "인쇄"], function () { const b = document.querySelector('[data-file="pdf"]'); if (b) b.click(); });
  opener("publish", "배치 플롯 (도곽마다 한 장)", ["PUBLISH", "배치플롯"], function () {
    const n = CAD.frames ? CAD.frames().length : 0;
    if (!n) { msg("도곽이 없어요. 도곽(TB)을 여러 개 넣으면 도곽마다 한 장씩 PDF가 나와요"); return; }
    const b = document.querySelector('[data-file="pdf"]'); if (b) b.click();
  });
})();
