// =============================================
// 3D 유체 (격자 볼츠만 D3Q19, BGK 충돌 + 스마고린스키 난류 모델)
// - 높이 있는 도형이 장애물. 왼쪽(-x)에서 바람이 일정하게 들어오고 오른쪽으로 빠져나감
// - 옆(y)은 이어 붙임. 위아래(z)는 '바닥 있음'이면 바닥=바람과 같이 움직이는 벽(풍동 이동 바닥), 천장=미끄러지는 벽, 아니면 이어 붙임
// - 항력·양력은 장애물에 부딪힌 운동량으로 계산 (Cd = Fx / (½ρU²·정면 면적))
// 격자가 고르고 칸 수가 정해져 있어서 모양·경향을 보는 용도 (정밀 해석은 VTK로 내보내 다른 프로그램에서)
// =============================================
(function () {
  const S = CAD.state;
  // 방향: 0 정지, (1,2)(3,4)... 는 서로 반대 방향 짝
  const CX = [0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0];
  const CY = [0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1];
  const CZ = [0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1];
  const W = [1 / 3, 1 / 18, 1 / 18, 1 / 18, 1 / 18, 1 / 18, 1 / 18, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36, 1 / 36];
  const OPP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17];
  const CXi = Int32Array.from(CX), CYi = Int32Array.from(CY), CZi = Int32Array.from(CZ), OPPi = Int32Array.from(OPP);
  // 위아래만 뒤집은 방향 (천장에서 미끄러지는 벽)
  const MIR = CX.map(function (cx, q) {
    for (let p = 0; p < 19; p++) if (CX[p] === cx && CY[p] === CY[q] && CZ[p] === -CZ[q]) return p;
    return q;
  });

  function feq(q, rho, ux, uy, uz) {
    const cu = 3 * (CX[q] * ux + CY[q] * uy + CZ[q] * uz);
    return W[q] * rho * (1 + cu + 0.5 * cu * cu - 1.5 * (ux * ux + uy * uy + uz * uz));
  }

  function setup(cells, Re, show, opts) {
    opts = opts || {};
    const obs = S.doc.entities.filter(function (e) {
      return CAD.layerVisible(e) && e.wall !== false && e.height > 0 && e.type !== "text" && !CAD.isDim(e);
    });
    if (!obs.length) throw new Error("3D 유체는 높이가 있는 도형이 장애물이에요. 도형을 선택해 속성에서 높이를 넣어 주세요");
    const ex = CAD.extents(obs);
    let zmin = Infinity, zmax = -Infinity;
    obs.forEach(function (e) { const z1 = e.z || 0; zmin = Math.min(zmin, z1); zmax = Math.max(zmax, z1 + e.height); });
    const w = Math.max(ex[2] - ex[0], 1e-6), d = Math.max(ex[3] - ex[1], 1e-6), hgt = zmax - zmin;
    const L = Math.max(w, d, hgt);
    const ground = opts.ground !== false && opts.ground !== "false";
    const cy = (ex[1] + ex[3]) / 2, cz = (zmin + zmax) / 2;
    const halfY = d / 2 + L * 1.8;
    const dom = [ex[0] - L * 2, cy - halfY, ground ? zmin : cz - (hgt / 2 + L * 1.8), ex[2] + L * 4, cy + halfY, ground ? zmax + L * 2 : cz + (hgt / 2 + L * 1.8)];
    const vol = (dom[3] - dom[0]) * (dom[4] - dom[1]) * (dom[5] - dom[2]);
    const h = Math.cbrt(vol / cells);
    const nx = Math.max(16, Math.round((dom[3] - dom[0]) / h)), ny = Math.max(8, Math.round((dom[4] - dom[1]) / h)), nz = Math.max(8, Math.round((dom[5] - dom[2]) / h));
    const N = nx * ny * nz, nxy = nx * ny;
    const g = { nx: nx, ny: ny, nz: nz, x0: dom[0], y0: dom[1], z0: dom[2], h: h };
    // 장애물 칸: 위에서 본 모양을 높이만큼 쌓기
    const solid = new Uint8Array(N);
    const tol = h * 0.75;
    obs.forEach(function (e) {
      const b = CAD.bbox(e), closed = CAD.isClosed(e);
      const i0 = Math.max(0, Math.floor((b[0] - h - g.x0) / h)), i1 = Math.min(nx - 1, Math.ceil((b[2] + h - g.x0) / h));
      const j0 = Math.max(0, Math.floor((b[1] - h - g.y0) / h)), j1 = Math.min(ny - 1, Math.ceil((b[3] + h - g.y0) / h));
      const z1 = e.z || 0, z2 = z1 + e.height;
      const k0 = Math.max(0, Math.round((z1 - g.z0) / h)), k1 = Math.min(nz - 1, Math.max(k0, Math.round((z2 - g.z0) / h) - 1));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = g.x0 + (i + 0.5) * h, y = g.y0 + (j + 0.5) * h;
        if ((closed && CAD.pointInside(e, x, y)) || (!closed && CAD.distance(e, x, y) <= tol)) {
          for (let k = k0; k <= k1; k++) solid[k * nxy + j * nx + i] = 1;
        }
      }
    });
    // 정면(바람 쪽에서 본) 면적 [칸²]
    let area = 0;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) if (solid[k * nxy + j * nx + i]) { area++; break; }
    }
    if (!area) throw new Error("장애물이 너무 작아 격자에 잡히지 않아요. 해상도를 높여 보세요");
    const Lc = Math.max(3, Math.sqrt(area));
    const u0 = 0.08;
    const nu = Math.max((u0 * Lc) / Re, 0.0015); // 너무 작으면 계산이 터짐 (난류 모델이 나머지를 받쳐 줌)
    const tau = 3 * nu + 0.5;
    const f = new Float32Array(N * 19), f2 = new Float32Array(N * 19);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = k * nxy + j * nx + i;
      const vy = 0.03 * u0 * Math.sin((2 * Math.PI * i) / nx); // 살짝 흔들어 대칭 깨기
      for (let q = 0; q < 19; q++) f[q * N + n] = solid[n] ? 0 : feq(q, 1, u0, vy, 0);
    }
    const fin = new Float64Array(19);
    for (let q = 0; q < 19; q++) fin[q] = feq(q, 1, u0, 0, 0);
    // 안쪽 칸(경계·장애물 옆이 아님)은 빠른 길로: 표시 0 = 빠른 길, 1 = 일반 길
    const slow = new Uint8Array(N);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const n = k * nxy + j * nx + i;
      if (i === 0 || i === nx - 1 || j === 0 || j === ny - 1 || k === 0 || k === nz - 1) { slow[n] = 1; continue; }
      for (let q = 1; q < 19; q++) if (solid[n - CX[q] - CY[q] * nx - CZ[q] * nxy]) { slow[n] = 1; break; }
    }
    // 양 끝 흡수 구간: 점성을 높여 압력파가 되튕겨 줄무늬가 남지 않게 (고른 흐름에는 영향 없음)
    const tauX = new Float64Array(nx);
    const nIn = Math.max(3, Math.round(nx * 0.06)), nOut = Math.max(4, Math.round(nx * 0.12));
    for (let i = 0; i < nx; i++) {
      const a = i < nIn ? 1 - i / nIn : i > nx - 1 - nOut ? (i - (nx - 1 - nOut)) / nOut : 0;
      tauX[i] = tau + (1 - tau) * a * a;
    }
    const midZ = ground ? Math.min(1, (cz - g.z0) / (nz * h)) : 0.5;
    return {
      kind: "cfd", cfd3: true, dim3: true, g: g, solid: solid, slow: slow, f: f, f2: f2, fin: fin, u0: u0, tau: tau, tauX: tauX,
      nu: nu, Re: (u0 * Lc) / nu, Lc: Lc, area: area, ground: ground, step: 0, fx: 0, fy: 0, fz: 0, show: show, all: obs,
      ux: new Float32Array(N), uy: new Float32Array(N), uz: new Float32Array(N), rho: new Float32Array(N).fill(1),
      slice: { axis: "z", t: ground ? Math.max(0.02, Math.min(0.98, (zmin + hgt * 0.4 - g.z0) / (nz * h))) : midZ },
    };
  }

  function steps(J, n) {
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny, N = nxy * nz;
    const solid = J.solid, fin = J.fin, ground = J.ground, tauX = J.tauX, u0 = J.u0;
    const SMAG = 18 * 0.12 * 0.12; // 18·Cs², Cs = 0.12
    const N1 = 1 * N, N2 = 2 * N, N3 = 3 * N, N4 = 4 * N, N5 = 5 * N, N6 = 6 * N, N7 = 7 * N, N8 = 8 * N, N9 = 9 * N, N10 = 10 * N, N11 = 11 * N, N12 = 12 * N, N13 = 13 * N, N14 = 14 * N, N15 = 15 * N, N16 = 16 * N, N17 = 17 * N, N18 = 18 * N;
    const ux = J.ux, uy = J.uy, uz = J.uz, rho = J.rho;
    const t = new Float64Array(19), slow = J.slow;
    const CX = CXi, CY = CYi, CZ = CZi, OPP = OPPi;
    const OFF = new Int32Array(19);
    for (let q = 0; q < 19; q++) OFF[q] = q * N - (CX[q] + CY[q] * nx + CZ[q] * nxy);
    let f = J.f, f2 = J.f2;
    for (let s = 0; s < n; s++) {
      let fx = 0, fy = 0, fz = 0, umax = 0;
      for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const c = k * nxy + j * nx + i;
        if (solid[c]) continue;
        if (i === 0) { // 들어오는 면: 일정한 바람으로 고정
          for (let q = 0; q < 19; q++) f2[q * N + c] = fin[q];
          rho[c] = 1; ux[c] = J.u0; uy[c] = 0; uz[c] = 0;
          continue;
        }
        // 흐름: 이웃 칸에서 당겨오기
        t[0] = f[c];
        if (!slow[c]) { for (let q = 1; q < 19; q++) t[q] = f[OFF[q] + c]; }
        else for (let q = 1; q < 19; q++) {
          const si = i - CX[q];
          if (si < 0) { t[q] = fin[q]; continue; } // 들어오는 쪽: 일정한 바람
          if (si >= nx) { t[q] = f[q * N + c]; continue; } // 나가는 쪽: 그대로 흘려보냄
          let sj = j - CY[q], sk = k - CZ[q], qq = q;
          if (sj < 0) sj = ny - 1; else if (sj >= ny) sj = 0;
          if (sk < 0) {
            if (ground) { t[q] = f[OPP[q] * N + c] + 6 * W[q] * CX[q] * u0; continue; } // 바닥: 바람과 같이 움직이는 벽 (풍동의 이동 바닥)
            sk = nz - 1;
          } else if (sk >= nz) {
            if (ground) { sk = k; qq = MIR[q]; } // 천장: 미끄러지는 벽 (거울 반사)
            else sk = 0;
          }
          const sc = sk * nxy + sj * nx + si;
          if (solid[sc]) {
            const o = OPP[q], v = f[o * N + c], dv = 2 * (v - W[o]);
            t[q] = v;
            // 장애물이 받는 힘 (멈춘 유체의 기준 압력은 빼서, 바닥에 붙은 물체도 지붕 압력만큼 눌리지 않게)
            fx += CX[o] * dv; fy += CY[o] * dv; fz += CZ[o] * dv;
          } else t[q] = f[qq * N + sc];
        }
        // 충돌 (BGK + 스마고린스키 난류 모델: 흐름이 급하게 변하는 곳만 점성을 조금 올려 터지지 않게)
        // (아래는 19방향을 풀어 쓴 것 — 반복문보다 2~3배 빠름)
        const a0 = t[0], a1 = t[1], a2 = t[2], a3 = t[3], a4 = t[4], a5 = t[5], a6 = t[6], a7 = t[7], a8 = t[8], a9 = t[9], a10 = t[10], a11 = t[11], a12 = t[12], a13 = t[13], a14 = t[14], a15 = t[15], a16 = t[16], a17 = t[17], a18 = t[18];
        const r = a0 + a1 + a2 + a3 + a4 + a5 + a6 + a7 + a8 + a9 + a10 + a11 + a12 + a13 + a14 + a15 + a16 + a17 + a18;
        const vx = (a1 - a2 + a7 - a8 + a9 - a10 + a11 - a12 + a13 - a14) / r, vy = (a3 - a4 + a7 - a8 - a9 + a10 + a15 - a16 + a17 - a18) / r, vz = (a5 - a6 + a11 - a12 - a13 + a14 + a15 - a16 - a17 + a18) / r;
        rho[c] = r; ux[c] = vx; uy[c] = vy; uz[c] = vz;
        const usq = 1.5 * (vx * vx + vy * vy + vz * vz);
        if (usq > umax) umax = usq;
        const w1 = r / 18, w2 = r / 36;
        const c1 = 3 * (vx), p1 = w1 * (1 + 0.5 * c1 * c1 - usq), m1 = w1 * c1, d1 = a1 + a2 - 2 * p1;
        const c3 = 3 * (vy), p3 = w1 * (1 + 0.5 * c3 * c3 - usq), m3 = w1 * c3, d3 = a3 + a4 - 2 * p3;
        const c5 = 3 * (vz), p5 = w1 * (1 + 0.5 * c5 * c5 - usq), m5 = w1 * c5, d5 = a5 + a6 - 2 * p5;
        const c7 = 3 * (vx + vy), p7 = w2 * (1 + 0.5 * c7 * c7 - usq), m7 = w2 * c7, d7 = a7 + a8 - 2 * p7;
        const c9 = 3 * (vx - vy), p9 = w2 * (1 + 0.5 * c9 * c9 - usq), m9 = w2 * c9, d9 = a9 + a10 - 2 * p9;
        const c11 = 3 * (vx + vz), p11 = w2 * (1 + 0.5 * c11 * c11 - usq), m11 = w2 * c11, d11 = a11 + a12 - 2 * p11;
        const c13 = 3 * (vx - vz), p13 = w2 * (1 + 0.5 * c13 * c13 - usq), m13 = w2 * c13, d13 = a13 + a14 - 2 * p13;
        const c15 = 3 * (vy + vz), p15 = w2 * (1 + 0.5 * c15 * c15 - usq), m15 = w2 * c15, d15 = a15 + a16 - 2 * p15;
        const c17 = 3 * (vy - vz), p17 = w2 * (1 + 0.5 * c17 * c17 - usq), m17 = w2 * c17, d17 = a17 + a18 - 2 * p17;
        const pxx = d1 + d7 + d9 + d11 + d13, pyy = d3 + d7 + d9 + d15 + d17, pzz = d5 + d11 + d13 + d15 + d17, pxy = d7 - d9, pxz = d11 - d13, pyz = d15 - d17;
        const ti = tauX[i];
        const om = 1 / (0.5 * (ti + Math.sqrt(ti * ti + SMAG * Math.sqrt(2 * (pxx * pxx + pyy * pyy + pzz * pzz + 2 * (pxy * pxy + pxz * pxz + pyz * pyz))) / r)));
        f2[c] = a0 - om * (a0 - r / 3 * (1 - usq));
        f2[N1 + c] = a1 - om * (a1 - p1 - m1); f2[N2 + c] = a2 - om * (a2 - p1 + m1);
        f2[N3 + c] = a3 - om * (a3 - p3 - m3); f2[N4 + c] = a4 - om * (a4 - p3 + m3);
        f2[N5 + c] = a5 - om * (a5 - p5 - m5); f2[N6 + c] = a6 - om * (a6 - p5 + m5);
        f2[N7 + c] = a7 - om * (a7 - p7 - m7); f2[N8 + c] = a8 - om * (a8 - p7 + m7);
        f2[N9 + c] = a9 - om * (a9 - p9 - m9); f2[N10 + c] = a10 - om * (a10 - p9 + m9);
        f2[N11 + c] = a11 - om * (a11 - p11 - m11); f2[N12 + c] = a12 - om * (a12 - p11 + m11);
        f2[N13 + c] = a13 - om * (a13 - p13 - m13); f2[N14 + c] = a14 - om * (a14 - p13 + m13);
        f2[N15 + c] = a15 - om * (a15 - p15 - m15); f2[N16 + c] = a16 - om * (a16 - p15 + m15);
        f2[N17 + c] = a17 - om * (a17 - p17 - m17); f2[N18 + c] = a18 - om * (a18 - p17 + m17);
      }
      const tmp = f; f = f2; f2 = tmp;
      J.fx = J.step ? J.fx * 0.98 + fx * 0.02 : fx;
      J.fy = J.step ? J.fy * 0.98 + fy * 0.02 : fy;
      J.fz = J.step ? J.fz * 0.98 + fz * 0.02 : fz;
      J.step++;
      if (!(umax < 0.6)) { J.blown = true; break; } // 속도가 터무니없이 커지면(또는 NaN) 멈춤
    }
    J.f = f; J.f2 = f2;
  }

  // ---------- 단면 ----------
  function slice(J) {
    const g = J.g, nx = g.nx, ny = g.ny, nz = g.nz, nxy = nx * ny, h = g.h;
    const yAxis = J.slice.axis === "y";
    const m = yAxis ? nz : ny;
    const kc = Math.max(0, Math.min((yAxis ? ny : nz) - 1, Math.floor(J.slice.t * (yAxis ? ny : nz))));
    const cval = (yAxis ? g.y0 : g.z0) + (kc + 0.5) * h;
    const at = function (i, j) { return yAxis ? j * nxy + kc * nx + i : kc * nxy + j * nx + i; };
    const g2 = { nx: nx, ny: m, x0: g.x0, y0: yAxis ? g.z0 : g.y0, dx: h, dy: h };
    const M = nx * m, u = new Float64Array(M), vx = new Float64Array(M), vy = new Float64Array(M), sol = new Uint8Array(M);
    const VB = yAxis ? J.uz : J.uy;
    for (let j = 0; j < m; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i, c = at(i, j);
      sol[p] = J.solid[c];
      if (sol[p]) continue;
      vx[p] = J.ux[c] / J.u0; vy[p] = VB[c] / J.u0;
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i;
      if (sol[p]) continue;
      if (J.show === "vort") {
        const w = i > 0 && i < nx - 1 && j > 0 && j < m - 1 ? (vy[p + 1] - vy[p - 1] - vx[p + nx] + vx[p - nx]) / 2 : 0;
        u[p] = 0.5 + w * (J.Lc / 6); // 소용돌이(단면에 수직 성분), 장애물 크기 기준
      } else if (J.show === "press") {
        u[p] = 0.5 + (((J.rho[at(i, j)] - 1) / 3) / (0.5 * J.u0 * J.u0)) * 0.4; // 압력계수 Cp
      } else u[p] = Math.hypot(vx[p], vy[p]) / 1.6;
    }
    const C = CAD._simCore;
    let label, list;
    if (yAxis) {
      label = "앞에서 본 단면 (y = " + CAD.fmt(cval) + " mm) · 가로 x, 세로 z";
      list = C.sectionOutlines(J.all, cval, nz * h);
    } else {
      label = "위에서 본 단면 (z = " + CAD.fmt(cval) + " mm)";
      list = J.all.filter(function (e) { const z1 = e.z || 0, z2 = z1 + e.height; return cval >= z1 - 1e-6 && cval <= z2 + 1e-6; });
    }
    const out = { g: g2, u: u, solid: sol, all: list, label: label, cval: cval, kc: kc };
    if (J.show !== "vort" && J.show !== "press") { out.vx = vx; out.vy = vy; }
    return out;
  }

  function draw(J) {
    const C = CAD._simCore;
    const S2 = slice(J);
    C.drawVecSlice(S2, 1, J.show === "vort" || J.show === "press" ? C.DIVERGE : C.SEQ, false);
    J.view = S2;
    C.sliceLabel("3D 유체 · " + S2.label);
  }

  function coeffs(J) {
    const q = 0.5 * J.u0 * J.u0 * J.area;
    return { cd: J.fx / q, cl: J.fz / q, cs: J.fy / q };
  }

  function stats(J) {
    const g = J.g, c = coeffs(J);
    return "3D 격자 " + g.nx + "×" + g.ny + "×" + g.nz + " · 레이놀즈수 " + CAD.fmt(J.Re) + " · " + J.step + "걸음" +
      (J.step > g.nx * 2 ? " · 항력계수 Cd≈" + c.cd.toFixed(2) + " · 양력계수 Cl≈" + c.cl.toFixed(2) + " · 옆힘계수 Cs≈" + c.cs.toFixed(2) : " · 흐름이 자리잡는 중") +
      (J.ground ? " · 바닥 있음" : "") +
      (J.blown ? " · ⚠ 계산이 불안정해요. 레이놀즈수를 낮추거나 해상도를 높이세요" : "");
  }

  // ParaView용: 고른 3D 격자 (STRUCTURED_POINTS)
  function vtk(J) {
    const g = J.g, N = g.nx * g.ny * g.nz, u0 = J.u0;
    const f = function (v) { return isFinite(v) ? Number(v.toPrecision(5)) : 0; };
    const out = ["# vtk DataFile Version 3.0", "web-cad 3D cfd result (mm, velocity/U_inf)", "ASCII", "DATASET STRUCTURED_POINTS",
      "DIMENSIONS " + g.nx + " " + g.ny + " " + g.nz, "ORIGIN " + f(g.x0 + g.h / 2) + " " + f(g.y0 + g.h / 2) + " " + f(g.z0 + g.h / 2),
      "SPACING " + f(g.h) + " " + f(g.h) + " " + f(g.h), "POINT_DATA " + N];
    const sp = new Array(N), cp = new Array(N), so = new Array(N), ve = new Array(N);
    for (let n = 0; n < N; n++) {
      const s = J.solid[n];
      so[n] = s;
      if (s) { sp[n] = 0; cp[n] = 0; ve[n] = "0 0 0"; continue; }
      const a = J.ux[n] / u0, b = J.uy[n] / u0, c = J.uz[n] / u0;
      sp[n] = f(Math.hypot(a, b, c));
      cp[n] = f(((J.rho[n] - 1) / 3) / (0.5 * u0 * u0));
      ve[n] = f(a) + " " + f(b) + " " + f(c);
    }
    out.push("SCALARS speed_ratio float 1", "LOOKUP_TABLE default", sp.join("\n"),
      "SCALARS pressure_coeff float 1", "LOOKUP_TABLE default", cp.join("\n"),
      "SCALARS solid float 1", "LOOKUP_TABLE default", so.join("\n"),
      "VECTORS velocity_ratio float", ve.join("\n"));
    return out.join("\n") + "\n";
  }

  // 지금 보고 있는 단면만 표로
  function csv(J) {
    const S2 = slice(J), y = J.slice.axis === "y", g = S2.g, u0 = J.u0;
    const nxy = J.g.nx * J.g.ny;
    const rows = ["# 3D 유체 " + S2.label + " · " + stats(J), (y ? "x_mm,z_mm," : "x_mm,y_mm,") + "speed_ratio,pressure_coeff,solid"];
    const kc = S2.kc;
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const c = y ? j * nxy + kc * J.g.nx + i : kc * nxy + j * J.g.nx + i;
      const s = J.solid[c];
      rows.push((g.x0 + (i + 0.5) * g.dx).toFixed(4) + "," + (g.y0 + (j + 0.5) * g.dy).toFixed(4) + "," +
        (s ? 0 : Number((Math.hypot(J.ux[c], J.uy[c], J.uz[c]) / u0).toPrecision(5))) + "," +
        (s ? 0 : Number((((J.rho[c] - 1) / 3) / (0.5 * u0 * u0)).toPrecision(5))) + "," + s);
    }
    return "﻿" + rows.join("\n") + "\n";
  }

  function probe(J, x, y, z) {
    const g = J.g;
    const i = Math.max(0, Math.min(g.nx - 1, Math.floor((x - g.x0) / g.h)));
    const j = Math.max(0, Math.min(g.ny - 1, Math.floor((y - g.y0) / g.h)));
    const k = Math.max(0, Math.min(g.nz - 1, Math.floor((z - g.z0) / g.h)));
    const c = k * g.nx * g.ny + j * g.nx + i;
    return { value: Math.hypot(J.ux[c], J.uy[c], J.uz[c]) / J.u0, field: [J.ux[c] / J.u0, J.uy[c] / J.u0, J.uz[c] / J.u0], solid: !!J.solid[c] };
  }

  Object.assign(CAD, {
    cfd3dSetup: setup,
    cfd3dSteps: steps,
    cfd3dDraw: draw,
    cfd3dStats: stats,
    cfd3dCoeffs: coeffs,
    cfd3dVtk: vtk,
    cfd3dCsv: csv,
    cfd3dProbe: probe,
  });
})();
