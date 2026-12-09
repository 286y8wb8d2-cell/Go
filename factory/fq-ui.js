// =============================================
// 생산·품질 대시보드 — 화면 (계산은 fq-core.js의 FQ)
// 차트는 라이브러리 없이 SVG로 직접 그림
// =============================================

(function () {
  const $ = function (id) { return document.getElementById(id); };
  const C = FQ.COLORS;
  const VIEW_KEY = "fq-view";
  const RANGE_KEY = "fq-range";
  let data = FQ.load();
  let view = localStorage.getItem(VIEW_KEY) || "home";
  let rangeDays = localStorage.getItem(RANGE_KEY) || "7";
  let itemCode = null;

  // ---------------------------------------------
  // 작은 도구
  // ---------------------------------------------
  function el(tag, cls, textContent) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (textContent !== undefined) e.textContent = textContent;
    return e;
  }
  function svg(tag, attrs, textContent) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (textContent !== undefined) e.textContent = textContent;
    return e;
  }
  const pct = FQ.pct;
  function n0(v) { return v === null || v === undefined ? "-" : Math.round(v).toLocaleString("ko-KR"); }
  // 퍼센트 눈금: 범위가 좁으면 소수 한 자리 (97%, 97% 처럼 겹치지 않게)
  function pctAxis(v, span) { return (v * 100).toFixed(span < 0.05 ? 1 : 0) + "%"; }
  // 목표 미달인지 (80.0%가 0.79999…로 계산돼 미달로 보이지 않게 아주 작은 차이는 무시)
  function below(v, target) { return v !== null && v !== undefined && v < target - 1e-9; }
  function shortDay(d) { return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)); }
  function getRange() {
    if (!data) return null;
    const end = FQ.lastDay(data);
    if (rangeDays === "all") return { from: FQ.firstDay(data), to: end };
    return { from: FQ.addDays(end, -Number(rangeDays) + 1), to: end };
  }
  function prevRange(range) {
    const len = FQ.diffDays(range.to, range.from) + 1;
    return { from: FQ.addDays(range.from, -len), to: FQ.addDays(range.from, -1) };
  }

  // 선 그래프: series = [{ values, color, width, dash, dots }], refs = [{ y, color, dash, label }]
  function lineChart(box, opt) {
    box.innerHTML = "";
    const vb = box.viewBox.baseVal;
    const W = vb.width, H = vb.height;
    const L = opt.left || 38, R = 30, T = 10, B = 20;
    const pw = W - L - R, ph = H - T - B;
    const count = opt.labels.length;
    let lo = opt.yMin, hi = opt.yMax;
    if (lo === undefined || hi === undefined) {
      const all = [];
      opt.series.forEach(function (s) { s.values.forEach(function (v) { if (v !== null && isFinite(v)) all.push(v); }); });
      (opt.refs || []).forEach(function (r) { all.push(r.y); });
      const mn = Math.min.apply(null, all), mx = Math.max.apply(null, all);
      const pad = (mx - mn) * 0.12 || Math.abs(mx) * 0.05 || 1;
      if (lo === undefined) lo = mn - pad;
      if (hi === undefined) hi = mx + pad;
    }
    const x = function (i) { return L + (count <= 1 ? pw / 2 : (i / (count - 1)) * pw); };
    const y = function (v) { return T + ph - ((v - lo) / (hi - lo)) * ph; };
    (opt.zones || []).forEach(function (z) {
      box.appendChild(svg("rect", { x: L, width: pw, y: y(Math.min(hi, z.y2)), height: Math.max(0, y(Math.max(lo, z.y1)) - y(Math.min(hi, z.y2))), class: "zone" }));
    });
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) / 4) * k;
      box.appendChild(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }));
      box.appendChild(svg("text", { x: L - 4, y: y(v) + 3, "text-anchor": "end" }, opt.yFmt(v, hi - lo)));
    }
    const every = Math.max(1, Math.ceil(count / 6));
    opt.labels.forEach(function (lab, i) {
      if (i % every !== 0 && i !== count - 1) return;
      if (i !== count - 1 && count - 1 - i < every) return;
      box.appendChild(svg("text", { x: x(i), y: H - 5, "text-anchor": i === 0 ? "start" : i === count - 1 ? "end" : "middle" }, lab));
    });
    (opt.refs || []).forEach(function (r) {
      if (r.y < lo || r.y > hi) return;
      box.appendChild(svg("line", { x1: L, x2: W - R, y1: y(r.y), y2: y(r.y), stroke: r.color, "stroke-width": 1.2, "stroke-dasharray": r.dash ? "4 3" : "none" }));
      if (r.label) box.appendChild(svg("text", { x: W - R + 2, y: y(r.y) + 3, fill: r.color, style: "fill:" + r.color }, r.label));
    });
    opt.series.forEach(function (s) {
      let d = "";
      s.values.forEach(function (v, i) {
        if (v === null || !isFinite(v)) return;
        d += (d && s.values[i - 1] !== null ? " L" : " M") + x(i).toFixed(1) + " " + y(v).toFixed(1);
      });
      box.appendChild(svg("path", { d: d.trim(), fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-linejoin": "round", "stroke-dasharray": s.dash ? "4 3" : "none" }));
      if (s.dots) {
        s.values.forEach(function (v, i) {
          if (v === null || !isFinite(v)) return;
          const bad = s.bad && s.bad[i];
          const dot = svg("circle", { cx: x(i), cy: y(v), r: bad ? 4.5 : 3, fill: bad ? "#e34948" : s.color, stroke: "var(--card)", "stroke-width": 1, "data-i": i });
          box.appendChild(dot);
        });
      }
    });
    if (opt.onPick) {
      const pick = function (ev) {
        const rect = box.getBoundingClientRect();
        const px = ((ev.clientX - rect.left) / rect.width) * W;
        const i = Math.max(0, Math.min(count - 1, Math.round(((px - L) / pw) * (count - 1))));
        opt.onPick(i);
      };
      box.onpointerdown = pick;
      box.onpointermove = function (ev) { if (ev.buttons || ev.pointerType === "touch") pick(ev); };
    }
    return { x: x, y: y };
  }

  function hbars(box, rows, color, fmt) {
    box.innerHTML = "";
    const max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([1]));
    if (!rows.length) {
      box.appendChild(el("p", "fq-desc", "기간 안에 기록이 없어요."));
      return;
    }
    rows.forEach(function (r, i) {
      const row = el("div", "row");
      row.appendChild(el("span", "", r.label));
      const bar = el("div", "bar");
      const fill = el("span");
      fill.style.width = (r.value / max) * 100 + "%";
      fill.style.background = r.color || color || C[i % C.length];
      bar.appendChild(fill);
      row.appendChild(bar);
      row.appendChild(el("span", "val", fmt(r.value)));
      box.appendChild(row);
    });
  }

  function kpi(label, value, sub, cls) {
    const box = el("div", "fq-kpi" + (cls ? " " + cls : ""));
    box.appendChild(el("p", "", label));
    box.appendChild(el("strong", "", value));
    if (sub) {
      const s = el("small");
      if (typeof sub === "string") s.textContent = sub;
      else s.appendChild(sub);
      box.appendChild(s);
    }
    return box;
  }
  // 지난 기간 대비 (좋아지면 초록, 나빠지면 빨강)
  function delta(now, before, higherIsBetter, asPoint) {
    const span = el("span", "fq-delta");
    if (now === null || before === null || before === undefined) return "이전 기간 없음";
    const d = now - before;
    span.textContent = "이전 대비 " + (d >= 0 ? "+" : "") + (asPoint ? (d * 100).toFixed(1) + "%p" : Math.round(d).toLocaleString("ko-KR"));
    if (Math.abs(d) > 1e-9) span.classList.add((d > 0) === higherIsBetter ? "up" : "down");
    return span;
  }

  // ---------------------------------------------
  // 화면 그리기
  // ---------------------------------------------
  function renderHome() {
    const range = getRange();
    const s = FQ.summary(data, range);
    const p = FQ.summary(data, prevRange(range));
    const box = $("fq-kpis");
    box.innerHTML = "";
    const t = data.targets;
    box.appendChild(kpi("생산수량", n0(s.made) + "개", delta(s.made, p.n ? p.made : null, true)));
    box.appendChild(kpi("수율 (목표 " + pct(t.yield, 0) + ")", pct(s.yield), delta(s.yield, p.n ? p.yield : null, true, true), s.yield === null ? "" : !below(s.yield, t.yield) ? "good" : "bad"));
    box.appendChild(kpi("평균 OEE (목표 " + pct(t.oee, 0) + ")", pct(s.oee), delta(s.oee, p.n ? p.oee : null, true, true), s.oee === null ? "" : !below(s.oee, t.oee) ? "good" : "warn"));
    box.appendChild(kpi("불량수량", n0(s.bad) + "개", delta(s.bad, p.n ? p.bad : null, false)));

    const list = FQ.alerts(data);
    const ul = $("fq-alerts");
    ul.innerHTML = "";
    $("fq-alert-count").textContent = list.length ? String(list.length) : "";
    if (!list.length) {
      ul.appendChild(el("li", "ok", "✅ 지금은 챙길 게 없어요"));
    }
    list.forEach(function (a) {
      const li = el("li", "l" + a.level);
      li.appendChild(el("span", "tag", a.area));
      li.appendChild(el("span", "", a.text));
      li.addEventListener("click", function () {
        const parts = a.go.split(":");
        if (parts[1]) itemCode = parts[1];
        show(parts[0]);
      });
      ul.appendChild(li);
    });

    const days = FQ.daily(data, range);
    lineChart($("fq-home-chart"), {
      labels: days.map(function (d) { return shortDay(d.date); }),
      series: [{ values: days.map(function (d) { return d.yield; }), color: C[0], dots: days.length <= 31 }],
      refs: [{ y: t.yield, color: "#e34948", dash: true, label: "목표" }],
      yFmt: pctAxis,
    });
  }

  function renderProd() {
    const range = getRange();
    const days = FQ.daily(data, range);
    lineChart($("fq-prod-chart"), {
      labels: days.map(function (d) { return shortDay(d.date); }),
      series: [
        { values: days.map(function (d) { return d.yield; }), color: C[0] },
        { values: days.map(function (d) { return d.oee; }), color: C[1] },
      ],
      refs: [{ y: data.targets.yield, color: C[0], dash: true }, { y: data.targets.oee, color: C[1], dash: true }],
      yFmt: pctAxis,
    });
    const s = FQ.summary(data, range);
    const table = $("fq-eq-table");
    table.innerHTML = "<thead><tr><th>설비</th><th>생산</th><th>달성률</th><th>수율</th><th>OEE</th><th>비가동</th><th>고장</th></tr></thead>";
    const tb = el("tbody");
    s.byEq.forEach(function (e) {
      const tr = el("tr");
      const cells = [FQ.equipOf(data, e.code).name, n0(e.made), pct(e.achieve), pct(e.yield), pct(e.oee), n0(e.down) + "분", e.fails + "건"];
      cells.forEach(function (c, i) {
        const td = el("td", "", c);
        if ((i === 3 && below(e.yield, data.targets.yield)) || (i === 4 && below(e.oee, data.targets.oee)) || (i === 6 && e.fails >= 2)) td.className = "bad";
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    hbars($("fq-down"), FQ.downtime(data, range).map(function (d) {
      return { label: d.reason, value: d.minutes, color: d.reason === "고장" ? "#e34948" : C[0] };
    }), null, function (v) { return n0(v) + "분"; });
  }

  function renderQuality() {
    if (!itemCode || !data.items.some(function (i) { return i.code === itemCode; })) itemCode = data.items[0] && data.items[0].code;
    const chips = $("fq-items");
    chips.innerHTML = "";
    data.items.forEach(function (it) {
      const b = el("button", "fq-chip", it.name);
      b.type = "button";
      b.setAttribute("aria-pressed", String(it.code === itemCode));
      b.addEventListener("click", function () { itemCode = it.code; renderQuality(); });
      chips.appendChild(b);
    });
    const q = FQ.spc(data, itemCode);
    const stats = $("fq-spc-stats");
    stats.innerHTML = "";
    if (!q.ok) {
      stats.appendChild(el("p", "fq-desc", "이 항목의 검사 기록이 없어요."));
      ["fq-xbar", "fq-rchart", "fq-hist"].forEach(function (id) { $(id).innerHTML = ""; });
      $("fq-violations").innerHTML = "";
      return;
    }
    const unit = q.item.unit || "";
    const dg = Math.abs(q.cl) >= 10 ? 3 : 3;
    stats.appendChild(kpi("Cpk", q.cpk === null ? "-" : q.cpk.toFixed(2), q.grade, q.grade === "충분" ? "good" : q.grade === "보통" ? "warn" : q.grade ? "bad" : ""));
    stats.appendChild(kpi("Cp", q.cp === null ? "-" : q.cp.toFixed(2), q.cp === null ? "한쪽 규격" : ""));
    stats.appendChild(kpi("평균 X̿", q.cl.toFixed(dg), unit));
    stats.appendChild(kpi("이상 신호", q.violations.length + "점", "규격 이탈 " + q.specOut.length, q.violations.length ? "bad" : "good"));

    const g = q.groups.slice(-30);
    const labels = g.map(function (x) { return shortDay(x.date); });
    const fmt = function (v) { return v.toFixed(Math.abs(q.cl) >= 10 ? 2 : 3); };
    const readout = $("fq-spc-readout");
    const pickFn = function (i) {
      const it = g[i];
      readout.textContent = it.lot + " (" + it.date + ") · X̄ " + it.xbar.toFixed(3) + " · R " + it.r.toFixed(3) + " · 값 " + it.x.join(", ") + (it.rules.length ? " · ⚠ " + it.rules.map(function (r) { return FQ.RULES[r]; }).join(", ") : "");
    };
    lineChart($("fq-xbar"), {
      left: 44,
      labels: labels,
      series: [{ values: g.map(function (x) { return x.xbar; }), color: C[0], dots: true, bad: g.map(function (x) { return x.rules.some(function (r) { return r !== 5; }); }) }],
      refs: [
        { y: q.ucl, color: "#e34948", dash: true, label: "UCL" },
        { y: q.cl, color: C[2], label: "CL" },
        { y: q.lcl, color: "#e34948", dash: true, label: "LCL" },
      ],
      zones: [{ y1: q.cl - 2 * q.sx, y2: q.cl + 2 * q.sx }, { y1: q.cl - q.sx, y2: q.cl + q.sx }],
      yFmt: fmt,
      onPick: pickFn,
    });
    lineChart($("fq-rchart"), {
      left: 44,
      labels: labels,
      series: [{ values: g.map(function (x) { return x.r; }), color: C[1], dots: true, bad: g.map(function (x) { return x.rules.indexOf(5) >= 0; }) }],
      refs: [{ y: q.uclR, color: "#e34948", dash: true, label: "UCL" }, { y: q.rbar, color: C[2], label: "R̄" }],
      yMin: 0,
      yFmt: fmt,
      onPick: pickFn,
    });
    readout.textContent = "";
    renderHist(q);

    const ul = $("fq-violations");
    ul.innerHTML = "";
    const v = q.groups.filter(function (x) { return x.rules.length || x.spec; }).slice(-12).reverse();
    if (!v.length) ul.appendChild(el("li", "", "✅ 이상 신호가 없어요. 공정이 안정해요."));
    v.forEach(function (x) {
      const li = el("li");
      li.appendChild(document.createTextNode(x.lot + " (" + x.date + ") X̄ " + x.xbar.toFixed(3)));
      if (x.spec) li.appendChild(el("span", "fq-pill bad", "규격 이탈"));
      li.appendChild(el("span", "sub", x.rules.map(function (r) { return "규칙 " + r + ": " + FQ.RULES[r]; }).join(" · ")));
      ul.appendChild(li);
    });
  }

  function renderHist(q) {
    const box = $("fq-hist");
    box.innerHTML = "";
    const vals = [];
    q.groups.forEach(function (g) { vals.push.apply(vals, g.x); });
    const it = q.item;
    let lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    if (it.lsl !== null && it.lsl !== undefined) lo = Math.min(lo, it.lsl);
    if (it.usl !== null && it.usl !== undefined) hi = Math.max(hi, it.usl);
    const pad = (hi - lo) * 0.08 || 0.01;
    lo -= pad; hi += pad;
    const bins = 18, step = (hi - lo) / bins;
    const counts = new Array(bins).fill(0);
    vals.forEach(function (v) { counts[Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / step)))] += 1; });
    const W = 340, H = 150, L = 10, R = 10, T = 14, B = 20;
    const pw = W - L - R, ph = H - T - B;
    const max = Math.max.apply(null, counts) || 1;
    const x = function (v) { return L + ((v - lo) / (hi - lo)) * pw; };
    counts.forEach(function (c, i) {
      const h = (c / max) * ph;
      box.appendChild(svg("rect", { x: L + (i / bins) * pw + 1, y: T + ph - h, width: pw / bins - 2, height: h, rx: 2, fill: C[0], opacity: 0.75 }));
    });
    box.appendChild(svg("line", { x1: L, x2: W - R, y1: T + ph, y2: T + ph, class: "grid" }));
    const mark = function (v, color, label, dash) {
      box.appendChild(svg("line", { x1: x(v), x2: x(v), y1: T - 4, y2: T + ph, stroke: color, "stroke-width": 1.5, "stroke-dasharray": dash ? "4 3" : "none" }));
      box.appendChild(svg("text", { x: x(v), y: H - 5, "text-anchor": "middle", style: "fill:" + color }, label + " " + (+v.toFixed(3))));
    };
    if (it.lsl !== null && it.lsl !== undefined) mark(it.lsl, "#e34948", "LSL", true);
    if (it.usl !== null && it.usl !== undefined) mark(it.usl, "#e34948", "USL", true);
    mark(q.cl, C[0], "평균");
  }

  function renderDefect() {
    const range = getRange();
    const par = FQ.pareto(data, range);
    const box = $("fq-pareto");
    box.innerHTML = "";
    const W = 340, H = 200, L = 34, R = 34, T = 12, B = 44;
    const pw = W - L - R, ph = H - T - B;
    if (!par.length) {
      box.appendChild(svg("text", { x: W / 2, y: H / 2, "text-anchor": "middle" }, "기간 안에 불량 기록이 없어요"));
      $("fq-pareto-note").textContent = "";
    } else {
      const max = par[0].qty;
      const bw = pw / par.length;
      for (let k = 0; k <= 4; k++) {
        const yy = T + ph - (ph / 4) * k;
        box.appendChild(svg("line", { x1: L, x2: W - R, y1: yy, y2: yy, class: "grid" }));
        box.appendChild(svg("text", { x: L - 4, y: yy + 3, "text-anchor": "end" }, String(Math.round((max / 4) * k))));
        box.appendChild(svg("text", { x: W - R + 4, y: yy + 3 }, k * 25 + "%"));
      }
      let path = "";
      par.forEach(function (r, i) {
        const h = (r.qty / max) * ph;
        const cx = L + bw * i + bw / 2;
        box.appendChild(svg("rect", { x: L + bw * i + 4, y: T + ph - h, width: bw - 8, height: h, rx: 3, fill: r.cum - r.share < 0.8 ? C[0] : "#9db8dc" }));
        box.appendChild(svg("text", { x: cx, y: T + ph - h - 3, "text-anchor": "middle" }, String(r.qty)));
        const name = r.type.length > 5 ? r.type.slice(0, 5) + "…" : r.type;
        box.appendChild(svg("text", { x: cx, y: H - B + 14, "text-anchor": "middle" }, name));
        path += (i ? " L" : "M") + cx.toFixed(1) + " " + (T + ph - r.cum * ph).toFixed(1);
      });
      box.appendChild(svg("line", { x1: L, x2: W - R, y1: T + ph * 0.2, y2: T + ph * 0.2, stroke: "#e34948", "stroke-dasharray": "3 3", "stroke-width": 1 }));
      box.appendChild(svg("path", { d: path, fill: "none", stroke: C[1], "stroke-width": 2 }));
      par.forEach(function (r, i) {
        box.appendChild(svg("circle", { cx: L + bw * i + bw / 2, cy: T + ph - r.cum * ph, r: 3, fill: C[1] }));
      });
      const top = par.filter(function (r) { return r.cum - r.share < 0.8; });
      $("fq-pareto-note").textContent = "누적 80%(빨간 점선)까지: " + top.map(function (r) { return r.type; }).join(", ") + " — 이 " + top.length + "개 유형부터 잡으면 불량의 대부분이 줄어요. 합계 " + par.reduce(function (a, r) { return a + r.qty; }, 0) + "개.";
    }
    const byEq = {};
    data.defects.filter(function (r) { return r.date >= range.from && r.date <= range.to; }).forEach(function (r) { byEq[r.eq] = (byEq[r.eq] || 0) + r.qty; });
    hbars($("fq-defect-eq"), data.equip.filter(function (e) { return byEq[e.code]; }).map(function (e, i) {
      return { label: e.name, value: byEq[e.code], color: C[i % C.length] };
    }).sort(function (a, b) { return b.value - a.value; }), null, function (v) { return v + "개"; });
    const ul = $("fq-open");
    ul.innerHTML = "";
    const open = data.defects.filter(function (r) { return r.status === "진행"; }).slice(-15).reverse();
    if (!open.length) ul.appendChild(el("li", "", "✅ 조치 중인 불량이 없어요."));
    open.forEach(function (r) {
      const li = el("li", "", r.date + " · " + FQ.equipOf(data, r.eq).name + " · " + r.type + " " + r.qty + "개");
      li.appendChild(el("span", "sub", (r.lot ? r.lot + " · " : "") + "원인: " + (r.cause || "확인 필요") + (r.action ? " · 조치: " + r.action : "")));
      ul.appendChild(li);
    });
  }

  function renderEquip() {
    const m = FQ.maintenance(data);
    const ul = $("fq-pm");
    ul.innerHTML = "";
    m.slice().sort(function (a, b) { return (a.left === null ? 9999 : a.left) - (b.left === null ? 9999 : b.left); }).forEach(function (e) {
      const li = el("li");
      li.appendChild(document.createTextNode(e.name));
      li.appendChild(el("span", "fq-pill " + (e.status === "지남" ? "bad" : e.status === "임박" ? "warn" : "good"),
        e.left === null ? "기록 없음" : e.left < 0 ? -e.left + "일 지남" : e.left === 0 ? "오늘" : "D-" + e.left));
      li.appendChild(el("span", "sub", "주기 " + e.pmDays + "일 · 마지막 " + (e.lastPm || "-") + " · 다음 " + (e.nextPm || "-")));
      ul.appendChild(li);
    });
    const table = $("fq-mtbf");
    table.innerHTML = "<thead><tr><th>설비</th><th>고장</th><th>MTBF</th><th>MTTR</th></tr></thead>";
    const tb = el("tbody");
    m.forEach(function (e) {
      const tr = el("tr");
      [e.name, e.fails + "건", e.mtbf === null ? "고장 없음" : e.mtbf.toFixed(0) + "시간", e.mttr === null ? "-" : Math.round(e.mttr) + "분"].forEach(function (c) { tr.appendChild(el("td", "", c)); });
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    const log = $("fq-maint-log");
    log.innerHTML = "";
    data.maint.slice(-12).reverse().forEach(function (r) {
      const li = el("li", "", r.date + " · " + FQ.equipOf(data, r.eq).name);
      li.appendChild(el("span", "fq-pill " + (r.kind === "고장" ? "bad" : "good"), r.kind));
      li.appendChild(el("span", "sub", r.desc + (r.stop ? " · 정지 " + r.stop + "분" : "") + (r.who ? " · " + r.who : "")));
      log.appendChild(li);
    });
  }

  function renderReport() {
    const sel = $("fq-week");
    const weeks = FQ.weeks(data);
    const keep = sel.value;
    sel.innerHTML = "";
    weeks.forEach(function (w) {
      const o = el("option", "", w + " ~ " + FQ.addDays(w, 6));
      o.value = w;
      sel.appendChild(o);
    });
    if (keep && weeks.indexOf(keep) >= 0) sel.value = keep;
    const monday = sel.value || weeks[0];
    const art = $("fq-report");
    art.innerHTML = "";
    if (!monday) return;
    const rep = FQ.report(data, monday);
    const s = rep.s, p = rep.p, t = data.targets;
    art.appendChild(el("h2", "", "생산·품질 주간 보고서"));
    art.appendChild(el("p", "meta", rep.range.from + " ~ " + rep.range.to + " · 근무일 " + s.dayCount + "일 · 데이터: " + (data.source || "")));
    const tableOf = function (head, rows) {
      const tb = el("table", "fq-table");
      const tr = el("tr");
      head.forEach(function (h) { tr.appendChild(el("th", "", h)); });
      const thead = el("thead");
      thead.appendChild(tr);
      tb.appendChild(thead);
      const body = el("tbody");
      rows.forEach(function (r) {
        const row = el("tr");
        r.forEach(function (c) {
          const td = el("td", c && c.bad ? "bad" : "", c && c.t !== undefined ? c.t : c);
          row.appendChild(td);
        });
        body.appendChild(row);
      });
      tb.appendChild(body);
      const wrap = el("div", "fq-table-wrap");
      wrap.appendChild(tb);
      return wrap;
    };
    const pp = function (a, b) { return a === null || b === null || !p.n ? "-" : (a - b >= 0 ? "+" : "") + ((a - b) * 100).toFixed(1) + "%p"; };
    art.appendChild(el("h3", "", "1. 생산"));
    art.appendChild(tableOf(["지표", "이번 주", "지난주 대비", "목표"], [
      ["생산 / 계획", n0(s.made) + " / " + n0(s.plan), p.n ? (s.made - p.made >= 0 ? "+" : "") + n0(s.made - p.made) : "-", "-"],
      ["달성률", pct(s.achieve), pp(s.achieve, p.achieve), "-"],
      ["수율", { t: pct(s.yield), bad: below(s.yield, t.yield) }, pp(s.yield, p.yield), pct(t.yield, 0)],
      ["평균 OEE", { t: pct(s.oee), bad: below(s.oee, t.oee) }, pp(s.oee, p.oee), pct(t.oee, 0)],
      ["비가동", n0(s.down) + "분", p.n ? (s.down - p.down >= 0 ? "+" : "") + n0(s.down - p.down) + "분" : "-", "-"],
    ]));
    art.appendChild(tableOf(["설비", "생산", "수율", "OEE", "고장"], s.byEq.map(function (e) {
      return [FQ.equipOf(data, e.code).name, n0(e.made), { t: pct(e.yield), bad: below(e.yield, t.yield) }, { t: pct(e.oee), bad: below(e.oee, t.oee) }, { t: e.fails + "건", bad: e.fails >= 2 }];
    })));
    art.appendChild(el("h3", "", "2. 품질"));
    art.appendChild(tableOf(["항목", "Cpk", "로트", "이상 신호", "규격 이탈"], rep.quality.filter(function (q) { return q.ok; }).map(function (q) {
      return [q.item.name, { t: (q.cpk === null ? "-" : q.cpk.toFixed(2)) + " " + q.grade, bad: q.cpk !== null && q.cpk < 1 }, q.lots, { t: q.signals, bad: q.signals > 0 }, { t: q.specOut, bad: q.specOut > 0 }];
    })));
    art.appendChild(el("h3", "", "3. 불량 TOP 3"));
    art.appendChild(rep.pareto.length ? tableOf(["순위", "유형", "수량", "비중", "누적"], rep.pareto.slice(0, 3).map(function (r, i) {
      return [i + 1, r.type, r.qty + "개", pct(r.share, 0), pct(r.cum, 0)];
    })) : el("p", "fq-desc", "불량 없음"));
    art.appendChild(el("h3", "", "4. 설비"));
    const eqList = el("ol");
    eqList.appendChild(el("li", "", "고장 " + rep.fixes.length + "건" + (rep.fixes.length ? ": " + rep.fixes.map(function (f) { return FQ.equipOf(data, f.eq).name + " " + f.date.slice(5) + " (" + f.stop + "분, " + f.desc + ")"; }).join(", ") : "")));
    rep.maint.filter(function (m) { return m.status === "지남" || m.status === "임박"; }).forEach(function (m) {
      eqList.appendChild(el("li", "", m.name + " PM " + (m.status === "지남" ? -m.left + "일 지남 (오늘 기준)" : m.left + "일 뒤 " + m.nextPm)));
    });
    art.appendChild(eqList);
    art.appendChild(el("h3", "", "5. 다음 주 할 일 (자동 제안)"));
    const todo = el("ol");
    (rep.todo.length ? rep.todo : ["특이사항 없음 — 현 상태 유지"]).forEach(function (x) { todo.appendChild(el("li", "", x)); });
    art.appendChild(todo);
    art.dataset.week = monday;
  }

  // ---------------------------------------------
  // 화면 전환
  // ---------------------------------------------
  function show(next) {
    view = next;
    localStorage.setItem(VIEW_KEY, view);
    render();
    window.scrollTo(0, 0);
  }

  function render() {
    const has = Boolean(data && data.prod.length);
    $("fq-empty").hidden = has;
    $("fq-source").textContent = has ? data.source + " · 생산 " + data.prod.length + "줄 · 검사 " + data.insp.length + "로트" : "데이터 없음";
    document.querySelectorAll(".fq-tab").forEach(function (b) {
      const on = b.dataset.view === view;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    document.querySelectorAll(".fq-view").forEach(function (p) { p.hidden = !has || p.dataset.panel !== view; });
    const usesRange = ["home", "prod", "defect"].indexOf(view) >= 0;
    $("fq-range").hidden = !has || !usesRange;
    if (!has) return;
    document.querySelectorAll("[data-range]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.range === rangeDays)); });
    const r = getRange();
    $("fq-range-text").textContent = r.from + " ~ " + r.to;
    ({ home: renderHome, prod: renderProd, quality: renderQuality, defect: renderDefect, equip: renderEquip, report: renderReport })[view]();
  }

  function setData(next, message) {
    data = next;
    FQ.save(data);
    status(message);
    render();
  }
  function status(message) {
    $("fq-status").textContent = message || "";
  }
  function toggleMenu(open) {
    const menu = $("fq-menu");
    menu.hidden = open === undefined ? !menu.hidden : !open;
    $("fq-menu-btn").setAttribute("aria-expanded", String(!menu.hidden));
  }

  // ---------------------------------------------
  // 이벤트
  // ---------------------------------------------
  document.querySelectorAll(".fq-tab").forEach(function (b) {
    b.addEventListener("click", function () { show(b.dataset.view); });
  });
  document.querySelectorAll("[data-range]").forEach(function (b) {
    b.addEventListener("click", function () {
      rangeDays = b.dataset.range;
      localStorage.setItem(RANGE_KEY, rangeDays);
      render();
    });
  });
  $("fq-menu-btn").addEventListener("click", function () { toggleMenu(); });
  document.querySelector('[data-action="menu"]').addEventListener("click", function () { toggleMenu(true); });
  const fake = function () {
    setData(FQ.makeFake(), "가짜 데이터를 만들었어요 (8주, 설비 4대, 검사 항목 3개). 마지막 8일은 용접기 2호가 나빠지는 상황이에요.");
  };
  document.querySelector('[data-action="fake"]').addEventListener("click", fake);
  $("fq-fake-btn").addEventListener("click", fake);
  $("fq-import-btn").addEventListener("click", function () { $("fq-file").click(); });
  $("fq-file").addEventListener("change", async function () {
    const file = this.files[0];
    this.value = "";
    if (!file) return;
    status("읽는 중…");
    try {
      const next = await FQ.readFile(file);
      setData(next, file.name + "을 읽었어요: 생산 " + next.prod.length + "줄, 검사 " + next.insp.length + "로트, 불량 " + next.defects.length + "건, 보전 " + next.maint.length + "건");
    } catch (e) {
      status("읽지 못했어요: " + (e.message || e));
    }
  });
  $("fq-sample-btn").addEventListener("click", async function () {
    status("예시 파일을 받는 중…");
    try {
      const res = await fetch("trap-qc-sample.xlsx");
      if (!res.ok) throw new Error("파일을 받지 못했어요");
      const blob = await res.blob();
      const next = await FQ.readFile(new File([blob], "trap-qc-sample.xlsx"));
      setData(next, "예시 엑셀(가짜 데이터)을 읽었어요. 엑셀과 숫자가 같은지 비교해 보세요.");
    } catch (e) {
      status("읽지 못했어요: " + (e.message || e));
    }
  });
  $("fq-export-btn").addEventListener("click", async function () {
    if (!data) return status("내보낼 데이터가 없어요.");
    try {
      const bytes = await FQ.exportWorkbook(data);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = el("a");
      a.href = url;
      a.download = "생산품질-" + FQ.ymd(new Date()) + ".xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      status("엑셀로 내보냈어요 (값만). 템플릿의 같은 시트·칸에 붙여 넣으면 수식과 차트가 계산돼요.");
    } catch (e) {
      status("내보내지 못했어요: " + (e.message || e));
    }
  });
  $("fq-clear-btn").addEventListener("click", function () {
    if (!confirm("이 기기에 저장된 생산·품질 데이터를 지울까요?")) return;
    FQ.clear();
    data = null;
    status("지웠어요.");
    render();
  });
  $("fq-week").addEventListener("change", renderReport);
  $("fq-print-btn").addEventListener("click", function () { window.print(); });
  $("fq-copy-btn").addEventListener("click", async function () {
    const monday = $("fq-week").value;
    if (!monday) return;
    const txt = FQ.reportText(data, FQ.report(data, monday));
    try {
      await navigator.clipboard.writeText(txt);
      $("fq-copy-status").textContent = "복사했어요. 메신저나 메일에 붙여 넣으세요.";
    } catch (e) {
      // 복사가 막히면 글을 보여 줌
      $("fq-copy-status").textContent = "자동 복사가 안 돼서 아래 글을 직접 복사해 주세요.";
      const pre = el("pre", "", txt);
      pre.style.whiteSpace = "pre-wrap";
      pre.style.fontSize = "0.8rem";
      $("fq-copy-status").appendChild(pre);
    }
  });

  render();
  window.FQUI = { render: render, show: show, getData: function () { return data; } };
})();
