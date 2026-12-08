// 표준 부품 라이브러리 (KS·ISO 규격 치수): 육각 볼트·육각 구멍 붙이 볼트·너트·평와셔·볼 베어링·키·키홈·나사 구멍
// 고르면 마우스에 붙어 따라오고, 누르면 그 자리에 외형선·중심선·가는선·숨은선 층으로 그려 넣음
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;
  const SIZES = ["M3", "M4", "M5", "M6", "M8", "M10", "M12", "M16", "M20", "M24", "M30"];
  // 미터 보통 나사: 피치 P, 육각 맞변 s, 볼트 머리 높이 k(ISO 4017), 너트 높이 m(ISO 4032)
  const HEX = {
    M3: [0.5, 5.5, 2, 2.4], M4: [0.7, 7, 2.8, 3.2], M5: [0.8, 8, 3.5, 4.7], M6: [1, 10, 4, 5.2], M8: [1.25, 13, 5.3, 6.8],
    M10: [1.5, 16, 6.4, 8.4], M12: [1.75, 18, 7.5, 10.8], M16: [2, 24, 10, 14.8], M20: [2.5, 30, 12.5, 18], M24: [3, 36, 15, 21.5], M30: [3.5, 46, 18.7, 25.6],
  };
  // 육각 구멍 붙이 볼트 ISO 4762: 머리 지름 dk, 육각 렌치 s
  const SOCKET = { M3: [5.5, 2.5], M4: [7, 3], M5: [8.5, 4], M6: [10, 5], M8: [13, 6], M10: [16, 8], M12: [18, 10], M16: [24, 14], M20: [30, 17], M24: [36, 19], M30: [45, 22] };
  // 평와셔 ISO 7089: 안지름 d1, 바깥지름 d2, 두께 h
  const WASHER = { M3: [3.2, 7, 0.5], M4: [4.3, 9, 0.8], M5: [5.3, 10, 1], M6: [6.4, 12, 1.6], M8: [8.4, 16, 1.6], M10: [10.5, 20, 2], M12: [13, 24, 2.5], M16: [17, 30, 3], M20: [21, 37, 3], M24: [25, 44, 4], M30: [31, 56, 4] };
  // 깊은 홈 볼 베어링 (KS B 2023): 안지름 d, 바깥지름 D, 폭 B
  const BEARING = {
    6000: [10, 26, 8], 6001: [12, 28, 8], 6002: [15, 32, 9], 6003: [17, 35, 10], 6004: [20, 42, 12], 6005: [25, 47, 12], 6006: [30, 55, 13], 6007: [35, 62, 14], 6008: [40, 68, 15], 6010: [50, 80, 16],
    6200: [10, 30, 9], 6201: [12, 32, 10], 6202: [15, 35, 11], 6203: [17, 40, 12], 6204: [20, 47, 14], 6205: [25, 52, 15], 6206: [30, 62, 16], 6207: [35, 72, 17], 6208: [40, 80, 18], 6210: [50, 90, 20],
    6300: [10, 35, 11], 6301: [12, 37, 12], 6302: [15, 42, 13], 6303: [17, 47, 14], 6304: [20, 52, 15], 6305: [25, 62, 17], 6306: [30, 72, 19], 6308: [40, 90, 23], 6310: [50, 110, 27],
  };
  // 평행 키 (KS B 1311): 축 지름 범위 → 키 b×h, 축 홈 깊이 t1, 구멍 홈 깊이 t2
  const KEYS = [
    [6, 8, 2, 2, 1.2, 1], [8, 10, 3, 3, 1.8, 1.4], [10, 12, 4, 4, 2.5, 1.8], [12, 17, 5, 5, 3, 2.3], [17, 22, 6, 6, 3.5, 2.8], [22, 30, 8, 7, 4, 3.3],
    [30, 38, 10, 8, 5, 3.3], [38, 44, 12, 8, 5, 3.3], [44, 50, 14, 9, 5.5, 3.8], [50, 58, 16, 10, 6, 4.3], [58, 65, 18, 11, 7, 4.4], [65, 75, 20, 12, 7.5, 4.9], [75, 85, 22, 14, 9, 5.4],
  ];
  const SHAFTS = [8, 10, 12, 15, 16, 18, 20, 22, 25, 28, 30, 32, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80];
  const LENGTHS = [8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 180, 200];

  const KINDS = {
    bolt: { name: "육각 볼트", std: "KS B 1002 · ISO 4017", sizes: SIZES, len: true, views: ["side", "end"], def: ["M10", 40] },
    socket: { name: "육각 구멍 붙이 볼트", std: "KS B 1003 · ISO 4762", sizes: SIZES, len: true, views: ["side", "end"], def: ["M8", 30] },
    nut: { name: "육각 너트", std: "KS B 1012 · ISO 4032", sizes: SIZES, views: ["end", "side"], def: ["M10"] },
    washer: { name: "평와셔", std: "KS B 1326 · ISO 7089", sizes: SIZES, views: ["end", "side"], def: ["M10"] },
    tap: { name: "나사 구멍 (탭)", std: "KS B 0201 · ISO 261", sizes: SIZES, views: ["end"], def: ["M8"] },
    bearing: { name: "깊은 홈 볼 베어링", std: "KS B 2023 · ISO 15", sizes: Object.keys(BEARING), views: ["side", "end"], def: ["6204"] },
    shaftkey: { name: "축 키홈 (단면)", std: "KS B 1311", sizes: SHAFTS.map(String), views: ["end"], def: ["30"], unit: "축 지름 mm" },
    hubkey: { name: "구멍 키홈 (보스)", std: "KS B 1311", sizes: SHAFTS.map(String), views: ["end"], def: ["30"], unit: "구멍 지름 mm" },
    key: { name: "평행 키 (둥근 끝)", std: "KS B 1311", sizes: SHAFTS.map(String), len: true, views: ["end", "side"], def: ["30", 40], unit: "축 지름 mm" },
  };
  const VIEW_NAMES = { side: "옆모습", end: "끝모습(정면)" };

  // ---------- 그림 조각 ----------
  const L = function (x1, y1, x2, y2, layer) { return { type: "line", x1: x1, y1: y1, x2: x2, y2: y2, layer: layer || "외형선" }; };
  const C = function (cx, cy, r, layer) { return { type: "circle", cx: cx, cy: cy, r: r, layer: layer || "외형선" }; };
  const A = function (cx, cy, r, a1, a2, layer) { return { type: "arc", cx: cx, cy: cy, r: r, a1: a1, a2: a2, layer: layer || "외형선" }; };
  const P = function (pts, layer) { return { type: "polyline", pts: pts, closed: true, layer: layer || "외형선" }; };
  const H = function (loops, hs) { return { type: "hatch", loops: loops, pattern: "ansi31", hs: hs || 2, layer: "가는선" }; };
  const box = function (x0, y0, x1, y1) { return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
  const deg = function (r) { return (r * 180) / Math.PI; };
  function crossLines(r) { const c = r + Math.max(2, r * 0.15); return [L(-c, 0, c, 0, "중심선"), L(0, -c, 0, c, "중심선")]; }
  function hexagon(s, cornersUp) {
    const R = s / Math.sqrt(3), off = cornersUp ? 90 : 0, pts = [];
    for (let i = 0; i < 6; i++) { const a = ((off + i * 60) * Math.PI) / 180; pts.push([R * Math.cos(a), R * Math.sin(a)]); }
    return P(pts);
  }
  function minor(d, p) { return d - 1.0825 * p; }
  // 나사 끝모습: 골지름은 굵은 원, 바깥지름은 가는 선 3/4 원 (KS 나사 도시법)
  function threadEnd(d, p, internal) {
    const d1 = minor(d, p);
    return internal ? [C(0, 0, d1 / 2), A(0, 0, d / 2, 0, 270, "가는선")] : [C(0, 0, d / 2), A(0, 0, d1 / 2, 0, 270, "가는선")];
  }
  // 수나사 옆모습 (x=0부터 +x로 길이 len, 나사부 b)
  function shank(d, p, len, b) {
    const c = Math.min(p, d * 0.15), r = d / 2, r1 = minor(d, p) / 2, tb = Math.min(b, len), out = [];
    out.push(L(0, r, len - c, r), L(0, -r, len - c, -r), L(len - c, r, len, r - c), L(len - c, -r, len, -r + c), L(len, r - c, len, -(r - c)));
    out.push(L(len - tb, r1, len, r1, "가는선"), L(len - tb, -r1, len, -r1, "가는선"));
    if (tb < len) out.push(L(len - tb, r, len - tb, -r));
    return out;
  }
  function keyFor(d) { return KEYS.find(function (k) { return d > k[0] && d <= k[1]; }) || (d <= 8 ? KEYS[0] : KEYS[KEYS.length - 1]); }

  // 부품 그림 (원점 = 넣는 점, 옆모습은 축이 +x 방향)
  function geometry(kind, size, len, view) {
    const out = [];
    if (kind === "bolt" || kind === "socket") {
      const h = HEX[size], d = Number(size.slice(1)), p = h[0];
      const b = len <= 125 ? 2 * d + (kind === "bolt" ? 6 : 12) : 2 * d + 12;
      if (kind === "bolt") {
        const s = h[1], k = h[2], e = s * 1.1547;
        if (view === "end") { out.push(hexagon(s, true), C(0, 0, s * 0.475)); out.push.apply(out, crossLines(e / 2)); return out; }
        out.push(P(box(-k, -e / 2, 0, e / 2)), L(-k, e / 4, 0, e / 4), L(-k, -e / 4, 0, -e / 4));
        out.push.apply(out, shank(d, p, len, b));
        out.push(L(-k - 2, 0, len + 2, 0, "중심선"));
        return out;
      }
      const dk = SOCKET[size][0], sk = SOCKET[size][1], k = d, t = d * 0.5, es = (sk * 1.1547) / 2;
      if (view === "end") { out.push(C(0, 0, dk / 2), hexagon(sk, false)); out.push.apply(out, crossLines(dk / 2)); return out; }
      const ch = Math.min(1, d * 0.08);
      out.push(P([[-k, -dk / 2 + ch], [-k + ch, -dk / 2], [0, -dk / 2], [0, dk / 2], [-k + ch, dk / 2], [-k, dk / 2 - ch]]));
      out.push(L(-k, es, -k + t, es, "숨은선"), L(-k, -es, -k + t, -es, "숨은선"), L(-k + t, es, -k + t + es * 0.577, 0, "숨은선"), L(-k + t, -es, -k + t + es * 0.577, 0, "숨은선"));
      out.push.apply(out, shank(d, p, len, b));
      out.push(L(-k - 2, 0, len + 2, 0, "중심선"));
      return out;
    }
    if (kind === "nut") {
      const h = HEX[size], d = Number(size.slice(1)), s = h[1], m = h[3], e = s * 1.1547;
      if (view === "end") { out.push(hexagon(s, true), C(0, 0, s * 0.475)); out.push.apply(out, threadEnd(d, h[0], true)); out.push.apply(out, crossLines(e / 2)); return out; }
      out.push(P(box(0, -e / 2, m, e / 2)), L(0, e / 4, m, e / 4), L(0, -e / 4, m, -e / 4));
      out.push(L(0, d / 2, m, d / 2, "숨은선"), L(0, -d / 2, m, -d / 2, "숨은선"), L(-2, 0, m + 2, 0, "중심선"));
      return out;
    }
    if (kind === "washer") {
      const w = WASHER[size];
      if (view === "end") { out.push(C(0, 0, w[1] / 2), C(0, 0, w[0] / 2)); out.push.apply(out, crossLines(w[1] / 2)); return out; }
      out.push(P(box(0, -w[1] / 2, w[2], w[1] / 2)), L(0, w[0] / 2, w[2], w[0] / 2, "숨은선"), L(0, -w[0] / 2, w[2], -w[0] / 2, "숨은선"), L(-2, 0, w[2] + 2, 0, "중심선"));
      return out;
    }
    if (kind === "tap") {
      const d = Number(size.slice(1));
      out.push.apply(out, threadEnd(d, HEX[size][0], true));
      out.push.apply(out, crossLines(d / 2));
      return out;
    }
    if (kind === "bearing") {
      const g = BEARING[size], d = g[0], D = g[1], B = g[2], rp = (D + d) / 4, bd = 0.3 * (D - d), ro = rp + bd * 0.35, ri = rp - bd * 0.35;
      if (view === "end") {
        out.push(C(0, 0, D / 2), C(0, 0, ro), C(0, 0, ri), C(0, 0, d / 2), C(0, 0, rp, "중심선"));
        out.push.apply(out, crossLines(D / 2));
        return out;
      }
      const hs = Math.max(1, B / 8);
      [1, -1].forEach(function (sg) {
        const oR = box(-B / 2, sg * ro, B / 2, (sg * D) / 2), iR = box(-B / 2, (sg * d) / 2, B / 2, sg * ri);
        out.push(P(oR), P(iR), H([oR], hs), H([iR], hs), C(0, sg * rp, bd / 2), L(-B / 2 - 2, sg * rp, B / 2 + 2, sg * rp, "중심선"));
      });
      out.push(L(-B / 2 - 3, 0, B / 2 + 3, 0, "중심선"));
      return out;
    }
    if (kind === "shaftkey" || kind === "hubkey") {
      const d = Number(size), r = d / 2, k = keyFor(d), b = k[2], yc = Math.sqrt(r * r - (b / 2) * (b / 2));
      const a1 = deg(Math.atan2(yc, -b / 2)), a2 = deg(Math.atan2(yc, b / 2)) + 360;
      const yb = kind === "shaftkey" ? r - k[4] : r + k[5];
      out.push(A(0, 0, r, a1, a2), L(-b / 2, yc, -b / 2, yb), L(-b / 2, yb, b / 2, yb), L(b / 2, yb, b / 2, yc));
      if (kind === "shaftkey") {
        const loop = [];
        for (let i = 0; i <= 48; i++) { const a = ((a1 + ((a2 - a1) * i) / 48) * Math.PI) / 180; loop.push([r * Math.cos(a), r * Math.sin(a)]); }
        loop.push([b / 2, yb], [-b / 2, yb]);
        out.push(H([loop], Math.max(1.5, d / 14)));
      } else out.push(C(0, 0, r * 1.8));
      out.push.apply(out, crossLines(kind === "hubkey" ? r * 1.8 : r));
      return out;
    }
    if (kind === "key") {
      const k = keyFor(Number(size)), b = k[2], h = k[3], l = Math.max(len, b * 1.5);
      if (view === "side") { out.push(P(box(0, -h / 2, l, h / 2))); return out; }
      out.push(L(b / 2, b / 2, l - b / 2, b / 2), L(b / 2, -b / 2, l - b / 2, -b / 2), A(b / 2, 0, b / 2, 90, 270), A(l - b / 2, 0, b / 2, -90, 90));
      out.push(L(-2, 0, l + 2, 0, "중심선"));
      return out;
    }
    return out;
  }

  function label(o) {
    const K = KINDS[o.kind];
    if (o.kind === "bolt" || o.kind === "socket") return K.name + " " + o.size + "×" + o.len;
    if (o.kind === "bearing") return K.name + " " + o.size;
    if (o.kind === "key") { const k = keyFor(Number(o.size)); return K.name + " " + k[2] + "×" + k[3] + "×" + o.len; }
    if (o.kind === "shaftkey" || o.kind === "hubkey") { const k = keyFor(Number(o.size)); return K.name + " Ø" + o.size + " (키 " + k[2] + "×" + k[3] + ")"; }
    return K.name + " " + o.size;
  }
  function info(o) {
    const s = o.size;
    if (o.kind === "bolt") { const h = HEX[s]; return "피치 " + h[0] + " · 맞변 s " + h[1] + " · 머리 높이 k " + h[2] + " · 나사 길이 b " + (2 * Number(s.slice(1)) + 6); }
    if (o.kind === "socket") { const g = SOCKET[s]; return "머리 지름 dk " + g[0] + " · 머리 높이 k " + s.slice(1) + " · 렌치 s " + g[1]; }
    if (o.kind === "nut") { const h = HEX[s]; return "피치 " + h[0] + " · 맞변 s " + h[1] + " · 높이 m " + h[3]; }
    if (o.kind === "washer") { const w = WASHER[s]; return "안지름 " + w[0] + " · 바깥지름 " + w[1] + " · 두께 " + w[2]; }
    if (o.kind === "tap") { const h = HEX[s]; return "피치 " + h[0] + " · 드릴(골지름) Ø" + CAD.fmt(minor(Number(s.slice(1)), h[0]), 1); }
    if (o.kind === "bearing") { const g = BEARING[s]; return "안지름 d " + g[0] + " · 바깥지름 D " + g[1] + " · 폭 B " + g[2]; }
    const k = keyFor(Number(s));
    return "키 b×h " + k[2] + "×" + k[3] + " · 축 홈 깊이 t1 " + k[4] + " · 구멍 홈 깊이 t2 " + k[5];
  }

  function ensureLayers() {
    if (!CAD.layerByName("외형선")) { const l = CAD.addLayer("외형선", "#ffffff"); l.lw = 0.5; }
    if (!CAD.layerByName("중심선")) { const l = CAD.addLayer("중심선", "#ff0000"); l.lt = "center"; l.lw = 0.18; }
    if (!CAD.layerByName("숨은선")) { const l = CAD.addLayer("숨은선", "#ffff00"); l.lt = "hidden"; l.lw = 0.25; }
    if (!CAD.layerByName("가는선")) { const l = CAD.addLayer("가는선", "#c0c0c0"); l.lw = 0.18; l.desc = "나사 골·해칭"; }
  }

  function placed(o, at, rot) {
    const list = geometry(o.kind, o.size, o.len, o.view).map(function (e) { return JSON.parse(JSON.stringify(e)); });
    if (rot) CAD.rotate(list, 0, 0, rot);
    CAD.move(list, at[0], at[1]);
    return list;
  }

  // 부품 넣기 (API·테스트용): 만든 도형 id 목록
  function insertPart(o, at, rot) {
    o = Object.assign({ view: KINDS[o.kind].views[0], len: KINDS[o.kind].def[1] || 0 }, o);
    ensureLayers();
    CAD.checkpoint();
    const ids = [];
    placed(o, at || [0, 0], rot || 0).forEach(function (e) { const n = CAD.normalize(e); n.id = S.doc.nextId++; S.doc.entities.push(n); ids.push(n.id); });
    // 부품표(BOM)를 위해 넣은 부품을 기록 (같은 규격이면 수량만 늘림)
    const log = S.doc.partsLog || (S.doc.partsLog = []), nm = label(o), hit = log.find(function (p) { return p.name === nm; });
    if (hit) hit.n++; else log.push({ name: nm, std: KINDS[o.kind].std.split(" · ")[0], n: 1 });
    S.selection.clear();
    ids.forEach(function (id) { S.selection.add(id); });
    CAD.changed();
    return ids;
  }

  // ---------- 고르는 창 ----------
  let el = null, cur = { kind: "bolt", size: "M10", len: 40, view: "side" };
  try { const s = JSON.parse(localStorage.getItem("cad.part") || "null"); if (s && KINDS[s.kind]) cur = s; } catch (err) {}
  function opt(v, t, on) { return '<option value="' + v + '"' + (on ? " selected" : "") + ">" + t + "</option>"; }
  function build() {
    el = document.createElement("div");
    el.id = "part-dlg";
    el.className = "lm-back";
    el.hidden = true;
    el.innerHTML =
      '<div class="lm pt" role="dialog" aria-label="표준 부품">' +
      '<div class="lm-head"><b>표준 부품 (KS·ISO)</b><span class="grow"></span><button type="button" class="ghost" data-pt="close">닫기</button></div>' +
      '<div class="pt-body"><div class="pt-kinds"></div><div class="pt-form">' +
      '<label>규격 <select data-pf="size"></select></label>' +
      '<label class="pt-len">길이 mm <select data-pf="len"></select></label>' +
      '<label>그림 <select data-pf="view"></select></label>' +
      '<p class="pt-std"></p><p class="pt-info"></p>' +
      '<svg class="pt-prev" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet"></svg>' +
      '<button type="button" class="primary" data-pt="go">도면에 넣기</button>' +
      '<p class="lm-hint">넣을 곳을 누르면 계속 넣을 수 있어요 · R = 90° 돌리기 · 숫자 = 각도 · Enter/Esc = 끝</p>' +
      "</div></div></div>";
    document.body.appendChild(el);
    el.querySelector(".pt-kinds").innerHTML = Object.keys(KINDS).map(function (k) { return '<button type="button" data-kind="' + k + '">' + KINDS[k].name + "</button>"; }).join("");
    el.addEventListener("click", function (ev) {
      if (ev.target === el) return close();
      const kb = ev.target.closest("[data-kind]");
      if (kb) { const K = KINDS[kb.dataset.kind]; cur = { kind: kb.dataset.kind, size: K.def[0], len: K.def[1] || 0, view: K.views[0] }; fill(); return; }
      const b = ev.target.closest("[data-pt]");
      if (!b) return;
      if (b.dataset.pt === "close") close();
      if (b.dataset.pt === "go") { close(); CAD.setTool("part"); }
    });
    el.addEventListener("change", function (ev) {
      const f = ev.target.dataset.pf;
      if (!f) return;
      cur[f] = f === "len" ? Number(ev.target.value) : ev.target.value;
      fill();
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !el.hidden) close(); });
  }
  function fill() {
    const K = KINDS[cur.kind];
    if (K.sizes.indexOf(cur.size) < 0) cur.size = K.def[0];
    if (K.views.indexOf(cur.view) < 0) cur.view = K.views[0];
    el.querySelectorAll("[data-kind]").forEach(function (b) { b.classList.toggle("on", b.dataset.kind === cur.kind); });
    el.querySelector('[data-pf="size"]').innerHTML = K.sizes.map(function (s) { return opt(s, K.unit ? "Ø" + s : s, s === cur.size); }).join("");
    el.querySelector(".pt-len").hidden = !K.len;
    el.querySelector('[data-pf="len"]').innerHTML = LENGTHS.map(function (n) { return opt(n, n, n === cur.len); }).join("");
    el.querySelector('[data-pf="view"]').innerHTML = K.views.map(function (v) { return opt(v, (cur.kind === "bearing" && v === "side" ? "단면" : VIEW_NAMES[v]), v === cur.view); }).join("");
    el.querySelector(".pt-std").textContent = label(cur) + " — " + K.std;
    el.querySelector(".pt-info").textContent = info(cur);
    preview();
    try { localStorage.setItem("cad.part", JSON.stringify(cur)); } catch (err) {}
  }
  // 작은 미리보기 (SVG)
  function preview() {
    const svg = el.querySelector(".pt-prev"), ents = geometry(cur.kind, cur.size, cur.len, cur.view).map(CAD.normalize);
    const ex = CAD.extents(ents);
    if (!ex) { svg.innerHTML = ""; return; }
    const w = ex[2] - ex[0], h = ex[3] - ex[1], m = Math.max(w, h) * 0.08;
    svg.setAttribute("viewBox", [ex[0] - m, -ex[3] - m, w + 2 * m, h + 2 * m].join(" "));
    const sw = Math.max(w, h) / 220, col = { "외형선": "#fff", "중심선": "#ff5050", "숨은선": "#ffd800", "가는선": "#aaa" };
    let out = "";
    ents.forEach(function (e) {
      if (e.type === "hatch") return;
      const c = col[e.layer] || "#fff", dash = e.layer === "중심선" ? ' stroke-dasharray="' + sw * 8 + " " + sw * 2 + " " + sw * 2 + " " + sw * 2 + '"' : e.layer === "숨은선" ? ' stroke-dasharray="' + sw * 3 + " " + sw * 2 + '"' : "";
      const st = ' fill="none" stroke="' + c + '" stroke-width="' + (e.layer === "외형선" ? sw * 1.6 : sw * 0.8) + '"' + dash;
      if (e.type === "line") out += '<line x1="' + e.x1 + '" y1="' + -e.y1 + '" x2="' + e.x2 + '" y2="' + -e.y2 + '"' + st + "/>";
      else if (e.type === "circle") out += '<circle cx="' + e.cx + '" cy="' + -e.cy + '" r="' + e.r + '"' + st + "/>";
      else if (e.type === "polyline") out += '<polygon points="' + e.pts.map(function (q) { return q[0] + "," + -q[1]; }).join(" ") + '"' + st + "/>";
      else if (e.type === "arc") {
        const a1 = (e.a1 * Math.PI) / 180, a2 = (e.a2 * Math.PI) / 180;
        let sweep = e.a2 - e.a1; while (sweep < 0) sweep += 360; while (sweep > 360) sweep -= 360;
        out += '<path d="M' + (e.cx + e.r * Math.cos(a1)) + " " + -(e.cy + e.r * Math.sin(a1)) + " A" + e.r + " " + e.r + " 0 " + (sweep > 180 ? 1 : 0) + " 0 " + (e.cx + e.r * Math.cos(a2)) + " " + -(e.cy + e.r * Math.sin(a2)) + '"' + st + "/>";
      }
    });
    svg.innerHTML = out;
  }
  function open() { if (!el) build(); fill(); el.hidden = false; }
  function close() { if (el) el.hidden = true; }

  // ---------- 명령: PART / 부품 ----------
  if (CAD.TOOLS) {
    CAD.TOOLS.part = {
      label: "부품 넣기", alias: [], noRepeat: true,
      start: function () { return { name: "part", rot: 0, prompt: "" }; },
      point: function (t, p) { insertPart(cur, p, t.rot); CAD.message(label(cur) + " 넣음 · 계속 누르면 더 넣어요"); t.prompt = pPrompt(t); },
      preview: function (t, c) { return placed(cur, [c.x, c.y], t.rot); },
      number: function (t, n) { t.rot = n; t.prompt = pPrompt(t); return true; },
      keyword: function (t, up) {
        if (up === "R") { t.rot = (t.rot + 90) % 360; t.prompt = pPrompt(t); return true; }
        if (up === "L" || up === "LIST") { CAD._v2d.endTool(); open(); return true; }
        return false;
      },
      finish: function () {},
    };
  }
  function pPrompt(t) { return label(cur) + " 넣을 곳 · R 90° 돌리기 · 숫자=각도(지금 " + t.rot + "°) · L 부품 바꾸기 · Enter 끝"; }
  // 도구를 켜면 프롬프트를 채우고, 창을 거치지 않았으면 창부터
  const baseStart = CAD.TOOLS && CAD.TOOLS.part.start;
  if (baseStart) CAD.TOOLS.part.start = function () { const t = baseStart(); t.prompt = pPrompt(t); return t; };

  // 명령 PART·부품: 부품 고르는 창 열기
  if (CAD.TOOLS) CAD.TOOLS.parts = {
    label: "표준 부품", alias: ["PART", "PARTS", "부품", "BOLT", "볼트", "STD", "TOOLPALETTES", "TP"], noRepeat: true,
    start: function () { setTimeout(function () { CAD._v2d.endTool(); open(); }); return { name: "parts", prompt: "" }; },
  };
  CAD.showParts = open;
  CAD.insertPart = insertPart;
  CAD.partGeometry = geometry;
  CAD.partKinds = KINDS;
})();
