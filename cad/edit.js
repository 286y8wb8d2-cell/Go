// =============================================
// 편집 명령 (오토캐드처럼): 자르기 TR · 연장 EX · 끊기 BR · 분해 X · 모따기 CHA · 배열 AR · 신축 S
// - 모든 도형을 "구간 목록(경로)"으로 바꿔서 계산: 직선 구간 L, 원호 구간 A
// - 경로 위의 위치는 처음부터 잰 길이(s)로 나타냄
// =============================================
(function () {
  const S = CAD.state;
  const EPS = 1e-7;
  const TAU = Math.PI * 2;

  // ---------- 경로 ----------
  function segL(a, b) { return { k: "L", a: a, b: b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; }
  function segA(cx, cy, r, s, w) { return { k: "A", cx: cx, cy: cy, r: r, s: s, w: w, len: r * Math.abs(w) }; }

  // 도형 → { segs, closed }  (글자·치수 등은 null)
  function pathOf(e) {
    switch (e.type) {
      case "line": return { segs: [segL([e.x1, e.y1], [e.x2, e.y2])], closed: false };
      case "arc": {
        let w = (e.a2 - e.a1) % 360;
        if (w <= 0) w += 360;
        return { segs: [segA(e.cx, e.cy, e.r, (e.a1 * Math.PI) / 180, (w * Math.PI) / 180)], closed: false };
      }
      case "circle": return { segs: [segA(e.cx, e.cy, e.r, 0, TAU)], closed: true, circle: true };
      case "rect": {
        const p = CAD.outline(e);
        return { segs: p.map(function (q, i) { return segL(q, p[(i + 1) % 4]); }), closed: true };
      }
      case "polyline": {
        const n = e.pts.length, segs = [];
        const last = e.closed ? n : n - 1;
        for (let i = 0; i < last; i++) {
          const a = e.pts[i].slice(0, 2), b = e.pts[(i + 1) % n].slice(0, 2), bu = (e.bulges && e.bulges[i]) || 0;
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) < EPS) continue;
          if (Math.abs(bu) > 1e-9) { const g = CAD.bulgeArc(a, b, bu); segs.push(segA(g.cx, g.cy, g.r, g.start, g.sweep)); }
          else segs.push(segL(a, b));
        }
        return segs.length ? { segs: segs, closed: e.closed } : null;
      }
      case "ellipse": case "spline":
        return CAD.curvePath ? CAD.curvePath(e) : null;
    }
    return null;
  }
  function pathLen(P) { return P.segs.reduce(function (t, g) { return t + g.len; }, 0); }

  // 구간 g 위 비율 u(0~1)의 점
  function segPoint(g, u) {
    if (g.k === "L") return [g.a[0] + (g.b[0] - g.a[0]) * u, g.a[1] + (g.b[1] - g.a[1]) * u];
    const t = g.s + g.w * u;
    return [g.cx + g.r * Math.cos(t), g.cy + g.r * Math.sin(t)];
  }
  function segEnd(g, which) { return segPoint(g, which ? 1 : 0); }
  function pointAt(P, s) {
    let acc = 0;
    for (let i = 0; i < P.segs.length; i++) {
      const g = P.segs[i];
      if (s <= acc + g.len + EPS || i === P.segs.length - 1) return segPoint(g, g.len ? Math.max(0, Math.min(1, (s - acc) / g.len)) : 0);
      acc += g.len;
    }
    return null;
  }

  // 점 p에 가장 가까운 경로 위치 s
  function project(P, p) {
    let best = Infinity, bs = 0, acc = 0;
    P.segs.forEach(function (g) {
      let u;
      if (g.k === "L") {
        const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], L2 = dx * dx + dy * dy || 1;
        u = Math.max(0, Math.min(1, ((p[0] - g.a[0]) * dx + (p[1] - g.a[1]) * dy) / L2));
      } else {
        u = angU(g, Math.atan2(p[1] - g.cy, p[0] - g.cx));
        if (u < 0 || u > 1) {
          const e0 = segPoint(g, 0), e1 = segPoint(g, 1);
          u = Math.hypot(p[0] - e0[0], p[1] - e0[1]) < Math.hypot(p[0] - e1[0], p[1] - e1[1]) ? 0 : 1;
        }
      }
      const q = segPoint(g, u), d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < best) { best = d; bs = acc + u * g.len; }
      acc += g.len;
    });
    return bs;
  }
  // 각 t가 원호 g에서 몇 비율 위치인지 (범위 밖이면 <0 또는 >1)
  function angU(g, t) {
    let d = g.w >= 0 ? t - g.s : g.s - t;
    d = ((d % TAU) + TAU) % TAU;
    const W = Math.abs(g.w);
    if (W >= TAU - 1e-9) return d / TAU;
    if (d > W + 1e-9) { // 끝을 넘어감: 시작 쪽 뒤인지 끝 쪽 뒤인지 가까운 쪽으로
      const before = TAU - d, after = d - W;
      return before < after ? -before / W : 1 + after / W;
    }
    return d / W;
  }

  // ---------- 교점 ----------
  // 두 구간의 교점: [{p, u, v}] (u·v = 각 구간 비율)
  function segHits(g, h) {
    const out = [];
    function push(p, u, v) {
      if (u >= -1e-9 && u <= 1 + 1e-9 && v >= -1e-9 && v <= 1 + 1e-9) out.push({ p: p, u: u, v: v });
    }
    if (g.k === "L" && h.k === "L") {
      const d1 = [g.b[0] - g.a[0], g.b[1] - g.a[1]], d2 = [h.b[0] - h.a[0], h.b[1] - h.a[1]];
      const den = d1[0] * d2[1] - d1[1] * d2[0];
      if (Math.abs(den) < 1e-12) return out;
      const u = ((h.a[0] - g.a[0]) * d2[1] - (h.a[1] - g.a[1]) * d2[0]) / den;
      const v = ((h.a[0] - g.a[0]) * d1[1] - (h.a[1] - g.a[1]) * d1[0]) / den;
      push([g.a[0] + d1[0] * u, g.a[1] + d1[1] * u], u, v);
      return out;
    }
    if (g.k === "A" && h.k === "L") return segHits(h, g).map(function (x) { return { p: x.p, u: x.v, v: x.u }; });
    if (g.k === "L" && h.k === "A") {
      const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1];
      const fx = g.a[0] - h.cx, fy = g.a[1] - h.cy;
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - h.r * h.r;
      const D = B * B - 4 * A * C;
      if (D < 0 || !A) return out;
      const sq = Math.sqrt(D);
      [(-B - sq) / (2 * A), (-B + sq) / (2 * A)].forEach(function (u, i) {
        if (i && D < 1e-14) return;
        const p = [g.a[0] + dx * u, g.a[1] + dy * u];
        push(p, u, angU(h, Math.atan2(p[1] - h.cy, p[0] - h.cx)));
      });
      return out;
    }
    // 원호 × 원호
    const dx = h.cx - g.cx, dy = h.cy - g.cy, d = Math.hypot(dx, dy);
    if (d < 1e-12 || d > g.r + h.r + 1e-9 || d < Math.abs(g.r - h.r) - 1e-9) return out;
    const a = (g.r * g.r - h.r * h.r + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, g.r * g.r - a * a));
    const mx = g.cx + (dx * a) / d, my = g.cy + (dy * a) / d;
    const pts = [[mx + (hh * -dy) / d, my + (hh * dx) / d]];
    if (hh > 1e-9) pts.push([mx - (hh * -dy) / d, my - (hh * dx) / d]);
    pts.forEach(function (p) { push(p, angU(g, Math.atan2(p[1] - g.cy, p[0] - g.cx)), angU(h, Math.atan2(p[1] - h.cy, p[0] - h.cx))); });
    return out;
  }

  // 두 경로의 교점: [{p, s, t}] (s = P 위치, t = Q 위치)
  function pathHits(P, Q) {
    const out = [];
    let a = 0;
    P.segs.forEach(function (g) {
      let b = 0;
      Q.segs.forEach(function (h) {
        segHits(g, h).forEach(function (x) { out.push({ p: x.p, s: a + x.u * g.len, t: b + x.v * h.len }); });
        b += h.len;
      });
      a += g.len;
    });
    return out;
  }

  // 자르는 기준이 될 다른 도형들
  function cutters(except) {
    return S.doc.entities.filter(function (o) {
      return o !== except && CAD.layerVisible(o) && o.type !== "text" && !CAD.isDim(o) && o.type !== "insert";
    }).map(pathOf).filter(Boolean);
  }
  function cutParams(e) {
    const P = pathOf(e);
    const ss = [];
    cutters(e).forEach(function (Q) { pathHits(P, Q).forEach(function (h) { ss.push(h.s); }); });
    // 자기 자신과의 교점 (폴리선이 스스로 엇갈릴 때)
    return { P: P, ss: ss.sort(function (x, y) { return x - y; }) };
  }

  // ---------- 경로 일부 → 도형 ----------
  function subSegs(P, s0, s1) {
    const out = [];
    let acc = 0;
    P.segs.forEach(function (g) {
      const a = acc, b = acc + g.len;
      acc = b;
      const lo = Math.max(a, s0), hi = Math.min(b, s1);
      if (hi - lo <= EPS) return;
      const u0 = (lo - a) / g.len, u1 = (hi - a) / g.len;
      if (g.k === "L") out.push(segL(segPoint(g, u0), segPoint(g, u1)));
      else out.push(segA(g.cx, g.cy, g.r, g.s + g.w * u0, g.w * (u1 - u0)));
    });
    return out;
  }
  const GEO = ["x1", "y1", "x2", "y2", "x", "y", "w", "h", "cx", "cy", "r", "a1", "a2", "pts", "bulges", "closed", "rx", "ry", "rot", "type", "id", "fit", "sides"];
  function baseProps(e) {
    const o = {};
    Object.keys(e).forEach(function (k) { if (GEO.indexOf(k) < 0) o[k] = e[k]; });
    return o;
  }
  function segsToEntity(segs, closed, base) {
    if (!segs.length) return null;
    let g;
    if (segs.length === 1 && !closed) {
      g = segs[0];
      if (g.k === "L") return Object.assign(baseProps(base), { type: "line", x1: g.a[0], y1: g.a[1], x2: g.b[0], y2: g.b[1] });
      let s = g.s, w = g.w;
      if (w < 0) { s += w; w = -w; }
      const d = function (x) { return (x * 180) / Math.PI; };
      return Object.assign(baseProps(base), { type: "arc", cx: g.cx, cy: g.cy, r: g.r, a1: d(s), a2: d(s + w) });
    }
    const pts = segs.map(function (q) { return segEnd(q, 0); });
    if (!closed) pts.push(segEnd(segs[segs.length - 1], 1));
    const bulges = segs.map(function (q) { return q.k === "A" ? Math.tan(q.w / 4) : 0; });
    if (!closed) bulges.push(0);
    const o = Object.assign(baseProps(base), { type: "polyline", pts: pts, closed: closed });
    if (bulges.some(function (b) { return Math.abs(b) > 1e-9; })) o.bulges = bulges;
    return o;
  }

  // 경로를 [lo, hi] 구간만 빼고 남김 → 새 도형 목록
  function removeRange(e, P, lo, hi) {
    const L = pathLen(P), out = [];
    if (P.closed) {
      // 닫힌 경로: hi → (끝) → (처음) → lo 로 이어진 하나의 열린 경로
      const segs = subSegs(P, hi, L).concat(subSegs(P, 0, lo));
      const m = mergeArcs(segs);
      const n = segsToEntity(m, false, e);
      if (n) out.push(n);
    } else {
      if (lo > EPS) { const n = segsToEntity(subSegs(P, 0, lo), false, e); if (n) out.push(n); }
      if (hi < L - EPS) { const n = segsToEntity(subSegs(P, hi, L), false, e); if (n) out.push(n); }
    }
    return out;
  }
  // 원을 잘라 이어 붙일 때 같은 원의 호 두 조각을 하나로
  function mergeArcs(segs) {
    const out = [];
    segs.forEach(function (g) {
      const p = out[out.length - 1];
      if (p && p.k === "A" && g.k === "A" && Math.abs(p.cx - g.cx) < 1e-9 && Math.abs(p.cy - g.cy) < 1e-9 && Math.abs(p.r - g.r) < 1e-9 && p.w * g.w > 0) {
        out[out.length - 1] = segA(p.cx, p.cy, p.r, p.s, p.w + g.w);
      } else if (p && p.k === "L" && g.k === "L" && Math.abs((p.b[0] - p.a[0]) * (g.b[1] - g.a[1]) - (p.b[1] - p.a[1]) * (g.b[0] - g.a[0])) < 1e-9 * (p.len * g.len + 1)) {
        out[out.length - 1] = segL(p.a, g.b);
      } else out.push(g);
    });
    return out;
  }

  // 도형 e를 새 도형 목록으로 바꿈 (없으면 지움)
  function replaceWith(e, list) {
    const i = S.doc.entities.indexOf(e);
    const made = list.map(function (src, k) {
      const n = CAD.normalize(src);
      n.layer = e.layer;
      n.id = k === 0 ? e.id : S.doc.nextId++;
      return n;
    });
    S.doc.entities.splice.apply(S.doc.entities, [i, 1].concat(made));
    S.selection.delete(e.id);
    return made;
  }

  // ---------- 자르기 ----------
  // 점 p 근처의 e 조각을 잘라냄. 성공하면 true, 아니면 이유 문구
  function trimAt(e, p) {
    const c = cutParams(e);
    if (!c.P) return "자를 수 없는 도형이에요";
    const L = pathLen(c.P), s = project(c.P, p);
    const ss = c.ss.filter(function (x, i, a) { return (!i || x - a[i - 1] > 1e-6) && (c.P.closed || (x > 1e-6 && x < L - 1e-6)); });
    if (c.P.closed) {
      if (ss.length < 2) return ss.length ? "교점이 하나뿐이라 자를 수 없어요" : "만나는 선이 없어요 (지우려면 E)";
      let lo = ss[ss.length - 1] - L, hi = ss[0];
      for (let i = 0; i < ss.length; i++) {
        const a = ss[i], b = i + 1 < ss.length ? ss[i + 1] : ss[0] + L;
        if ((s >= a && s <= b) || (s + L >= a && s + L <= b)) { lo = a; hi = b; break; }
      }
      // 닫힌 경로: [lo, hi]를 빼면 hi → lo(+L)
      const rot = rotatePath(c.P, hi % L);
      const keep = subSegs(rot, 0, (lo - hi + 2 * L) % L || L);
      CAD.checkpoint();
      replaceWith(e, [segsToEntity(mergeArcs(keep), false, e)].filter(Boolean));
      return true;
    }
    let lo = 0, hi = L;
    ss.forEach(function (x) { if (x < s) lo = x; else if (x > s && hi === L) hi = x; });
    CAD.checkpoint();
    if (lo === 0 && hi === L) { replaceWith(e, []); return true; }
    replaceWith(e, removeRange(e, c.P, lo, hi));
    return true;
  }
  // 닫힌 경로를 s0에서 시작하게 돌림
  function rotatePath(P, s0) {
    const L = pathLen(P);
    return { segs: subSegs(P, s0, L).concat(subSegs(P, 0, s0)), closed: false };
  }

  // ---------- 연장 ----------
  function extendAt(e, p) {
    const P = pathOf(e);
    if (!P || P.closed) return "선·호·열린 폴리선만 연장할 수 있어요";
    const L = pathLen(P), s = project(P, p);
    const atStart = s < L / 2;
    const g = atStart ? P.segs[0] : P.segs[P.segs.length - 1];
    const others = cutters(e);
    let best = null;
    if (g.k === "L") {
      const dir = atStart ? [g.a[0] - g.b[0], g.a[1] - g.b[1]] : [g.b[0] - g.a[0], g.b[1] - g.a[1]];
      const from = atStart ? g.a : g.b, n = Math.hypot(dir[0], dir[1]) || 1;
      const ray = segL(from, [from[0] + (dir[0] / n) * 1e7, from[1] + (dir[1] / n) * 1e7]);
      others.forEach(function (Q) {
        Q.segs.forEach(function (h) {
          segHits(ray, h).forEach(function (x) { const d = x.u * ray.len; if (d > 1e-6 && (!best || d < best.d)) best = { d: d, p: x.p }; });
        });
      });
      if (!best) return "연장해서 만날 선이 없어요";
      if (atStart) g.a = best.p; else g.b = best.p;
      g.len = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    } else {
      // 원을 따라 끝 바깥쪽으로
      const sign = (g.w >= 0 ? 1 : -1) * (atStart ? -1 : 1);
      const t0 = atStart ? g.s : g.s + g.w;
      const room = TAU - Math.abs(g.w) - 1e-6;
      const circle = segA(g.cx, g.cy, g.r, t0, sign * TAU);
      others.forEach(function (Q) {
        Q.segs.forEach(function (h) {
          segHits(circle, h).forEach(function (x) { const d = x.u * TAU; if (d > 1e-6 && d < room && (!best || d < best.d)) best = { d: d }; });
        });
      });
      if (!best) return "연장해서 만날 선이 없어요";
      if (atStart) { g.s -= (g.w >= 0 ? 1 : -1) * best.d; g.w += (g.w >= 0 ? 1 : -1) * best.d; }
      else g.w += (g.w >= 0 ? 1 : -1) * best.d;
      g.len = g.r * Math.abs(g.w);
    }
    CAD.checkpoint();
    replaceWith(e, [segsToEntity(P.segs, false, e)]);
    return true;
  }

  // ---------- 끊기 ----------
  function breakAt(e, p1, p2) {
    const P = pathOf(e);
    if (!P) return "끊을 수 없는 도형이에요";
    const L = pathLen(P);
    let a = project(P, p1), b = p2 ? project(P, p2) : a;
    CAD.checkpoint();
    if (!p2 || Math.abs(a - b) < 1e-9) {
      if (P.closed) {
        replaceWith(e, [segsToEntity(mergeArcs(rotatePath(P, a).segs), false, e)]);
        return true;
      }
      if (a < 1e-6 || a > L - 1e-6) return "끝점에서는 나눌 필요가 없어요";
      replaceWith(e, [segsToEntity(subSegs(P, 0, a), false, e), segsToEntity(subSegs(P, a, L), false, e)]);
      return true;
    }
    if (P.closed) {
      // 반시계(경로 방향)로 a → b 를 지움
      const rot = rotatePath(P, b);
      const keep = subSegs(rot, 0, (a - b + L) % L);
      replaceWith(e, [segsToEntity(mergeArcs(keep), false, e)].filter(Boolean));
      return true;
    }
    if (a > b) { const t = a; a = b; b = t; }
    replaceWith(e, removeRange(e, P, a, b));
    return true;
  }

  // ---------- 분해 ----------
  function explode(list) {
    let n = 0;
    list.slice().forEach(function (e) {
      if (e.type === "insert" && CAD.explodeInsert) { n += CAD.explodeInsert(e); return; }
      if (e.type !== "polyline" && e.type !== "rect") return;
      const P = pathOf(e);
      replaceWith(e, P.segs.map(function (g) { return segsToEntity([g], false, e); }));
      n++;
    });
    return n;
  }

  // ---------- 모따기 ----------
  // 선 두 개: 만나는 모서리를 d1·d2 거리에서 비스듬히 자름. p1·p2 = 남길 쪽
  function chamferLines(L1, L2, d1, d2, p1, p2) {
    const X = CAD.lineHit([L1.x1, L1.y1], [L1.x2, L1.y2], [L2.x1, L2.y1], [L2.x2, L2.y2]);
    if (!X) return "평행한 선은 모따기할 수 없어요";
    function cut(L, d, p) {
      // 교점에서 누른 쪽 끝으로 가는 방향
      const ends = [[L.x1, L.y1], [L.x2, L.y2]];
      const side = function (q) { return (q[0] - X[0]) * (p[0] - X[0]) + (q[1] - X[1]) * (p[1] - X[1]); };
      const keep = side(ends[0]) >= side(ends[1]) ? 0 : 1;
      const far = ends[keep];
      const len = Math.hypot(far[0] - X[0], far[1] - X[1]);
      if (len < d - 1e-9) return null;
      const q = [X[0] + ((far[0] - X[0]) / len) * d, X[1] + ((far[1] - X[1]) / len) * d];
      return { far: far, q: q };
    }
    const a = cut(L1, d1, p1), b = cut(L2, d2, p2);
    if (!a || !b) return "모따기 거리가 선보다 길어요";
    L1.x1 = a.far[0]; L1.y1 = a.far[1]; L1.x2 = a.q[0]; L1.y2 = a.q[1];
    L2.x1 = b.far[0]; L2.y1 = b.far[1]; L2.x2 = b.q[0]; L2.y2 = b.q[1];
    return (d1 > 0 || d2 > 0) ? { type: "line", x1: a.q[0], y1: a.q[1], x2: b.q[0], y2: b.q[1], layer: L1.layer } : null;
  }
  // 폴리선 꼭짓점 i 모따기 (곧은 구간끼리만)
  function chamferVertex(e, i, d1, d2) {
    const n = e.pts.length;
    if (!e.closed && (i === 0 || i === n - 1)) return "끝점은 모따기할 수 없어요";
    const ip = (i - 1 + n) % n;
    if ((e.bulges && (e.bulges[ip] || e.bulges[i]))) return "곡선 구간 옆은 모따기할 수 없어요";
    const P = e.pts[ip], V = e.pts[i], N = e.pts[(i + 1) % n];
    const l1 = Math.hypot(P[0] - V[0], P[1] - V[1]), l2 = Math.hypot(N[0] - V[0], N[1] - V[1]);
    if (d1 >= l1 - 1e-9 || d2 >= l2 - 1e-9) return "모따기 거리가 변보다 길어요";
    const a = [V[0] + ((P[0] - V[0]) / l1) * d1, V[1] + ((P[1] - V[1]) / l1) * d1];
    const b = [V[0] + ((N[0] - V[0]) / l2) * d2, V[1] + ((N[1] - V[1]) / l2) * d2];
    e.pts.splice(i, 1, a, b);
    if (e.bulges) e.bulges.splice(i, 0, 0);
    return true;
  }

  // ---------- 신축 ----------
  // 창 [x0,y0,x1,y1] 안의 꼭짓점을 (dx,dy)만큼 옮김. 완전히 들어간 도형은 통째로 이동
  function stretch(win, dx, dy) {
    const inW = function (x, y) { return x >= win[0] - 1e-9 && x <= win[2] + 1e-9 && y >= win[1] - 1e-9 && y <= win[3] + 1e-9; };
    let n = 0;
    S.doc.entities.forEach(function (e) {
      if (!CAD.layerVisible(e)) return;
      const b = CAD.bbox(e);
      if (b && inW(b[0], b[1]) && inW(b[2], b[3])) { CAD.move([e], dx, dy); n++; return; }
      if (e.type === "line" || e.type === "dim") {
        let hit = false;
        if (inW(e.x1, e.y1)) { e.x1 += dx; e.y1 += dy; hit = true; }
        if (inW(e.x2, e.y2)) { e.x2 += dx; e.y2 += dy; hit = true; }
        if (hit) n++;
      } else if (e.type === "rect" || e.type === "polyline") {
        const pts = e.type === "rect" ? CAD.outline(e) : e.pts;
        if (!pts.some(function (q) { return inW(q[0], q[1]); })) return;
        CAD.toPolyline(e);
        e.pts.forEach(function (q) { if (inW(q[0], q[1])) { q[0] += dx; q[1] += dy; } });
        n++;
      } else if (e.type === "leader" && e.pts) {
        let hit = false;
        e.pts.forEach(function (q) { if (inW(q[0], q[1])) { q[0] += dx; q[1] += dy; hit = true; } });
        if (hit) n++;
      }
    });
    return n;
  }

  // ---------- 배열 ----------
  function arrayRect(list, cols, rows, dx, dy) {
    const made = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!r && !c) continue;
      list.forEach(function (e) {
        const k = CAD.clone(e);
        CAD.move([k], c * dx, r * dy);
        S.doc.entities.push(k);
        made.push(k);
      });
    }
    return made;
  }
  function arrayPolar(list, cx, cy, count, fill) {
    const made = [];
    const full = Math.abs(Math.abs(fill) - 360) < 1e-9;
    const step = full ? fill / count : fill / Math.max(1, count - 1);
    for (let i = 1; i < count; i++) {
      list.forEach(function (e) {
        const k = CAD.clone(e);
        CAD.rotate([k], cx, cy, step * i);
        S.doc.entities.push(k);
        made.push(k);
      });
    }
    return made;
  }

  // ---------- 도구 등록 ----------
  const V = CAD._v2d, T = CAD.TOOLS;
  function msg(s) { CAD.message(s); }
  function pickAt(sx, sy) { return V.pick(sx, sy); }

  T.trim = {
    label: "자르기", alias: ["TR", "TRIM"],
    start: function () { return { name: "trim", prompt: "잘라낼 부분을 누르세요 (다른 선과 만나는 곳까지 잘림)" }; },
    point: function (t, p, sx, sy) {
      const e = pickAt(sx, sy);
      if (!e) { msg("잘라낼 선을 눌러 주세요"); return; }
      const r = trimAt(e, p);
      if (r !== true) msg(r); else CAD.changed();
    },
  };
  T.extend = {
    label: "연장", alias: ["EX", "EXTEND"],
    start: function () { return { name: "extend", prompt: "늘릴 선의 끝 쪽을 누르세요 (가장 가까운 선까지 늘어남)" }; },
    point: function (t, p, sx, sy) {
      const e = pickAt(sx, sy);
      if (!e) { msg("늘릴 선을 눌러 주세요"); return; }
      const r = extendAt(e, p);
      if (r !== true) msg(r); else CAD.changed();
    },
  };
  T.brk = {
    label: "끊기", alias: ["BR", "BREAK"],
    start: function () { return { name: "brk", pts: [], target: null, prompt: "끊을 도형 위 첫 점을 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (!t.target) {
        const e = pickAt(sx, sy);
        if (!e || !pathOf(e)) { msg("선·호·원·폴리선을 눌러 주세요"); return; }
        t.target = e; t.p1 = p; S.selection = new Set([e.id]);
        t.prompt = "둘째 점 (그 사이가 지워짐) · 확인 = 그 점에서 둘로 나누기";
        return;
      }
      const r = breakAt(t.target, t.p1, p);
      if (r !== true) msg(r); else CAD.changed();
      V.restart(t);
    },
    finish: function (t) {
      if (t.target) { const r = breakAt(t.target, t.p1, null); if (r !== true) msg(r); else { msg("둘로 나눴어요"); CAD.changed(); } }
    },
  };
  T.explode = {
    label: "분해", alias: ["X", "EXPLODE"],
    start: function () { const t = { name: "explode", prompt: "분해할 폴리선·사각형·블록을 누르고 확인" }; if (S.selection.size) t.pending = true; else t.picking = true; return t; },
    afterPick: function () {
      CAD.checkpoint();
      const n = explode(V.selected());
      msg(n ? n + "개를 선·호로 분해했어요" : "분해할 수 있는 도형(폴리선·사각형·블록)이 없어요");
      CAD.changed();
      V.endTool();
      return true;
    },
  };
  let lastCha = [5, 5];
  function chaPrompt(t) { return "거리 " + CAD.fmt(t.d1) + (t.d1 !== t.d2 ? "×" + CAD.fmt(t.d2) : "") + (t.all ? " · 모든 꼭짓점" : "") + " — 꼭짓점이나 선 두 개를 누르세요 (숫자 또는 d1,d2 = 거리, P=" + (t.all ? "한 꼭짓점씩" : "모든 꼭짓점") + ")"; }
  T.chamfer = {
    label: "모따기", alias: ["CHA", "CHAMFER"],
    start: function () { const t = { name: "chamfer", d1: lastCha[0], d2: lastCha[1], all: false, first: null, coords: true }; t.prompt = chaPrompt(t); return t; },
    number: function (t, n) { if (!(n >= 0)) return false; t.d1 = t.d2 = n; lastCha = [n, n]; t.prompt = chaPrompt(t); return true; },
    keyword: function (t, up) {
      if (up === "P" || up === "모두" || up === "ALL") { t.all = !t.all; t.prompt = chaPrompt(t); return true; }
      const m = up.match(/^([\d.]+)\s*,\s*([\d.]+)$/);
      if (m) { t.d1 = Number(m[1]); t.d2 = Number(m[2]); lastCha = [t.d1, t.d2]; t.prompt = chaPrompt(t); return true; }
      return false;
    },
    point: function (t, p, sx, sy) {
      const e = pickAt(sx, sy);
      if (!e) { msg("선·사각형·폴리선을 눌러 주세요"); return; }
      if (e.type === "rect" || e.type === "polyline") {
        const work = JSON.parse(JSON.stringify(e));
        CAD.toPolyline(work);
        let res, count = 0;
        if (t.all) {
          for (let i = work.pts.length - 1; i >= 0; i--) if (chamferVertex(work, i, t.d1, t.d2) === true) count++;
          res = count ? true : "모따기할 수 있는 꼭짓점이 없어요";
        } else {
          let bi = -1, bd = Infinity;
          work.pts.forEach(function (q, i) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } });
          res = chamferVertex(work, bi, t.d1, t.d2);
        }
        if (res !== true) { msg(res); return; }
        CAD.checkpoint();
        Object.keys(e).forEach(function (k) { if (k !== "id") delete e[k]; });
        Object.assign(e, work, { id: e.id });
        if (count) msg(count + "개 꼭짓점을 모따기했어요");
        CAD.changed();
        return;
      }
      if (e.type !== "line") { msg("선·사각형·폴리선만 모따기할 수 있어요"); return; }
      if (!t.first) { t.first = { e: e, p: p }; S.selection = new Set([e.id]); t.prompt = "둘째 선을 누르세요 (남길 쪽)"; return; }
      if (t.first.e === e) { msg("다른 선을 눌러 주세요"); return; }
      const a = JSON.parse(JSON.stringify(t.first.e)), b = JSON.parse(JSON.stringify(e));
      const ln = chamferLines(a, b, t.d1, t.d2, t.first.p, p);
      if (typeof ln === "string") { msg(ln); return; }
      CAD.checkpoint();
      Object.assign(t.first.e, a); Object.assign(e, b);
      if (ln) CAD.add(ln, true); else CAD.changed();
      t.first = null; S.selection.clear(); t.prompt = chaPrompt(t);
    },
  };
  T.stretch = {
    label: "신축", alias: ["S", "STRETCH"],
    start: function () { return { name: "stretch", pts: [], prompt: "옮길 꼭짓점들을 감쌀 창의 첫 모서리" }; },
    point: function (t, p) {
      t.pts.push(p);
      if (t.pts.length === 1) { t.prompt = "창의 반대 모서리"; return; }
      if (t.pts.length === 2) { t.prompt = "기준점"; return; }
      if (t.pts.length === 3) { t.prompt = "옮길 위치 (또는 @dx,dy)"; return; }
      const a = t.pts[0], b = t.pts[1];
      const win = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      CAD.checkpoint();
      const n = stretch(win, p[0] - t.pts[2][0], p[1] - t.pts[2][1]);
      msg(n ? n + "개 도형을 늘이거나 옮겼어요" : "창 안에 꼭짓점이 없어요");
      CAD.changed();
      V.endTool();
    },
    preview: function (t, c) {
      if (t.pts.length === 1) { const a = t.pts[0]; return { type: "rect", x: a[0], y: a[1], w: c.x - a[0], h: c.y - a[1], dash: true }; }
      if (t.pts.length >= 2) {
        const a = t.pts[0], b = t.pts[1], out = [{ type: "rect", x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1], dash: true }];
        if (t.pts.length === 3) out.push({ type: "rubber", x1: t.pts[2][0], y1: t.pts[2][1], x2: c.x, y2: c.y });
        return out;
      }
      return null;
    },
  };
  function askNumbers(text, def, n) {
    const s = window.prompt(text, def);
    if (s == null) return null;
    const v = s.split(/[,\s]+/).filter(Boolean).map(Number);
    if (v.length < n || v.slice(0, n).some(function (x) { return !isFinite(x); })) { msg("숫자 " + n + "개를 쉼표로 넣어 주세요"); return null; }
    return v;
  }
  function arrayRectRun(t) {
    const v = askNumbers("직사각형 배열: 가로 개수, 세로 개수, 가로 간격, 세로 간격", "3,2,20,20", 4);
    if (!v) return;
    const cols = Math.max(1, Math.round(v[0])), rows = Math.max(1, Math.round(v[1]));
    if (cols * rows > 2000) { msg("너무 많아요 (2000개 이하)"); return; }
    CAD.checkpoint();
    const made = arrayRect(V.selected(), cols, rows, v[2], v[3]);
    msg(cols + "×" + rows + " 배열 (" + made.length + "개 추가)");
    CAD.changed();
    V.endTool();
  }
  T.array = {
    label: "배열", alias: ["AR", "ARRAY", "ARRAYRECT", "ARRAYPOLAR"],
    start: function () { const t = { name: "array", pts: [], prompt: "배열할 도형을 누르고 확인" }; if (S.selection.size) t.pending = true; else t.picking = true; return t; },
    afterPick: function (t) {
      t.picking = false;
      t.prompt = "R = 직사각형 배열, P = 원형 배열 (중심점을 누르면 원형)";
      V.setPrompt(t.prompt);
      return true;
    },
    keyword: function (t, up) {
      if (t.picking) return false;
      if (up === "R") { arrayRectRun(t); return true; }
      if (up === "P") { t.polar = true; t.prompt = "원형 배열의 중심점"; return true; }
      return false;
    },
    point: function (t, p) {
      if (t.picking) return;
      const v = askNumbers("원형 배열: 개수(원본 포함), 채울 각도(°, 360 = 한 바퀴)", "6,360", 2);
      if (!v) return;
      const count = Math.max(2, Math.round(v[0]));
      if (count > 2000) { msg("너무 많아요"); return; }
      CAD.checkpoint();
      const made = arrayPolar(V.selected(), p[0], p[1], count, v[1]);
      msg("원형 배열 " + count + "개 (" + made.length + "개 추가)");
      CAD.changed();
      V.endTool();
    },
  };

  Object.assign(CAD, {
    pathOf: pathOf,
    pathHits: pathHits,
    pathLen: pathLen,
    pathPoint: pointAt,
    pathProject: project,
    segsToEntity: segsToEntity,
    trimAt: trimAt,
    extendAt: extendAt,
    breakAt: breakAt,
    explode: explode,
    chamferLines: chamferLines,
    chamferVertex: chamferVertex,
    stretch: stretch,
    arrayRect: arrayRect,
    arrayPolar: arrayPolar,
  });
})();
