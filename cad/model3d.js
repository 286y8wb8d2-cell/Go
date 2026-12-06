// =============================================
// 3D 모델링: 회전체(REVOLVE) · 불리언(합치기·빼기·교집합) · 단면 보기 도우미
// - 회전체: 닫힌 도형에 rev(각도)와 axis(축 두 점)를 주면 축을 중심으로 돌린 입체
// - 불리언: 도형에 bop("union"|"subtract"|"intersect")와 bto(대상 도형 id)를 주면 대상 입체에 더하기/빼기/겹친 곳만
//   입체 계산은 BSP 트리 방식(면을 평면으로 잘라 안/밖을 나눔)
// =============================================
(function () {
  const S = CAD.state;
  const EPS = 1e-5;

  // ---------- 벡터 ----------
  function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  // ---------- 면(다각형)과 평면 ----------
  function planeOf(v) {
    const n = cross(sub(v[1], v[0]), sub(v[2], v[0])), L = Math.hypot(n[0], n[1], n[2]);
    if (L < 1e-12) return null;
    const u = [n[0] / L, n[1] / L, n[2] / L];
    return { n: u, w: dot(u, v[0]) };
  }
  function poly(v, plane) { return { v: v, plane: plane || planeOf(v) }; }
  function flip(p) { return { v: p.v.slice().reverse(), plane: { n: [-p.plane.n[0], -p.plane.n[1], -p.plane.n[2]], w: -p.plane.w } }; }

  // 면을 평면으로 나눠 앞/뒤/같은 평면에 넣기
  function split(pl, p, cf, cb, f, b) {
    let type = 0;
    const types = p.v.map(function (v) {
      const t = dot(pl.n, v) - pl.w, k = t < -EPS ? 2 : t > EPS ? 1 : 0;
      type |= k;
      return k;
    });
    if (type === 0) (dot(pl.n, p.plane.n) > 0 ? cf : cb).push(p);
    else if (type === 1) f.push(p);
    else if (type === 2) b.push(p);
    else {
      const fv = [], bv = [];
      for (let i = 0; i < p.v.length; i++) {
        const j = (i + 1) % p.v.length, ti = types[i], tj = types[j], vi = p.v[i], vj = p.v[j];
        if (ti !== 2) fv.push(vi);
        if (ti !== 1) bv.push(vi);
        if ((ti | tj) === 3) {
          const t = (pl.w - dot(pl.n, vi)) / dot(pl.n, sub(vj, vi));
          const m = lerp(vi, vj, t);
          fv.push(m); bv.push(m);
        }
      }
      if (fv.length >= 3) f.push(poly(fv, p.plane));
      if (bv.length >= 3) b.push(poly(bv, p.plane));
    }
  }

  // ---------- BSP 트리 ----------
  function Node(polys) { this.plane = null; this.front = null; this.back = null; this.polys = []; if (polys) this.build(polys); }
  Node.prototype.invert = function () {
    const st = [this];
    while (st.length) {
      const n = st.pop();
      n.polys = n.polys.map(flip);
      if (n.plane) n.plane = { n: [-n.plane.n[0], -n.plane.n[1], -n.plane.n[2]], w: -n.plane.w };
      const t = n.front; n.front = n.back; n.back = t;
      if (n.front) st.push(n.front);
      if (n.back) st.push(n.back);
    }
  };
  Node.prototype.clipPolys = function (polys) {
    if (!this.plane) return polys.slice();
    let f = [], b = [];
    const pl = this.plane;
    polys.forEach(function (p) { split(pl, p, f, b, f, b); });
    if (this.front) f = this.front.clipPolys(f);
    b = this.back ? this.back.clipPolys(b) : [];
    return f.concat(b);
  };
  Node.prototype.clipTo = function (bsp) {
    const st = [this];
    while (st.length) {
      const n = st.pop();
      n.polys = bsp.clipPolys(n.polys);
      if (n.front) st.push(n.front);
      if (n.back) st.push(n.back);
    }
  };
  Node.prototype.all = function () {
    let out = [];
    const st = [this];
    while (st.length) {
      const n = st.pop();
      out = out.concat(n.polys);
      if (n.front) st.push(n.front);
      if (n.back) st.push(n.back);
    }
    return out;
  };
  Node.prototype.build = function (polys) {
    const st = [[this, polys]];
    while (st.length) {
      const it = st.pop(), n = it[0], ps = it[1];
      if (!ps.length) continue;
      if (!n.plane) n.plane = ps[0].plane;
      const f = [], b = [];
      ps.forEach(function (p) { split(n.plane, p, n.polys, n.polys, f, b); });
      if (f.length) { if (!n.front) n.front = new Node(); st.push([n.front, f]); }
      if (b.length) { if (!n.back) n.back = new Node(); st.push([n.back, b]); }
    }
  };

  function boolPolys(op, pa, pb) {
    const a = new Node(pa), b = new Node(pb);
    if (op === "union") {
      a.clipTo(b); b.clipTo(a); b.invert(); b.clipTo(a); b.invert(); a.build(b.all());
    } else if (op === "subtract") {
      a.invert(); a.clipTo(b); b.clipTo(a); b.invert(); b.clipTo(a); b.invert(); a.build(b.all()); a.invert();
    } else {
      a.invert(); b.clipTo(a); b.invert(); a.clipTo(b); b.clipTo(a); a.build(b.all()); a.invert();
    }
    return a.all();
  }

  // ---------- three.js 모양과 주고받기 ----------
  function trisOf(g) {
    const ng = g.index ? g.toNonIndexed() : g, p = ng.attributes.position, out = [];
    for (let i = 0; i + 2 < p.count; i += 3) {
      const v = [0, 1, 2].map(function (k) { return [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]; });
      out.push(v);
    }
    return out;
  }
  function volume(tris) {
    let V = 0;
    tris.forEach(function (t) { V += dot(t[0], cross(t[1], t[2])) / 6; });
    return V;
  }
  // 바깥을 향하도록 면 방향 맞추기 (부피가 음수면 뒤집음)
  function polysOf(g) {
    let tris = trisOf(g);
    if (volume(tris) < 0) tris = tris.map(function (t) { return [t[0], t[2], t[1]]; });
    const out = [];
    tris.forEach(function (t) { const pl = planeOf(t); if (pl) out.push(poly(t, pl)); });
    return out;
  }
  function geomOf(polys) {
    const pos = [];
    polys.forEach(function (p) {
      for (let i = 1; i + 1 < p.v.length; i++) pos.push.apply(pos, p.v[0].concat(p.v[i], p.v[i + 1]));
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  // 모서리 선: 꺾이는 곳만 (불리언 결과는 같은 평면이 잘게 나뉘어 있어 기본 방식으로는 잔선이 많음)
  function featureEdges(g, deg) {
    const lim = Math.cos(((deg || 25) * Math.PI) / 180);
    const groups = new Map();
    const q = function (v) { return Math.round(v * 1000); };
    trisOf(g).forEach(function (t) {
      const pl = planeOf(t);
      if (!pl) return;
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3], d0 = sub(b, a), L = Math.hypot(d0[0], d0[1], d0[2]);
        if (L < 1e-9) continue;
        let d = [d0[0] / L, d0[1] / L, d0[2] / L];
        const sgn = Math.abs(d[0]) > 1e-9 ? Math.sign(d[0]) : Math.abs(d[1]) > 1e-9 ? Math.sign(d[1]) : Math.sign(d[2]);
        d = [d[0] * sgn, d[1] * sgn, d[2] * sgn];
        const ta = dot(a, d), tb = dot(b, d), p0 = [a[0] - d[0] * ta, a[1] - d[1] * ta, a[2] - d[2] * ta];
        const key = [q(d[0]), q(d[1]), q(d[2]), Math.round(p0[0] * 50), Math.round(p0[1] * 50), Math.round(p0[2] * 50)].join(",");
        let gr = groups.get(key);
        if (!gr) { gr = { d: d, p0: p0, list: [] }; groups.set(key, gr); }
        gr.list.push({ t0: Math.min(ta, tb), t1: Math.max(ta, tb), n: pl.n });
      }
    });
    const pos = [];
    groups.forEach(function (gr) {
      const cuts = [];
      gr.list.forEach(function (e) { cuts.push(e.t0, e.t1); });
      cuts.sort(function (x, y) { return x - y; });
      for (let i = 0; i + 1 < cuts.length; i++) {
        const t0 = cuts[i], t1 = cuts[i + 1];
        if (t1 - t0 < 1e-6) continue;
        const m = (t0 + t1) / 2, ns = gr.list.filter(function (e) { return e.t0 <= m && e.t1 >= m; }).map(function (e) { return e.n; });
        // 한쪽만 있거나(가장자리) 면 방향이 다르면 그림
        let feature = ns.length < 2;
        for (let k = 1; k < ns.length && !feature; k++) if (Math.abs(dot(ns[0], ns[k])) < lim) feature = true;
        if (!feature) continue;
        const A = [gr.p0[0] + gr.d[0] * t0, gr.p0[1] + gr.d[1] * t0, gr.p0[2] + gr.d[2] * t0];
        const B = [gr.p0[0] + gr.d[0] * t1, gr.p0[1] + gr.d[1] * t1, gr.p0[2] + gr.d[2] * t1];
        pos.push(A[0], A[1], A[2], B[0], B[1], B[2]);
      }
    });
    const eg = new THREE.BufferGeometry();
    eg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return eg;
  }
  CAD.featureEdges = featureEdges;

  function csg(op, ga, gb) { return geomOf(boolPolys(op, polysOf(ga), polysOf(gb))); }
  CAD.csg = csg;
  CAD.meshVolume = function (g) { return Math.abs(volume(trisOf(g))); };

  // ---------- 회전체 ----------
  function latheGeometry(e) {
    const prof = CAD.outline(e, 48);
    const a = e.axis, o = [a[0], a[1]];
    let ux = a[2] - a[0], uy = a[3] - a[1];
    const L = Math.hypot(ux, uy) || 1;
    ux /= L; uy /= L;
    const vx = -uy, vy = ux; // 축에 수직(도면 안)
    const loc = prof.map(function (p) { const dx = p[0] - o[0], dy = p[1] - o[1]; return [dx * ux + dy * uy, dx * vx + dy * vy]; });
    const ang = Math.min(360, e.rev) * Math.PI / 180, full = e.rev >= 359.999;
    const n = Math.max(8, Math.round(e.rev / 7.5));
    const P = function (q, th) {
      const t = q[0], r = q[1];
      return [o[0] + t * ux + r * Math.cos(th) * vx, o[1] + t * uy + r * Math.cos(th) * vy, (e.z || 0) + r * Math.sin(th)];
    };
    const pos = [];
    const tri = function (p, q, r) { pos.push(p[0], p[1], p[2], q[0], q[1], q[2], r[0], r[1], r[2]); };
    for (let j = 0; j < n; j++) {
      const t0 = (ang * j) / n, t1 = (ang * (j + 1)) / n;
      for (let i = 0; i < loc.length; i++) {
        const A = loc[i], B = loc[(i + 1) % loc.length];
        const a0 = P(A, t0), b0 = P(B, t0), a1 = P(A, t1), b1 = P(B, t1);
        tri(a0, b0, b1); tri(a0, b1, a1);
      }
    }
    if (!full) {
      // 양 끝 막기
      const tris = THREE.ShapeUtils.triangulateShape(loc.map(function (q) { return new THREE.Vector2(q[0], q[1]); }), []);
      tris.forEach(function (t) {
        tri(P(loc[t[0]], 0), P(loc[t[2]], 0), P(loc[t[1]], 0));
        tri(P(loc[t[0]], ang), P(loc[t[1]], ang), P(loc[t[2]], ang));
      });
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    // 면 방향을 바깥으로
    if (volume(trisOf(g)) < 0) {
      for (let i = 0; i < pos.length; i += 9) for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
      g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    }
    g.computeVertexNormals();
    return g;
  }
  CAD.latheGeometry = latheGeometry;

  // ---------- 명령 ----------
  function setRevolve(e, axis, deg) {
    CAD.checkpoint();
    e.rev = Math.min(360, deg > 0 ? deg : 360);
    e.axis = axis;
    delete e.height;
    CAD.changed();
    CAD.message("회전체 " + CAD.fmt(e.rev) + "° 완성 · 3D 화면에서 보세요");
  }
  function setBoolean(baseId, toolIds, op) {
    const base = CAD.byId(baseId);
    if (!base) return "기준 입체가 없어요";
    const tools = toolIds.map(CAD.byId).filter(function (e) { return e && e.id !== baseId; });
    if (!tools.length) return "더하거나 뺄 입체를 고르세요";
    const solid = function (e) { return CAD.isClosed(e) && (e.height > 0 || e.rev > 0); };
    if (!solid(base) || !tools.every(solid)) return "두께(높이)가 있거나 회전체인 닫힌 도형만 돼요";
    CAD.checkpoint();
    tools.forEach(function (e) { e.bop = op; e.bto = baseId; });
    CAD.changed();
    return null;
  }
  function clearModel(list) {
    CAD.checkpoint();
    list.forEach(function (e) { delete e.bop; delete e.bto; delete e.rev; delete e.axis; });
    CAD.changed();
  }
  CAD.setRevolve = setRevolve;
  CAD.setBoolean = setBoolean;
  CAD.clearModel = clearModel;
  const OPS = { union: "합치기", subtract: "빼기", intersect: "교집합" };
  CAD.BOOL_OPS = OPS;

  const V = CAD._v2d, T = CAD.TOOLS;
  T.revolve = {
    label: "회전체", alias: ["REV", "REVOLVE"],
    start: function () { return { name: "revolve", pts: [], prof: null, prompt: "돌릴 닫힌 도형(단면)을 누르세요" }; },
    point: function (t, p, sx, sy) {
      if (!t.prof) {
        const e = sx == null ? null : V.pick(sx, sy);
        if (!e || !CAD.isClosed(e)) { CAD.message("닫힌 도형(사각형·원·닫힌 폴리선)을 눌러 주세요"); return; }
        t.prof = e; S.selection.clear(); S.selection.add(e.id);
        t.prompt = "회전축 첫 점 (확인 = 도형 왼쪽 세로선을 축으로 360°)";
        return;
      }
      t.pts.push(p);
      if (t.pts.length === 2) t.prompt = "회전 각도 (숫자, 확인 = 360°)";
    },
    number: function (t, n) {
      if (!t.prof || t.pts.length !== 2) return false;
      setRevolve(t.prof, [t.pts[0][0], t.pts[0][1], t.pts[1][0], t.pts[1][1]], n);
      t.done = true; V.endTool();
      return true;
    },
    finish: function (t) {
      if (!t.prof || t.done) return;
      let axis;
      if (t.pts.length === 2) axis = [t.pts[0][0], t.pts[0][1], t.pts[1][0], t.pts[1][1]];
      else { const b = CAD.bbox(t.prof); axis = [b[0], b[1], b[0], b[3]]; }
      setRevolve(t.prof, axis, 360);
    },
    preview: function (t, c) {
      if (t.pts.length === 1) return { type: "rubber", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y };
      return null;
    },
  };
  // 2D 명령으로도 불리언: 기준 도형 → 다른 도형들 → 확인
  Object.keys(OPS).forEach(function (op) {
    T[op] = {
      label: OPS[op], alias: { union: ["UNI", "UNION"], subtract: ["SU", "SUBTRACT"], intersect: ["IN", "INTERSECT"] }[op],
      start: function () { return { name: op, base: null, tools: [], prompt: "기준 입체(" + (op === "subtract" ? "깎일 쪽" : "첫째") + ")를 누르세요" }; },
      point: function (t, p, sx, sy) {
        const e = sx == null ? null : V.pick(sx, sy);
        if (!e) return;
        if (!t.base) { t.base = e; S.selection.clear(); S.selection.add(e.id); t.prompt = (op === "subtract" ? "뺄" : op === "union" ? "합칠" : "겹칠") + " 입체들을 누르고 확인"; return; }
        if (e.id !== t.base.id && t.tools.indexOf(e.id) < 0) { t.tools.push(e.id); S.selection.add(e.id); }
      },
      finish: function (t) {
        if (!t.base || !t.tools.length) return;
        const err = setBoolean(t.base.id, t.tools, op);
        S.selection.clear();
        CAD.message(err || OPS[op] + " 완성 · 3D 화면에서 보세요 (풀려면 3D의 '풀기')");
      },
    };
  });
})();
