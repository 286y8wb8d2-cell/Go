// =============================================
// 3D 보기 (three.js)
// - 닫힌 도형(사각형·원·닫힌 폴리선)에 높이(height)를 주면 위로 밀어 올린 입체가 됨 (z = 바닥 높이)
// - 높이 있는 도형 안에 들어 있는 "높이 없는" 닫힌 도형은 구멍으로 뚫림
// - 열린 선에 높이를 주면 벽(얇은 판)이 됨
// - 손가락 하나/마우스: 돌리기, 두 손가락: 확대·이동, 휠: 확대
// - STL로 내보내기 (3D 프린터·다른 CAD에서 열기)
// =============================================
(function () {
  const S = CAD.state;
  let renderer, scene, camera, root, host;
  const cam = { theta: -Math.PI / 4, phi: Math.PI / 3.2, dist: 400, target: new THREE.Vector3(0, 0, 0) };
  let built = false;

  function init() {
    host = document.getElementById("cad-3d");
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setClearColor(0x1c1d22);
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1e7);
    camera.up.set(0, 0, 1);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(1, -1.5, 2);
    scene.add(sun);
    root = new THREE.Group();
    scene.add(root);
    bindInput(renderer.domElement);
    document.querySelectorAll("[data-v3op]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (b.dataset.v3op === "revolve") { CAD.showView("2d"); CAD.setTool("revolve"); return; }
        start3dOp(b.dataset.v3op);
      });
    });
    const rng = document.getElementById("sec-pos");
    if (rng) rng.addEventListener("input", function () { setSection(undefined, Number(rng.value) / 100); });
    document.addEventListener("cad-changed", function () { built = false; if (isShown()) rebuild(); });
    window.addEventListener("resize", resize);
    // 아래 속성 창이 생기거나 없어져 3D 칸 크기가 바뀌어도 맞춤
    if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(host);
  }

  function isShown() { return host && !host.closest("[hidden]"); }

  // 고른 도형은 노란색으로
  function color(e) { return new THREE.Color(S.selection.has(e.id) ? "#ffd84d" : CAD.layerColor(e)); }

  function shapeFrom(e) {
    const pts = CAD.outline(e, 64);
    const sh = new THREE.Shape();
    pts.forEach(function (p, i) { if (i) sh.lineTo(p[0], p[1]); else sh.moveTo(p[0], p[1]); });
    sh.closePath();
    return sh;
  }

  // 단면 보기: 잘라 내는 평면 (켜면 모든 재질에 적용)
  const section = { axis: null, pos: 0.5, planes: [] };
  function solidMat(e) {
    return new THREE.MeshStandardMaterial({ color: color(e), roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide, clippingPlanes: section.planes });
  }
  function lineMat(c) { return new THREE.LineBasicMaterial({ color: c, clippingPlanes: section.planes }); }
  function addSolid(e, g) {
    const m = new THREE.Mesh(g, solidMat(e));
    m.userData.id = e.id;
    m.userData.layer = e.layer;
    root.add(m);
    m.userData.edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), lineMat(0x111111));
    root.add(m.userData.edges);
    return m;
  }
  function updateSection() {
    section.planes.length = 0;
    const btn = document.querySelector('[data-v3="section"]'), rng = document.getElementById("sec-pos");
    if (btn) btn.textContent = "단면 " + (section.axis ? section.axis.toUpperCase() : "끔");
    if (rng) rng.hidden = !section.axis;
    if (section.axis && root) {
      const box = new THREE.Box3();
      root.children.forEach(function (o) { if (o.isMesh) box.expandByObject(o); });
      if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
      const k = { x: 0, y: 1, z: 2 }[section.axis];
      const lo = box.min.getComponent(k), hi = box.max.getComponent(k);
      const n = new THREE.Vector3(); n.setComponent(k, -1);
      section.planes.push(new THREE.Plane(n, lo + (hi - lo) * section.pos));
    }
    render();
  }
  function setSection(axis, pos) {
    if (axis !== undefined) section.axis = axis;
    if (pos !== undefined) section.pos = Math.max(0, Math.min(1, pos));
    updateSection();
  }

  function contains(outer, inner) {
    const b = CAD.bbox(inner), o = CAD.bbox(outer);
    if (b[0] < o[0] || b[1] < o[1] || b[2] > o[2] || b[3] > o[3]) return false;
    return CAD.outline(inner, 16).every(function (p) { return CAD.pointInside(outer, p[0], p[1]); });
  }

  function rebuild() {
    if (!renderer) return;
    while (root.children.length) {
      const c = root.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
    const list = S.doc.entities.filter(CAD.layerVisible);
    const solids = list.filter(function (e) { return CAD.isClosed(e) && e.height > 0 && !(e.rev > 0); });
    const holes = list.filter(function (e) { return CAD.isClosed(e) && !(e.height > 0) && !(e.rev > 0); });
    const usedHoles = new Set();
    solids.forEach(function (e) {
      const sh = shapeFrom(e);
      holes.forEach(function (hl) {
        if (contains(e, hl)) {
          const hs = new THREE.Path();
          CAD.outline(hl, 48).forEach(function (p, i) { if (i) hs.lineTo(p[0], p[1]); else hs.moveTo(p[0], p[1]); });
          hs.closePath();
          sh.holes.push(hs);
          usedHoles.add(hl.id);
        }
      });
      const g = new THREE.ExtrudeGeometry(sh, { depth: e.height, bevelEnabled: false, curveSegments: 48 });
      g.translate(0, 0, e.z || 0);
      const m = addSolid(e, g);
      m.userData.entity = e;
      m.userData.holes = sh.holes.length ? holes.filter(function (hl) { return contains(e, hl); }) : [];
    });
    // 회전체
    list.forEach(function (e) {
      if (!(e.rev > 0) || !e.axis || !CAD.isClosed(e) || !CAD.latheGeometry) return;
      try { addSolid(e, CAD.latheGeometry(e)).userData.rev = true; } catch (err) { CAD.message("회전체를 만들 수 없어요: " + err.message); }
    });
    // 불리언: 도구 입체를 대상 입체에 더하기/빼기/겹치기 (도형 순서대로)
    const byId = {};
    root.children.forEach(function (o) { if (o.isMesh && o.userData.id) byId[o.userData.id] = o; });
    list.forEach(function (e) {
      const tool = byId[e.id], target = byId[e.bto];
      if (!e.bop || !tool || !target || tool === target || !CAD.csg) return;
      try {
        const g = CAD.csg(e.bop, target.geometry, tool.geometry);
        target.geometry.dispose();
        target.geometry = g;
        root.remove(target.userData.edges);
        target.userData.edges = new THREE.LineSegments(CAD.featureEdges(g, 25), lineMat(0x111111));
        root.add(target.userData.edges);
        target.userData.csg = true;
        root.remove(tool); root.remove(tool.userData.edges);
        byId[e.id] = target;
      } catch (err) { CAD.message("불리언 계산 실패: " + err.message); }
    });
    // 벽: 높이 있는 열린 선
    list.forEach(function (e) {
      if (CAD.isClosed(e) || !(e.height > 0) || ["line", "polyline", "arc"].indexOf(e.type) < 0) return;
      const pts = CAD.outline(e, 48);
      const z0 = e.z || 0, z1 = z0 + e.height;
      const pos = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1];
        pos.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z0, b[0], b[1], z1, a[0], a[1], z1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: color(e), side: THREE.DoubleSide, roughness: 0.7 }));
      m.userData.layer = e.layer;
      m.userData.wall = true;
      m.userData.id = e.id;
      root.add(m);
    });
    // 나머지는 바닥에 선으로
    list.forEach(function (e) {
      if (e.height > 0 || usedHoles.has(e.id) || CAD.isAnno(e)) return;
      let pts;
      if (CAD.isDim(e)) return;
      pts = CAD.outline(e, 64);
      if (CAD.isClosed(e)) pts = pts.concat([pts[0]]);
      const g = new THREE.BufferGeometry().setFromPoints(pts.map(function (p) { return new THREE.Vector3(p[0], p[1], e.z || 0); }));
      const ln = new THREE.Line(g, lineMat(color(e)));
      ln.userData.id = e.id;
      root.add(ln);
    });
    // 바닥 격자
    const ex = CAD.extents(list) || [-100, -100, 100, 100];
    const size = Math.max(ex[2] - ex[0], ex[3] - ex[1], 10) * 1.6;
    const step = Math.pow(10, Math.round(Math.log10(size / 20)));
    const grid = new THREE.GridHelper(Math.ceil(size / step) * step, Math.ceil(size / step), 0x444a55, 0x2c3038);
    grid.rotation.x = Math.PI / 2;
    grid.position.set((ex[0] + ex[2]) / 2, (ex[1] + ex[3]) / 2, -0.01);
    root.add(grid);
    built = true;
    updateSection();
  }

  function fit() {
    const list = S.doc.entities.filter(CAD.layerVisible);
    const ex = CAD.extents(list) || [-100, -100, 100, 100];
    const hmax = list.reduce(function (m, e) { return Math.max(m, (e.z || 0) + (e.height || 0)); }, 0);
    cam.target.set((ex[0] + ex[2]) / 2, (ex[1] + ex[3]) / 2, hmax / 2);
    cam.dist = (Math.max(ex[2] - ex[0], ex[3] - ex[1], hmax, 10) * 1.9) / Math.min(1, camera.aspect || 1);
    render();
  }

  function render() {
    if (!renderer || !isShown()) return;
    const sp = Math.sin(cam.phi);
    camera.position.set(
      cam.target.x + cam.dist * sp * Math.cos(cam.theta),
      cam.target.y + cam.dist * sp * Math.sin(cam.theta),
      cam.target.z + cam.dist * Math.cos(cam.phi)
    );
    camera.near = cam.dist / 1000;
    camera.far = cam.dist * 100;
    camera.updateProjectionMatrix();
    camera.lookAt(cam.target);
    renderer.render(scene, camera);
  }

  function resize() {
    if (!renderer || !isShown()) return;
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height);
    camera.aspect = r.width / r.height;
    render();
  }

  function show() {
    resize();
    if (!built) { rebuild(); fit(); }
    else render();
  }

  function bindInput(el) {
    const pts = new Map();
    let last = null;
    let tap = null; // 손가락 하나로 살짝 누르면(거의 안 움직이면) 도형 고르기
    el.addEventListener("pointerdown", function (ev) {
      el.setPointerCapture(ev.pointerId);
      pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      last = null;
      tap = pts.size === 1 ? { x: ev.clientX, y: ev.clientY, t: Date.now(), add: ev.shiftKey } : null;
    });
    el.addEventListener("pointerup", function (ev) {
      pts.delete(ev.pointerId);
      last = null;
      if (tap && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) < 6 && Date.now() - tap.t < 600) pickAt(ev.clientX, ev.clientY, tap.add);
      tap = null;
    });
    el.addEventListener("pointercancel", function (ev) { pts.delete(ev.pointerId); last = null; });
    el.addEventListener("pointermove", function (ev) {
      if (!pts.has(ev.pointerId)) return;
      const prev = pts.get(ev.pointerId);
      pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (tap && Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) < 6) return; // 고르기인지 돌리기인지 아직 모름
      if (pts.size === 1 && !(ev.buttons & 6)) {
        cam.theta -= (ev.clientX - prev[0]) * 0.008;
        cam.phi = Math.max(0.05, Math.min(Math.PI - 0.05, cam.phi - (ev.clientY - prev[1]) * 0.008));
      } else if (pts.size === 1) {
        pan(ev.clientX - prev[0], ev.clientY - prev[1]);
      } else if (pts.size === 2) {
        const p = Array.from(pts.values());
        const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
        const m = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
        if (last) {
          cam.dist *= last.d / d;
          pan(m[0] - last.m[0], m[1] - last.m[1]);
        }
        last = { d: d, m: m };
      }
      render();
    });
    el.addEventListener("wheel", function (ev) { ev.preventDefault(); cam.dist *= Math.exp(ev.deltaY * 0.0015); render(); }, { passive: false });
    el.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
  }

  // 화면의 한 점에 있는 도형 고르기 (입체·벽·바닥의 선)
  function pickAt(x, y, add) {
    const r = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.params.Line.threshold = cam.dist * 0.012;
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    const hits = ray.intersectObjects(root.children.filter(function (o) { return o.userData.id; }), false);
    // 입체 면을 먼저, 없으면 가장 가까운 선
    const hit = hits.find(function (h) { return h.object.isMesh; }) || hits[0];
    if (op3d) { pickForOp(hit ? hit.object.userData.id : null); return hit ? hit.object.userData.id : null; }
    if (!add) S.selection.clear();
    if (hit) {
      const id = hit.object.userData.id;
      if (add && S.selection.has(id)) S.selection.delete(id); else S.selection.add(id);
    }
    CAD.changed();
    return hit ? hit.object.userData.id : null;
  }

  // 3D에서 불리언: 버튼 → 기준 입체 톡 → 다른 입체 톡 → 완성
  let op3d = null, hintText = null;
  function hint(t) {
    const h = document.querySelector("#view-3d .hint");
    if (!h) return;
    if (hintText === null) hintText = h.innerHTML;
    if (t) h.textContent = t; else { h.innerHTML = hintText; hintText = null; }
  }
  function start3dOp(op) {
    const names = CAD.BOOL_OPS || {};
    if (op === "unbool") {
      const list = CAD.selected();
      if (!list.length) { hint("풀 입체를 먼저 톡 눌러 고른 뒤 '풀기'를 누르세요"); return; }
      CAD.clearModel(list); hint(null); return;
    }
    op3d = { op: op, base: null };
    S.selection.clear(); CAD.changed();
    hint(names[op] + ": 기준 입체" + (op === "subtract" ? "(깎일 쪽)" : "") + "를 톡 누르세요");
  }
  function pickForOp(id) {
    const names = CAD.BOOL_OPS || {};
    if (!id) { op3d = null; hint(null); S.selection.clear(); CAD.changed(); return; }
    if (!op3d.base) { op3d.base = id; S.selection.clear(); S.selection.add(id); CAD.changed(); hint(names[op3d.op] + ": 이제 " + (op3d.op === "subtract" ? "뺄" : "다른") + " 입체를 톡 누르세요"); return; }
    const err = CAD.setBoolean(op3d.base, [id], op3d.op);
    op3d = null;
    S.selection.clear();
    hint(err || null);
    CAD.changed();
  }

  function pan(dx, dy) {
    const k = cam.dist * 0.0018;
    const right = new THREE.Vector3(-Math.sin(cam.theta), Math.cos(cam.theta), 0);
    const up = new THREE.Vector3().crossVectors(right, new THREE.Vector3().subVectors(camera.position, cam.target).normalize()).normalize();
    cam.target.addScaledVector(right, -dx * k);
    cam.target.addScaledVector(up, -dy * k);
  }

  function setView(name) {
    if (name === "top") { cam.phi = 0.0001; cam.theta = -Math.PI / 2; }
    if (name === "front") { cam.phi = Math.PI / 2; cam.theta = -Math.PI / 2; }
    if (name === "right") { cam.phi = Math.PI / 2; cam.theta = 0; }
    if (name === "iso") { cam.phi = Math.PI / 3.2; cam.theta = -Math.PI / 4; }
    if (name === "section") { const order = [null, "x", "y", "z"]; setSection(order[(order.indexOf(section.axis) + 1) % 4]); return; }
    render();
  }

  // 입체를 삼각형 목록으로 (층별): DXF 3DFACE, OBJ 내보내기에 씀
  function meshTriangles() {
    if (!built) rebuild();
    const out = [];
    root.children.forEach(function (m) {
      if (!m.isMesh) return;
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      const p = g.attributes.position;
      const tris = [];
      for (let i = 0; i < p.count; i += 3) {
        tris.push([0, 1, 2].map(function (k) { return [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]; }));
      }
      out.push({ layer: m.userData.layer || "0", tris: tris });
    });
    return out;
  }

  // 밀어 올린 입체 목록 (STEP 내보내기용): 외곽 도형 + 구멍 도형
  function solidsList() {
    if (!built) rebuild();
    return root.children.filter(function (m) { return m.isMesh && m.userData.entity && !m.userData.csg; }).map(function (m) {
      return { e: m.userData.entity, holes: m.userData.holes || [] };
    });
  }

  function makeObj() {
    let out = "# web-cad OBJ (mm)\n", v = 0;
    meshTriangles().forEach(function (m, i) {
      out += "g " + String(m.layer).replace(/\s+/g, "_") + "_" + (i + 1) + "\n";
      m.tris.forEach(function (t) {
        t.forEach(function (p) { out += "v " + p[0].toFixed(4) + " " + p[1].toFixed(4) + " " + p[2].toFixed(4) + "\n"; });
        out += "f " + (v + 1) + " " + (v + 2) + " " + (v + 3) + "\n";
        v += 3;
      });
    });
    return { text: out, triangles: v / 3 };
  }

  function makeStl() {
    if (!built) rebuild();
    let out = "solid webcad\n";
    let tris = 0;
    root.children.forEach(function (m) {
      if (!m.isMesh) return;
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      const p = g.attributes.position;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
        n.subVectors(c, b).cross(new THREE.Vector3().subVectors(a, b)).normalize();
        out += "facet normal " + n.x.toFixed(6) + " " + n.y.toFixed(6) + " " + n.z.toFixed(6) + "\n outer loop\n";
        [a, b, c].forEach(function (v) { out += "  vertex " + v.x.toFixed(4) + " " + v.y.toFixed(4) + " " + v.z.toFixed(4) + "\n"; });
        out += " endloop\nendfacet\n";
        tris++;
      }
    });
    return { text: out + "endsolid webcad\n", triangles: tris };
  }

  function snapshot() {
    if (!renderer) return null;
    const wasHidden = !isShown();
    if (wasHidden) return null;
    render();
    return renderer.domElement.toDataURL("image/png");
  }

  Object.assign(CAD, {
    init3d: init,
    show3d: show,
    pick3d: pickAt,
    start3dOp: start3dOp,
    setSection3d: setSection,
    fit3d: fit,
    setView3d: setView,
    makeStl: makeStl,
    makeObj: makeObj,
    meshTriangles: meshTriangles,
    solidsList: solidsList,
    snapshot3d: snapshot,
    exportStl: function () {
      const r = makeStl();
      if (!r.triangles) { CAD.message("입체가 없어요. 닫힌 도형에 높이를 넣어 주세요"); return; }
      CAD.download(CAD.safeName() + ".stl", r.text, "model/stl");
    },
  });
})();
