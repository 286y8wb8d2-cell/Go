// =============================================
// 시뮬레이션 (2D·3D, 도면을 격자로 바꿔서 계산) — 3D 유체는 cfd3d.js
// - 전기장(정전기): 도형에 전압 v → 라플라스 방정식 ∇²V = 0, 바깥 경계 0V. 등전위선 + 전기장 화살표
// - 자기장(전류):   도형에 전류 i[A] (화면 밖으로 나오는 방향 +) → ∇²A = -μ0·J. 자기력선 = A의 등고선
// - 열전도(정상상태): 도형에 온도 t → ∇²T = 0, 바깥 경계는 주변 온도
// - 유체(CFD): 격자 볼츠만(LBM D2Q9). 왼쪽에서 바람이 불고 닫힌 도형·선이 장애물. 레이놀즈수로 점성 조절
// 실제 해석 프로그램(Maxwell·Fluent)처럼 정밀하지는 않지만 모양과 경향을 보는 용도
// =============================================
(function () {
  const S = CAD.state;
  const MU0 = 4 * Math.PI * 1e-7;
  let canvas, ctx;
  let job = null; // 실행 중인 계산
  let raf = 0;

  // ---------- 색 ----------
  function lerpStops(stops, t) {
    t = Math.max(0, Math.min(1, t));
    const n = stops.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i;
    const a = stops[i], b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  const DIVERGE = [[42, 120, 214], [120, 170, 230], [235, 235, 235], [240, 150, 120], [227, 73, 72]];
  const SEQ = [[20, 22, 60], [42, 120, 214], [27, 175, 122], [237, 161, 0], [235, 104, 52], [255, 240, 200]];

  // ---------- 격자 만들기 ----------
  function domain(list, kind) {
    const ex = CAD.extents(list);
    if (!ex) return null;
    const w = Math.max(ex[2] - ex[0], 1e-6), h = Math.max(ex[3] - ex[1], 1e-6);
    if (kind === "cfd") {
      const L = Math.max(w, h);
      const cy = (ex[1] + ex[3]) / 2;
      const half = Math.max(h / 2 + L * 1.2, L * 1.3);
      return [ex[0] - L * 1.5, cy - half, ex[2] + L * 4.5, cy + half];
    }
    const m = Math.max(w, h) * 0.6;
    return [ex[0] - m, ex[1] - m, ex[2] + m, ex[3] + m];
  }

  function makeGrid(dom, maxCells) {
    const w = dom[2] - dom[0], h = dom[3] - dom[1];
    const hcell = Math.sqrt((w * h) / maxCells);
    const nx = Math.max(8, Math.round(w / hcell)), ny = Math.max(8, Math.round(h / hcell));
    return { nx: nx, ny: ny, x0: dom[0], y0: dom[1], dx: w / nx, dy: h / ny };
  }

  // 칸 (i,j)의 가운데 좌표
  function cellXY(g, i, j) { return [g.x0 + (i + 0.5) * g.dx, g.y0 + (j + 0.5) * g.dy]; }

  // 도형이 덮는 칸에 값 칠하기 (닫힌 도형은 안쪽 전체, 열린 선은 선 근처)
  // strict: 닫힌 도형은 안쪽 칸만 (재질 경계가 부풀지 않게). 한 칸도 없으면 선 근처까지
  function rasterize(g, e, fn, strict) {
    if (strict && CAD.isClosed(e)) {
      const cells = [];
      rasterizeIn(g, e, function (k) { cells.push(k); }, true);
      if (cells.length) { cells.forEach(fn); return cells.length; }
    }
    return rasterizeIn(g, e, fn, false);
  }
  function rasterizeIn(g, e, fn, onlyInside) {
    const b = CAD.bbox(e);
    const pad = Math.max(g.dx, g.dy);
    const i0 = Math.max(0, Math.floor((b[0] - pad - g.x0) / g.dx)), i1 = Math.min(g.nx - 1, Math.ceil((b[2] + pad - g.x0) / g.dx));
    const j0 = Math.max(0, Math.floor((b[1] - pad - g.y0) / g.dy)), j1 = Math.min(g.ny - 1, Math.ceil((b[3] + pad - g.y0) / g.dy));
    const closed = CAD.isClosed(e);
    const tol = Math.max(g.dx, g.dy) * 0.75;
    let n = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const p = cellXY(g, i, j);
      if ((closed && CAD.pointInside(e, p[0], p[1])) || (!onlyInside && CAD.distance(e, p[0], p[1]) <= tol)) { fn(j * g.nx + i); n++; }
    }
    return n;
  }

  // ---------- 포아송/라플라스 (전기·자기·열) ----------
  // 재질 값: 전기 = 비유전율 ε, 열 = 열전도율 k [W/mK], 자기 = 1/비투자율 (∇·(c∇u) = -f)
  function coefOf(kind, e) {
    if (kind === "electro") return e.eps > 0 ? e.eps : null;
    if (kind === "heat") return e.k > 0 ? e.k : null;
    if (kind === "magnet") return e.mu > 0 ? 1 / e.mu : null;
    return null;
  }
  // 바깥 매질 열전도율 (해석 화면에서 고름, 기본 공기)
  function bgCoef(kind, opts) {
    if (kind === "heat") return Number(opts && opts.kbg) > 0 ? Number(opts.kbg) : 0.026;
    return 1;
  }
  // 두 칸 사이 면의 값: 조화 평균 (재질 경계에서 흐름이 연속이 되게)
  function hmean(a, b) { return (2 * a * b) / (a + b); }

  // ---------- 3D 포아송/라플라스 (전기·열) ----------
  // 높이(height)·바닥(z)이 있는 도형을 3차원 격자로 풂. 바깥 상자 면은 0 V / 주변 온도.
  // 격자는 도형 경계 근처는 촘촘하고 멀어질수록 넓어짐 (얇은 간격도 칸 여러 개로 잡히게)

  // 한 축의 격자점: 특징 좌표(도형 경계)를 정확히 지나고, 가까울수록 촘촘
  function gradedAxis(a, b, feats, hmin, hmax, growth) {
    const F = feats.filter(function (f) { return f > a && f < b; }).concat([a, b]).sort(function (p, q) { return p - q; });
    const uniq = F.filter(function (f, i) { return i === 0 || f - F[i - 1] > hmin * 0.05; });
    const xs = [uniq[0]];
    for (let s = 0; s + 1 < uniq.length; s++) {
      const L = uniq[s + 1] - uniq[s];
      // 양 끝(특징)에서 hmin으로 시작해 growth배씩 커지다 hmax에서 멈춤 → 이 구간의 칸 크기 목록
      const left = [], right = [];
      let h = hmin, used = 0;
      while (used < L) {
        left.push(h); used += h;
        if (used >= L) break;
        right.push(h); used += h;
        h = Math.min(hmax, h * growth);
      }
      let sizes = left.concat(right.reverse());
      if (sizes.length < 2) sizes = [L / 2, L / 2];
      const n = sizes.length;
      const tot = sizes.reduce(function (p, q) { return p + q; }, 0) || L;
      let x = uniq[s];
      for (let i = 0; i < n - 1; i++) { x += (sizes[i] / tot) * L; xs.push(x); }
      xs.push(uniq[s + 1]);
    }
    return Float64Array.from(xs);
  }

  // 이웃 간격으로 2계 미분 계수 (불균일 격자): aW·u[i-1] + aE·u[i+1] - (aW+aE)·u[i]
  function axisCoef(xs) {
    const n = xs.length, aW = new Float64Array(n), aE = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const hl = xs[i] - xs[i - 1], hr = xs[i + 1] - xs[i];
      aW[i] = 2 / (hl * (hl + hr)); aE[i] = 2 / (hr * (hl + hr));
    }
    return { aW: aW, aE: aE };
  }

  // 도형이 덮는 격자점 (2D 모양 × 높이 구간). 높이 없는 판은 가장 가까운 한 겹
  function coverNodes3d(g, e, hmax, fn, strict) {
    if (strict && CAD.isClosed(e)) {
      const hit = [];
      coverNodes3dIn(g, e, hmax, function (q, i, j, k) { hit.push([q, i, j, k]); }, true);
      if (hit.length) { hit.forEach(function (h) { fn(h[0], h[1], h[2], h[3]); }); return; }
    }
    coverNodes3dIn(g, e, hmax, fn, false);
  }
  function coverNodes3dIn(g, e, hmax, fn, inside) {
    const xs = g.xs, ys = g.ys, zs = g.zs, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny;
    const z1 = e.z || 0, z2 = z1 + (e.height || 0), b = CAD.bbox(e);
    const ks = g.flat ? [1] : [];
    if (!g.flat) for (let k = 1; k < nz - 1; k++) if (zs[k] >= z1 - 1e-9 && zs[k] <= z2 + 1e-9) ks.push(k);
    if (!ks.length) ks.push(Math.max(1, Math.min(nz - 2, g.nearest(zs, (z1 + z2) / 2))));
    const closed = CAD.isClosed(e);
    for (let j = 1; j < ny - 1; j++) {
      if (ys[j] < b[1] - hmax || ys[j] > b[3] + hmax) continue;
      const tolY = Math.max(ys[j] - ys[j - 1], ys[j + 1] - ys[j]) * 0.5;
      for (let i = 1; i < nx - 1; i++) {
        if (xs[i] < b[0] - hmax || xs[i] > b[2] + hmax) continue;
        const tol = Math.max(tolY, Math.max(xs[i] - xs[i - 1], xs[i + 1] - xs[i]) * 0.5) * 0.75 + 1e-9;
        if ((closed && CAD.pointInside(e, xs[i], ys[j])) || (!inside && CAD.distance(e, xs[i], ys[j]) <= tol)) {
          for (let t = 0; t < ks.length; t++) fn(ks[t] * nxy + j * nx + i, i, j, ks[t]);
        }
      }
    }
  }
  // 격자점이 맡는 부피 (mm³)
  function nodeVol(g, i, j, k) {
    const h = function (a, n) { return (a[Math.min(n + 1, a.length - 1)] - a[Math.max(n - 1, 0)]) / 2; };
    return h(g.xs, i) * h(g.ys, j) * h(g.zs, k);
  }

  // flat=true: 2D (한 겹, 위아래 이웃 없음) — 같은 격자·재질 처리로 2D도 경계에 맞춘 격자를 씀
  function setupField3d(kind, res, ambient, opts, flat) {
    const usable = function (e) { return CAD.layerVisible(e) && e.type !== "text" && !CAD.isDim(e); };
    const key = kind === "electro" ? "v" : kind === "magnet" ? "i" : "t";
    const src = S.doc.entities.filter(function (e) { return usable(e) && e[key] !== undefined; });
    const heaters = kind === "heat" ? S.doc.entities.filter(function (e) { return usable(e) && e.p; }) : [];
    if (!src.length && !heaters.length) throw new Error("도형에 " + { electro: "전압(v)", magnet: "전류(i)", heat: "온도(t)나 발열(p)" }[kind] + " 값을 넣어 주세요. (도형 선택 → 속성)");
    const all = S.doc.entities.filter(usable);
    const ex = CAD.extents(all);
    let za = Infinity, zb = -Infinity;
    const fx = [], fy = [], fz = [];
    all.forEach(function (e) {
      const z = e.z || 0, b = CAD.bbox(e);
      za = Math.min(za, z); zb = Math.max(zb, z + (e.height || 0));
      fx.push(b[0], b[2]); fy.push(b[1], b[3]); fz.push(z, z + (e.height || 0));
      if (e.type === "circle") { fx.push(e.cx); fy.push(e.cy); }
    });
    if (flat) { za = -1; zb = 1; fz.length = 0; }
    const w = Math.max(ex[2] - ex[0], 1e-6), h = Math.max(ex[3] - ex[1], 1e-6), d = flat ? 0 : Math.max(zb - za, 0);
    const size = Math.max(w, h, d);
    const m = size * (kind === "magnet" ? 1.2 : flat ? 0.6 : 0.9);
    const dom = [ex[0] - m, ex[2] + m, ex[1] - m, ex[3] + m, za - m, zb + m];
    function minGap(f) {
      const s = f.slice().sort(function (p, q) { return p - q; });
      let gg = Infinity;
      for (let i = 1; i < s.length; i++) { const dd = s[i] - s[i - 1]; if (dd > size * 1e-4 && dd < gg) gg = dd; }
      return gg;
    }
    let hmin = Math.max(size / (flat ? 600 : 160), Math.min(size / 14, minGap(fx) / 4, minGap(fy) / 4, flat ? Infinity : minGap(fz) / 4));
    let hmax = size / (flat ? 25 : 10);
    let xs, ys, zs;
    for (let tries = 0; tries < 8; tries++) {
      xs = gradedAxis(dom[0], dom[1], fx, hmin, hmax, flat ? 1.15 : 1.25);
      ys = gradedAxis(dom[2], dom[3], fy, hmin, hmax, flat ? 1.15 : 1.25);
      zs = flat ? Float64Array.from([-1, 0, 1]) : gradedAxis(dom[4], dom[5], fz, hmin, hmax, 1.25);
      const N = xs.length * ys.length * (flat ? 1 : zs.length);
      if (N <= res * 1.15 && (N >= res * 0.6 || tries > 5)) break;
      const k = flat ? Math.sqrt(N / res) : Math.cbrt(N / res);
      hmin *= k; hmax *= k;
    }
    const nx = xs.length, ny = ys.length, nz = zs.length, nxy = nx * ny, N = nxy * nz;
    const g = { nx: nx, ny: ny, nz: nz, xs: xs, ys: ys, zs: zs, cx: axisCoef(xs), cy: axisCoef(ys), cz: axisCoef(zs), flat: Boolean(flat) };
    if (flat) g.cz = { aW: new Float64Array(3), aE: new Float64Array(3) }; // 위아래 이웃 없음
    g.nearest = function (arr, v) {
      let lo = 0, hi = arr.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arr[mid] <= v) lo = mid; else hi = mid; }
      return v - arr[lo] < arr[hi] - v ? lo : hi;
    };
    const fixed = new Uint8Array(N);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) fixed[k * nxy + j * nx + i] = 1;
    }
    // 재질 계수 (점마다) → 면 계수 (조화 평균)
    const c = new Float64Array(N).fill(bgCoef(kind, opts));
    let mats = 0;
    all.forEach(function (e) {
      if (e[key] !== undefined) return;
      const v = kind === "magnet" && !flat ? (e.mu > 0 ? e.mu : null) : coefOf(kind, e);
      if (v === null) return;
      mats++;
      coverNodes3d(g, e, hmax, function (q) { c[q] = v; }, true);
    });
    function faces(cc) {
      const fX = new Float64Array(N), fY = new Float64Array(N), fZ = new Float64Array(N);
      for (let q = 0; q < N; q++) {
        const i = q % nx, j = ((q / nx) | 0) % ny, k = (q / nxy) | 0;
        if (i < nx - 1) fX[q] = hmean(cc[q], cc[q + 1]);
        if (j < ny - 1) fY[q] = hmean(cc[q], cc[q + nx]);
        if (k < nz - 1) fZ[q] = hmean(cc[q], cc[q + nxy]);
      }
      return { fX: fX, fY: fY, fZ: fZ };
    }
    // 처음 보여 줄 단면: 열은 발열체, 그 밖은 첫 전극/도선의 가운데 높이. 3D 자기장은 앞에서 본 단면(코일·철심을 세로로 자른 모습)
    const s0 = (kind === "heat" && heaters[0]) || src[0] || heaters[0], zmid = (s0.z || 0) + (s0.height || 0) / 2;
    const bb0 = CAD.bbox(s0), clamp01 = function (v) { return Math.max(0, Math.min(1, v)); };
    const J = { kind: kind, dim3: true, g: g, fixed: fixed, c: c, mats: mats, iter: 0, residual: Infinity, src: src, heaters: heaters, all: all, ambient: ambient,
      slice: kind === "magnet" && !flat ? { axis: "y", t: clamp01(((bb0[1] + bb0[3]) / 2 - dom[2]) / (dom[3] - dom[2])) } : { axis: "z", t: clamp01((zmid - dom[4]) / (dom[5] - dom[4])) } };

    J.flat = Boolean(flat);
    if (kind !== "magnet" || flat) {
      const bnd = kind === "heat" ? ambient : 0;
      const u = new Float64Array(N).fill(bnd), f = new Float64Array(N);
      if (kind === "magnet") {
        // 2D 자기장: 화면에 수직인 전류 → A_z,  ∇·(1/μr ∇A) = -μ0·J  (J = I/단면적, mm 식)
        src.forEach(function (e) {
          const list = [];
          let A = 0;
          coverNodes3d(g, e, hmax, function (q, i, j, k) { list.push(q); A += nodeVol(g, i, j, k); }, true);
          list.forEach(function (q) { f[q] += (MU0 * e.i) / A; });
        });
      } else src.forEach(function (e) { coverNodes3d(g, e, hmax, function (q) { u[q] = e[key]; fixed[q] = 1; }, true); });
      // 발열 p → 덮은 점들의 부피로 나눔 (mm 식: 3D는 p[W]·1000/부피mm³, 2D는 p[W/m]/넓이mm²)
      heaters.forEach(function (e) {
        const list = [];
        let V = 0;
        coverNodes3d(g, e, hmax, function (q, i, j, k) { if (!fixed[q]) { list.push(q); V += nodeVol(g, i, j, k); } }, true);
        list.forEach(function (q) { f[q] += (flat ? e.p : e.p * 1000) / V; });
      });
      J.u = u;
      J.stages = [Object.assign({ u: u, f: f, base: bnd }, faces(c))];
    } else return setupMagnetFit(J, hmax);
    J.stage = 0;
    return J;
  }

  // ---------- 3D 자기장: FIT(유한 적분법) ----------
  // 격자 모서리에 자기 퍼텐셜 적분 ã = ∫A·dl, 면을 지나는 자속 Φ = ∮ã, 칸마다 재질(μ).
  // Cᵀ·M(ν)·C·ã = μ0·Ĩ 를 켤레기울기법(CG)으로 풂 → 철심(μ 큼)도 안정적
  function setupMagnetFit(J, hmax) {
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny, N = nxy * nz, xs = g.xs, ys = g.ys, zs = g.zs;
    const hx = new Float64Array(nx), hy = new Float64Array(ny), hz = new Float64Array(nz);
    for (let i = 0; i < nx - 1; i++) hx[i] = (xs[i + 1] - xs[i]) * 1e-3;
    for (let j = 0; j < ny - 1; j++) hy[j] = (ys[j + 1] - ys[j]) * 1e-3;
    for (let k = 0; k < nz - 1; k++) hz[k] = (zs[k + 1] - zs[k]) * 1e-3;
    // 칸(i..i+1, j..j+1, k..k+1)의 1/μr
    const nu = new Float64Array(N).fill(1);
    let mats = 0;
    J.all.forEach(function (e) {
      if (e.i !== undefined || !(e.mu > 0)) return;
      mats++;
      const z1 = e.z || 0, z2 = z1 + (e.height || 0), b = CAD.bbox(e);
      for (let k = 0; k < nz - 1; k++) {
        const zc = (zs[k] + zs[k + 1]) / 2;
        if (zc < z1 || zc > z2) continue;
        for (let j = 0; j < ny - 1; j++) {
          const yc = (ys[j] + ys[j + 1]) / 2;
          if (yc < b[1] || yc > b[3]) continue;
          for (let i = 0; i < nx - 1; i++) {
            const xc = (xs[i] + xs[i + 1]) / 2;
            if (xc >= b[0] && xc <= b[2] && CAD.pointInside(e, xc, yc)) nu[k * nxy + j * nx + i] = 1 / e.mu;
          }
        }
      }
    });
    J.mats = mats;
    J.cellNu = nu;
    // 면 계수 M = ν·(쌍대 모서리 길이)/(면 넓이). 면 z(q): 칸 (i,j,k-1)과 (i,j,k) 사이
    const Mx = new Float64Array(N), My = new Float64Array(N), Mz = new Float64Array(N);
    for (let k = 1; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const q = k * nxy + j * nx + i;
      Mz[q] = (nu[q - nxy] * hz[k - 1] / 2 + nu[q] * hz[k] / 2) / (hx[i] * hy[j]);
    }
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const q = k * nxy + j * nx + i;
      Mx[q] = (nu[q - 1] * hx[i - 1] / 2 + nu[q] * hx[i] / 2) / (hy[j] * hz[k]);
    }
    for (let k = 0; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const q = k * nxy + j * nx + i;
      My[q] = (nu[q - nx] * hy[j - 1] / 2 + nu[q] * hy[j] / 2) / (hz[k] * hx[i]);
    }
    // 풀 모서리: 바깥 상자 면 위의 모서리는 0으로 고정
    const free = [new Uint8Array(N), new Uint8Array(N), new Uint8Array(N)];
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = k * nxy + j * nx + i, inY = j > 0 && j < ny - 1, inZ = k > 0 && k < nz - 1, inX = i > 0 && i < nx - 1;
      if (i < nx - 1 && inY && inZ) free[0][q] = 1;
      if (j < ny - 1 && inX && inZ) free[1][q] = 1;
      if (k < nz - 1 && inX && inY) free[2][q] = 1;
    }
    // 전류 Ĩ (쌍대 면을 지나는 전류, A) → 우변 μ0·Ĩ. 모서리를 따라 이어 붙여 전류가 새지 않게
    const b = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
    function walk(a, c, I) {
      // 점 a(i,j,k) → c 로 모서리를 따라 (x → y → z 순)
      let i = a[0], j = a[1], k = a[2];
      while (i !== c[0]) { const s = c[0] > i ? 1 : -1, ii = s > 0 ? i : i - 1; b[0][k * nxy + j * nx + ii] += s * MU0 * I; i += s; }
      while (j !== c[1]) { const s = c[1] > j ? 1 : -1, jj = s > 0 ? j : j - 1; b[1][k * nxy + jj * nx + i] += s * MU0 * I; j += s; }
      while (k !== c[2]) { const s = c[2] > k ? 1 : -1, kk = s > 0 ? k : k - 1; b[2][kk * nxy + j * nx + i] += s * MU0 * I; k += s; }
    }
    J.src.forEach(function (e) {
      if (e.height > 0) {
        // 세로 도체: 위아래로 길게 이어진 도체(2D와 같은 뜻). 단면 안의 z 모서리 기둥에 넓이 비율로 나눔
        const cols = [];
        let Atot = 0;
        const kmid = g.nearest(zs, (e.z || 0) + e.height / 2);
        coverNodes3d(g, { type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, cx: e.cx, cy: e.cy, r: e.r, pts: e.pts, closed: e.closed, bulges: e.bulges, x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, a1: e.a1, a2: e.a2, z: zs[kmid], height: 0 }, hmax, function (q, i, j) {
          const a = ((xs[i + 1] - xs[i - 1]) / 2) * ((ys[j + 1] - ys[j - 1]) / 2);
          cols.push([i, j, a]); Atot += a;
        });
        cols.forEach(function (cl) { for (let k = 0; k < nz - 1; k++) b[2][k * nxy + cl[1] * nx + cl[0]] += (MU0 * e.i * cl[2]) / Atot; });
      } else {
        // 선을 따라 흐르는 도선 (닫힌 도형 = 코일 한 바퀴, 그린 방향 = 전류 방향)
        const pts = CAD.outline(e, 512), closed = CAD.isClosed(e);
        const k = g.nearest(zs, e.z || 0);
        const nodes = [];
        const step = Math.min(hmax, (xs[1] - xs[0])) / 3;
        for (let a = 0; a < pts.length - (closed ? 0 : 1); a++) {
          const p = pts[a], q2 = pts[(a + 1) % pts.length], L = Math.hypot(q2[0] - p[0], q2[1] - p[1]);
          const n = Math.max(1, Math.ceil(L / step));
          for (let t = 0; t < n; t++) nodes.push([g.nearest(xs, p[0] + ((q2[0] - p[0]) * t) / n), g.nearest(ys, p[1] + ((q2[1] - p[1]) * t) / n), k]);
        }
        if (!closed) { const l = pts[pts.length - 1]; nodes.push([g.nearest(xs, l[0]), g.nearest(ys, l[1]), k]); }
        else nodes.push(nodes[0]);
        for (let a = 0; a + 1 < nodes.length; a++) walk(nodes[a], nodes[a + 1], e.i);
      }
    });
    for (let c = 0; c < 3; c++) for (let q = 0; q < N; q++) if (!free[c][q]) b[c][q] = 0;
    // 대각 (Jacobi 전처리)
    const D = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
    for (let q = 0; q < N; q++) {
      D[0][q] = Mz[q] + (q >= nx ? Mz[q - nx] : 0) + My[q] + (q >= nxy ? My[q - nxy] : 0);
      D[1][q] = Mz[q] + (q >= 1 ? Mz[q - 1] : 0) + Mx[q] + (q >= nxy ? Mx[q - nxy] : 0);
      D[2][q] = Mx[q] + (q >= nx ? Mx[q - nx] : 0) + My[q] + (q >= 1 ? My[q - 1] : 0);
    }
    const mk = function () { return [new Float64Array(N), new Float64Array(N), new Float64Array(N)]; };
    J.fit = { M: [Mx, My, Mz], free: free, b: b, D: D, x: mk(), r: mk(), z: mk(), p: mk(), Ap: mk(), F: mk(), hx: hx, hy: hy, hz: hz, rz: 0, bn: 0, started: false };
    J.u = new Float64Array(N); // 화면용 |B| (점마다)
    J.stages = [{ name: "A" }];
    J.stage = 0;
    return J;
  }

  // y = K·x  (K = Cᵀ M C)
  function fitApply(J, x, y) {
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny, N = nxy * nz, F = J.fit.F, M = J.fit.M, fr = J.fit.free;
    const ax = x[0], ay = x[1], az = x[2], Fx = F[0], Fy = F[1], Fz = F[2], Mx = M[0], My = M[1], Mz = M[2];
    // 면 자속 × M → 자기 전압
    for (let q = 0; q < N - nxy - nx - 1; q++) {
      Fz[q] = Mz[q] ? (ax[q] + ay[q + 1] - ax[q + nx] - ay[q]) * Mz[q] : 0;
      Fx[q] = Mx[q] ? (ay[q] + az[q + nx] - ay[q + nxy] - az[q]) * Mx[q] : 0;
      Fy[q] = My[q] ? (az[q] + ax[q + nxy] - az[q + 1] - ax[q]) * My[q] : 0;
    }
    const yx = y[0], yy = y[1], yz = y[2], fx = fr[0], fy = fr[1], fz = fr[2];
    for (let q = nxy; q < N - nxy; q++) {
      yx[q] = fx[q] ? Fz[q] - Fz[q - nx] - Fy[q] + Fy[q - nxy] : 0;
      yy[q] = fy[q] ? -Fz[q] + Fz[q - 1] + Fx[q] - Fx[q - nxy] : 0;
      yz[q] = fz[q] ? -Fx[q] + Fx[q - nx] + Fy[q] - Fy[q - 1] : 0;
    }
  }
  function dot3(a, b) { let s = 0; for (let c = 0; c < 3; c++) { const u = a[c], v = b[c]; for (let q = 0; q < u.length; q++) s += u[q] * v[q]; } return s; }

  function cgSteps(J, n) {
    const F = J.fit, N = J.g.nx * J.g.ny * J.g.nz;
    if (!F.started) {
      for (let c = 0; c < 3; c++) for (let q = 0; q < N; q++) { F.r[c][q] = F.b[c][q]; F.z[c][q] = F.D[c][q] ? F.r[c][q] / F.D[c][q] : 0; F.p[c][q] = F.z[c][q]; }
      F.rz = dot3(F.r, F.z); F.bn = Math.sqrt(dot3(F.b, F.b)) || 1; F.started = true;
    }
    for (let s = 0; s < n; s++) {
      fitApply(J, F.p, F.Ap);
      const pAp = dot3(F.p, F.Ap);
      if (!(pAp > 0)) { J.residual = 0; break; }
      const al = F.rz / pAp;
      for (let c = 0; c < 3; c++) {
        const x = F.x[c], r = F.r[c], p = F.p[c], Ap = F.Ap[c], z = F.z[c], D = F.D[c];
        for (let q = 0; q < N; q++) { x[q] += al * p[q]; r[q] -= al * Ap[q]; z[q] = D[q] ? r[q] / D[q] : 0; }
      }
      const rz2 = dot3(F.r, F.z), be = rz2 / F.rz;
      F.rz = rz2;
      for (let c = 0; c < 3; c++) { const p = F.p[c], z = F.z[c]; for (let q = 0; q < N; q++) p[q] = z[q] + be * p[q]; }
      J.iter++;
    }
    const rel = Math.sqrt(dot3(F.r, F.r)) / F.bn;
    // 상대 잔차 1e-6이면 수렴 (화면의 "1e-5 미만" 기준에 맞춰 나눔)
    J.residual = rel / 10;
    if (J.residual < 1e-5 || J.iter > 20000) { J.residual = 0; J.stage = 1; J.done = true; }
    J.B = null;
  }

  // 점마다 B [T]: 둘레 면의 자속밀도 평균
  function fitNodeB(J) {
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny, N = nxy * nz, F = J.fit, x = F.x;
    const B = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
    const flux = function (c, q) {
      if (c === 2) return x[0][q] + x[1][q + 1] - x[0][q + nx] - x[1][q];
      if (c === 0) return x[1][q] + x[2][q + nx] - x[1][q + nxy] - x[2][q];
      return x[2][q] + x[0][q + nxy] - x[2][q + 1] - x[0][q];
    };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const q = k * nxy + j * nx + i;
      // z 면 4개: (i-1|i, j-1|j) at k
      let s = 0, a = 0;
      [[q, i, j], [q - 1, i - 1, j], [q - nx, i, j - 1], [q - nx - 1, i - 1, j - 1]].forEach(function (f) { const A = F.hx[f[1]] * F.hy[f[2]]; s += flux(2, f[0]); a += A; });
      B[2][q] = s / a;
      s = 0; a = 0;
      [[q, j, k], [q - nx, j - 1, k], [q - nxy, j, k - 1], [q - nxy - nx, j - 1, k - 1]].forEach(function (f) { const A = F.hy[f[1]] * F.hz[f[2]]; s += flux(0, f[0]); a += A; });
      B[0][q] = s / a;
      s = 0; a = 0;
      [[q, k, i], [q - 1, k, i - 1], [q - nxy, k - 1, i], [q - nxy - 1, k - 1, i - 1]].forEach(function (f) { const A = F.hz[f[1]] * F.hx[f[2]]; s += flux(1, f[0]); a += A; });
      B[1][q] = s / a;
      J.u[q] = Math.hypot(B[0][q], B[1][q], B[2][q]);
    }
    J.B = B;
  }

  function sorSweeps3d(J, n) {
    if (J.fit) { if (!J.done) cgSteps(J, n * 4); return; }
    const st = J.stages[J.stage];
    if (!st) { J.done = true; J.residual = 0; return; }
    const g = J.g, u = st.u, f = st.f, fixed = J.fixed, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny;
    const fX = st.fX, fY = st.fY, fZ = st.fZ;
    const xW = g.cx.aW, xE = g.cx.aE, yS = g.cy.aW, yN = g.cy.aE, zD = g.cz.aW, zU = g.cz.aE;
    const w = (2 / (1 + Math.sin(Math.PI / Math.max(nx, ny, nz)))) * (J.mats ? 0.97 : 1);
    let maxd = 0;
    for (let s = 0; s < n; s++) {
      maxd = 0;
      for (let parity = 0; parity < 2; parity++) {
        for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) {
          const row = k * nxy + j * nx, ys_ = yS[j], yn = yN[j], zd = zD[k], zu = zU[k];
          for (let i = 1 + ((j + k + parity) & 1); i < nx - 1; i += 2) {
            const q = row + i;
            if (fixed[q]) continue;
            const cw = xW[i] * fX[q - 1], ce = xE[i] * fX[q], cs = ys_ * fY[q - nx], cn = yn * fY[q], cd = zd * fZ[q - nxy], cu = zu * fZ[q];
            const d = (cw * u[q - 1] + ce * u[q + 1] + cs * u[q - nx] + cn * u[q + nx] + cd * u[q - nxy] + cu * u[q + nxy] + f[q]) / (cw + ce + cs + cn + cd + cu) - u[q];
            u[q] += w * d;
            const ad = d < 0 ? -d : d;
            if (ad > maxd) maxd = ad;
          }
        }
      }
      J.iter++;
    }
    let scale = 0;
    for (let q = 0; q < u.length; q++) { const a = Math.abs(u[q] - st.base); if (a > scale) scale = a; }
    st.residual = scale ? maxd / scale : 0;
    if (st.residual < 1e-5 && J.stage < J.stages.length) J.stage++;
    if (J.stage >= J.stages.length) {
      J.done = true;
      J.residual = 0;
    } else J.residual = Math.max(1e-5, st.residual || 1);
  }

  // 점마다 기울기(전기장 = -∇V, 열 흐름 방향 = -∇T), 단위: 값/mm
  function grad3d(J, i, j, k) {
    const g = J.g, u = J.u, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny;
    if (g.flat) {
      // 2D: 같은 층의 앞뒤·좌우 이웃만
      const q = k * nxy + j * nx + i;
      const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(ny - 1, j + 1);
      const dx = (u[q - i + ir] - u[q - i + il]) / (g.xs[ir] - g.xs[il]), dy = (u[k * nxy + ju * nx + i] - u[k * nxy + jd * nx + i]) / (g.ys[ju] - g.ys[jd]);
      if (J.kind === "magnet") return [dy * 1e3, -dx * 1e3, 0]; // B = ∇×(A_z ẑ) [T]
      return [-dx, -dy, 0];
    }
    if (J.kind === "magnet") {
      if (!J.B) fitNodeB(J);
      const q = k * nxy + j * nx + i, B = J.B;
      return [B[0][q], B[1][q], B[2][q]];
    }
    const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(ny - 1, j + 1), kd = Math.max(0, k - 1), ku = Math.min(nz - 1, k + 1);
    return [
      -(u[k * nxy + j * nx + ir] - u[k * nxy + j * nx + il]) / (g.xs[ir] - g.xs[il]),
      -(u[k * nxy + ju * nx + i] - u[k * nxy + jd * nx + i]) / (g.ys[ju] - g.ys[jd]),
      -(u[ku * nxy + j * nx + i] - u[kd * nxy + j * nx + i]) / (g.zs[ku] - g.zs[kd]),
    ];
  }

  function fieldStats3d(J) {
    const g = J.g, u = J.u, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny;
    if (g.flat) {
      let min = Infinity, max = -Infinity, gmax = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const v = u[nxy + j * nx + i];
        if (v < min) min = v; if (v > max) max = v;
        if (i > 0 && j > 0 && i < nx - 1 && j < ny - 1) { const d = grad3d(J, i, j, 1); gmax = Math.max(gmax, Math.hypot(d[0], d[1])); }
      }
      const st = { min: min, max: max, gmax: gmax };
      if (J.kind === "heat" && J.heaters.length) st.power = J.heaters.reduce(function (p, e) { return p + e.p; }, 0);
      return st;
    }
    let min = Infinity, max = -Infinity, gmax = 0, energy = 0;
    for (let q = 0; q < u.length; q++) { if (u[q] < min) min = u[q]; if (u[q] > max) max = u[q]; }
    if (J.kind === "magnet") return { min: 0, max: max, gmax: max };
    // 에너지: 칸(이웃 점 사이 상자)마다 기울기² × 재질 × 부피
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const hx = g.xs[i + 1] - g.xs[i], hy = g.ys[j + 1] - g.ys[j], hz = g.zs[k + 1] - g.zs[k];
      const q = k * nxy + j * nx + i;
      const idx = [q, q + 1, q + nx, q + nx + 1, q + nxy, q + nxy + 1, q + nxy + nx, q + nxy + nx + 1];
      const cc = idx.map(function (p) { return u[p]; });
      const ex = ((cc[1] - cc[0]) + (cc[3] - cc[2]) + (cc[5] - cc[4]) + (cc[7] - cc[6])) / (4 * hx);
      const ey = ((cc[2] - cc[0]) + (cc[3] - cc[1]) + (cc[6] - cc[4]) + (cc[7] - cc[5])) / (4 * hy);
      const ez = ((cc[4] - cc[0]) + (cc[5] - cc[1]) + (cc[6] - cc[2]) + (cc[7] - cc[3])) / (4 * hz);
      const m2 = ex * ex + ey * ey + ez * ez;
      if (m2 > gmax) gmax = m2;
      let mat = 0;
      for (let t = 0; t < 8; t++) mat += J.c[idx[t]];
      energy += (mat / 8) * m2 * hx * hy * hz * 1e-3; // (V/mm)²·mm³ → (V/m)²·m³
    }
    const st = { min: min, max: max, gmax: Math.sqrt(gmax) };
    if (J.kind === "electro") {
      const vals = Array.from(new Set(J.src.map(function (e) { return e.v; })));
      const nz0 = vals.filter(function (v) { return v !== 0; });
      if (nz0.length === 1) st.cap = (8.8541878128e-12 * energy) / (nz0[0] * nz0[0]);
    }
    if (J.kind === "heat" && J.heaters.length) st.power = J.heaters.reduce(function (p, e) { return p + e.p; }, 0);
    return st;
  }

  // 단면: 간격이 다른 격자에서 고른 2D 격자로 옮겨 담는 도구
  function sliceSampler(J) {
    const g = J.g, nx = g.nx, nxy = nx * g.ny, sl = J.slice;
    const yAxis = sl.axis === "y";
    const ax = g.xs, ay = yAxis ? g.zs : g.ys, ac = yAxis ? g.ys : g.zs;
    let kc = g.nearest(ac, ac[0] + sl.t * (ac[ac.length - 1] - ac[0]));
    kc = Math.max(1, Math.min(ac.length - 2, kc));
    const cval = ac[kc];
    const at = function (i, j) { return yAxis ? j * nxy + kc * nx + i : kc * nxy + j * nx + i; };
    const W = ax[ax.length - 1] - ax[0], H = ay[ay.length - 1] - ay[0];
    const hc = Math.sqrt((W * H) / 34000);
    const mx = Math.max(16, Math.round(W / hc)), my = Math.max(16, Math.round(H / hc));
    const g2 = { nx: mx, ny: my, x0: ax[0], y0: ay[0], dx: W / mx, dy: H / my };
    function locate(arr, v) {
      let lo = 0, hi = arr.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arr[mid] <= v) lo = mid; else hi = mid; }
      return [lo, (v - arr[lo]) / (arr[lo + 1] - arr[lo] || 1)];
    }
    const lx = [], ly = [];
    for (let i = 0; i < mx; i++) lx.push(locate(ax, g2.x0 + (i + 0.5) * g2.dx));
    for (let j = 0; j < my; j++) ly.push(locate(ay, g2.y0 + (j + 0.5) * g2.dy));
    function sample(arr, nearestOnly) {
      const out = new (nearestOnly ? Uint8Array : Float64Array)(mx * my);
      for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
        const a = lx[i], b = ly[j], i0 = a[0], j0 = b[0], s = a[1], t = b[1];
        out[j * mx + i] = nearestOnly ? arr[at(s < 0.5 ? i0 : i0 + 1, t < 0.5 ? j0 : j0 + 1)]
          : (1 - s) * (1 - t) * arr[at(i0, j0)] + s * (1 - t) * arr[at(i0 + 1, j0)] + (1 - s) * t * arr[at(i0, j0 + 1)] + s * t * arr[at(i0 + 1, j0 + 1)];
      }
      return out;
    }
    let label, list = [];
    if (yAxis) {
      label = "앞에서 본 단면 (y = " + CAD.fmt(cval) + " mm) · 가로 x, 세로 z";
      list = sectionOutlines(J.all, cval, H);
    } else {
      label = "위에서 본 단면 (z = " + CAD.fmt(cval) + " mm)";
      list = J.all.filter(function (e) { const z1 = e.z || 0, z2 = z1 + (e.height || 0); return cval >= z1 - 1e-6 && cval <= z2 + 1e-6; });
    }
    return { g2: g2, sample: sample, label: label, list: list, yAxis: yAxis, cval: cval };
  }

  // 앞에서 본 단면(y = c)에 걸치는 도형을 사각형(x 구간 × 높이)으로
  function sectionOutlines(ents, c, H) {
    const list = [];
    ents.forEach(function (e) {
      const pts = CAD.outline(e, 96);
      if (pts.length < 2) return;
      const z1 = e.z || 0, z2 = Math.max(z1 + (e.height || 0), z1 + H * 0.004);
      const xsx = [], closed = CAD.isClosed(e);
      for (let a = 0; a < pts.length - (closed ? 0 : 1); a++) {
        const p = pts[a], q = pts[(a + 1) % pts.length];
        if ((p[1] > c) !== (q[1] > c)) xsx.push(p[0] + ((c - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
      }
      xsx.sort(function (a, b) { return a - b; });
      for (let a = 0; a < xsx.length; a += closed ? 2 : 1) {
        const x1 = xsx[a], x2 = closed ? xsx[a + 1] : xsx[a];
        if (x2 === undefined) break;
        list.push({ type: "polyline", closed: true, pts: [[x1, z1], [x2, z1], [x2, z2], [x1, z2]] });
      }
    });
    return list;
  }

  function slice3d(J) {
    const sm = sliceSampler(J);
    const out = { kind: J.kind, g: sm.g2, u: sm.sample(J.u), fixed: sm.sample(J.fixed, true), all: sm.list, iter: J.iter, label: sm.label };
    if (J.kind === "magnet" && J.B) {
      // 단면 안 방향의 B (화살표용)
      out.vx = sm.sample(J.B[0]);
      out.vy = sm.sample(sm.yAxis ? J.B[2] : J.B[1]);
    }
    return out;
  }

  // 크기(색) + 화살표(주어진 벡터)로 그리기: 3D 자기장·유체 단면
  function drawVecSlice(S2, max, stops, sqrt) {
    const g = S2.g, nx = g.nx, ny = g.ny, fit = fitRect(g);
    const img = ctx.createImageData(nx, ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let t = S2.u[k] / (max || 1);
      if (sqrt) t = Math.sqrt(Math.max(0, t));
      const c = S2.solid && S2.solid[k] ? [90, 90, 96] : lerpStops(stops, t);
      const p = ((ny - 1 - j) * nx + i) * 4;
      img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
    }
    blit(img, fit);
    if (S2.vx) {
      let vmax = 0;
      for (let k = 0; k < S2.vx.length; k++) vmax = Math.max(vmax, Math.hypot(S2.vx[k], S2.vy[k]));
      const step = Math.max(2, Math.round(Math.max(nx, ny) / 24));
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let j = step; j < ny - 1; j += step) for (let i = step; i < nx - 1; i += step) {
        const k = j * nx + i, vx = S2.vx[k], vy = S2.vy[k], m = Math.hypot(vx, vy);
        if (!(m > vmax * 0.01) || (S2.solid && S2.solid[k])) continue;
        const L = Math.min(1, Math.sqrt(m / vmax)) * step * Math.min(fit.cw, fit.ch) * 0.9;
        const p = [fit.x + (i + 0.5) * fit.cw, fit.y + fit.h - (j + 0.5) * fit.ch];
        const dx = (vx / m) * L, dy = -(vy / m) * L;
        ctx.moveTo(p[0] - dx / 2, p[1] - dy / 2);
        ctx.lineTo(p[0] + dx / 2, p[1] + dy / 2);
        const a = Math.atan2(dy, dx);
        ctx.lineTo(p[0] + dx / 2 - 4 * Math.cos(a - 0.5), p[1] + dy / 2 - 4 * Math.sin(a - 0.5));
        ctx.moveTo(p[0] + dx / 2, p[1] + dy / 2);
        ctx.lineTo(p[0] + dx / 2 - 4 * Math.cos(a + 0.5), p[1] + dy / 2 - 4 * Math.sin(a + 0.5));
      }
      ctx.stroke();
    }
    outlines(S2.all, g, fit);
  }

  function sliceLabel(text) {
    const big = canvas.width > 700;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(0, 0, canvas.width, big ? 40 : 24);
    ctx.fillStyle = "#fff";
    ctx.font = (big ? 22 : 13) + "px sans-serif";
    ctx.fillText(text, 8, big ? 28 : 17);
  }

  function drawField3d(J) {
    if (J.kind === "magnet" && !J.flat && !J.B) fitNodeB(J); // 계산 중에도 지금까지 결과로
    J.stats3 = fieldStats3d(J);
    const S2 = slice3d(J);
    if (J.kind === "magnet" && !J.flat) drawVecSlice(S2, J.stats3.max, SEQ, true);
    else { if (J.kind !== "magnet") S2.range = [J.stats3.min, J.stats3.max]; drawField(S2); }
    J.view = S2;
    if (!J.flat) sliceLabel("3D · " + S2.label);
  }

  function statsText3d(J) {
    const g = J.g, st = J.stats3 || fieldStats3d(J);
    const conv = J.residual < 1e-5 ? "수렴 ✓" : "계산 중" + (J.fit ? " (" + J.iter + "회)" : "");
    const head = (J.flat ? "격자 " + g.nx + "×" + g.ny : "3D 격자 " + g.nx + "×" + g.ny + "×" + g.nz) + " · " + conv + (J.mats ? " · 재질 " + J.mats + "개" : "");
    if (J.flat && J.kind === "magnet") return head + " · 최대 자속밀도 " + (st.gmax * 1000).toPrecision(3) + " mT";
    if (J.kind === "electro") return head + " · 전압 " + CAD.fmt(st.min) + "~" + CAD.fmt(st.max) + " V · 최대 전기장 " + st.gmax.toPrecision(3) + " V/mm (" + st.gmax.toPrecision(3) + " kV/m)" + (st.cap ? " · 정전용량(전극↔접지) ≈ " + (st.cap * 1e12).toPrecision(3) + " pF" : "");
    if (J.kind === "magnet") return head + " · 최대 자속밀도 " + (st.max * 1000).toPrecision(3) + " mT";
    return head + " · 온도 " + CAD.fmt(st.min) + "~" + CAD.fmt(st.max) + " °C · 최대 온도 기울기 " + st.gmax.toPrecision(3) + " °C/mm" + (st.power ? " · 발열 합 " + CAD.fmt(st.power) + " W" : "");
  }

  // 한 점의 값: 가장 가까운 격자점의 값과 기울기(자기장은 B [T])
  function probe3d(J, x, y, z) {
    const g = J.g;
    const i = g.nearest(g.xs, x), j = g.nearest(g.ys, y), k = g.nearest(g.zs, z);
    return { value: J.u[k * g.nx * g.ny + j * g.nx + i], field: grad3d(J, i, j, k), at: [g.xs[i], g.ys[j], g.zs[k]] };
  }

  // 2D 결과 (한 겹)
  function makeVtkFlat(J) {
    const g = J.g, nx = g.nx, ny = g.ny, nxy = nx * ny;
    const f = function (v) { return isFinite(v) ? Number(v.toPrecision(6)) : 0; };
    const names = { electro: ["potential", "E_field"], heat: ["temperature", "heat_flow_dir"], magnet: ["Az", "B_field_T"] }[J.kind];
    const out = ["# vtk DataFile Version 3.0", "web-cad 2D " + J.kind + " result (mm)", "ASCII", "DATASET RECTILINEAR_GRID", "DIMENSIONS " + nx + " " + ny + " 1",
      "X_COORDINATES " + nx + " float", Array.from(g.xs, f).join(" "), "Y_COORDINATES " + ny + " float", Array.from(g.ys, f).join(" "), "Z_COORDINATES 1 float", "0",
      "POINT_DATA " + nxy, "SCALARS " + names[0] + " float 1", "LOOKUP_TABLE default"];
    const a = [], mag = [], vec = [], mat = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = nxy + j * nx + i, d = grad3d(J, i, j, 1);
      a.push(f(J.u[q])); mag.push(f(Math.hypot(d[0], d[1]))); vec.push(f(d[0]) + " " + f(d[1]) + " 0"); mat.push(f(J.c[q]));
    }
    out.push(a.join("\n"), "SCALARS " + names[1] + "_magnitude float 1", "LOOKUP_TABLE default", mag.join("\n"), "VECTORS " + names[1] + " float", vec.join("\n"));
    if (J.mats) out.push("SCALARS material_" + { electro: "eps_r", heat: "k_W_mK", magnet: "inv_mu_r" }[J.kind] + " float 1", "LOOKUP_TABLE default", mat.join("\n"));
    return out.join("\n") + "\n";
  }

  // ParaView용: 간격이 다른 격자 그대로 (RECTILINEAR_GRID)
  function makeVtk3d(J) {
    if (J.g.flat) return makeVtkFlat(J);
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, N = nx * ny * nz;
    const f = function (v) { return isFinite(v) ? Number(v.toPrecision(6)) : 0; };
    const names = { electro: ["potential", "E_field"], heat: ["temperature", "heat_flow_dir"], magnet: ["B_magnitude_T", "B_field_T"] }[J.kind];
    const out = ["# vtk DataFile Version 3.0", "web-cad 3D " + J.kind + " result (mm)", "ASCII", "DATASET RECTILINEAR_GRID",
      "DIMENSIONS " + nx + " " + ny + " " + nz,
      "X_COORDINATES " + nx + " float", Array.from(g.xs, f).join(" "),
      "Y_COORDINATES " + ny + " float", Array.from(g.ys, f).join(" "),
      "Z_COORDINATES " + nz + " float", Array.from(g.zs, f).join(" "),
      "POINT_DATA " + N, "SCALARS " + names[0] + " float 1", "LOOKUP_TABLE default"];
    const a = new Array(N);
    for (let q = 0; q < N; q++) a[q] = f(J.u[q]);
    out.push(a.join("\n"));
    const mag = new Array(N), vec = new Array(N);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const e = grad3d(J, i, j, k), q = k * nx * ny + j * nx + i;
      mag[q] = f(Math.hypot(e[0], e[1], e[2]));
      vec[q] = f(e[0]) + " " + f(e[1]) + " " + f(e[2]);
    }
    if (J.kind !== "magnet") out.push("SCALARS " + names[1] + "_magnitude float 1", "LOOKUP_TABLE default", mag.join("\n"));
    out.push("VECTORS " + names[1] + " float", vec.join("\n"));
    if (J.mats) {
      const cc = new Array(N);
      for (let q = 0; q < N; q++) cc[q] = f(J.c[q]);
      out.push("SCALARS material_" + { electro: "eps_r", heat: "k_W_mK", magnet: "mu_r" }[J.kind] + " float 1", "LOOKUP_TABLE default", cc.join("\n"));
    }
    return out.join("\n") + "\n";
  }

  function fieldStats(J) {
    const g = J.g, u = J.u, nx = g.nx;
    let min = Infinity, max = -Infinity, gmax = 0;
    for (let k = 0; k < u.length; k++) { if (u[k] < min) min = u[k]; if (u[k] > max) max = u[k]; }
    for (let j = 1; j < g.ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      const gx = (u[k + 1] - u[k - 1]) / (2 * g.dx), gy = (u[k + nx] - u[k - nx]) / (2 * g.dy);
      gmax = Math.max(gmax, Math.hypot(gx, gy));
    }
    return { min: min, max: max, gmax: gmax };
  }

  function drawField(J) {
    const g = J.g, u = J.u, nx = g.nx, ny = g.ny;
    const st = fieldStats(J);
    if (J.range) { st.min = J.range[0]; st.max = J.range[1]; } // 3D 단면: 전체 범위로 색을 맞춤
    J.stats = st;
    const fit = fitRect(g);
    const img = ctx.createImageData(nx, ny);
    const span = st.max - st.min || 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      let t;
      if (J.kind === "magnet") {
        // 자기장 세기 |B|를 칠함
        if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1) t = 0;
        else {
          const bx = (u[k + nx] - u[k - nx]) / (2 * g.dy * 1e-3), by = -(u[k + 1] - u[k - 1]) / (2 * g.dx * 1e-3);
          t = Math.sqrt(Math.hypot(bx, by) / (bmax(J) || 1));
        }
      } else t = (u[k] - st.min) / span;
      const c = J.kind === "magnet" ? lerpStops(SEQ, t) : lerpStops(DIVERGE, t);
      const p = ((ny - 1 - j) * nx + i) * 4;
      img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
    }
    blit(img, fit);
    // 등고선 (전기: 등전위선, 자기: 자기력선, 열: 등온선)
    const levels = 16;
    ctx.strokeStyle = "rgba(0,0,0,0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let L = 0; L < levels; L++) contour(J, st.min + (span * (L + 0.5)) / levels, fit); // 경계값과 딱 겹치지 않게 반 칸 띄움
    ctx.stroke();
    // 전기장 / 열 흐름 화살표
    if (J.kind !== "magnet") arrows(J, fit, st);
    outlines(J.all, g, fit);
  }

  function bmax(J) {
    if (J._bmax !== undefined && J._bmaxIter === J.iter) return J._bmax;
    const g = J.g, u = J.u, nx = g.nx;
    let m = 0;
    for (let j = 1; j < g.ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      const bx = (u[k + nx] - u[k - nx]) / (2 * g.dy * 1e-3), by = -(u[k + 1] - u[k - 1]) / (2 * g.dx * 1e-3);
      m = Math.max(m, Math.hypot(bx, by));
    }
    J._bmax = m; J._bmaxIter = J.iter;
    return m;
  }

  // 마칭 스퀘어로 등고선 한 줄
  function contour(J, level, fit) {
    const g = J.g, u = J.u, nx = g.nx;
    function P(i, j) { return [fit.x + (i + 0.5) * fit.cw, fit.y + fit.h - (j + 0.5) * fit.ch]; }
    for (let j = 0; j < g.ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = u[j * nx + i], b = u[j * nx + i + 1], c = u[(j + 1) * nx + i + 1], d = u[(j + 1) * nx + i];
      const pts = [];
      function edge(v1, v2, p1, p2) {
        if ((v1 < level) !== (v2 < level)) {
          const t = (level - v1) / (v2 - v1);
          pts.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
        }
      }
      const pa = P(i, j), pb = P(i + 1, j), pc = P(i + 1, j + 1), pd = P(i, j + 1);
      edge(a, b, pa, pb); edge(b, c, pb, pc); edge(c, d, pc, pd); edge(d, a, pd, pa);
      if (pts.length >= 2) { ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]); }
      if (pts.length === 4) { ctx.moveTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[3][0], pts[3][1]); }
    }
  }

  function arrows(J, fit, st) {
    const g = J.g, u = J.u, nx = g.nx;
    const step = Math.max(2, Math.round(Math.max(g.nx, g.ny) / 22));
    ctx.strokeStyle = "rgba(20,20,20,0.75)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let j = step; j < g.ny - 1; j += step) for (let i = step; i < nx - 1; i += step) {
      const k = j * nx + i;
      if (J.fixed[k]) continue;
      // E = -∇V (열은 열이 흐르는 방향 = -∇T)
      const ex = -(u[k + 1] - u[k - 1]) / (2 * g.dx), ey = -(u[k + nx] - u[k - nx]) / (2 * g.dy);
      const m = Math.hypot(ex, ey);
      if (m < st.gmax * 0.02) continue;
      const L = Math.min(1, Math.sqrt(m / st.gmax)) * step * Math.min(fit.cw, fit.ch) * 0.9;
      const p = [fit.x + (i + 0.5) * fit.cw, fit.y + fit.h - (j + 0.5) * fit.ch];
      const dx = (ex / m) * L, dy = -(ey / m) * L;
      ctx.moveTo(p[0] - dx / 2, p[1] - dy / 2);
      ctx.lineTo(p[0] + dx / 2, p[1] + dy / 2);
      const a = Math.atan2(dy, dx);
      ctx.lineTo(p[0] + dx / 2 - 4 * Math.cos(a - 0.5), p[1] + dy / 2 - 4 * Math.sin(a - 0.5));
      ctx.moveTo(p[0] + dx / 2, p[1] + dy / 2);
      ctx.lineTo(p[0] + dx / 2 - 4 * Math.cos(a + 0.5), p[1] + dy / 2 - 4 * Math.sin(a + 0.5));
    }
    ctx.stroke();
  }

  // ---------- 유체 (LBM D2Q9) ----------
  const CX = [0, 1, 0, -1, 0, 1, -1, -1, 1];
  const CY = [0, 0, 1, 0, -1, 1, 1, -1, -1];
  const WT = [4 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 9, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
  const OPP = [0, 3, 4, 1, 2, 7, 8, 5, 6];

  function setupCfd(res, Re, show) {
    const obs = S.doc.entities.filter(function (e) {
      return CAD.layerVisible(e) && e.wall !== false && e.type !== "text" && !CAD.isDim(e);
    });
    if (!obs.length) throw new Error("장애물이 될 도형(원·사각형·선 등)을 먼저 그려 주세요");
    const g = makeGrid(domain(obs, "cfd"), res);
    const nx = g.nx, ny = g.ny, N = nx * ny;
    const solid = new Uint8Array(N);
    obs.forEach(function (e) { rasterize(g, e, function (k) { solid[k] = 1; }); });
    // 장애물 크기(칸) → 점성
    const ex = CAD.extents(obs);
    const Lc = Math.max(4, (ex[3] - ex[1]) / g.dy);
    const u0 = 0.08;
    let nu = (u0 * Lc) / Re;
    nu = Math.max(nu, 0.004); // 너무 작으면 계산이 터짐
    const tau = 3 * nu + 0.5;
    const f = new Float32Array(N * 9), f2 = new Float32Array(N * 9);
    // 처음에 아주 약간 비대칭으로 흔들어 둠 (완벽한 대칭이면 소용돌이가 떨어져 나가지 않음)
    for (let k = 0; k < N; k++) {
      const vy = 0.03 * u0 * Math.sin((2 * Math.PI * (k % nx)) / nx);
      for (let q = 0; q < 9; q++) f[k * 9 + q] = solid[k] ? 0 : feq(q, 1, u0, vy);
    }
    return { kind: "cfd", g: g, solid: solid, f: f, f2: f2, u0: u0, tau: tau, nu: nu, Re: (u0 * Lc) / nu, Lc: Lc, step: 0, fx: 0, fy: 0, show: show, all: obs,
      ux: new Float32Array(N), uy: new Float32Array(N), rho: new Float32Array(N) };
  }

  function feq(q, rho, ux, uy) {
    const cu = 3 * (CX[q] * ux + CY[q] * uy);
    return WT[q] * rho * (1 + cu + 0.5 * cu * cu - 1.5 * (ux * ux + uy * uy));
  }

  function lbmSteps(J, n) {
    const g = J.g, nx = g.nx, ny = g.ny, solid = J.solid, om = 1 / J.tau;
    let f = J.f, f2 = J.f2;
    const ux = J.ux, uy = J.uy, rho = J.rho;
    for (let s = 0; s < n; s++) {
      // 충돌
      for (let k = 0; k < nx * ny; k++) {
        if (solid[k]) continue;
        const b = k * 9;
        let r = 0, mx = 0, my = 0;
        for (let q = 0; q < 9; q++) { const v = f[b + q]; r += v; mx += v * CX[q]; my += v * CY[q]; }
        const vx = mx / r, vy = my / r;
        rho[k] = r; ux[k] = vx; uy[k] = vy;
        const usq = 1.5 * (vx * vx + vy * vy);
        for (let q = 0; q < 9; q++) {
          const cu = 3 * (CX[q] * vx + CY[q] * vy);
          f[b + q] += om * (WT[q] * r * (1 + cu + 0.5 * cu * cu - usq) - f[b + q]);
        }
      }
      // 흐름 (당겨오기) + 장애물에서 튕기기
      let fx = 0, fy = 0;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, b = k * 9;
        for (let q = 0; q < 9; q++) {
          let si = i - CX[q], sj = j - CY[q];
          if (sj < 0) sj = ny - 1; else if (sj >= ny) sj = 0; // 위아래는 이어 붙임(멀리 있는 벽 효과 줄이기)
          if (si < 0 || si >= nx) { f2[b + q] = feq(q, 1, J.u0, 0); continue; }
          f2[b + q] = f[(sj * nx + si) * 9 + q];
        }
        if (solid[k]) {
          // 유체에서 들어온 것만 되돌려 보냄 → 힘 = 운동량 변화
          const inc = [0, 0, 0, 0, 0, 0, 0, 0, 0];
          for (let q = 1; q < 9; q++) {
            let si = i - CX[q], sj = j - CY[q];
            if (sj < 0) sj = ny - 1; else if (sj >= ny) sj = 0;
            if (si >= 0 && si < nx && !solid[sj * nx + si]) inc[q] = f2[b + q];
          }
          for (let q = 0; q < 9; q++) f2[b + q] = 0;
          for (let q = 1; q < 9; q++) if (inc[q]) { f2[b + OPP[q]] = inc[q]; fx += 2 * inc[q] * CX[q]; fy += 2 * inc[q] * CY[q]; }
        }
      }
      // 들어오는 쪽(왼쪽): 일정한 바람, 나가는 쪽(오른쪽): 옆 칸 그대로
      for (let j = 0; j < ny; j++) {
        const kl = j * nx, kr = j * nx + nx - 1;
        if (!solid[kl]) for (let q = 0; q < 9; q++) f2[kl * 9 + q] = feq(q, 1, J.u0, 0);
        if (!solid[kr]) for (let q = 0; q < 9; q++) f2[kr * 9 + q] = f2[(kr - 1) * 9 + q];
      }
      const t = f; f = f2; f2 = t;
      J.fx = J.fx * 0.98 + fx * 0.02;
      J.fy = J.fy * 0.98 + fy * 0.02;
      J.step++;
      if (!isFinite(f[(Math.floor(ny / 2) * nx + 2) * 9])) { J.blown = true; break; }
    }
    J.f = f; J.f2 = f2;
  }

  function drawCfd(J) {
    const g = J.g, nx = g.nx, ny = g.ny;
    const fit = fitRect(g);
    const img = ctx.createImageData(nx, ny);
    const ux = J.ux, uy = J.uy, solid = J.solid;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, p = ((ny - 1 - j) * nx + i) * 4;
      let c;
      if (solid[k]) c = [90, 90, 96];
      else if (J.show === "vort") {
        const w = i > 0 && i < nx - 1 && j > 0 && j < ny - 1 ? (uy[k + 1] - uy[k - 1] - ux[k + nx] + ux[k - nx]) / 2 : 0;
        c = lerpStops(DIVERGE, 0.5 + (w / J.u0) * 2.5);
      } else if (J.show === "press") {
        c = lerpStops(DIVERGE, 0.5 + ((J.rho[k] - 1) / (J.u0 * J.u0)) * 1.2);
      } else c = lerpStops(SEQ, Math.hypot(ux[k], uy[k]) / (J.u0 * 1.6));
      img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
    }
    blit(img, fit);
    outlines(J.all, g, fit);
  }

  // ---------- 화면 맞추기 ----------
  function fitRect(g) {
    const W = canvas.width, H = canvas.height;
    const aw = g.nx * g.dx, ah = g.ny * g.dy;
    const k = Math.min(W / aw, H / ah);
    const w = aw * k, h = ah * k;
    return { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h, cw: w / g.nx, ch: h / g.ny, k: k, g: g };
  }

  let tmp = null;
  function blit(img, fit) {
    if (!tmp) tmp = document.createElement("canvas");
    tmp.width = img.width; tmp.height = img.height;
    tmp.getContext("2d").putImageData(img, 0, 0);
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tmp, fit.x, fit.y, fit.w, fit.h);
  }

  function outlines(list, g, fit) {
    const v = { cx: g.x0 + (g.nx * g.dx) / 2, cy: g.y0 + (g.ny * g.dy) / 2, scale: fit.k };
    const tS = function (x, y) { return [canvas.width / 2 + (x - v.cx) * v.scale, canvas.height / 2 - (y - v.cy) * v.scale]; };
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.2;
    list.forEach(function (e) {
      const pts = CAD.outline(e, 64);
      if (!pts.length) return;
      ctx.beginPath();
      pts.forEach(function (p, i) { const s = tS(p[0], p[1]); if (i) ctx.lineTo(s[0], s[1]); else ctx.moveTo(s[0], s[1]); });
      if (CAD.isClosed(e)) ctx.closePath();
      ctx.stroke();
    });
  }

  // ---------- 실행 ----------
  function statsText(J) {
    if (J.cfd3) return CAD.cfd3dStats(J);
    if (J.dim3) return statsText3d(J);
    const g = J.g;
    if (J.kind === "cfd") {
      const D = J.Lc;
      const cd = J.fx / (0.5 * J.u0 * J.u0 * D);
      const cl = J.fy / (0.5 * J.u0 * J.u0 * D);
      return "격자 " + g.nx + "×" + g.ny + " · 레이놀즈수 " + CAD.fmt(J.Re) + " · " + J.step + "걸음" +
        (J.step > 200 ? " · 항력계수 Cd≈" + cd.toFixed(2) + " · 양력계수 Cl≈" + cl.toFixed(2) : "") +
        (J.blown ? " · ⚠ 계산이 불안정해요. 레이놀즈수를 낮추거나 해상도를 높이세요" : "");
    }
    const st = J.stats || fieldStats(J);
    const conv = J.residual < 1e-5 ? "수렴 ✓" : "계산 중";
    if (J.kind === "electro") return "격자 " + g.nx + "×" + g.ny + " · " + conv + " · 전압 " + CAD.fmt(st.min) + "~" + CAD.fmt(st.max) + " V · 최대 전기장 " + st.gmax.toPrecision(3) + " V/mm (" + (st.gmax).toPrecision(3) + " kV/m)";
    if (J.kind === "heat") return "격자 " + g.nx + "×" + g.ny + " · " + conv + " · 온도 " + CAD.fmt(st.min) + "~" + CAD.fmt(st.max) + " °C · 최대 온도 기울기 " + st.gmax.toPrecision(3) + " °C/mm";
    return "격자 " + g.nx + "×" + g.ny + " · " + conv + " · 최대 자속밀도 " + (bmax(J) * 1000).toPrecision(3) + " mT";
  }

  function start(params) {
    stop();
    params = params || {};
    const kind = params.kind || "electro";
    const res = Number(params.res) || 12000;
    if (kind === "cfd" && (params.dim3 || params.dimension === "3d")) job = CAD.cfd3dSetup(res * 8, Number(params.re) || 100, params.show || "speed", { ground: params.ground });
    else if (kind === "cfd") job = setupCfd(res, Number(params.re) || 100, params.show || "speed");
    else if (params.dim3 || params.dimension === "3d") job = setupField3d(kind, res * 10, isFinite(Number(params.ambient)) && params.ambient !== "" && params.ambient !== undefined ? Number(params.ambient) : 20, params);
    else job = setupField3d(kind, res, isFinite(Number(params.ambient)) && params.ambient !== "" && params.ambient !== undefined ? Number(params.ambient) : 20, params, true);
    if (job.dim3 && params.slice) Object.assign(job.slice, params.slice);
    job.running = true;
    loop();
    return job;
  }

  function loop() {
    if (!job || !job.running) return;
    const t0 = performance.now();
    if (job.cfd3) {
      do { CAD.cfd3dSteps(job, 1); } while (performance.now() - t0 < 30 && !job.blown);
      CAD.cfd3dDraw(job);
      if (job.blown) job.running = false;
    } else if (job.kind === "cfd") {
      lbmSteps(job, 8);
      while (performance.now() - t0 < 25 && !job.blown) lbmSteps(job, 4);
      drawCfd(job);
      if (job.blown) job.running = false;
    } else {
      do { sorSweeps3d(job, job.flat ? 6 : 2); } while (performance.now() - t0 < 40 && job.residual >= 1e-5);
      if (job.residual < 1e-5) job.running = false;
      drawField3d(job);
    }
    const el = document.getElementById("sim-stats");
    if (el) el.textContent = statsText(job);
    document.dispatchEvent(new CustomEvent("sim-progress"));
    if (job.running) raf = requestAnimationFrame(loop);
  }

  function stop() {
    if (job) job.running = false;
    cancelAnimationFrame(raf);
  }

  // 계산을 화면 없이 끝까지 (AI가 결과 숫자를 받을 때)
  function runToEnd(params, maxMs) {
    start(params);
    stop();
    const t0 = performance.now();
    if (job.cfd3) {
      while (performance.now() - t0 < (maxMs || 8000) && job.step < 4000 && !job.blown) CAD.cfd3dSteps(job, 2);
      CAD.cfd3dDraw(job);
    } else if (job.kind === "cfd") {
      while (performance.now() - t0 < (maxMs || 4000) && job.step < 3000 && !job.blown) lbmSteps(job, 20);
      drawCfd(job);
    } else {
      while (performance.now() - t0 < (maxMs || 4000) && job.residual >= 1e-5) sorSweeps3d(job, job.flat ? 10 : 5);
      drawField3d(job);
    }
    const el = document.getElementById("sim-stats");
    const text = statsText(job);
    if (el) el.textContent = text;
    return text;
  }

  // ---------- 결과 내보내기 ----------
  // 칸마다 값 계산: [{name, unit, values}] + 벡터 하나
  function resultFields(J) {
    const g = J.g, nx = g.nx, ny = g.ny, N = nx * ny;
    const sc = [], vec = { name: "", x: new Float64Array(N), y: new Float64Array(N) };
    function grad(u, k, i, j) {
      const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(ny - 1, j + 1);
      return [(u[j * nx + ir] - u[j * nx + il]) / ((ir - il) * g.dx || 1), (u[ju * nx + i] - u[jd * nx + i]) / ((ju - jd) * g.dy || 1)];
    }
    if (J.kind === "cfd") {
      const speed = new Float64Array(N), press = new Float64Array(N), vort = new Float64Array(N), solid = new Float64Array(N);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        solid[k] = J.solid[k];
        if (J.solid[k]) continue;
        vec.x[k] = J.ux[k] / J.u0; vec.y[k] = J.uy[k] / J.u0;
        speed[k] = Math.hypot(vec.x[k], vec.y[k]);
        press[k] = ((J.rho[k] - 1) / 3) / (0.5 * J.u0 * J.u0); // 압력계수 Cp
        if (i > 0 && i < nx - 1 && j > 0 && j < ny - 1) vort[k] = ((J.uy[k + 1] - J.uy[k - 1]) / (2 * g.dx) - (J.ux[k + nx] - J.ux[k - nx]) / (2 * g.dy)) / J.u0;
      }
      sc.push({ name: "speed_ratio", unit: "u/U∞", values: speed }, { name: "pressure_coeff", unit: "Cp", values: press }, { name: "vorticity", unit: "1/mm (÷U∞)", values: vort }, { name: "solid", unit: "1=장애물", values: solid });
      vec.name = "velocity_ratio";
    } else {
      const u = J.u;
      const names = { electro: ["potential", "V", "E_field", "V/mm"], heat: ["temperature", "°C", "heat_flow_dir", "°C/mm"], magnet: ["Az", "T·m", "B_field", "T"] }[J.kind];
      const mag = new Float64Array(N);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, d = grad(u, k, i, j);
        if (J.kind === "magnet") { vec.x[k] = d[1] * 1000; vec.y[k] = -d[0] * 1000; } // B = ∇×A (mm → m)
        else { vec.x[k] = -d[0]; vec.y[k] = -d[1]; }
        mag[k] = Math.hypot(vec.x[k], vec.y[k]);
      }
      sc.push({ name: names[0], unit: names[1], values: u }, { name: names[2] + "_magnitude", unit: names[3], values: mag });
      vec.name = names[2];
    }
    return { sc: sc, vec: vec };
  }

  function makeVtk(J) {
    if (J.cfd3) return CAD.cfd3dVtk(J);
    if (J.dim3) return makeVtk3d(J);
    const g = J.g, F = resultFields(J);
    const out = ["# vtk DataFile Version 3.0", "web-cad " + J.kind + " result (mm)", "ASCII", "DATASET STRUCTURED_POINTS",
      "DIMENSIONS " + g.nx + " " + g.ny + " 1", "ORIGIN " + (g.x0 + g.dx / 2) + " " + (g.y0 + g.dy / 2) + " 0", "SPACING " + g.dx + " " + g.dy + " 1",
      "POINT_DATA " + g.nx * g.ny];
    const f = function (v) { return isFinite(v) ? Number(v.toPrecision(6)) : 0; };
    F.sc.forEach(function (c) {
      out.push("SCALARS " + c.name + " float 1", "LOOKUP_TABLE default");
      const row = [];
      for (let k = 0; k < c.values.length; k++) row.push(f(c.values[k]));
      out.push(row.join("\n"));
    });
    out.push("VECTORS " + F.vec.name + " float");
    const rows = [];
    for (let k = 0; k < F.vec.x.length; k++) rows.push(f(F.vec.x[k]) + " " + f(F.vec.y[k]) + " 0");
    out.push(rows.join("\n"));
    return out.join("\n") + "\n";
  }

  function makeCsv(J) {
    if (J.cfd3) return CAD.cfd3dCsv(J);
    if (J.dim3) {
      // 3D는 칸이 너무 많아 지금 보고 있는 단면만 표로 (전체는 VTK로)
      const S2 = slice3d(J), y = J.slice.axis === "y";
      const head = { electro: "potential [V]", heat: "temperature [°C]", magnet: J.flat ? "Az [T·m]" : "B_magnitude [T]" }[J.kind];
      const rows = [J.flat ? "# 2D " + statsText(J).replace(/\n/g, " ") : "# 3D " + S2.label + " — 전체 입체 결과는 VTK로 저장해 ParaView에서 보세요", (y ? "x_mm,z_mm," : "x_mm,y_mm,") + head];
      for (let j = 0; j < S2.g.ny; j++) for (let i = 0; i < S2.g.nx; i++) {
        const p = cellXY(S2.g, i, j);
        rows.push(p[0].toFixed(4) + "," + p[1].toFixed(4) + "," + Number(S2.u[j * S2.g.nx + i].toPrecision(6)));
      }
      return "\ufeff" + rows.join("\n") + "\n";
    }
    const g = J.g, F = resultFields(J);
    const head = ["x_mm", "y_mm"].concat(F.sc.map(function (c) { return c.name + " [" + c.unit + "]"; }), [F.vec.name + "_x", F.vec.name + "_y"]);
    const out = ["# " + statsText(J).replace(/\n/g, " "), head.join(",")];
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const k = j * g.nx + i, p = cellXY(g, i, j);
      const row = [p[0].toFixed(4), p[1].toFixed(4)];
      F.sc.forEach(function (c) { row.push(Number(c.values[k].toPrecision(6))); });
      row.push(Number(F.vec.x[k].toPrecision(6)), Number(F.vec.y[k].toPrecision(6)));
      out.push(row.join(","));
    }
    return "\ufeff" + out.join("\n") + "\n"; // 엑셀에서 한글이 안 깨지게 BOM
  }

  function exportResult(format) {
    if (!job) { CAD.message("먼저 시뮬레이션을 실행하세요"); return false; }
    const base = CAD.safeName() + "-" + job.kind + (job.dim3 && !job.flat ? "-3d" : "");
    if (format === "vtk") CAD.download(base + ".vtk", makeVtk(job), "text/plain");
    else if (format === "csv") CAD.download(base + ".csv", makeCsv(job), "text/csv");
    else if (format === "png") {
      const bin = atob(canvas.toDataURL("image/png").split(",")[1]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      CAD.download(base + ".png", new Blob([bytes], { type: "image/png" }));
    }
    return true;
  }

  function resize() {
    if (!canvas) return;
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    if (job) drawJob(job);
  }

  function drawJob(J) {
    if (J.cfd3) CAD.cfd3dDraw(J);
    else if (J.kind === "cfd") drawCfd(J);
    else if (J.dim3) drawField3d(J);
    else drawField(J);
  }

  function init() {
    canvas = document.getElementById("sim-canvas");
    ctx = canvas.getContext("2d");
    window.addEventListener("resize", resize);
  }

  // 3D 유체(cfd3d.js)가 같이 쓰는 그리기 도구
  CAD._simCore = { drawVecSlice: drawVecSlice, sectionOutlines: sectionOutlines, sliceLabel: sliceLabel, SEQ: SEQ, DIVERGE: DIVERGE };

  Object.assign(CAD, {
    initSim: init,
    simStart: start,
    simStop: stop,
    simRunToEnd: runToEnd,
    simResize: resize,
    simJob: function () { return job; },
    simExport: exportResult,
    simVtk: function () { return job ? makeVtk(job) : null; },
    simCsv: function () { return job ? makeCsv(job) : null; },
    simSlice: function (axis, t) {
      if (!job || !job.dim3 || job.flat) return false;
      if (axis) job.slice.axis = axis;
      if (t !== undefined) job.slice.t = Math.max(0, Math.min(1, Number(t)));
      drawJob(job);
      document.dispatchEvent(new CustomEvent("sim-progress"));
      return job.view.label;
    },
    simProbe: function (x, y, z) { return job && job.cfd3 ? CAD.cfd3dProbe(job, x, y, z) : job && job.dim3 ? probe3d(job, x, y, z) : null; },
    simShow: function (show) {
      if (!job || job.kind !== "cfd") return false;
      job.show = show;
      drawJob(job);
      return true;
    },
    simSnapshot: function () { return canvas ? canvas.toDataURL("image/png") : null; },
  });
})();
