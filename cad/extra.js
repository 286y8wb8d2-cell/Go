// 오토캐드 명령 더하기: 점(PO)·등분(DIV)·길이 등분(ME)·무한선(XL)·광선(RAY)·구름 표시(REVC)·도넛(DO)·길이 바꾸기(LEN)·정렬(AL)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  const BIG = 1e5; // 무한선을 그릴 때 양쪽 길이(mm)

  // ---------- 새 도형: 점 ----------
  CAD.registerShape("point", {
    anno: true,
    fields: ["x", "y"],
    normalize: function () {},
    closed: function () { return false; },
    outline: function (e) { return [[e.x, e.y], [e.x, e.y]]; },
    bbox: function (e) { return [e.x, e.y, e.x, e.y]; },
    distance: function (e, x, y) { return Math.hypot(x - e.x, y - e.y); },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    measure: function (e) { return { 점: CAD.fmt(e.x) + ", " + CAD.fmt(e.y) }; },
    prims: function (e) {
      const r = 0.8;
      return { lines: [{ pts: [[e.x - r, e.y], [e.x + r, e.y]], thin: true }, { pts: [[e.x, e.y - r], [e.x, e.y + r]], thin: true }] };
    },
  });

  // ---------- 새 도형: 무한선(xline)·광선(ray) ----------
  function xlEnds(e) {
    const a = e.ray ? [e.x, e.y] : [e.x - e.ux * BIG, e.y - e.uy * BIG];
    return [a, [e.x + e.ux * BIG, e.y + e.uy * BIG]];
  }
  CAD.registerShape("xline", {
    anno: true,
    fields: ["x", "y", "ux", "uy"],
    defaults: { ux: 1, uy: 0 },
    normalize: function (src, e) {
      const l = Math.hypot(e.ux, e.uy);
      if (!(l > 0)) throw new Error("무한선 방향이 없어요");
      e.ux /= l; e.uy /= l;
      if (src.ray) e.ray = true;
    },
    closed: function () { return false; },
    outline: function (e) { return xlEnds(e); },
    bbox: function (e) { return [e.x, e.y, e.x, e.y]; }, // 전체 보기에는 기준점만
    distance: function (e, x, y) {
      const dx = x - e.x, dy = y - e.y, t = dx * e.ux + dy * e.uy;
      if (e.ray && t < 0) return Math.hypot(dx, dy);
      return Math.abs(dx * -e.uy + dy * e.ux);
    },
    snap: function (e, p) { p(e.x, e.y, "end"); },
    transform: function (e, tp) {
      const a = tp(e.x, e.y), b = tp(e.x + e.ux, e.y + e.uy), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      e.x = a[0]; e.y = a[1]; e.ux = (b[0] - a[0]) / l; e.uy = (b[1] - a[1]) / l;
    },
    measure: function (e) { return { 종류: e.ray ? "광선" : "무한선", 각도: CAD.fmt((Math.atan2(e.uy, e.ux) * 180) / Math.PI) + "°" }; },
    prims: function (e) { return { lines: [{ pts: xlEnds(e) }] }; },
  });

  if (!T || !V) return;
  const msg = function (s) { CAD.message(s); };

  T.point = {
    label: "점", alias: ["PO", "POINT"],
    start: function () { return { name: "point", prompt: "점 위치 (계속 누를 수 있어요)" }; },
    point: function (t, p) { CAD.add({ type: "point", x: p[0], y: p[1] }); },
  };

  function xlTool(name, label, alias, ray) {
    return {
      label: label, alias: alias,
      start: function () { return { name: name, pts: [], prompt: (ray ? "광선 시작점" : "무한선이 지날 점") + (ray ? "" : " · H 가로 · V 세로") }; },
      point: function (t, p) {
        if (!t.pts.length && !t.fixed) { t.pts.push(p); t.prompt = "방향을 정할 점 (계속 누르면 여러 개)"; return; }
        const b = t.fixed ? p : t.pts[0], u = t.fixed || [p[0] - b[0], p[1] - b[1]];
        if (Math.hypot(u[0], u[1]) < 1e-9) return;
        CAD.add({ type: "xline", x: b[0], y: b[1], ux: u[0], uy: u[1], ray: ray });
      },
      keyword: function (t, up) {
        if (ray || t.pts.length) return false;
        if (up === "H") { t.fixed = [1, 0]; t.prompt = "가로 무한선이 지날 점"; return true; }
        if (up === "V") { t.fixed = [0, 1]; t.prompt = "세로 무한선이 지날 점"; return true; }
        return false;
      },
      preview: function (t, c) {
        if (t.fixed) return { type: "xline", x: c.x, y: c.y, ux: t.fixed[0], uy: t.fixed[1] };
        if (!t.pts.length) return null;
        const b = t.pts[0], u = [c.x - b[0], c.y - b[1]];
        return Math.hypot(u[0], u[1]) > 1e-9 ? { type: "xline", x: b[0], y: b[1], ux: u[0], uy: u[1], ray: ray } : null;
      },
    };
  }
  T.xline = xlTool("xline", "무한선", ["XL", "XLINE"], false);
  T.ray = xlTool("ray", "광선", ["RAY"], true);

  // ---------- 등분·길이 등분: 도형 위에 점 ----------
  function pathOf(e) {
    if (e.type === "line") return [[e.x1, e.y1], [e.x2, e.y2]];
    const seg = e.type === "arc" ? Math.max(32, Math.round(CAD.arcSweep(e))) : 360;
    const pts = CAD.outline(e, seg);
    return CAD.isClosed(e) ? pts.concat([pts[0]]) : pts;
  }
  function pointsAlong(e, at) {
    const P = pathOf(e), out = [];
    const L = [0];
    for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const total = L[L.length - 1];
    at(total).forEach(function (d) {
      let i = 1;
      while (i < P.length - 1 && L[i] < d) i++;
      const k = (d - L[i - 1]) / ((L[i] - L[i - 1]) || 1);
      out.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k]);
    });
    return { pts: out, total: total };
  }
  function placeOn(e, at) {
    const r = pointsAlong(e, at);
    CAD.checkpoint();
    r.pts.forEach(function (p) { CAD.add({ type: "point", x: p[0], y: p[1], layer: e.layer }, true); });
    return r;
  }
  function pickTool(name, label, alias, ask, run) {
    return {
      label: label, alias: alias,
      start: function () { return { name: name, prompt: label + "할 도형을 누르세요" }; },
      point: function (t, p, sx, sy) {
        const e = sx !== undefined ? V.pick(sx, sy) : null;
        if (!e || CAD.isDim(e) || e.type === "text" || e.type === "point" || e.type === "xline") { msg("선·원·호·폴리선을 눌러 주세요"); return; }
        t.target = e;
        t.prompt = ask(t);
      },
      number: function (t, n) {
        if (!t.target || !(n > 0)) return false;
        const m = run(t.target, n);
        msg(m);
        V.endTool();
        return true;
      },
    };
  }
  T.divide = pickTool("divide", "등분", ["DIV", "DIVIDE"], function () { return "몇 개로 나눌까요? (숫자)"; }, function (e, n) {
    const k = Math.round(n);
    if (k < 2) return "2 이상으로 나눠요";
    const closed = CAD.isClosed(e);
    const r = placeOn(e, function (tot) { const a = []; for (let i = closed ? 0 : 1; i < k; i++) a.push((tot * i) / k); return a; });
    return k + "등분: 점 " + r.pts.length + "개 (간격 " + CAD.fmt(r.total / k) + ")";
  });
  T.measure = pickTool("measure", "길이 등분", ["ME", "MEASURE"], function () { return "간격 길이 (숫자)"; }, function (e, d) {
    const r = placeOn(e, function (tot) { const a = []; for (let x = d; x < tot - 1e-9; x += d) a.push(x); return a; });
    return CAD.fmt(d) + " 간격으로 점 " + r.pts.length + "개";
  });

  // ---------- 구름 표시: 두 구석 → 호로 된 구름 테두리 ----------
  let cloudArc = 10;
  function cloud(a, b, L) {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], pts = [];
    for (let i = 0; i < 4; i++) {
      const p = corners[i], q = corners[(i + 1) % 4], len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(len / L));
      for (let k = 0; k < n; k++) pts.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
    }
    return { type: "polyline", pts: pts, closed: true, bulges: pts.map(function () { return 0.6; }) };
  }
  T.revcloud = {
    label: "구름 표시", alias: ["REVC", "REVCLOUD", "구름"],
    start: function () { return { name: "revcloud", pts: [], prompt: "구름 첫 구석 (숫자 = 호 길이, 지금 " + CAD.fmt(cloudArc) + ")" }; },
    point: function (t, p) {
      if (!t.pts.length) { t.pts.push(p); t.prompt = "반대 구석"; return; }
      if (Math.abs(p[0] - t.pts[0][0]) < 1e-9 || Math.abs(p[1] - t.pts[0][1]) < 1e-9) return;
      CAD.add(cloud(t.pts[0], p, cloudArc));
      V.restart(t);
    },
    number: function (t, n) { if (!(n > 0)) return false; cloudArc = n; t.prompt = "구름 첫 구석 (호 길이 " + CAD.fmt(n) + ")"; return true; },
    preview: function (t, c) { return t.pts.length && Math.abs(c.x - t.pts[0][0]) > 1e-9 && Math.abs(c.y - t.pts[0][1]) > 1e-9 ? cloud(t.pts[0], [c.x, c.y], cloudArc) : null; },
  };

  // ---------- 도넛: 안·바깥 지름 → 꽉 채운 고리 ----------
  let donut = [10, 20];
  function ring(c, r) { const a = []; for (let i = 0; i < 72; i++) { const t = (i / 72) * Math.PI * 2; a.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); } return a; }
  function donutEnts(c) {
    const list = [{ type: "circle", cx: c[0], cy: c[1], r: donut[1] / 2 }];
    if (donut[0] > 0) list.push({ type: "circle", cx: c[0], cy: c[1], r: donut[0] / 2 });
    const loops = [ring(c, donut[1] / 2)];
    if (donut[0] > 0) loops.push(ring(c, donut[0] / 2));
    list.push({ type: "hatch", loops: loops, pattern: "solid" });
    return list;
  }
  T.donut = {
    label: "도넛", alias: ["DO", "DONUT"],
    start: function () { return { name: "donut", prompt: dnPrompt() }; },
    point: function (t, p) { CAD.checkpoint(); donutEnts(p).forEach(function (e) { CAD.add(e, true); }); },
    number: function (t, n) { if (!(n > 0)) return false; donut[1] = n; if (donut[0] >= n) donut[0] = 0; t.prompt = dnPrompt(); return true; },
    keyword: function (t, up) {
      const m = /^I(\d+(?:\.\d+)?)$/.exec(up);
      if (!m) return false;
      donut[0] = Math.min(Number(m[1]), donut[1] * 0.99);
      t.prompt = dnPrompt();
      return true;
    },
    preview: function (t, c) { return donutEnts([c.x, c.y]); },
  };
  function dnPrompt() { return "도넛 중심 · 안지름 " + CAD.fmt(donut[0]) + " · 바깥지름 " + CAD.fmt(donut[1]) + " (숫자 = 바깥지름, I5처럼 = 안지름, I0 = 꽉 찬 원)"; }

  // ---------- 길이 바꾸기: 선·호의 가까운 끝을 늘이거나 줄임 ----------
  let lenDelta = 5;
  T.lengthen = {
    label: "길이 바꾸기", alias: ["LEN", "LENGTHEN"],
    start: function () { return { name: "lengthen", prompt: lenPrompt() }; },
    number: function (t, n) { if (!isFinite(n) || n === 0) return false; lenDelta = n; t.prompt = lenPrompt(); return true; },
    point: function (t, p, sx, sy) {
      const e = sx !== undefined ? V.pick(sx, sy) : null;
      if (!e || (e.type !== "line" && e.type !== "arc")) { msg("선이나 호의 끝 쪽을 눌러 주세요"); return; }
      CAD.checkpoint();
      if (e.type === "line") {
        const L = Math.hypot(e.x2 - e.x1, e.y2 - e.y1), nl = L + lenDelta;
        if (nl <= 1e-9) { msg("너무 많이 줄여요"); return; }
        const ux = (e.x2 - e.x1) / L, uy = (e.y2 - e.y1) / L;
        if (Math.hypot(p[0] - e.x2, p[1] - e.y2) < Math.hypot(p[0] - e.x1, p[1] - e.y1)) { e.x2 = e.x1 + ux * nl; e.y2 = e.y1 + uy * nl; }
        else { e.x1 = e.x2 - ux * nl; e.y1 = e.y2 - uy * nl; }
      } else {
        const da = (lenDelta / e.r) * (180 / Math.PI), a = (Math.atan2(p[1] - e.cy, p[0] - e.cx) * 180) / Math.PI;
        const near = function (x) { let d = Math.abs(((a - x) % 360 + 540) % 360 - 180); return d; };
        if (CAD.arcSweep(e) + da <= 0.01) { msg("너무 많이 줄여요"); return; }
        if (near(e.a2) < near(e.a1)) e.a2 += da; else e.a1 -= da;
      }
      CAD.changed();
    },
  };
  function lenPrompt() { return "늘일 끝 쪽을 누르세요 · 늘이는 길이 " + CAD.fmt(lenDelta) + " (숫자로 바꾸기, 음수 = 줄이기)"; }

  // ---------- 정렬: 고른 도형을 원본 두 점 → 대상 두 점에 맞춤 (옮기기 + 돌리기, S = 크기도) ----------
  T.align = {
    label: "정렬", alias: ["AL", "ALIGN"],
    start: function () {
      const t = { name: "align", pts: [], scale: false, prompt: "정렬할 도형을 누르고 확인" };
      if (S.selection.size) { t.prompt = alPrompt(t); } else t.picking = true;
      return t;
    },
    afterPick: function (t) { t.picking = false; t.prompt = alPrompt(t); V.setPrompt(t.prompt); return true; },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length < 4) { t.prompt = alPrompt(t); return; }
      const s1 = t.pts[0], d1 = t.pts[1], s2 = t.pts[2], d2 = t.pts[3];
      const a0 = Math.atan2(s2[1] - s1[1], s2[0] - s1[0]), a1 = Math.atan2(d2[1] - d1[1], d2[0] - d1[0]);
      const k = Math.hypot(d2[0] - d1[0], d2[1] - d1[1]) / (Math.hypot(s2[0] - s1[0], s2[1] - s1[1]) || 1);
      const list = V.selected();
      CAD.checkpoint();
      CAD.move(list, d1[0] - s1[0], d1[1] - s1[1]);
      CAD.rotate(list, d1[0], d1[1], ((a1 - a0) * 180) / Math.PI);
      if (t.scale && isFinite(k) && k > 0) CAD.scaleBy(list, d1[0], d1[1], k);
      CAD.changed();
      msg("정렬했어요" + (t.scale ? " (크기 ×" + CAD.fmt(k) + ")" : ""));
      V.endTool();
    },
    keyword: function (t, up) { if (up === "S") { t.scale = !t.scale; t.prompt = alPrompt(t); return true; } return false; },
    preview: function (t, c) { return t.pts.length % 2 === 1 ? { type: "rubber", x1: t.pts[t.pts.length - 1][0], y1: t.pts[t.pts.length - 1][1], x2: c.x, y2: c.y } : null; },
  };
  function alPrompt(t) {
    return ["첫째 원본 점", "첫째 대상 점", "둘째 원본 점", "둘째 대상 점"][t.pts.length] + " · S 크기 맞추기 " + (t.scale ? "켬" : "끔");
  }

  CAD.pointsAlong = pointsAlong;
})();
