// =============================================
// STEP(AP214) 3D 내보내기 — SolidWorks · Inventor · Fusion · CATIA · FreeCAD · 오토캐드(IMPORT)에서 "솔리드"로 열림
// - 높이를 준 닫힌 도형(사각형·닫힌 폴리선·원)을 밀어 올린 입체로, 안쪽의 높이 없는 닫힌 도형은 구멍
// - 원은 다각형이 아니라 진짜 원통면으로 들어감 (구멍 지름을 그대로 잴 수 있음)
// - 면·모서리·꼭짓점을 공유하는 닫힌 B-rep (MANIFOLD_SOLID_BREP)
// =============================================
(function () {
  function R(v) {
    if (Math.abs(v) < 1e-12) v = 0;
    let s = (Math.round(v * 1e9) / 1e9).toString();
    if (/e/i.test(s)) s = v.toExponential(9).replace("e", "E");
    if (s.indexOf(".") < 0 && s.indexOf("E") < 0) s += ".";
    else if (s.indexOf(".") < 0) s = s.replace("E", ".E");
    return s;
  }
  function esc(s) {
    // STEP 문자열은 ASCII만: 한글은 \X2\ 형식(UTF-16 16진수)으로
    return String(s).replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, function (m) {
      let h = "";
      for (let i = 0; i < m.length; i++) h += m.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
      return "\\X2\\" + h + "\\X0\\";
    });
  }

  function makeStep(name) {
    const lines = [];
    let n = 0;
    function add(s) { n++; lines.push("#" + n + "=" + s + ";"); return "#" + n; }
    const cache = {};
    function pt(x, y, z) { return add("CARTESIAN_POINT('',(" + R(x) + "," + R(y) + "," + R(z) + "))"); }
    function dir(x, y, z) {
      const k = x + "," + y + "," + z;
      if (!cache[k]) cache[k] = add("DIRECTION('',(" + R(x) + "," + R(y) + "," + R(z) + "))");
      return cache[k];
    }
    function axis(o, zd, xd) { return add("AXIS2_PLACEMENT_3D(''," + pt(o[0], o[1], o[2]) + "," + dir(zd[0], zd[1], zd[2]) + "," + dir(xd[0], xd[1], xd[2]) + ")"); }
    function vtx(p) { return add("VERTEX_POINT(''," + pt(p[0], p[1], p[2]) + ")"); }
    function lineEdge(va, vb, a, b) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
      const ln = add("LINE(''," + pt(a[0], a[1], a[2]) + "," + add("VECTOR(''," + dir(dx / L, dy / L, dz / L) + "," + R(L) + ")") + ")");
      return add("EDGE_CURVE(''," + va + "," + vb + "," + ln + ",.T.)");
    }
    function oe(edge, sense) { return add("ORIENTED_EDGE('',*,*," + edge + "," + (sense ? ".T." : ".F.") + ")"); }
    function loop(oes) { return add("EDGE_LOOP('',(" + oes.join(",") + "))"); }
    function face(bounds, surface, same) {
      const b = bounds.map(function (l, i) { return add((i === 0 ? "FACE_OUTER_BOUND" : "FACE_BOUND") + "(''," + l + ",.T.)"); });
      return add("ADVANCED_FACE('',(" + b.join(",") + ")," + surface + "," + (same ? ".T." : ".F.") + ")");
    }

    function signedArea(p) {
      let a = 0;
      for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
      return a / 2;
    }

    // 고리 하나(외곽 또는 구멍)의 꼭짓점·모서리를 만들고 옆면을 돌려줌
    // hole=true면 위에서 볼 때 시계 방향으로 맞춤 (재료 바깥쪽이 구멍 안)
    function buildLoop(e, z0, z1, hole) {
      if (e.type === "circle") {
        const vb = vtx([e.cx + e.r, e.cy, z0]), vt = vtx([e.cx + e.r, e.cy, z1]);
        const cb = add("CIRCLE(''," + axis([e.cx, e.cy, z0], [0, 0, 1], [1, 0, 0]) + "," + R(e.r) + ")");
        const ct = add("CIRCLE(''," + axis([e.cx, e.cy, z1], [0, 0, 1], [1, 0, 0]) + "," + R(e.r) + ")");
        const eb = add("EDGE_CURVE(''," + vb + "," + vb + "," + cb + ",.T.)");
        const et = add("EDGE_CURVE(''," + vt + "," + vt + "," + ct + ",.T.)");
        const seam = lineEdge(vb, vt, [e.cx + e.r, e.cy, z0], [e.cx + e.r, e.cy, z1]);
        const cyl = add("CYLINDRICAL_SURFACE(''," + axis([e.cx, e.cy, z0], [0, 0, 1], [1, 0, 0]) + "," + R(e.r) + ")");
        let side;
        if (!hole) side = face([loop([oe(eb, true), oe(seam, true), oe(et, false), oe(seam, false)])], cyl, true);
        else side = face([loop([oe(eb, false), oe(seam, true), oe(et, true), oe(seam, false)])], cyl, false);
        // 윗면/아랫면에 들어갈 고리 (윗면은 위에서 볼 때 외곽 반시계·구멍 시계, 아랫면은 반대)
        return { sides: [side], top: loop([oe(et, !hole)]), bottom: loop([oe(eb, hole)]) };
      }
      // 꼭짓점 + 구간(직선 또는 호). 폴리선의 곡선 구간은 진짜 원호 모서리 + 원통 옆면으로
      let segs;
      if (e.type === "polyline") {
        const n0 = e.pts.length;
        segs = e.pts.map(function (q, i) { return { a: [q[0], q[1]], b: [e.pts[(i + 1) % n0][0], e.pts[(i + 1) % n0][1]], bu: CAD.segBulge(e, i) }; });
      } else {
        const q = CAD.outline(e);
        segs = q.map(function (a, i) { return { a: a, b: q[(i + 1) % q.length], bu: 0 }; });
      }
      segs = segs.filter(function (sg) { return Math.hypot(sg.a[0] - sg.b[0], sg.a[1] - sg.b[1]) > 1e-9; });
      if (segs.length < 2 || (segs.length < 3 && !segs.some(function (sg) { return Math.abs(sg.bu) > 1e-9; }))) throw new Error("면을 이루지 못하는 도형");
      // 방향 판단은 곡선을 펼친 외곽으로 (면적 부호)
      const ccw = signedArea(CAD.outline(e)) > 0;
      if (ccw === hole) segs = segs.reverse().map(function (sg) { return { a: sg.b, b: sg.a, bu: -sg.bu || 0 }; });
      const p = segs.map(function (sg) { return sg.a; });
      const N = p.length;
      const vb = p.map(function (q) { return vtx([q[0], q[1], z0]); });
      const vt = p.map(function (q) { return vtx([q[0], q[1], z1]); });
      const eb = [], et = [], ev = [], arcs = [];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N, bu = segs[i].bu;
        if (Math.abs(bu) > 1e-9) {
          const g = CAD.bulgeArc(p[i], p[j], bu);
          arcs[i] = g;
          // 원은 늘 반시계(+Z) 방향으로 두고, 시계 방향 구간은 모서리 방향을 반대로(.F.)
          const cb = add("CIRCLE(''," + axis([g.cx, g.cy, z0], [0, 0, 1], [1, 0, 0]) + "," + R(g.r) + ")");
          const ct = add("CIRCLE(''," + axis([g.cx, g.cy, z1], [0, 0, 1], [1, 0, 0]) + "," + R(g.r) + ")");
          eb.push(add("EDGE_CURVE(''," + vb[i] + "," + vb[j] + "," + cb + "," + (bu > 0 ? ".T." : ".F.") + ")"));
          et.push(add("EDGE_CURVE(''," + vt[i] + "," + vt[j] + "," + ct + "," + (bu > 0 ? ".T." : ".F.") + ")"));
        } else {
          eb.push(lineEdge(vb[i], vb[j], [p[i][0], p[i][1], z0], [p[j][0], p[j][1], z0]));
          et.push(lineEdge(vt[i], vt[j], [p[i][0], p[i][1], z1], [p[j][0], p[j][1], z1]));
        }
        ev.push(lineEdge(vb[i], vt[i], [p[i][0], p[i][1], z0], [p[i][0], p[i][1], z1]));
      }
      const sides = [];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        const lp = loop([oe(eb[i], true), oe(ev[j], true), oe(et[i], false), oe(ev[i], false)]);
        if (arcs[i]) {
          const g = arcs[i];
          // 원통면의 법선은 축에서 바깥쪽: 반시계 구간(중심이 왼쪽=재료 쪽)이면 그대로, 시계 구간이면 반대
          const cyl = add("CYLINDRICAL_SURFACE(''," + axis([g.cx, g.cy, z0], [0, 0, 1], [1, 0, 0]) + "," + R(g.r) + ")");
          sides.push(face([lp], cyl, segs[i].bu > 0));
          continue;
        }
        const dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], L = Math.hypot(dx, dy);
        // 바깥쪽 법선 = 진행 방향의 오른쪽
        const plane = add("PLANE(''," + axis([p[i][0], p[i][1], z0], [dy / L, -dx / L, 0], [dx / L, dy / L, 0]) + ")");
        sides.push(face([lp], plane, true));
      }
      const topOes = et.map(function (x) { return oe(x, true); });
      const botOes = eb.slice().reverse().map(function (x) { return oe(x, false); });
      return { sides: sides, top: loop(topOes), bottom: loop(botOes) };
    }

    const breps = [];
    const skipped = [];
    CAD.solidsList().forEach(function (s) {
      const e = s.e;
      if (["rect", "circle", "polyline"].indexOf(e.type) < 0) return;
      try {
        const z0 = e.z || 0, z1 = z0 + e.height;
        const outer = buildLoop(e, z0, z1, false);
        const holes = s.holes.map(function (h) { return buildLoop(h, z0, z1, true); });
        const cx = CAD.bbox(e)[0];
        const top = face([outer.top].concat(holes.map(function (h) { return h.top; })), add("PLANE(''," + axis([cx, 0, z1], [0, 0, 1], [1, 0, 0]) + ")"), true);
        const bot = face([outer.bottom].concat(holes.map(function (h) { return h.bottom; })), add("PLANE(''," + axis([cx, 0, z0], [0, 0, -1], [1, 0, 0]) + ")"), true);
        const faces = [top, bot].concat(outer.sides);
        holes.forEach(function (h) { faces.push.apply(faces, h.sides); });
        const shell = add("CLOSED_SHELL('',(" + faces.join(",") + "))");
        breps.push(add("MANIFOLD_SOLID_BREP('" + esc(e.layer + " #" + e.id) + "'," + shell + ")"));
      } catch (err) { skipped.push(e.id); }
    });
    if (!breps.length) return { text: "", solids: 0, skipped: skipped };

    const head = [];
    let m = n;
    function h(s) { m++; head.push("#" + m + "=" + s + ";"); return "#" + m; }
    const app = h("APPLICATION_CONTEXT('core data for automotive mechanical design processes')");
    h("APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000," + app + ")");
    const pc = h("PRODUCT_CONTEXT(''," + app + ",'mechanical')");
    const prod = h("PRODUCT('" + esc(name) + "','" + esc(name) + "',''," + "(" + pc + "))");
    h("PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(" + prod + "))");
    const pdf = h("PRODUCT_DEFINITION_FORMATION('',''," + prod + ")");
    const pdc = h("PRODUCT_DEFINITION_CONTEXT('part definition'," + app + ",'design')");
    const pd = h("PRODUCT_DEFINITION('design',''," + pdf + "," + pdc + ")");
    const pds = h("PRODUCT_DEFINITION_SHAPE('',''," + pd + ")");
    const lu = h("( LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.) )");
    const au = h("( NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.) )");
    const su = h("( NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT() )");
    const unc = h("UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-06)," + lu + ",'distance_accuracy_value','confusion accuracy')");
    const ctx = h("( GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((" + unc + ")) GLOBAL_UNIT_ASSIGNED_CONTEXT((" + lu + "," + au + "," + su + ")) REPRESENTATION_CONTEXT('Context #1','3D Context with UNIT and UNCERTAINTY') )");
    const rep = h("ADVANCED_BREP_SHAPE_REPRESENTATION('" + esc(name) + "',(" + breps.join(",") + ")," + ctx + ")");
    h("SHAPE_DEFINITION_REPRESENTATION(" + pds + "," + rep + ")");

    const now = new Date().toISOString().slice(0, 19);
    const text = [
      "ISO-10303-21;", "HEADER;",
      "FILE_DESCRIPTION(('web-cad 3D model'),'2;1');",
      "FILE_NAME('" + esc(name) + ".step','" + now + "',(''),(''),'web-cad','web-cad','');",
      "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
      "ENDSEC;", "DATA;",
    ].concat(lines, head, ["ENDSEC;", "END-ISO-10303-21;"]).join("\n") + "\n";
    return { text: text, solids: breps.length, skipped: skipped };
  }

  CAD.makeStep = makeStep;
  CAD.exportStep = function () {
    const r = makeStep(CAD.state.doc.name || "model");
    if (!r.solids) { CAD.message("입체가 없어요. 닫힌 도형에 높이를 넣어 주세요"); return r; }
    CAD.download(CAD.safeName() + ".step", r.text, "model/step");
    return r;
  };
})();
