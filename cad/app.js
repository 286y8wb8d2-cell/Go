// =============================================
// 화면 연결: 탭 전환 · 버튼 · 속성 창 · 층 · 파일 메뉴 · 예제 · 키보드
// =============================================
(function () {
  const S = CAD.state;
  const $ = function (id) { return document.getElementById(id); };
  let currentView = "2d";

  // ---------- 탭 ----------
  function showView(name) {
    if (["2d", "3d", "sim"].indexOf(name) < 0) return;
    currentView = name;
    ["2d", "3d", "sim"].forEach(function (v) { $("view-" + v).hidden = v !== name; });
    document.querySelectorAll("[data-view]").forEach(function (b) { b.classList.toggle("active", b.dataset.view === name); });
    // 속성 창은 도면·3D 화면 둘 다에서 씀 (보이는 화면 안으로 옮김)
    const props = $("props");
    if (name === "2d") $("view-2d").insertBefore(props, $("view-2d").querySelector(".cmd"));
    if (name === "3d") $("view-3d").insertBefore(props, $("view-3d").querySelector(".hint"));
    if (name === "2d") CAD.resize2d();
    if (name === "3d") CAD.show3d();
    if (name === "sim") { CAD.simResize(); updateSimForm(); }
  }
  CAD.showView = showView;

  // ---------- 속성 창 (선택한 도형) ----------
  const TYPE_NAME = { line: "선", rect: "사각형", circle: "원", arc: "호", polyline: "폴리선", text: "글자", dim: "치수", dimdia: "지름 치수", dimrad: "반지름 치수" };
  const PROPS = [
    ["height", "두께(높이) mm", "3D"], ["z", "바닥 z mm", "3D"], ["v", "전압 V", "전기"], ["i", "전류 A", "자기"], ["t", "온도 °C", "열"],
    ["p", "발열 W", "열"], ["eps", "비유전율 ε", "재질"], ["k", "열전도 W/mK", "재질"], ["mu", "비투자율 μ", "재질"],
  ];
  let propsOpen = true;

  function wide() { return window.matchMedia("(min-width: 900px)").matches; }
  window.matchMedia("(min-width: 900px)").addEventListener("change", function () { renderProps(); });
  function renderProps() {
    const box = $("props");
    const sel = CAD.selected();
    if (!sel.length) { box.innerHTML = ""; box.hidden = !wide(); return; }
    box.hidden = false;
    const open = propsOpen || wide(); // 넓은 화면에서는 늘 펼침
    let head = "선택 " + sel.length + "개";
    if (sel.length === 1) {
      const e = sel[0];
      head += " · " + TYPE_NAME[e.type];
      const m = CAD.measure(e);
      if (e.type === "circle") head += " 지름 " + CAD.fmt(e.r * 2);
      if (e.type === "rect") head += " " + CAD.fmt(e.w) + "×" + CAD.fmt(e.h);
      if (m.length) head += " 길이 " + CAD.fmt(m.length);
      if (m.area) head += " 넓이 " + CAD.fmt(m.area) + "mm²";
    }
    let html = '<button type="button" class="props-head" id="props-toggle">' + head + ' <span>' + (open ? "▾" : "▸ 속성") + "</span></button>";
    if (open) {
      const common = function (k) {
        const vals = sel.map(function (e) { return e[k]; });
        return vals.every(function (v) { return v === vals[0]; }) && vals[0] !== undefined ? vals[0] : "";
      };
      html += '<div class="props-grid"><label>층<select data-prop="layer">' + S.doc.layers.map(function (l) {
        return '<option' + (common("layer") === l.name ? " selected" : "") + ">" + esc(l.name) + "</option>";
      }).join("") + "</select></label>";
      // 색(층 따름 / 직접) · 선 굵기(층 따름 / mm) — 오토캐드 ByLayer와 같음
      const cc = common("color"), cl = common("lw");
      const COLS = [["", "층 따름"], ["#ff0000", "빨강"], ["#ffff00", "노랑"], ["#00ff00", "초록"], ["#00ffff", "하늘"], ["#0000ff", "파랑"], ["#ff00ff", "자주"], ["#ffffff", "흰색"], ["#808080", "회색"]];
      if (cc && !COLS.some(function (c) { return c[0] === cc; })) COLS.push([cc, cc]);
      html += '<label>색<select data-prop="color">' + COLS.map(function (c) { return '<option value="' + c[0] + '"' + (cc === c[0] ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></label>";
      const LWS = ["", 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2];
      if (cl && LWS.indexOf(cl) < 0) LWS.push(cl);
      html += '<label>선 굵기<select data-prop="lw">' + LWS.map(function (v) { return '<option value="' + v + '"' + (cl === v ? " selected" : "") + ">" + (v === "" ? "층 따름" : v + " mm") + "</option>"; }).join("") + "</select></label>";
      const mats = CAD.MATERIALS, cm = common("mat");
      html += '<label>재질<select data-prop="mat"><option value="">(없음)</option>' + Object.keys(mats).map(function (k) {
        return '<option value="' + k + '"' + (cm === k ? " selected" : "") + ">" + mats[k].name + "</option>";
      }).join("") + "</select></label>";
      PROPS.forEach(function (p) {
        html += "<label>" + p[1] + '<input type="number" step="any" inputmode="decimal" data-prop="' + p[0] + '" value="' + common(p[0]) + '" placeholder="-"></label>';
      });
      html += '<label class="chk"><input type="checkbox" data-prop="wall"' + (sel.every(function (e) { return e.wall !== false; }) ? " checked" : "") + "> 장애물(유체)</label>";
      if (sel.length === 1) html += geomFields(sel[0]);
      html += "</div>";
    }
    box.innerHTML = html;
  }

  function geomFields(e) {
    const F = { line: ["x1", "y1", "x2", "y2"], rect: ["x", "y", "w", "h"], circle: ["cx", "cy", "r"], arc: ["cx", "cy", "r", "a1", "a2"], text: ["x", "y", "size"], dim: ["x1", "y1", "x2", "y2", "off"], dimdia: ["cx", "cy", "r", "ang"], dimrad: ["cx", "cy", "r", "ang"] }[e.type];
    let html = "";
    (F || []).forEach(function (k) {
      html += "<label>" + k + '<input type="number" step="any" inputmode="decimal" data-geom="' + k + '" value="' + CAD.fmt(e[k]) + '"></label>';
    });
    if (e.type === "text") html += '<label class="wide">내용<input data-geom="text" value="' + esc(e.text) + '"></label>';
    if (CAD.isDim(e)) html += '<label class="wide">치수 문자 <small>(&lt;&gt; = 잰 값 · 예: Ø&lt;&gt; h7, &lt;&gt;±0.1)</small><input data-geom="txt" placeholder="&lt;&gt;" value="' + esc(e.txt || "") + '"></label>';
    return html;
  }

  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

  function onPropChange(ev) {
    const t = ev.target;
    const sel = CAD.selected();
    if (!sel.length) return;
    CAD.checkpoint();
    if (t.dataset.prop) {
      const k = t.dataset.prop;
      sel.forEach(function (e) {
        if (k === "layer") e.layer = t.value;
        else if (k === "color") { if (t.value) e.color = t.value; else delete e.color; }
        else if (k === "mat") {
          // 재질을 고르면 대표값을 채움 (값은 따로 고칠 수 있음)
          const m = CAD.MATERIALS[t.value];
          if (m) { e.mat = t.value; e.eps = m.eps; e.k = m.k; e.mu = m.mu; }
          else { delete e.mat; delete e.eps; delete e.k; delete e.mu; }
        }
        else if (k === "wall") { if (t.checked) delete e.wall; else e.wall = false; }
        else if (t.value === "") delete e[k];
        else if (isFinite(Number(t.value))) e[k] = Number(t.value);
      });
    } else if (t.dataset.geom && sel.length === 1) {
      const e = sel[0], k = t.dataset.geom;
      try {
        const n = CAD.normalize(Object.assign({}, e, { [k]: k === "text" || k === "txt" ? t.value : Number(t.value) }));
        Object.assign(e, n, { id: e.id });
        if (k === "txt" && !n.txt) delete e.txt;
      } catch (err) { CAD.message(err.message); }
    }
    CAD.changed();
  }

  // ---------- 층 ----------
  function renderLayers() {
    const box = $("layers");
    box.innerHTML = S.doc.layers.map(function (l, i) {
      const n = S.doc.entities.filter(function (e) { return e.layer === l.name; }).length;
      return '<div class="layer-row' + (S.doc.current === l.name ? " cur" : "") + '" data-i="' + i + '">' +
        '<input type="color" value="' + l.color + '" data-lcolor>' +
        '<button type="button" class="lname" data-lcur>' + esc(l.name) + " <small>(" + n + ")</small>" + (S.doc.current === l.name ? " ✓" : "") + "</button>" +
        '<select data-llt>' + Object.keys(CAD.LINETYPES).map(function (k) { return '<option value="' + k + '"' + ((l.lt || "continuous") === k ? " selected" : "") + ">" + CAD.LINETYPES[k] + "</option>"; }).join("") + "</select>" +
        '<button type="button" data-lhide>' + (l.hidden ? "숨김" : "보임") + "</button>" +
        (S.doc.layers.length > 1 ? '<button type="button" data-ldel>삭제</button>' : "") + "</div>";
    }).join("");
  }

  $("layers") && $("layers").addEventListener("click", function (ev) {
    const row = ev.target.closest(".layer-row");
    if (!row) return;
    const l = S.doc.layers[Number(row.dataset.i)];
    if (ev.target.closest("[data-lcur]")) S.doc.current = l.name;
    else if (ev.target.closest("[data-lhide]")) l.hidden = !l.hidden;
    else if (ev.target.closest("[data-ldel]")) {
      const n = S.doc.entities.filter(function (e) { return e.layer === l.name; }).length;
      if (n && !window.confirm("'" + l.name + "' 층의 도형 " + n + "개도 같이 지울까요?")) return;
      CAD.checkpoint();
      S.doc.entities = S.doc.entities.filter(function (e) { return e.layer !== l.name; });
      S.doc.layers.splice(Number(row.dataset.i), 1);
      if (S.doc.current === l.name) S.doc.current = S.doc.layers[0].name;
    } else return;
    CAD.changed();
  });
  $("layers").addEventListener("change", function (ev) {
    const row = ev.target.closest(".layer-row");
    if (!row) return;
    const l = S.doc.layers[Number(row.dataset.i)];
    CAD.checkpoint();
    if (ev.target.matches("[data-lcolor]")) l.color = ev.target.value;
    else if (ev.target.matches("[data-llt]")) { if (ev.target.value === "continuous") delete l.lt; else l.lt = ev.target.value; }
    else return;
    CAD.changed();
  });

  // 기계 도면에서 흔히 쓰는 층 (KS/ISO 관례: 외형선 굵은 실선, 중심선 일점쇄선, 숨은선 파선)
  // [이름, 색, 선종류, 선가중치 mm, 설명]
  const PRESET_LAYERS = [["외형선", "#ffffff", "continuous", 0.5, "보이는 윤곽"], ["중심선", "#ff0000", "center", 0.18, "대칭축·원 중심"], ["숨은선", "#ffff00", "hidden", 0.25, "보이지 않는 윤곽"], ["치수", "#00ffff", "continuous", 0.18, "치수·지시선"], ["글자", "#00ff00", "continuous", 0.18, "제목·주기"], ["가상선", "#ff00ff", "phantom", 0.18, "움직이는 위치·인접 부품"]];
  function presetLayers() {
    CAD.checkpoint();
    PRESET_LAYERS.forEach(function (p) {
      const l = CAD.addLayer(p[0], p[1]);
      if (p[2] !== "continuous") l.lt = p[2];
      l.lw = p[3]; l.desc = p[4];
    });
    S.doc.current = "외형선";
    CAD.changed();
    CAD.message("기계 도면 층을 만들었어요. 지금 층: 외형선");
  }

  // ---------- 빈 도면 안내 ----------
  function renderEmpty() {
    const card = $("empty-card");
    if (card) card.hidden = S.doc.entities.length > 0 || emptyDismissed;
  }
  let emptyDismissed = false;
  // 그리기·부품 넣기 같은 도구를 켜면 안내 카드는 치움 (클릭을 가로채지 않게)
  document.addEventListener("cad-tool", function (ev) { if (ev.detail !== "select" && !emptyDismissed) { emptyDismissed = true; renderEmpty(); } });

  // ---------- 예제 ----------
  const EXAMPLES = {
    plate: function () {
      const L = [["외곽", "#2a78d6"], ["구멍", "#eb6834"], ["치수", "#1baf7a"], ["글자", "#eda100"]];
      return { name: "구멍 뚫린 판", layers: L, entities: [
        { type: "rect", x: 0, y: 0, w: 200, h: 120, height: 10, layer: "외곽" },
        { type: "circle", cx: 15, cy: 15, r: 5, layer: "구멍" }, { type: "circle", cx: 185, cy: 15, r: 5, layer: "구멍" },
        { type: "circle", cx: 185, cy: 105, r: 5, layer: "구멍" }, { type: "circle", cx: 15, cy: 105, r: 5, layer: "구멍" },
        { type: "circle", cx: 100, cy: 60, r: 25, layer: "구멍" },
        { type: "dim", x1: 0, y1: 0, x2: 200, y2: 0, off: -15, layer: "치수" },
        { type: "dim", x1: 0, y1: 120, x2: 0, y2: 0, off: -15, layer: "치수" },
        { type: "dim", x1: 0, y1: 105, x2: 15, y2: 105, off: 25, layer: "치수" },
        { type: "text", x: 30, y: 128, text: "판 두께 10 · 구멍 Ø10 ×4, Ø50", size: 6, layer: "글자" },
      ] };
    },
    cap: function () {
      return { name: "평행판 커패시터", layers: [["전극", "#e34948"], ["접지", "#2a78d6"]], entities: [
        { type: "rect", x: 0, y: 30, w: 100, h: 5, v: 100, layer: "전극" },
        { type: "rect", x: 0, y: 0, w: 100, h: 5, v: -100, layer: "접지" },
        { type: "text", x: 0, y: 40, text: "+100V", size: 6, layer: "전극" },
        { type: "text", x: 0, y: -10, text: "-100V", size: 6, layer: "접지" },
      ], sim: { kind: "electro" } };
    },
    cap3d: function () {
      // 위아래로 겹친 두 판 (간격 10mm) → 3D 전기장·정전용량
      return { name: "평행판 축전기 3D", layers: [["전극", "#e34948"], ["접지", "#2a78d6"], ["글자", "#eda100"]], entities: [
        { type: "rect", x: 0, y: 0, w: 60, h: 40, z: 0, height: 2, v: 100, layer: "전극" },
        { type: "rect", x: 0, y: 0, w: 60, h: 40, z: 12, height: 2, v: 0, layer: "접지" },
        { type: "text", x: 0, y: 45, text: "아래 판 +100V (z 0~2) · 위 판 0V (z 12~14) · 간격 10mm", size: 3, layer: "글자" },
      ], sim: { kind: "electro", dimension: "3d" } };
    },
    bracket: function () {
      // 모깎기한 외곽 + 장공 + 구멍 → 3D·STEP에서 곡면이 진짜 원통면
      const L = [["외곽", "#2a78d6"], ["구멍", "#eb6834"], ["치수", "#1baf7a"]];
      const s = 0.41421356237;
      return { name: "브래킷 (모깎기·장공)", layers: L, entities: [
        { type: "polyline", closed: true, height: 8, layer: "외곽", pts: [[10, 0], [110, 0], [120, 10], [120, 60], [110, 70], [10, 70], [0, 60], [0, 10]], bulges: [0, s, 0, s, 0, s, 0, s] },
        { type: "polyline", closed: true, layer: "구멍", pts: [[30, 28], [60, 28], [60, 42], [30, 42]], bulges: [0, 1, 0, 1] },
        { type: "circle", cx: 95, cy: 35, r: 8, layer: "구멍" },
        { type: "dim", x1: 0, y1: 0, x2: 120, y2: 0, off: -12, layer: "치수" },
        { type: "dim", x1: 0, y1: 70, x2: 0, y2: 0, off: -12, layer: "치수" },
        { type: "dimrad", cx: 110, cy: 60, r: 10, ang: 45, layer: "치수" },
        { type: "dimdia", cx: 95, cy: 35, r: 8, ang: -45, layer: "치수" },
      ] };
    },
    wire: function () {
      return { name: "평행 전선", layers: [["전선", "#eb6834"]], entities: [
        { type: "circle", cx: -30, cy: 0, r: 5, i: 100, layer: "전선" },
        { type: "circle", cx: 30, cy: 0, r: 5, i: -100, layer: "전선" },
        { type: "text", x: -42, y: 10, text: "+100A", size: 5, layer: "전선" },
        { type: "text", x: 20, y: 10, text: "-100A", size: 5, layer: "전선" },
      ], sim: { kind: "magnet" } };
    },
    coil3d: function () {
      // 감은 코일 4바퀴(높이 없는 원 = 한 바퀴, 그린 방향으로 전류) + 가운데 철심
      const turns = [-15, -5, 5, 15].map(function (z) { return { type: "circle", cx: 0, cy: 0, r: 20, z: z, i: 100, layer: "코일" }; });
      return { name: "철심 코일 3D", layers: [["코일", "#eb6834"], ["철심", "#888888"], ["글자", "#eda100"]], entities: turns.concat([
        { type: "circle", cx: 0, cy: 0, r: 6, z: -40, height: 80, mat: "steel", mu: 2000, eps: 1, k: 50, layer: "철심" },
        { type: "text", x: -20, y: 25, text: "코일 4바퀴 × 100A · 철심 μr 2000", size: 3, layer: "글자" },
      ]), sim: { kind: "magnet", dimension: "3d" } };
    },
    chip: function () {
      // 알루미늄 판 위 5W 칩, 판 밑은 25°C 냉각판
      return { name: "칩 방열 (재질·발열)", layers: [["냉각판", "#2a78d6"], ["판", "#888888"], ["칩", "#e34948"]], entities: [
        { type: "rect", x: 0, y: 0, w: 60, h: 40, z: -3, height: 3, t: 25, layer: "냉각판" },
        { type: "rect", x: 0, y: 0, w: 60, h: 40, z: 0, height: 2, mat: "fr4", eps: 4.4, k: 0.3, mu: 1, layer: "판" },
        { type: "rect", x: 25, y: 15, w: 10, h: 10, z: 2, height: 1, mat: "silicon", eps: 11.7, k: 150, mu: 1, p: 5, layer: "칩" },
      ], sim: { kind: "heat", dimension: "3d", ambient: 25 } };
    },
    wind3d: function () {
      return { name: "건물 사이 바람 3D", layers: [["건물", "#888888"]], entities: [
        { type: "rect", x: 0, y: 0, w: 20, h: 20, height: 40, layer: "건물" },
        { type: "rect", x: 35, y: 12, w: 30, h: 15, height: 25, layer: "건물" },
      ], sim: { kind: "cfd", dimension: "3d", reynolds: 100, ground: true } };
    },
    cyl: function () {
      return { name: "원기둥 주위 흐름", layers: [["물체", "#888888"]], entities: [
        { type: "circle", cx: 0, cy: 0, r: 20, height: 100, layer: "물체" },
      ], sim: { kind: "cfd" } };
    },
    heat: function () {
      return { name: "열원과 냉각관", layers: [["열원", "#e34948"], ["냉각", "#2a78d6"]], entities: [
        { type: "rect", x: -10, y: -10, w: 20, h: 20, t: 90, layer: "열원" },
        { type: "circle", cx: 45, cy: 20, r: 8, t: 5, layer: "냉각" },
        { type: "line", x1: -50, y1: -40, x2: 50, y2: -40, t: 40, layer: "열원" },
      ], sim: { kind: "heat" } };
    },
    room: function () {
      return { name: "방 평면도", layers: [["벽", "#888888"], ["가구", "#eb6834"], ["치수", "#1baf7a"], ["글자", "#eda100"]], entities: [
        { type: "rect", x: -150, y: -150, w: 4300, h: 3300, height: 2400, layer: "벽" },
        { type: "rect", x: 0, y: 0, w: 4000, h: 3000, layer: "벽" },
        { type: "rect", x: 1500, y: 1100, w: 1200, h: 800, height: 750, layer: "가구" },
        { type: "rect", x: 100, y: 2000, w: 2000, h: 900, height: 450, layer: "가구" },
        { type: "dim", x1: -150, y1: -150, x2: 4150, y2: -150, off: -400, layer: "치수" },
        { type: "dim", x1: -150, y1: 3150, x2: -150, y2: -150, off: -400, layer: "치수" },
        { type: "text", x: 1700, y: 600, text: "거실", size: 250, layer: "글자" },
      ] };
    },
  };

  function loadExample(key) {
    const ex = EXAMPLES[key]();
    const doc = CAD.newDoc();
    doc.name = ex.name;
    ex.layers.forEach(function (l) { doc.layers.push({ name: l[0], color: l[1] }); });
    doc.current = ex.layers[0][0];
    doc.entities = ex.entities.map(function (e, i) {
      const n = CAD.normalize(Object.assign({}, e, { layer: undefined }));
      n.layer = e.layer;
      n.id = i + 1;
      return n;
    });
    doc.nextId = doc.entities.length + 1;
    CAD.replaceDoc(doc);
    closeSheets();
    CAD.zoomExtents();
    if (ex.sim) {
      setSimForm(ex.sim);
      CAD.message("예제를 불러왔어요. '해석' 탭에서 ▶ 시작을 눌러 보세요");
    } else if (ex.entities.some(function (e) { return e.height; })) CAD.message("예제를 불러왔어요. '3D' 탭에서 입체로 볼 수 있어요");
  }

  // ---------- 시뮬레이션 폼 ----------
  const SIM_HELP = {
    electro: "도형을 선택하고 속성에서 <b>전압</b>을 넣으세요(예: +100, 0). 바깥 경계는 0V. 색은 전위, 검은 선은 등전위선, 화살표는 전기장 방향. 전압 없는 도형에 <b>재질</b>(비유전율 ε)을 주면 유전체가 돼요.",
    magnet: "도선 단면(원·사각형)에 <b>전류</b>[A]를 넣으세요. +는 화면 밖으로 나오는 방향. 색은 자속밀도 |B|, 선은 자기력선. 전류 없는 도형에 <b>재질</b>(비투자율 μ, 예: 철)을 주면 자기장이 그쪽으로 모여요.",
    heat: "도형에 <b>온도</b>를 넣으면 그 온도로 고정되고, <b>발열</b>[W]을 넣으면 열이 나요. <b>재질</b>(열전도율 k)을 주면 그 재질로 계산하고, 재질 없는 곳은 '바깥 매질'(기본 공기). 색은 온도, 화살표는 열이 흐르는 방향(정상 상태).",
    cfd: "왼쪽에서 바람이 불어요. 보이는 도형이 모두 장애물(속성의 '유체 장애물' 해제 가능). 레이놀즈수가 크면(≈100 이상) 뒤쪽에 소용돌이가 생겨요.",
    space3d: {
      electro: "<br><b>3D 입체:</b> 도형의 두께·바닥(z)대로 입체 공간에서 계산해요(두께 없는 도형은 얇은 판). 아래 막대로 단면 위치를 옮겨 보고, 전체 결과는 VTK로 저장해 ParaView에서 보세요.",
      heat: "<br><b>3D 입체:</b> 두께·바닥(z)대로 입체로 계산해요. 발열은 도형 부피 전체에 고르게 나눠요. 아래 막대로 단면을 옮겨 보고, 전체 결과는 VTK로 저장하세요.",
      magnet: "<br><b>3D 입체:</b> 두께 <b>없는</b> 닫힌 도형(원·사각형·폴리선)은 <b>코일 한 바퀴</b>예요 — 그린 방향(원은 반시계)으로 전류가 흘러요. 두께 <b>있는</b> 도형에 전류를 주면 세로로 긴 도선, 재질(μ)을 주면 철심이 돼요. 색은 |B|, 화살표는 단면 안의 B 방향.",
      cfd: "<br><b>3D 입체:</b> <b>두께 있는</b> 도형이 장애물이에요. '바닥 있음'이면 바닥에 붙은 건물·차처럼, 끄면 공중에 뜬 물체처럼 계산해요. 칸 수가 정해져 있어 시간이 좀 걸려요(데스크탑 권장). 결과는 VTK로 저장해 ParaView에서 보세요.",
    },
  };
  function updateSimForm() {
    const f = $("sim-form");
    const k = f.kind.value;
    f.querySelectorAll(".only-cfd").forEach(function (el) { el.hidden = k !== "cfd"; });
    f.querySelectorAll(".only-heat").forEach(function (el) { el.hidden = k !== "heat"; });
    const is3 = f.space.value === "3d";
    f.querySelectorAll(".only-cfd3d").forEach(function (el) { el.hidden = !(k === "cfd" && is3); });
    $("sim-help").innerHTML = SIM_HELP[k] + (is3 ? SIM_HELP.space3d[k] : "");
  }
  function setSimForm(p) {
    const f = $("sim-form");
    if (p.kind) f.kind.value = p.kind;
    if (p.resolution) {
      const opts = Array.from(f.res.options).map(function (o) { return Number(o.value); });
      if (opts.indexOf(Number(p.resolution)) < 0) { const o = document.createElement("option"); o.value = p.resolution; o.textContent = p.resolution + "칸"; f.res.appendChild(o); }
      f.res.value = String(p.resolution);
    }
    if (p.reynolds) f.re.value = p.reynolds;
    if (p.show) f.show.value = p.show;
    if (p.ambient !== undefined) f.ambient.value = p.ambient;
    if (p.ground !== undefined) f.ground.checked = p.ground !== false;
    if (p.background_k || p.kbg) {
      const v = String(p.background_k || p.kbg);
      if (!Array.from(f.kbg.options).some(function (o) { return o.value === v; })) { const o = document.createElement("option"); o.value = v; o.textContent = v + " W/mK"; f.kbg.appendChild(o); }
      f.kbg.value = v;
    }
    f.space.value = p.dimension === "3d" ? "3d" : "2d";
    updateSimForm();
  }
  CAD.setSimForm = setSimForm;

  // ---------- 시트(메뉴·AI) ----------
  function closeSheets() {
    $("menu").hidden = true;
  }

  function openMenu() {
    $("doc-name").value = S.doc.name || "";
    document.querySelectorAll("[data-meta]").forEach(function (i) { i.value = (S.doc.meta || {})[i.dataset.meta] || ""; });
    renderLayers();
    $("menu").hidden = false;
  }

  function toggleAi(force) {
    const p = $("ai-panel");
    p.hidden = force === undefined ? !p.hidden : !force;
    document.body.classList.toggle("ai-open", !p.hidden);
    $("btn-ai").classList.toggle("active", !p.hidden);
    setTimeout(function () { CAD.resize2d(); CAD.show3d && currentView === "3d" && CAD.show3d(); CAD.simResize(); }, 30);
    if (!p.hidden && window.innerWidth > 700) $("ai-input").focus();
  }

  // ---------- 파일 ----------
  function openFile(file) {
    const reader = new FileReader();
    reader.onload = async function () {
      try {
        const bytes = reader.result;
        let text, dwg = false;
        if (CAD.dwg && (/\.dwg$/i.test(file.name) || CAD.dwg.isDwg(bytes))) {
          // DWG: 변환기로 DXF로 바꾼 뒤 아래 DXF 읽기로
          dwg = true;
          CAD.message("DWG를 여는 중… (처음 한 번은 변환기 약 8MB를 받아요)");
          text = await CAD.dwg.toDxf(bytes, function (got, total) {
            CAD.message("변환기 받는 중 " + (total ? Math.round((got / total) * 100) + "%" : Math.round(got / 1048576) + "MB"));
          });
        } else text = CAD.dwg ? CAD.dwg.decode(bytes) : new TextDecoder().decode(bytes);
        if (dwg || /\.dxf$/i.test(file.name) || /^\s*0\s*\r?\n\s*SECTION/.test(text)) {
          // DXF는 새 도면으로 열고 파일 이름을 도면 이름으로 (지금 도면은 '내 도면' 목록에 남음)
          if (CAD.files) CAD.files.saveNow();
          const nd = CAD.newDoc();
          nd.name = file.name.replace(/\.(dxf|dwg)$/i, "");
          CAD.replaceDoc(nd);
          const r = CAD.importDxf(text);
          CAD.zoomExtents();
          const sk = Object.keys(r.skippedTypes || {}).map(function (k) { return k + " " + r.skippedTypes[k]; }).join(", ");
          CAD.message((dwg ? "DWG" : "DXF") + "에서 도형 " + r.count + "개" + (r.blocks ? " · 블록 " + r.blocks + "종류" : "") + "를 불러왔어요" +
            (r.units && r.units !== "mm" ? "\n⚠ 도면 단위가 " + r.units + "예요 (숫자는 그대로, mm로 읽음)" : "") +
            (r.paper ? "\n배치(종이) 도형 " + r.paper + "개는 숨긴 '배치' 층에 (층 창에서 켜기)" : "") +
            (r.approx ? "\n가로·세로 배율이 다른 블록 " + r.approx + "개는 비슷하게 맞춤" : "") +
            (r.skipped ? "\n못 읽은 것 " + r.skipped + "개" + (sk ? " (" + sk + ")" : "") : ""));
        } else {
          const d = JSON.parse(text);
          if (!d || !Array.isArray(d.entities)) throw new Error("도면 파일이 아니에요");
          CAD.replaceDoc(d);
          CAD.zoomExtents();
          CAD.message("'" + S.doc.name + "'을(를) 열었어요");
        }
        closeSheets();
      } catch (err) {
        CAD.message("열 수 없어요: " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function fileAction(a) {
    if (a === "new") {
      if (S.doc.entities.length && !window.confirm("새 도면을 시작할까요? 지금 도면은 '내 도면' 목록에 저장돼 있어요.")) return;
      CAD.replaceDoc(CAD.newDoc());
      CAD.zoomExtents();
      closeSheets();
    } else if (a === "open") $("file-open").click();
    else if (a === "json") CAD.exportJson();
    else if (a === "dxf") CAD.exportDxf({ with3d: $("dxf-3d").checked });
    else if (a === "step") { const r = CAD.exportStep(); if (r.solids) CAD.message("STEP 저장: 솔리드 " + r.solids + "개" + (r.skipped.length ? " (못 만든 것 " + r.skipped.length + "개)" : "")); }
    else if (a === "obj") { const r = CAD.makeObj(); if (!r.triangles) CAD.message("입체가 없어요. 닫힌 도형에 두께를 넣어 주세요"); else CAD.download(CAD.safeName() + ".obj", r.text, "model/obj"); }
    else if (a === "svg") CAD.exportSvg($("pdf-mono").checked);
    else if (a === "stl") CAD.exportStl();
    else if (a === "pdf") {
      if (!S.doc.entities.length) { CAD.message("도면이 비었어요"); return; }
      const r = CAD.exportPdf({ paper: $("pdf-paper").value, orientation: $("pdf-orient").value, mono: $("pdf-mono").checked, scale: Number($("pdf-scale").value) });
      CAD.message("PDF를 만들었어요 · 축척 " + r.label);
    }
  }

  // ---------- 리본 (컴퓨터 화면: 오토캐드처럼 탭·묶음) ----------
  function bindRibbon() {
    const rb = document.querySelector(".ribbon");
    if (!rb) return;
    document.querySelectorAll("[data-tooldup]").forEach(function (b) { b.addEventListener("click", function () { CAD.setTool(b.dataset.tooldup); }); });
    document.querySelectorAll("[data-cmd]").forEach(function (b) {
      b.addEventListener("click", function () { b.dataset.cmd.split(" ").forEach(function (c) { CAD.runInput(c); }); });
    });
    function showTab(t) {
      rb.dataset.tab = t;
      rb.querySelectorAll("[data-rtab-btn]").forEach(function (b) { b.classList.toggle("on", b.dataset.rtabBtn === t); });
      try { localStorage.setItem("cad.ribbonTab", t); } catch (e) { /* */ }
    }
    rb.querySelectorAll("[data-rtab-btn]").forEach(function (b) { b.addEventListener("click", function () { showTab(b.dataset.rtabBtn); }); });
    let saved = "home";
    try { saved = localStorage.getItem("cad.ribbonTab") || "home"; } catch (e) { /* */ }
    showTab(saved);
    // 마우스를 올리면 이름과 단축키 (오토캐드 툴팁처럼)
    document.querySelectorAll("[data-tool],[data-tooldup]").forEach(function (b) {
      const d = CAD.TOOLS[b.dataset.tool || b.dataset.tooldup];
      if (d) b.title = (d.label || b.textContent.trim()) + (d.alias && d.alias.length ? "  (" + d.alias.slice(0, 3).join(", ") + ")" : "");
    });
    // 현재 층 고르기
    const sel = $("rb-layer");
    function fillLayers() {
      if (!sel) return;
      sel.innerHTML = S.doc.layers.map(function (l) { return "<option" + (l.name === S.doc.current ? " selected" : "") + ">" + esc(l.name) + "</option>"; }).join("");
    }
    if (sel) sel.addEventListener("change", function () { S.doc.current = sel.value; CAD.changed(); CAD.message("현재 층: " + sel.value); });
    document.addEventListener("cad-changed", fillLayers);
    fillLayers();
    $("rb-layers").addEventListener("click", function () { CAD.showLayerManager(); });
    document.querySelectorAll('[data-mb="menu"]').forEach(function (b) { b.addEventListener("click", function () { openMenu(); }); });
    // 명령 기록 (명령줄 위 3줄, 오토캐드처럼)
    const hist = $("cmd-history"), lines = [];
    function push(t) {
      t = String(t || "").trim();
      if (!t || lines[lines.length - 1] === t) return;
      lines.push(t);
      while (lines.length > 30) lines.shift();
      render();
    }
    function render() {
      // 지금 안내 줄과 같은 마지막 줄은 빼고 3줄
      const cur = $("cad-prompt").textContent.trim(), L = lines.slice();
      if (L[L.length - 1] === cur) L.pop();
      hist.textContent = L.slice(-3).join("\n");
    }
    CAD.cmdHistory = function () { return lines.slice(); };
    ["cad-prompt", "cad-message"].forEach(function (id) {
      const el = $(id);
      new MutationObserver(function () { if (!el.hidden) push(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    });
    $("cmd-form").addEventListener("submit", function () { const v = $("cmd-input").value.trim(); if (v) push((/^[a-z?]/i.test(v) ? "명령: " : "› ") + v.toUpperCase()); }, true);
    // 상태 막대 좌표
    const co = $("cad-coords"), sb = $("sb-coords");
    if (co && sb) new MutationObserver(function () { sb.textContent = co.textContent.replace(/^x (\S+)\s+y (\S+)/, "$1, $2"); }).observe(co, { childList: true, characterData: true, subtree: true });
  }

  // ---------- 연결 ----------
  function bind() {
    document.querySelectorAll("[data-view]").forEach(function (b) { b.addEventListener("click", function () { showView(b.dataset.view); }); });
    document.querySelectorAll("[data-tool]").forEach(function (b) { b.addEventListener("click", function () { CAD.setTool(b.dataset.tool); }); });
    document.querySelectorAll("[data-act]").forEach(function (b) {
      b.addEventListener("click", function () {
        const a = b.dataset.act;
        if (a === "erase") CAD.eraseSelection();
        if (a === "undo") CAD.undo();
        if (a === "redo") CAD.redo();
        if (a === "fit") CAD.zoomExtents();
        if (a === "stl") CAD.exportStl();
        if (a === "selall") { S.doc.entities.forEach(function (e) { if (CAD.layerVisible(e)) S.selection.add(e.id); }); CAD.changed(); }
      });
    });
    document.querySelectorAll("[data-opt]").forEach(function (b) {
      b.classList.toggle("on", Boolean(CAD.opts[b.dataset.opt]));
      b.addEventListener("click", function () { toggleOpt(b.dataset.opt); });
    });
    $("btn-keys").addEventListener("click", function () { CAD.showKeys(); });
    bindRibbon();
    // 명령 칸에서 Space = Enter (오토캐드처럼)
    $("cmd-input").addEventListener("keydown", function (ev) {
      if (ev.key === " " && !ev.isComposing) { ev.preventDefault(); const v = $("cmd-input").value; $("cmd-input").value = ""; CAD.runInput(v); }
    });
    // 점 잡기 종류 고르기 (기기에 저장)
    $("btn-snaps").addEventListener("click", function () { $("snap-pop").hidden = !$("snap-pop").hidden; });
    document.querySelectorAll("[data-snap]").forEach(function (c) {
      c.checked = CAD.opts.snaps[c.dataset.snap] !== false;
      c.addEventListener("change", function () {
        CAD.opts.snaps[c.dataset.snap] = c.checked;
        localStorage.setItem("cad-snaps", JSON.stringify(CAD.opts.snaps));
      });
    });
    $("polar-step").addEventListener("change", function () { CAD.opts.polarStep = Number(this.value); });
    document.querySelectorAll("[data-v3]").forEach(function (b) {
      b.addEventListener("click", function () { if (b.dataset.v3 === "fit") CAD.fit3d(); else CAD.setView3d(b.dataset.v3); });
    });
    $("cmd-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      const v = $("cmd-input").value;
      $("cmd-input").value = "";
      CAD.runInput(v);
    });
    $("btn-ok").addEventListener("click", function () {
      const v = $("cmd-input").value;
      $("cmd-input").value = "";
      if (v.trim()) CAD.runInput(v); else CAD.confirm();
    });
    $("btn-esc").addEventListener("click", function () { $("cmd-input").value = ""; CAD.cancel(); });
    $("props").addEventListener("click", function (ev) { if (ev.target.closest("#props-toggle")) { propsOpen = !propsOpen; renderProps(); } });
    $("props").addEventListener("change", onPropChange);

    $("btn-menu").addEventListener("click", openMenu);
    document.querySelectorAll("[data-close]").forEach(function (b) { b.addEventListener("click", function () { $(b.dataset.close).hidden = true; }); });
    $("btn-ai").addEventListener("click", function () { toggleAi(); });
    $("ai-close").addEventListener("click", function () { toggleAi(false); });
    $("doc-name").addEventListener("change", function () { S.doc.name = $("doc-name").value.trim() || "도면"; CAD.changed(); });
    document.querySelectorAll("[data-file]").forEach(function (b) { b.addEventListener("click", function () { fileAction(b.dataset.file); }); });
    $("file-open").addEventListener("change", function (ev) { if (ev.target.files[0]) openFile(ev.target.files[0]); ev.target.value = ""; });
    $("layer-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      try {
        const l = CAD.addLayer($("layer-name").value, $("layer-color").value);
        S.doc.current = l.name;
        $("layer-name").value = "";
        CAD.changed();
      } catch (err) { CAD.message(err.message); }
    });
    document.querySelectorAll("[data-example]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (S.doc.entities.length && !window.confirm("지금 도면 대신 예제를 열까요? (되돌리기로 복구 가능)")) return;
        loadExample(b.dataset.example);
      });
    });

    $("sim-form").addEventListener("change", function (ev) {
      if (ev.target.name === "kind" || ev.target.name === "space") updateSimForm();
      if (ev.target.name === "show") CAD.simShow(ev.target.value); // 유체: 계산 중에도 표시 바꾸기
    });
    // 3D 결과: 단면 막대
    function syncSlice() {
      const j = CAD.simJob();
      const bar = $("sim-slice");
      bar.hidden = !(j && j.dim3 && !j.flat);
      if (bar.hidden) return;
      $("sim-axis").value = j.slice.axis;
      if (document.activeElement !== $("sim-slice-pos")) $("sim-slice-pos").value = j.slice.t;
      $("sim-slice-label").textContent = j.view ? j.view.label.replace(/^.*\((.*)\).*$/, "$1") : "";
    }
    document.addEventListener("sim-progress", syncSlice);
    $("sim-slice-pos").addEventListener("input", function () { CAD.simSlice(null, this.value); syncSlice(); });
    $("sim-axis").addEventListener("change", function () { CAD.simSlice(this.value, 0.5); $("sim-slice-pos").value = 0.5; syncSlice(); });
    $("sim-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      const f = $("sim-form");
      try {
        const dim3 = f.space.value === "3d";
        CAD.simStart({ kind: f.kind.value, res: f.res.value, re: f.re.value, show: f.show.value, ambient: f.ambient.value, kbg: f.kbg.value, ground: f.ground.checked, dim3: dim3 });
        syncSlice();
      } catch (err) {
        $("sim-stats").textContent = err.message;
      }
    });
    $("sim-stop").addEventListener("click", CAD.simStop);
    document.querySelectorAll("[data-simx]").forEach(function (b) { b.addEventListener("click", function () { CAD.simExport(b.dataset.simx); }); });
    document.querySelectorAll("[data-meta]").forEach(function (i) {
      i.addEventListener("change", function () { S.doc.meta = S.doc.meta || {}; S.doc.meta[i.dataset.meta] = i.value.trim(); CAD.changed(); });
    });
    $("layer-preset").addEventListener("click", presetLayers);
    CAD.presetLayers = presetLayers;
    $("layer-mgr-open").addEventListener("click", function () { closeSheets(); CAD.showLayerManager(); });
    document.querySelectorAll("[data-empty]").forEach(function (b) {
      b.addEventListener("click", function () {
        const a = b.dataset.empty;
        if (a === "example") { openMenu(); setTimeout(function () { const h = Array.from(document.querySelectorAll("#menu h3")).find(function (x) { return /예제/.test(x.textContent); }); if (h) h.scrollIntoView(); }, 50); }
        if (a === "draw") { emptyDismissed = true; renderEmpty(); CAD.setTool("rect"); }
        if (a === "ai") { emptyDismissed = true; renderEmpty(); toggleAi(true); }
        if (a === "open") $("file-open").click();
      });
    });

    document.addEventListener("cad-changed", function () {
      renderProps();
      renderEmpty();
      if (!$("menu").hidden) renderLayers();
    });

    // 키보드 (컴퓨터) — 오토캐드 기본 단축키
    const FKEYS = { F3: "osnap", F7: "grid", F8: "ortho", F9: "gridSnap", F10: "polar", F12: "dyn" };
    document.addEventListener("keydown", function (ev) {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      const inCmd = document.activeElement && document.activeElement.id === "cmd-input";
      if (currentView === "2d" && (FKEYS[ev.key] || ev.key === "F1") && (!typing || inCmd)) {
        ev.preventDefault();
        if (ev.key === "F1") CAD.showKeys(); else toggleOpt(FKEYS[ev.key], true);
        return;
      }
      if ((ev.ctrlKey || ev.metaKey) && !typing) {
        const k = ev.key.toLowerCase();
        if (k === "z") { ev.preventDefault(); if (ev.shiftKey) CAD.redo(); else CAD.undo(); }
        if (k === "y") { ev.preventDefault(); CAD.redo(); }
        if (k === "s") { ev.preventDefault(); CAD.setTool(ev.shiftKey ? "saveas" : "qsave"); return; }
        if (currentView !== "2d") return;
        if (k === "a") { ev.preventDefault(); S.doc.entities.forEach(function (e) { if (CAD.layerVisible(e)) S.selection.add(e.id); }); CAD.changed(); }
        if (k === "c") { ev.preventDefault(); CAD.copyClip(false); }
        if (k === "x") { ev.preventDefault(); CAD.copyClip(true); }
        if (k === "v") { ev.preventDefault(); CAD.setTool("paste"); }
        return;
      }
      if (typing) {
        if (ev.key === "Escape" && document.activeElement.id === "cmd-input") { document.activeElement.value = ""; document.activeElement.blur(); CAD.cancel(); }
        return;
      }
      if (currentView !== "2d") return;
      if (ev.key === "Escape") CAD.cancel();
      else if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); CAD.repeatOrConfirm(); }
      else if (ev.key === "Delete" || ev.key === "Backspace") CAD.eraseSelection();
      else if (ev.key.length === 1 && !ev.altKey) { $("cmd-input").focus(); }
    });
  }

  // 켜기/끄기 (버튼·F키 같이)
  const OPT_NAMES = { osnap: "점 잡기", grid: "격자", ortho: "직교", gridSnap: "격자 스냅", polar: "극좌표 추적", dyn: "동적 입력", lwt: "선 굵기 보기" };
  function toggleOpt(name, say) {
    CAD.opts[name] = !CAD.opts[name];
    if (name === "ortho" && CAD.opts.ortho) CAD.opts.polar = false; // 오토캐드처럼 직교와 극좌표는 하나만
    if (name === "polar" && CAD.opts.polar) CAD.opts.ortho = false;
    document.querySelectorAll("[data-opt]").forEach(function (b) { b.classList.toggle("on", Boolean(CAD.opts[b.dataset.opt])); });
    if (say) CAD.message((OPT_NAMES[name] || name) + (CAD.opts[name] ? " 켬" : " 끔"));
    CAD.draw();
  }
  CAD.toggleOpt = toggleOpt;
  // 마우스 휠로 도구 줄을 옆으로 넘기기 (좁은 창에서 잘린 도구 보기)
  document.addEventListener("wheel", function (ev) {
    const bar = ev.target.closest && ev.target.closest(".toolbar");
    if (!bar || bar.scrollWidth <= bar.clientWidth || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return;
    bar.scrollLeft += ev.deltaY;
    ev.preventDefault();
  }, { passive: false });

  function start() {
    CAD.init2d();
    try { CAD.init3d(); } catch (e) { console.warn("3D를 켤 수 없음", e); }
    CAD.initSim();
    CAD.initAi();
    bind();
    updateSimForm();
    renderProps();
    renderEmpty();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

// 3D 화면의 "2D 도면 만들기": 도면 화면으로 가서 자동 위치에 정면·평면·우측면·등각도
(function () {
  const b = document.getElementById("v3-drawing");
  if (!b) return;
  b.addEventListener("click", function () {
    try {
      const r = CAD.makeViews({});
      CAD.showView("2d");
      CAD.zoomExtents();
      CAD.message(r.views.join("·") + "를 만들었어요 (선 " + r.count + "개). 축척·숨은선은 명령 VB로 바꿀 수 있어요");
    } catch (err) { CAD.message(err.message); alert(err.message); }
  });
})();
