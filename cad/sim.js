// =============================================
// 시뮬레이션 (2D, 도면을 격자로 바꿔서 계산)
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
  function rasterize(g, e, fn) {
    const b = CAD.bbox(e);
    const pad = Math.max(g.dx, g.dy);
    const i0 = Math.max(0, Math.floor((b[0] - pad - g.x0) / g.dx)), i1 = Math.min(g.nx - 1, Math.ceil((b[2] + pad - g.x0) / g.dx));
    const j0 = Math.max(0, Math.floor((b[1] - pad - g.y0) / g.dy)), j1 = Math.min(g.ny - 1, Math.ceil((b[3] + pad - g.y0) / g.dy));
    const closed = CAD.isClosed(e);
    const tol = Math.max(g.dx, g.dy) * 0.75;
    let n = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const p = cellXY(g, i, j);
      if ((closed && CAD.pointInside(e, p[0], p[1])) || CAD.distance(e, p[0], p[1]) <= tol) { fn(j * g.nx + i); n++; }
    }
    return n;
  }

  // ---------- 포아송/라플라스 (전기·자기·열) ----------
  function setupField(kind, res, ambient) {
    const key = kind === "electro" ? "v" : kind === "magnet" ? "i" : "t";
    const src = S.doc.entities.filter(function (e) { return CAD.layerVisible(e) && e[key] !== undefined && e.type !== "text" && !CAD.isDim(e); });
    if (!src.length) {
      const what = { electro: "전압(v)", magnet: "전류(i)", heat: "온도(t)" }[kind];
      throw new Error("도형에 " + what + " 값을 넣어 주세요. (도형 선택 → 속성)");
    }
    const all = S.doc.entities.filter(function (e) { return CAD.layerVisible(e) && e.type !== "text" && !CAD.isDim(e); });
    const g = makeGrid(domain(all, kind), res);
    const N = g.nx * g.ny;
    const u = new Float64Array(N), fixed = new Uint8Array(N), f = new Float64Array(N);
    const bnd = kind === "heat" ? ambient : 0;
    u.fill(bnd);
    if (kind === "magnet") {
      // 전류 → 전류 밀도 (칸 수로 나눠서 총 전류가 맞게)
      src.forEach(function (e) {
        const cells = [];
        rasterize(g, e, function (k) { cells.push(k); });
        if (!cells.length) return;
        const area = cells.length * g.dx * g.dy * 1e-6; // m²
        const J = e.i / area;
        cells.forEach(function (k) { f[k] += MU0 * J; });
      });
    } else {
      src.forEach(function (e) { rasterize(g, e, function (k) { u[k] = e[key]; fixed[k] = 1; }); });
    }
    for (let i = 0; i < g.nx; i++) { fixed[i] = 1; fixed[(g.ny - 1) * g.nx + i] = 1; u[i] = bnd; u[(g.ny - 1) * g.nx + i] = bnd; }
    for (let j = 0; j < g.ny; j++) { fixed[j * g.nx] = 1; fixed[j * g.nx + g.nx - 1] = 1; u[j * g.nx] = bnd; u[j * g.nx + g.nx - 1] = bnd; }
    return { kind: kind, g: g, u: u, fixed: fixed, f: f, iter: 0, residual: Infinity, src: src, all: all, ambient: ambient };
  }

  function sorSweeps(J, n) {
    const g = J.g, u = J.u, fixed = J.fixed, f = J.f, nx = g.nx, ny = g.ny;
    const hx2 = (g.dx * 1e-3) ** 2, hy2 = (g.dy * 1e-3) ** 2; // m
    const cx = 1 / hx2, cy = 1 / hy2, cc = 2 * (cx + cy);
    const w = 2 / (1 + Math.sin(Math.PI / Math.max(nx, ny))); // 최적 완화 계수 근사
    let maxd = 0;
    for (let s = 0; s < n; s++) {
      maxd = 0;
      for (let parity = 0; parity < 2; parity++) {
        for (let j = 1; j < ny - 1; j++) {
          for (let i = 1 + ((j + parity) & 1); i < nx - 1; i += 2) {
            const k = j * nx + i;
            if (fixed[k]) continue;
            const nu = ((u[k - 1] + u[k + 1]) * cx + (u[k - nx] + u[k + nx]) * cy + f[k]) / cc;
            const d = nu - u[k];
            u[k] += w * d;
            const ad = Math.abs(d);
            if (ad > maxd) maxd = ad;
          }
        }
      }
      J.iter++;
    }
    let scale = 0;
    for (let k = 0; k < u.length; k++) scale = Math.max(scale, Math.abs(u[k] - (J.kind === "heat" ? J.ambient : 0)));
    J.residual = scale ? maxd / scale : 0;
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
    if (kind === "cfd") job = setupCfd(res, Number(params.re) || 100, params.show || "speed");
    else job = setupField(kind, res, Number(params.ambient) || 20);
    job.running = true;
    loop();
    return job;
  }

  function loop() {
    if (!job || !job.running) return;
    const t0 = performance.now();
    if (job.kind === "cfd") {
      lbmSteps(job, 8);
      while (performance.now() - t0 < 25 && !job.blown) lbmSteps(job, 4);
      drawCfd(job);
      if (job.blown) job.running = false;
    } else {
      do { sorSweeps(job, 10); } while (performance.now() - t0 < 30 && job.residual >= 1e-5);
      drawField(job);
      if (job.residual < 1e-5) job.running = false;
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
    if (job.kind === "cfd") {
      while (performance.now() - t0 < (maxMs || 4000) && job.step < 3000 && !job.blown) lbmSteps(job, 20);
      drawCfd(job);
    } else {
      while (performance.now() - t0 < (maxMs || 4000) && job.residual >= 1e-5) sorSweeps(job, 20);
      drawField(job);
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
    const base = CAD.safeName() + "-" + job.kind;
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
    if (job) { if (job.kind === "cfd") drawCfd(job); else drawField(job); }
  }

  function init() {
    canvas = document.getElementById("sim-canvas");
    ctx = canvas.getContext("2d");
    window.addEventListener("resize", resize);
  }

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
    simSnapshot: function () { return canvas ? canvas.toDataURL("image/png") : null; },
  });
})();
