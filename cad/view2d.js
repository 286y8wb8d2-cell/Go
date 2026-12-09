// =============================================
// 2D 도면 화면: 그리기 · 확대/이동 · 점 잡기(스냅) · 그리기 도구 · 명령줄
// - 손가락 하나: 점 찍기(그리기 도구) / 화면 이동(선택 도구)
// - 손가락 둘: 확대·축소·이동,  마우스: 휠=확대, 오른쪽/가운데 끌기=이동
// - 명령줄: L(선) PL(폴리선) REC(사각형) C(원) A(호) T(글자) DIM(치수) M(이동) CO(복사)
//           RO(회전) SC(크기) MI(대칭) O(간격 띄우기) DI(거리 재기) E(지우기) Z(전체 보기)
//   좌표: 100,50(절대)  @100,0(상대)  @100<30(거리<각도)  숫자만(마지막 점에서 커서 방향으로 그 거리)
// =============================================
(function () {
  const S = CAD.state;
  const view = { cx: 0, cy: 0, scale: 2 }; // scale = 화면 픽셀 / mm
  const opts = { dyn: true, lwt: true, grid: true, gridSnap: false, osnap: true, ortho: false, polar: false, polarStep: 15, textSize: 10,
    // 점 잡기 종류: 끝점·중간점·중심·사분점·교차점·수직·접점·근처
    snaps: { end: true, mid: true, center: true, quad: true, int: true, perp: true, tan: true, near: false } };
  try { Object.assign(opts.snaps, JSON.parse(localStorage.getItem("cad-snaps") || "{}")); } catch (e) {}
  CAD.view = view;
  CAD.opts = opts;

  let canvas, ctx, W = 0, H = 0, dpr = 1;
  let cursor = null; // 화면상의 마지막 커서 (world 좌표 + 스냅 정보)
  let tool = null; // 지금 쓰는 도구 상태
  let gripDrag = null;
  let boxRect = null; // 끌어서 고르는 상자 (화면 좌표 a, b)
  let boxPending = null; // 클릭으로 시작한 상자의 첫 구석 (화면 좌표) — 두 번째 클릭에서 끝
  let mouseHover = false; // 마우스가 도면 위에 있음 (십자 커서)
  const finePointer = window.matchMedia ? window.matchMedia("(pointer: fine)") : { matches: false };
  function finishBox(b) {
    const a = boxPending;
    boxPending = null; boxRect = null;
    const hits = boxSelect(a, b);
    hits.forEach(function (id) { S.selection.add(id); });
    setPrompt(tool ? tool.prompt : "");
    CAD.changed();
    if (hits.length && tool && tool.name === "select") message(hits.length + "개 골랐어요" + (S.selection.size !== hits.length ? " (모두 " + S.selection.size + "개)" : ""));
  } // 고른 도형의 점(그립)을 끄는 중: { e, g, preview }

  // ---------- 좌표 바꾸기 ----------
  function toScreen(x, y) {
    return [W / 2 + (x - view.cx) * view.scale, H / 2 - (y - view.cy) * view.scale];
  }
  CAD.toScreen = function (x, y) { return toScreen(x, y); };
  function toWorld(sx, sy) {
    return [view.cx + (sx - W / 2) / view.scale, view.cy - (sy - H / 2) / view.scale];
  }

  function zoomExtents() {
    const ex = CAD.extents(S.doc.entities.filter(CAD.layerVisible));
    if (!ex || !W) {
      view.cx = 100; view.cy = 70; view.scale = Math.max(0.5, Math.min(W, H) / 260 || 2);
    } else {
      const w = Math.max(ex[2] - ex[0], 1), h = Math.max(ex[3] - ex[1], 1);
      view.cx = (ex[0] + ex[2]) / 2;
      view.cy = (ex[1] + ex[3]) / 2;
      view.scale = Math.min((W * 0.85) / w, (H * 0.8) / h);
    }
    draw();
  }

  function zoomAt(sx, sy, k) {
    const before = toWorld(sx, sy);
    view.scale = Math.max(1e-4, Math.min(1e5, view.scale * k));
    const after = toWorld(sx, sy);
    view.cx += before[0] - after[0];
    view.cy += before[1] - after[1];
    draw();
  }

  // ---------- 그리기 (다른 곳에서도 씀: AI에게 보낼 그림, 출력) ----------
  function gridStep(scale) {
    const target = 18 / scale; // 칸이 화면에서 18px 이상
    const p = Math.pow(10, Math.floor(Math.log10(target)));
    for (const m of [1, 2, 5, 10]) if (p * m >= target) return p * m;
    return p * 10;
  }

  function renderTo(c, w, h, v, o) {
    o = o || {};
    const tS = function (x, y) { return [w / 2 + (x - v.cx) * v.scale, h / 2 - (y - v.cy) * v.scale]; };
    c.save();
    c.fillStyle = o.bg || "#1c1d22";
    c.fillRect(0, 0, w, h);
    if (o.grid) {
      const step = gridStep(v.scale);
      const x0 = v.cx - w / 2 / v.scale, x1 = v.cx + w / 2 / v.scale;
      const y0 = v.cy - h / 2 / v.scale, y1 = v.cy + h / 2 / v.scale;
      c.lineWidth = 1;
      for (let pass = 0; pass < 2; pass++) {
        const st = pass === 0 ? step : step * 5;
        c.strokeStyle = pass === 0 ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.11)";
        c.beginPath();
        for (let x = Math.ceil(x0 / st) * st; x <= x1; x += st) {
          const s = tS(x, 0)[0];
          c.moveTo(Math.round(s) + 0.5, 0); c.lineTo(Math.round(s) + 0.5, h);
        }
        for (let y = Math.ceil(y0 / st) * st; y <= y1; y += st) {
          const s = tS(0, y)[1];
          c.moveTo(0, Math.round(s) + 0.5); c.lineTo(w, Math.round(s) + 0.5);
        }
        c.stroke();
      }
      // 원점 축
      const o0 = tS(0, 0);
      c.strokeStyle = "rgba(227,73,72,0.6)";
      c.beginPath(); c.moveTo(o0[0], o0[1]); c.lineTo(o0[0] + 40, o0[1]); c.stroke();
      c.strokeStyle = "rgba(27,175,122,0.7)";
      c.beginPath(); c.moveTo(o0[0], o0[1]); c.lineTo(o0[0], o0[1] - 40); c.stroke();
    }
    // 도면 한계(LIMITS): 용지 테두리처럼 점선
    if (o.limits && S.doc.limits && !S.doc.limitsHidden) {
      const L = S.doc.limits, a = tS(L[0], L[1]), b = tS(L[2], L[3]);
      c.strokeStyle = "rgba(127,196,255,0.55)"; c.lineWidth = 1; c.setLineDash([6, 4]);
      c.strokeRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      c.setLineDash([]);
    }
    const sel = o.selection || new Set();
    (o.entities || S.doc.entities).forEach(function (e) {
      if (!CAD.layerVisible(e)) return;
      const color = o.mono ? "#000" : CAD.layerColor(e);
      const lk = !o.mono && CAD.layerLocked(e);
      if (lk) c.globalAlpha = 0.45; // 잠긴 층은 흐리게 (오토캐드처럼)
      drawEntity(c, e, tS, v.scale, color, sel.has(e.id), o);
      if (lk) c.globalAlpha = 1;
    });
    c.restore();
  }

  // 선 종류 → 화면 점선 모양 (픽셀)
  const DASH = { continuous: [], center: [16, 4, 3, 4], hidden: [6, 4], dashed: [12, 5], phantom: [16, 4, 3, 4, 3, 4], dot: [1.5, 4] };
  CAD.DASH = DASH;

  function drawEntity(c, e, tS, scale, color, selected, o) {
    c.strokeStyle = selected ? "#ffd84d" : color;
    c.fillStyle = selected ? "#ffd84d" : color;
    c.lineWidth = selected ? 2.2 : (o && o.lineWidth) || 1.4;
    // 선 굵기 보기(LWT): mm → 화면 픽셀 (96dpi 기준)
    const lw = opts.lwt && !selected && CAD.entityLw ? CAD.entityLw(e) : 0;
    if (lw) c.lineWidth = Math.max(1, lw * 4.5) * ((o && o.lineWidth) || 1.4) / 1.4;
    c.setLineDash(selected ? [6, 4] : CAD.isDim(e) || e.type === "text" ? [] : DASH[CAD.layerLinetype(e)]);
    c.beginPath();
    switch (e.type) {
      case "line": {
        const a = tS(e.x1, e.y1), b = tS(e.x2, e.y2);
        c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
        c.stroke();
        break;
      }
      case "rect":
      case "polyline": {
        const pts = CAD.outline(e);
        pts.forEach(function (p, i) {
          const s = tS(p[0], p[1]);
          if (i) c.lineTo(s[0], s[1]); else c.moveTo(s[0], s[1]);
        });
        if (CAD.isClosed(e)) c.closePath();
        if (CAD.isClosed(e) && !selected && CAD.isPhysical(e)) {
          c.globalAlpha = 0.12; c.fill(); c.globalAlpha = 1;
        }
        c.stroke();
        break;
      }
      case "circle": {
        const s = tS(e.cx, e.cy);
        c.arc(s[0], s[1], e.r * scale, 0, Math.PI * 2);
        if (!selected && CAD.isPhysical(e)) { c.globalAlpha = 0.12; c.fill(); c.globalAlpha = 1; }
        c.stroke();
        break;
      }
      case "arc": {
        const s = tS(e.cx, e.cy);
        // 화면은 y가 아래로 → 각도 부호 반대, 시계 반대 방향 그리기
        c.arc(s[0], s[1], e.r * scale, (-e.a1 * Math.PI) / 180, (-e.a2 * Math.PI) / 180, true);
        c.stroke();
        break;
      }
      case "text": {
        const s = tS(e.x, e.y);
        const px = e.size * scale;
        const rows = CAD.textLines(e);
        if (px < 2) { rows.forEach(function (l, i) { c.fillRect(s[0], s[1] - px + i * px * 1.6, l.length * px * 0.6, Math.max(px, 1)); }); break; }
        c.font = px + "px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
        c.textBaseline = "alphabetic";
        c.save(); c.translate(s[0], s[1]);
        if (e.angle) c.rotate((-e.angle * Math.PI) / 180);
        rows.forEach(function (l, i) { c.fillText(l, 0, i * px * 1.6); });
        c.restore();
        break;
      }
      case "dim":
        drawDim(c, e, tS, scale);
        break;
      case "dimdia":
      case "dimrad":
        drawRadDim(c, e, tS, scale);
        break;
      case "image":
        if (CAD.drawImageEnt && CAD.drawImageEnt(c, e, tS, scale, selected, o)) break;
        drawPrims(c, e, tS, scale, selected, o && o.mono, o && o.bg);
        break;
      default:
        drawPrims(c, e, tS, scale, selected, o && o.mono, o && o.bg);
    }
    c.setLineDash([]);
  }

  function drawDim(c, e, tS, scale) {
    const g = CAD.dimGeometry(e);
    const p1 = tS(e.x1, e.y1), p2 = tS(e.x2, e.y2), a = tS(g.a[0], g.a[1]), b = tS(g.b[0], g.b[1]);
    // 보조선: 도형에서 조금 띄우고(ISO 0.625) 치수선 너머로 조금 더(1.25) — 글자 크기를 정했으면 그 비율로, 아니면 화면 픽셀로
    const k = e.ts ? e.ts / 2.5 : 0, exe = k ? 1.25 * k : 6 / scale, exo = k ? 0.625 * k : 3 / scale;
    function ext(p, q) {
      const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy);
      if (d < 1e-9) return null;
      const ux = dx / d, uy = dy / d, s = Math.min(exo, d * 0.5);
      return [tS(p[0] + ux * s, p[1] + uy * s), tS(q[0] + ux * exe, q[1] + uy * exe)];
    }
    c.lineWidth = 1;
    [ext([e.x1, e.y1], g.a), ext([e.x2, e.y2], g.b)].forEach(function (l) { if (l) { c.moveTo(l[0][0], l[0][1]); c.lineTo(l[1][0], l[1][1]); } });
    c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
    c.stroke();
    // 화살표
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const AL = e.as ? Math.max(3, e.as * scale) : 8;
    [[a, ang], [b, ang + Math.PI]].forEach(function (q) {
      const p = q[0], t = q[1], L = AL;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      c.lineTo(p[0] + L * Math.cos(t + 0.3), p[1] + L * Math.sin(t + 0.3));
      c.lineTo(p[0] + L * Math.cos(t - 0.3), p[1] + L * Math.sin(t - 0.3));
      c.closePath();
      c.fill();
    });
    const m = tS(g.mid[0], g.mid[1]);
    c.save();
    c.translate(m[0], m[1]);
    c.rotate((-g.angle * Math.PI) / 180);
    c.font = (e.ts ? Math.max(6, e.ts * scale) : 12) + "px -apple-system, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "bottom";
    const dl = CAD.dimLabel(e, CAD.fmt(g.len, e.dec));
    c.fillText(dl, 0, -3);
    if (e.insp) { // 검사 치수: 글자 둘레에 둥근 테두리
      const tw = c.measureText(dl).width, th = parseFloat(c.font) || 12;
      c.beginPath(); c.lineWidth = 1;
      if (c.roundRect) c.roundRect(-tw / 2 - th * 0.5, -3 - th * 1.05, tw + th, th * 1.25, th * 0.6); else c.rect(-tw / 2 - th * 0.5, -3 - th * 1.05, tw + th, th * 1.25);
      c.stroke();
    }
    c.restore();
  }

  // 새 도형(shapes.js): 선·칠·글자 조각으로 그림
  function drawPrims(c, e, tS, scale, selected, mono, bg) {
    const P = CAD.prims && CAD.prims(e);
    if (!P) return;
    const lw = c.lineWidth, dash = c.getLineDash(), col = c.strokeStyle;
    // 블록 안 도형이 저마다 색을 가지면 그 색으로
    const pc = function (x) { const k = x.color && !selected && !mono ? x.color : col; c.strokeStyle = k; c.fillStyle = k; };
    P.lines.forEach(function (l) {
      pc(l);
      c.beginPath();
      c.lineWidth = l.thin && !selected ? 1 : lw;
      c.setLineDash(l.geo ? dash : selected ? dash : []);
      l.pts.forEach(function (q, i) { const a = tS(q[0], q[1]); if (i) c.lineTo(a[0], a[1]); else c.moveTo(a[0], a[1]); });
      if (l.closed) c.closePath();
      c.stroke();
    });
    c.setLineDash([]);
    P.fills.forEach(function (f) {
      pc(f);
      if (f.bg) { c.fillStyle = mono ? "#fff" : bg || "#1c1d22"; } // 가리기(WIPEOUT): 바탕색으로 칠함
      c.beginPath();
      (f.loops || [f.pts]).forEach(function (lp) {
        lp.forEach(function (q, i) { const a = tS(q[0], q[1]); if (i) c.lineTo(a[0], a[1]); else c.moveTo(a[0], a[1]); });
        c.closePath();
      });
      if (f.loops) { c.save(); c.globalAlpha = selected ? 0.5 : 0.35; c.fill("evenodd"); c.restore(); } else c.fill();
    });
    P.texts.forEach(function (t) {
      const a = tS(t.x, t.y), px = t.size * scale;
      if (px < 2.5) return; // 너무 작으면 생략 (멀리서 볼 때)
      pc(t);
      c.save();
      c.translate(a[0], a[1]);
      if (t.angle) c.rotate((-t.angle * Math.PI) / 180);
      c.font = px + "px -apple-system, sans-serif";
      c.textBaseline = "alphabetic"; c.textAlign = "left";
      c.fillText(t.text, 0, 0);
      c.restore();
    });
  }

  function arrowHead(c, p, ang, L) {
    c.beginPath();
    c.moveTo(p[0], p[1]);
    c.lineTo(p[0] - L * Math.cos(ang - 0.3), p[1] - L * Math.sin(ang - 0.3));
    c.lineTo(p[0] - L * Math.cos(ang + 0.3), p[1] - L * Math.sin(ang + 0.3));
    c.closePath();
    c.fill();
  }

  function drawRadDim(c, e, tS, scale) {
    const g = CAD.radGeometry(e);
    const s0 = tS(g.start[0], g.start[1]), tip = tS(g.tip[0], g.tip[1]), end = tS(g.end[0], g.end[1]);
    c.lineWidth = 1;
    c.moveTo(s0[0], s0[1]); c.lineTo(end[0], end[1]);
    c.stroke();
    const ang = Math.atan2(tip[1] - s0[1], tip[0] - s0[0]);
    const AL = e.as ? Math.max(3, e.as * scale) : 8;
    arrowHead(c, tip, ang, AL);
    if (g.dia) arrowHead(c, s0, ang + Math.PI, AL);
    c.font = (e.ts ? Math.max(6, e.ts * scale) : 12) + "px -apple-system, sans-serif";
    c.textBaseline = "middle";
    c.textAlign = g.right ? "left" : "right";
    c.fillText(g.label, end[0] + (g.right ? 4 : -4), end[1]);
    c.textAlign = "left";
  }

  // ---------- 화면 그리기 ----------
  let rafPending = false;
  function draw() {
    if (rafPending || !canvas) return;
    rafPending = true;
    requestAnimationFrame(function () {
      rafPending = false;
      drawNow();
    });
  }

  function drawNow() {
    if (!canvas) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderTo(ctx, W, H, view, { grid: opts.grid, limits: true, selection: S.selection });
    if (CAD.overlay) { try { CAD.overlay(ctx, W, H); } catch (err) { /* 덧그림 실패는 무시 */ } }
    drawGrips();
    if (boxRect) {
      const a = boxRect.a, b = boxRect.b, cross = b[0] < a[0];
      ctx.save();
      ctx.fillStyle = cross ? "rgba(27,175,122,0.12)" : "rgba(42,120,214,0.15)";
      ctx.strokeStyle = cross ? "#1baf7a" : "#2a78d6";
      ctx.lineWidth = 1;
      ctx.setLineDash(cross ? [6, 4] : []);
      ctx.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      ctx.strokeRect(Math.min(a[0], b[0]) + 0.5, Math.min(a[1], b[1]) + 0.5, Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
      ctx.restore();
    }
    if (gripDrag && gripDrag.preview) {
      try { drawEntity(ctx, gripDrag.preview, toScreen, view.scale, "#7fc4ff", false, {}); } catch (err) {}
    }
    // 미리보기 (그리는 중인 도형)
    const pdef = tool && TOOLS[tool.name];
    if (tool && cursor && pdef && pdef.preview) {
      let list = [];
      try { list = [].concat(pdef.preview(tool, cursor) || []); } catch (err) {}
      list.forEach(function (e) {
        try {
          const n = e.type === "rubber" ? e : CAD.normalize(Object.assign({ layer: S.doc.current }, e));
          if (e.type === "rubber") {
            const a = toScreen(e.x1, e.y1), b = toScreen(e.x2, e.y2);
            ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.setLineDash([]);
          } else drawEntity(ctx, n, toScreen, view.scale, "#7fc4ff", false, {});
        } catch (err) {}
      });
    }
    // 마우스: 화면 끝까지 이어지는 십자 커서 (오토캐드처럼), 고르는 중이면 가운데 작은 네모
    const fullCross = mouseHover && finePointer.matches && cursor;
    if (fullCross) {
      const s0 = toScreen(cursor.x, cursor.y);
      const sel = !tool || tool.name === "select" || tool.picking;
      ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 1;
      ctx.beginPath();
      const px = Math.round(s0[0]) + 0.5, py = Math.round(s0[1]) + 0.5;
      ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.moveTo(px, 0); ctx.lineTo(px, H);
      ctx.stroke();
      if (sel) { ctx.strokeRect(px - 5, py - 5, 10, 10); }
    }
    if (boxPending && cursor) {
      // 커서 옆 안내: "반대 구석 지정 또는 [x] [y]"
      const s = toScreen(cursor.x, cursor.y), label = "반대 구석 지정 또는", vx = CAD.fmt(cursor.x), vy = CAD.fmt(cursor.y);
      ctx.font = "12px -apple-system, sans-serif";
      const w1 = ctx.measureText(label).width + 12, w2 = Math.max(54, ctx.measureText(vx).width + 14), w3 = Math.max(54, ctx.measureText(vy).width + 14);
      let x0 = s[0] + 20, y0 = s[1] + 20;
      if (x0 + w1 + w2 + w3 + 8 > W) x0 = s[0] - 20 - (w1 + w2 + w3 + 8);
      if (y0 + 22 > H) y0 = s[1] - 42;
      ctx.fillStyle = "rgba(40,43,50,0.95)"; ctx.fillRect(x0, y0, w1, 22);
      ctx.fillStyle = "#2a78d6"; ctx.fillRect(x0 + w1 + 4, y0, w2, 22);
      ctx.fillStyle = "rgba(240,242,245,0.95)"; ctx.fillRect(x0 + w1 + w2 + 8, y0, w3, 22);
      ctx.fillStyle = "#e8eaed"; ctx.fillText(label, x0 + 6, y0 + 15);
      ctx.fillStyle = "#fff"; ctx.fillText(vx, x0 + w1 + 11, y0 + 15);
      ctx.fillStyle = "#111"; ctx.fillText(vy, x0 + w1 + w2 + 15, y0 + 15);
    }
    // 커서·스냅 표시
    if (cursor && tool && (tool.name !== "select" || gripDrag) && !tool.picking) {
      const s = toScreen(cursor.x, cursor.y);
      if (!fullCross) {
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(s[0] - 18, s[1]); ctx.lineTo(s[0] + 18, s[1]);
        ctx.moveTo(s[0], s[1] - 18); ctx.lineTo(s[0], s[1] + 18);
        ctx.stroke();
      }
      if (cursor.snap) {
        ctx.strokeStyle = "#1baf7a"; ctx.lineWidth = 2;
        ctx.beginPath();
        const k = cursor.snap;
        if (k === "center") ctx.arc(s[0], s[1], 7, 0, Math.PI * 2);
        else if (k === "mid") { ctx.moveTo(s[0], s[1] - 8); ctx.lineTo(s[0] + 8, s[1] + 6); ctx.lineTo(s[0] - 8, s[1] + 6); ctx.closePath(); }
        else if (k === "int") { ctx.moveTo(s[0] - 7, s[1] - 7); ctx.lineTo(s[0] + 7, s[1] + 7); ctx.moveTo(s[0] + 7, s[1] - 7); ctx.lineTo(s[0] - 7, s[1] + 7); }
        else if (k === "quad") { ctx.moveTo(s[0], s[1] - 8); ctx.lineTo(s[0] + 8, s[1]); ctx.lineTo(s[0], s[1] + 8); ctx.lineTo(s[0] - 8, s[1]); ctx.closePath(); }
        else if (k === "perp") { ctx.moveTo(s[0] - 7, s[1] + 7); ctx.lineTo(s[0] + 7, s[1] + 7); ctx.moveTo(s[0] - 7, s[1] + 7); ctx.lineTo(s[0] - 7, s[1] - 7); ctx.moveTo(s[0] - 7, s[1]); ctx.lineTo(s[0], s[1]); ctx.lineTo(s[0], s[1] + 7); }
        else if (k === "tan") { ctx.arc(s[0], s[1] + 2, 6, 0, Math.PI * 2); ctx.moveTo(s[0] - 9, s[1] - 4); ctx.lineTo(s[0] + 9, s[1] - 4); }
        else if (k === "near") { ctx.moveTo(s[0] - 6, s[1] - 6); ctx.lineTo(s[0] + 6, s[1] - 6); ctx.lineTo(s[0] - 6, s[1] + 6); ctx.lineTo(s[0] + 6, s[1] + 6); ctx.closePath(); }
        else ctx.rect(s[0] - 6, s[1] - 6, 12, 12);
        ctx.stroke();
        const names = { end: "끝점", mid: "중간점", center: "중심", quad: "사분점", int: "교차점", perp: "수직", tan: "접점", near: "근처" };
        ctx.fillStyle = "#1baf7a"; ctx.font = "11px sans-serif"; ctx.fillText(names[k] || "", s[0] + 10, s[1] - 10);
      }
      // 동적 입력: 커서 옆에 길이·각도
      const lp = lastPoint();
      if (lp && !cursor.track && opts.dyn) {
        const L = Math.hypot(cursor.x - lp[0], cursor.y - lp[1]), A = (Math.atan2(cursor.y - lp[1], cursor.x - lp[0]) * 180) / Math.PI;
        const t = CAD.fmt(L) + " < " + CAD.fmt(A) + "°";
        ctx.font = "12px sans-serif";
        const tw = ctx.measureText(t).width;
        ctx.fillStyle = "rgba(20,22,28,0.85)"; ctx.fillRect(s[0] + 14, s[1] + 8, tw + 10, 18);
        ctx.fillStyle = "#cfe6ff"; ctx.fillText(t, s[0] + 19, s[1] + 21);
      }
      if (cursor.track) {
        // 극좌표 추적선
        const a = toScreen(cursor.track.from[0], cursor.track.from[1]), L = Math.max(W, H) * 2;
        ctx.strokeStyle = "rgba(127,196,255,0.6)"; ctx.setLineDash([2, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(a[0] + Math.cos(cursor.track.ang) * L, a[1] - Math.sin(cursor.track.ang) * L); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = "#7fc4ff"; ctx.font = "11px sans-serif";
        ctx.fillText("극좌표 " + CAD.fmt((cursor.track.ang * 180) / Math.PI) + "°", s[0] + 10, s[1] + 18);
      }
    }
  }

  // ---------- 점 잡기 ----------
  function resolve(sx, sy, raw) {
    let w = toWorld(sx, sy);
    const res = { x: w[0], y: w[1], snap: null };
    if (raw) return res;
    const last = lastPoint();
    if (opts.osnap) {
      const best = findSnap(sx, sy, w, last);
      if (best) return { x: best.x, y: best.y, snap: best.kind };
    }
    // 극좌표 추적: 마지막 점에서 정해진 각도(15°·30°…) 근처면 그 방향 위로
    if (opts.polar && last && !opts.ortho) {
      const ang = Math.atan2(res.y - last[1], res.x - last[0]), d = Math.hypot(res.x - last[0], res.y - last[1]);
      const st = (opts.polarStep * Math.PI) / 180, a2 = Math.round(ang / st) * st;
      if (d * view.scale > 10 && Math.abs(ang - a2) * d * view.scale < 10) {
        const k = d * Math.cos(ang - a2);
        return { x: last[0] + k * Math.cos(a2), y: last[1] + k * Math.sin(a2), snap: null, track: { from: last, ang: a2 } };
      }
    }
    if (opts.ortho && last) {
      if (Math.abs(res.x - last[0]) > Math.abs(res.y - last[1])) res.y = last[1];
      else res.x = last[0];
    }
    if (opts.gridSnap) {
      const st = gridStep(view.scale);
      if (!(opts.ortho && last) || res.y === last[1]) res.x = Math.round(res.x / st) * st;
      if (!(opts.ortho && last) || res.x === last[0]) res.y = Math.round(res.y / st) * st;
    }
    return res;
  }

  // 커서 근처(화면 14px)에서 가장 알맞은 점 잡기
  function findSnap(sx, sy, w, last) {
    const K = opts.snaps, tolW = 14 / view.scale;
    let best = null, bd = 14;
    function consider(x, y, kind, penalty) {
      const s = toScreen(x, y), d = Math.hypot(s[0] - sx, s[1] - sy) + (penalty || 0);
      if (d < bd) { bd = d; best = { x: x, y: y, kind: kind }; }
    }
    // 커서 근처의 도형만
    const near = S.doc.entities.filter(function (e) {
      if (!CAD.layerVisible(e) || (gripDrag && gripDrag.e === e)) return false;
      const b = CAD.bbox(e);
      return b && w[0] >= b[0] - tolW && w[0] <= b[2] + tolW && w[1] >= b[1] - tolW && w[1] <= b[3] + tolW;
    });
    near.forEach(function (e) {
      CAD.snapPoints(e).forEach(function (p) { if (K[p.kind] !== false) consider(p.x, p.y, p.kind); });
    });
    if (tool && tool.pts) tool.pts.forEach(function (p) { if (K.end) consider(p[0], p[1], "end"); });
    if (!CAD.pathOf) return best;
    const paths = near.slice(0, 40).map(function (e) { return e.type === "text" || CAD.isDim(e) ? null : CAD.pathOf(e); }).filter(Boolean);
    // 교차점
    if (K.int) for (let i = 0; i < paths.length; i++) for (let j = i + 1; j < paths.length; j++) {
      CAD.pathHits(paths[i], paths[j]).forEach(function (h) { consider(h.p[0], h.p[1], "int"); });
    }
    paths.forEach(function (P) {
      P.segs.forEach(function (g) {
        if (last && K.perp) {
          // 마지막 점에서 이 선(원)에 수직으로 내린 발
          if (g.k === "L") {
            const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], L2 = dx * dx + dy * dy;
            if (L2 > 0) {
              const u = ((last[0] - g.a[0]) * dx + (last[1] - g.a[1]) * dy) / L2;
              if (u > -1e-9 && u < 1 + 1e-9) consider(g.a[0] + dx * u, g.a[1] + dy * u, "perp", 1);
            }
          } else {
            const t = Math.atan2(last[1] - g.cy, last[0] - g.cx);
            [t, t + Math.PI].forEach(function (a) { consider(g.cx + g.r * Math.cos(a), g.cy + g.r * Math.sin(a), "perp", 1); });
          }
        }
        if (last && K.tan && g.k === "A") {
          // 마지막 점에서 원에 닿는 접선의 접점
          const dx = last[0] - g.cx, dy = last[1] - g.cy, d = Math.hypot(dx, dy);
          if (d > g.r) {
            const base = Math.atan2(dy, dx), off = Math.acos(g.r / d);
            [base + off, base - off].forEach(function (a) { consider(g.cx + g.r * Math.cos(a), g.cy + g.r * Math.sin(a), "tan", 1); });
          }
        }
      });
      if (K.near) { const q = CAD.pathPoint(P, CAD.pathProject(P, w)); if (q) consider(q[0], q[1], "near", 4); }
    });
    return best;
  }

  function lastPoint() {
    if (gripDrag) {
      const k = gripDrag.g.k, e = gripDrag.e;
      if (k === "p1" && e.x2 !== undefined) return [e.x2, e.y2];
      if (k === "p2") return [e.x1, e.y1];
      return [gripDrag.g.x, gripDrag.g.y];
    }
    return tool && tool.pts && tool.pts.length ? tool.pts[tool.pts.length - 1] : null;
  }

  // 화면 안 한 점에서 가장 가까운 도형 (14px 안)
  function pick(sx, sy) {
    const w = toWorld(sx, sy);
    const tol = 14 / view.scale;
    let best = null, bd = tol;
    for (let i = S.doc.entities.length - 1; i >= 0; i--) {
      const e = S.doc.entities[i];
      if (!CAD.layerVisible(e) || CAD.layerLocked(e)) continue; // 잠긴 층은 고를 수 없음
      let d = CAD.distance(e, w[0], w[1]);
      // 속이 칠해진 도형(높이·해석 값 있음)은 안쪽을 눌러도 잡히지만, 선 가까이 누른 다른 도형이 우선
      if (d > tol && CAD.isClosed(e) && CAD.pointInside(e, w[0], w[1]) && CAD.isPhysical(e)) d = tol * 0.99;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ---------- 그립 (고른 도형의 파란 점을 끌어서 고치기) ----------
  function gripsOf(e) {
    const out = [];
    function g(x, y, k) { out.push({ x: x, y: y, k: k }); }
    switch (e.type) {
      case "line": g(e.x1, e.y1, "p1"); g(e.x2, e.y2, "p2"); g((e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2, "move"); break;
      case "rect": CAD.outline(e).forEach(function (q, i) { g(q[0], q[1], "c" + i); }); g(e.x + e.w / 2, e.y + e.h / 2, "move"); break;
      case "circle": g(e.cx, e.cy, "move"); [0, 90, 180, 270].forEach(function (a) { const t = (a * Math.PI) / 180; g(e.cx + e.r * Math.cos(t), e.cy + e.r * Math.sin(t), "r"); }); break;
      case "arc": {
        const q = CAD.outline(e, 2);
        g(e.cx, e.cy, "move"); g(q[0][0], q[0][1], "a1"); g(q[2][0], q[2][1], "a2"); g(q[1][0], q[1][1], "r");
        break;
      }
      case "polyline": e.pts.forEach(function (q, i) { g(q[0], q[1], "v" + i); }); break;
      case "dim": {
        const G = CAD.dimGeometry ? CAD.dimGeometry(e) : null;
        g(e.x1, e.y1, "p1"); g(e.x2, e.y2, "p2");
        if (G) g(G.mid[0], G.mid[1], "off");
        break;
      }
      case "text": g(e.x, e.y, "move"); break;
      default: {
        const sp = CAD.snapPoints(e)[0] || (e.cx !== undefined ? { x: e.cx, y: e.cy } : e.x !== undefined ? { x: e.x, y: e.y } : null);
        if (sp) g(sp.x, sp.y, "move");
      }
    }
    return out;
  }
  function applyGrip(e, gr, p) {
    const c = JSON.parse(JSON.stringify(e));
    const k = gr.k;
    if (k === "move") CAD.move([c], p[0] - gr.x, p[1] - gr.y);
    else if (k === "p1") { c.x1 = p[0]; c.y1 = p[1]; }
    else if (k === "p2") { c.x2 = p[0]; c.y2 = p[1]; }
    else if (k[0] === "c" && c.type === "rect") {
      const o = CAD.outline(e)[(Number(k[1]) + 2) % 4];
      c.x = o[0]; c.y = o[1]; c.w = p[0] - o[0]; c.h = p[1] - o[1];
    } else if (k === "r") c.r = Math.max(1e-6, Math.hypot(p[0] - c.cx, p[1] - c.cy));
    else if (k === "a1" || k === "a2") c[k] = (Math.atan2(p[1] - c.cy, p[0] - c.cx) * 180) / Math.PI;
    else if (k[0] === "v") c.pts[Number(k.slice(1))] = [p[0], p[1]];
    else if (k === "off") c.off = dimFrom([c.x1, c.y1], [c.x2, c.y2], p).off;
    return CAD.normalize(Object.assign(c, { layer: e.layer }));
  }
  function gripAt(sx, sy) {
    if (!tool || tool.name !== "select" || !S.selection.size || S.selection.size > 30) return null;
    let best = null, bd = 12;
    selected().forEach(function (e) {
      gripsOf(e).forEach(function (gr) {
        const s = toScreen(gr.x, gr.y), d = Math.hypot(s[0] - sx, s[1] - sy);
        if (d < bd) { bd = d; best = { e: e, g: gr }; }
      });
    });
    return best;
  }
  function drawGrips() {
    if (!tool || tool.name !== "select" || !S.selection.size || S.selection.size > 30) return;
    ctx.fillStyle = "#2a78d6"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1;
    selected().forEach(function (e) {
      gripsOf(e).forEach(function (gr) {
        const s = toScreen(gr.x, gr.y);
        ctx.fillRect(s[0] - 4, s[1] - 4, 8, 8); ctx.strokeRect(s[0] - 4, s[1] - 4, 8, 8);
      });
    });
  }

  // ---------- 도구 ----------
  function selected() {
    return S.doc.entities.filter(function (e) { return S.selection.has(e.id); });
  }

  function setPrompt(text) {
    const el = document.getElementById("cad-prompt");
    if (el) el.textContent = text;
  }
  function message(text) {
    const el = document.getElementById("cad-message");
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
    clearTimeout(message.t);
    if (text) message.t = setTimeout(function () { el.hidden = true; }, 3500);
  }
  CAD.message = message;

  function threePointArc(p1, p2, p3) {
    const ax = p1[0], ay = p1[1], bx = p2[0], by = p2[1], cx = p3[0], cy = p3[1];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-9) return null;
    const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    const r = Math.hypot(ax - ux, ay - uy);
    const ang = function (p) { return (Math.atan2(p[1] - uy, p[0] - ux) * 180) / Math.PI; };
    let a1 = ang(p1), a2 = ang(p3);
    // 가운데 점이 반시계 방향 쪽에 있는지 확인
    const norm = function (a) { a %= 360; return a < 0 ? a + 360 : a; };
    const ccw = norm(ang(p2) - a1) < norm(a2 - a1);
    if (!ccw) { const t = a1; a1 = a2; a2 = t; }
    return { type: "arc", cx: ux, cy: uy, r: r, a1: a1, a2: a2 };
  }

  function needSelection(t) {
    if (S.selection.size) return false;
    t.picking = true;
    return true;
  }

  // 도구 목록: 각 도구는 start()로 상태를 만들고 point(p)/number(n)/finish()로 진행
  const TOOLS = {
    select: { label: "선택", start: function () { return { name: "select", prompt: "도형을 눌러 선택 (다시 누르면 해제)" }; } },
    line: {
      label: "선", alias: ["L", "LINE"],
      start: function () { return { name: "line", pts: [], prompt: "첫 점" }; },
      point: function (t, p) {
        if (t.pts.length) CAD.add({ type: "line", x1: t.pts[t.pts.length - 1][0], y1: t.pts[t.pts.length - 1][1], x2: p[0], y2: p[1] });
        t.pts.push(p);
        t.prompt = "다음 점 (끝내려면 확인, 되돌리기 U)";
      },
      preview: function (t, c) {
        const l = t.pts[t.pts.length - 1];
        return l ? { type: "line", x1: l[0], y1: l[1], x2: c.x, y2: c.y } : null;
      },
    },
    pline: {
      label: "폴리선", alias: ["PL", "PLINE", "POLYLINE"],
      start: function () { return { name: "pline", pts: [], prompt: "첫 점" }; },
      point: function (t, p) {
        if (t.pts.length > 2 && Math.hypot(p[0] - t.pts[0][0], p[1] - t.pts[0][1]) < 1e-9) return finishPline(t, true);
        t.pts.push(p);
        t.prompt = "다음 점 (확인=끝, C=닫기, U=되돌리기)";
      },
      preview: function (t, c) {
        if (!t.pts.length) return null;
        return { type: "polyline", pts: t.pts.concat([[c.x, c.y]]) };
      },
      finish: function (t) { finishPline(t, false); },
      keyword: function (t, k) { if (k === "C") { finishPline(t, true); return true; } return false; },
    },
    rect: {
      label: "사각형", alias: ["REC", "RECT", "RECTANG"],
      start: function () { return { name: "rect", pts: [], prompt: "첫 모서리" }; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "반대 모서리 (또는 @가로,세로)"; return; }
        const a = t.pts[0];
        CAD.add({ type: "rect", x: a[0], y: a[1], w: p[0] - a[0], h: p[1] - a[1] });
        restart(t);
      },
      preview: function (t, c) {
        const a = t.pts[0];
        return a ? { type: "rect", x: a[0], y: a[1], w: c.x - a[0], h: c.y - a[1] } : null;
      },
    },
    circle: {
      label: "원", alias: ["C", "CIRCLE"],
      start: function () { return { name: "circle", pts: [], prompt: "중심점" }; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "원 위의 점 (또는 반지름 숫자)"; return; }
        const c = t.pts[0];
        const r = Math.hypot(p[0] - c[0], p[1] - c[1]);
        if (r > 0) CAD.add({ type: "circle", cx: c[0], cy: c[1], r: r });
        restart(t);
      },
      number: function (t, n) {
        if (!t.pts.length || !(n > 0)) return false;
        CAD.add({ type: "circle", cx: t.pts[0][0], cy: t.pts[0][1], r: n });
        restart(t);
        return true;
      },
      preview: function (t, c) {
        const a = t.pts[0];
        if (!a) return null;
        const r = Math.hypot(c.x - a[0], c.y - a[1]);
        return r > 0 ? [{ type: "circle", cx: a[0], cy: a[1], r: r }, { type: "rubber", x1: a[0], y1: a[1], x2: c.x, y2: c.y }] : null;
      },
    },
    arc: {
      label: "호", alias: ["A", "ARC"],
      start: function () { return { name: "arc", pts: [], prompt: "시작점" }; },
      point: function (t, p) {
        t.pts.push(p);
        if (t.pts.length === 1) t.prompt = "호 위의 가운데 점";
        else if (t.pts.length === 2) t.prompt = "끝점";
        else {
          const a = threePointArc(t.pts[0], t.pts[1], t.pts[2]);
          if (a) CAD.add(a); else message("세 점이 한 줄 위에 있어요");
          restart(t);
        }
      },
      preview: function (t, c) {
        if (t.pts.length === 1) return { type: "line", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y };
        if (t.pts.length === 2) return threePointArc(t.pts[0], t.pts[1], [c.x, c.y]);
        return null;
      },
    },
    text: {
      label: "글자", alias: ["T", "TEXT", "DT", "MT"],
      start: function () { return { name: "text", pts: [], prompt: "글자를 넣을 점" }; },
      point: function (t, p) {
        const s = window.prompt("글자 내용", "");
        if (s) CAD.add({ type: "text", x: p[0], y: p[1], text: s, size: opts.textSize });
      },
    },
    dim: {
      label: "치수", alias: ["DIM", "DLI", "DAL"],
      start: function () { return { name: "dim", pts: [], prompt: "첫 점" }; },
      point: function (t, p) {
        t.pts.push(p);
        if (t.pts.length === 1) { t.prompt = "둘째 점"; return; }
        if (t.pts.length === 2) { t.prompt = "치수선 위치"; return; }
        CAD.add(dimFrom(t.pts[0], t.pts[1], p));
        restart(t);
      },
      preview: function (t, c) {
        if (t.pts.length === 1) return { type: "rubber", x1: t.pts[0][0], y1: t.pts[0][1], x2: c.x, y2: c.y };
        if (t.pts.length === 2) return dimFrom(t.pts[0], t.pts[1], [c.x, c.y]);
        return null;
      },
    },
    move: makeXform("move", "이동", ["M", "MOVE"], false),
    copy: makeXform("copy", "복사", ["CO", "CP", "COPY"], true),
    rotate: {
      label: "회전", alias: ["RO", "ROTATE"],
      start: function () { const t = { name: "rotate", pts: [], prompt: "기준점" }; if (needSelection(t)) t.prompt = "회전할 도형을 누르고 확인"; return t; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "각도 숫자(반시계 +) 또는 방향 점"; return; }
        const b = t.pts[0];
        doRotate(b, (Math.atan2(p[1] - b[1], p[0] - b[0]) * 180) / Math.PI, t);
      },
      number: function (t, n) { if (!t.pts.length) return false; doRotate(t.pts[0], n, t); return true; },
      preview: function (t, c) {
        if (!t.pts.length) return null;
        const b = t.pts[0];
        const list = selected().map(function (e) { return JSON.parse(JSON.stringify(e)); });
        CAD.rotate(list, b[0], b[1], (Math.atan2(c.y - b[1], c.x - b[0]) * 180) / Math.PI);
        return list.concat([{ type: "rubber", x1: b[0], y1: b[1], x2: c.x, y2: c.y }]);
      },
    },
    scale: {
      label: "크기", alias: ["SC", "SCALE"],
      start: function () { const t = { name: "scale", pts: [], prompt: "기준점" }; if (needSelection(t)) t.prompt = "크기를 바꿀 도형을 누르고 확인"; return t; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "배율 숫자 (예: 2 = 두 배, 0.5 = 절반)"; }
      },
      number: function (t, n) {
        if (!t.pts.length || !(n > 0)) return false;
        CAD.checkpoint();
        CAD.scaleBy(selected(), t.pts[0][0], t.pts[0][1], n);
        CAD.changed();
        endTool();
        return true;
      },
    },
    mirror: {
      label: "대칭", alias: ["MI", "MIRROR"],
      start: function () { const t = { name: "mirror", pts: [], prompt: "대칭선 첫 점" }; if (needSelection(t)) t.prompt = "대칭할 도형을 누르고 확인"; return t; },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "대칭선 둘째 점 (원본은 남김)"; return; }
        const a = t.pts[0];
        CAD.checkpoint();
        const copies = selected().map(CAD.clone);
        CAD.mirror(copies, a[0], a[1], p[0], p[1]);
        copies.forEach(function (e) { S.doc.entities.push(e); });
        S.selection = new Set(copies.map(function (e) { return e.id; }));
        CAD.changed();
        endTool();
      },
      preview: function (t, c) {
        if (!t.pts.length) return null;
        const a = t.pts[0];
        const list = selected().map(function (e) { return JSON.parse(JSON.stringify(e)); });
        CAD.mirror(list, a[0], a[1], c.x, c.y);
        return list.concat([{ type: "rubber", x1: a[0], y1: a[1], x2: c.x, y2: c.y }]);
      },
    },
    offset: {
      label: "간격띄우기", alias: ["O", "OFFSET"],
      start: function () { return { name: "offset", prompt: "간격 거리 숫자", dist: null }; },
      number: function (t, n) {
        if (!(n > 0)) return false;
        t.dist = n; t.target = null; t.prompt = "띄울 도형을 누르세요 (선·원·호·사각형)";
        return true;
      },
      point: function (t, p, sx, sy) {
        if (t.dist == null) { message("먼저 거리를 숫자로 입력하세요"); return; }
        if (!t.target) {
          const e = pick(sx, sy);
          if (!e || ["line", "circle", "arc", "rect", "polyline"].indexOf(e.type) < 0) { message("선·원·호·사각형·폴리선을 눌러 주세요"); return; }
          t.target = e; S.selection = new Set([e.id]); t.prompt = "어느 쪽으로? (그쪽을 누르세요)";
          return;
        }
        const n = offsetEntity(t.target, t.dist, p);
        if (n) CAD.add(n); else message("이 방향으로는 만들 수 없어요");
        t.target = null; S.selection.clear(); t.prompt = "띄울 도형을 누르세요 (끝내려면 확인)";
      },
    },
    fillet: {
      label: "모깎기", alias: ["F", "FILLET"],
      start: function () { return { name: "fillet", r: lastFillet, all: false, first: null, prompt: filletPrompt(lastFillet, false) }; },
      number: function (t, n) {
        if (!(n >= 0)) return false;
        t.r = lastFillet = n; t.prompt = filletPrompt(n, t.all);
        return true;
      },
      keyword: function (t, up) {
        if (up === "P" || up === "모두" || up === "ALL") { t.all = !t.all; t.prompt = filletPrompt(t.r, t.all); return true; }
        return false;
      },
      point: function (t, p, sx, sy) {
        const e = pick(sx, sy);
        if (!e) { message("선·사각형·폴리선을 눌러 주세요"); return; }
        if (e.type === "rect" || e.type === "polyline") {
          if (!(t.r > 0)) { message("반지름을 숫자로 입력하세요"); return; }
          CAD.checkpoint();
          if (t.all) {
            const c = CAD.filletAll(e, t.r);
            if (!c) { message("둥글게 할 수 있는 꼭짓점이 없어요 (반지름이 너무 큰지 확인)"); return; }
            message(c + "개 꼭짓점을 R" + CAD.fmt(t.r) + "로 둥글게 했어요");
          } else {
            const work = JSON.parse(JSON.stringify(e));
            CAD.toPolyline(work);
            let bi = -1, bd = Infinity;
            work.pts.forEach(function (q, i) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bi = i; } });
            const res = CAD.filletVertex(work, bi, t.r);
            if (res !== true) { message(res); return; }
            Object.keys(e).forEach(function (k) { if (k !== "id") delete e[k]; });
            Object.assign(e, work, { id: e.id });
          }
          CAD.changed();
          return;
        }
        if (e.type !== "line") { message("선·사각형·폴리선만 모깎기할 수 있어요"); return; }
        if (!t.first) { t.first = { e: e, p: p }; S.selection = new Set([e.id]); t.prompt = "둘째 선을 누르세요 (남길 쪽)"; return; }
        if (t.first.e === e) { message("다른 선을 눌러 주세요"); return; }
        const a = JSON.parse(JSON.stringify(t.first.e)), b = JSON.parse(JSON.stringify(e));
        const arc = CAD.filletLines(a, b, t.r || 0, t.first.p, p);
        if (typeof arc === "string") { message(arc); return; }
        CAD.checkpoint();
        Object.assign(t.first.e, a); Object.assign(e, b);
        if (arc) CAD.add(arc, true); else CAD.changed();
        t.first = null; S.selection.clear(); t.prompt = filletPrompt(t.r, t.all);
      },
    },
    join: {
      label: "합치기", alias: ["J", "JOIN", "PE", "PEDIT"],
      start: function () {
        const t = { name: "join", prompt: "합칠 선·호를 누르고 확인 (끝이 맞닿아야 함)" };
        if (S.selection.size) { t.pending = true; }
        else t.picking = true;
        return t;
      },
      afterPick: function () { return doJoin(); },
    },
    dimr: {
      label: "Ø치수", alias: ["DDI", "DIMDIA", "DRA", "DIMRAD", "DIA"],
      start: function () { return { name: "dimr", prompt: "원이나 호를 누르세요 (누른 쪽으로 지시선)" }; },
      point: function (t, p, sx, sy) {
        const e = pick(sx, sy);
        if (!e || (e.type !== "circle" && e.type !== "arc")) { message("원이나 호를 눌러 주세요"); return; }
        const ang = (Math.atan2(p[1] - e.cy, p[0] - e.cx) * 180) / Math.PI;
        CAD.add({ type: e.type === "circle" ? "dimdia" : "dimrad", cx: e.cx, cy: e.cy, r: e.r, ang: Math.round(ang), layer: dimLayer() });
      },
    },
    dist: {
      label: "거리", alias: ["DI", "DIST", "MEA"],
      start: function () { return { name: "dist", pts: [], prompt: "첫 점" }; },
      point: function (t, p) {
        t.pts.push(p);
        if (t.pts.length === 1) { t.prompt = "둘째 점"; return; }
        const a = t.pts[0];
        const d = Math.hypot(p[0] - a[0], p[1] - a[1]);
        const ang = (Math.atan2(p[1] - a[1], p[0] - a[0]) * 180) / Math.PI;
        message("거리 " + CAD.fmt(d) + " mm · 각도 " + CAD.fmt(ang) + "° · Δx " + CAD.fmt(p[0] - a[0]) + " · Δy " + CAD.fmt(p[1] - a[1]));
        t.pts = []; t.prompt = "첫 점";
      },
      preview: function (t, c) {
        const a = t.pts[0];
        return a ? { type: "rubber", x1: a[0], y1: a[1], x2: c.x, y2: c.y } : null;
      },
    },
  };
  CAD.TOOLS = TOOLS;
  // 다른 파일(edit.js 등)이 도구를 만들 때 쓰는 것들
  CAD._v2d = {
    pick: function (sx, sy) { return pick(sx, sy); },
    restart: function (t) { restart(t); },
    endTool: function () { endTool(); },
    setPrompt: function (s) { setPrompt(s); },
    selected: function () { return selected(); },
    dimLayer: function () { return dimLayer(); },
    toScreen: function (x, y) { return toScreen(x, y); },
    scale: function () { return view.scale; },
  };

  // 치수는 "치수" 층이 있으면 거기에
  function dimLayer() {
    const o = S.doc.dimLayer; // 리본 "치수 층": "*" = 현재 층, 이름 = 그 층
    if (o === "*") return S.doc.current;
    if (o && CAD.layerByName(o)) return o;
    return CAD.layerByName("치수") ? "치수" : S.doc.current;
  }

  function dimFrom(a, b, p) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const off = ((p[0] - a[0]) * -dy + (p[1] - a[1]) * dx) / len;
    return { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], off: off, layer: dimLayer() };
  }

  let lastFillet = 5;
  function filletPrompt(r, all) {
    return "R" + CAD.fmt(r) + (all ? " · 모든 꼭짓점" : "") + " — 꼭짓점이나 선 두 개를 누르세요 (숫자=반지름, P=" + (all ? "한 꼭짓점씩" : "모든 꼭짓점") + ")";
  }
  function doJoin() {
    const list = selected();
    const res = CAD.joinEntities(list);
    if (!res.length) { message("끝이 맞닿은 선·호를 2개 이상 골라 주세요"); return false; }
    CAD.checkpoint();
    const gone = new Set();
    res.forEach(function (r) { r.used.forEach(function (id) { gone.add(id); }); });
    S.doc.entities = S.doc.entities.filter(function (e) { return !gone.has(e.id); });
    const made = res.map(function (r) { const e = CAD.normalize(r.poly); e.layer = r.poly.layer; e.id = S.doc.nextId++; S.doc.entities.push(e); return e; });
    S.selection = new Set(made.map(function (e) { return e.id; }));
    message(made.map(function (e) { return (e.closed ? "닫힌 " : "") + "폴리선(" + e.pts.length + "점)"; }).join(", ") + "으로 합쳤어요" + (made.some(function (e) { return e.closed; }) ? " — 높이를 넣으면 입체가 돼요" : ""));
    CAD.changed();
    endTool();
    return true;
  }

  function finishPline(t, closed) {
    if (t.pts.length >= 2) CAD.add({ type: "polyline", pts: t.pts, closed: closed && t.pts.length >= 3 });
    restart(t);
  }

  function doRotate(b, deg, t) {
    CAD.checkpoint();
    CAD.rotate(selected(), b[0], b[1], deg);
    CAD.changed();
    endTool();
  }

  function makeXform(name, label, alias, isCopy) {
    return {
      label: label, alias: alias,
      start: function () {
        const t = { name: name, pts: [], prompt: "기준점" };
        if (needSelection(t)) t.prompt = label + "할 도형을 누르고 확인";
        return t;
      },
      point: function (t, p) {
        if (!t.pts.length) { t.pts.push(p); t.prompt = "옮길 위치 (또는 @dx,dy)"; return; }
        const b = t.pts[0];
        CAD.checkpoint();
        if (isCopy) {
          const copies = selected().map(CAD.clone);
          CAD.move(copies, p[0] - b[0], p[1] - b[1]);
          copies.forEach(function (e) { S.doc.entities.push(e); });
          CAD.changed();
          t.prompt = "다음 위치 (끝내려면 확인)";
        } else {
          CAD.move(selected(), p[0] - b[0], p[1] - b[1]);
          CAD.changed();
          endTool();
        }
      },
      preview: function (t, c) {
        if (!t.pts.length) return null;
        const b = t.pts[0];
        const list = selected().map(function (e) { return JSON.parse(JSON.stringify(e)); });
        CAD.move(list, c.x - b[0], c.y - b[1]);
        return list.concat([{ type: "rubber", x1: b[0], y1: b[1], x2: c.x, y2: c.y }]);
      },
    };
  }

  function offsetEntity(e, d, p) {
    if (e.type === "line") {
      const dx = e.x2 - e.x1, dy = e.y2 - e.y1, len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len, ny = dx / len;
      if ((p[0] - e.x1) * nx + (p[1] - e.y1) * ny < 0) { nx = -nx; ny = -ny; }
      return { type: "line", layer: e.layer, x1: e.x1 + nx * d, y1: e.y1 + ny * d, x2: e.x2 + nx * d, y2: e.y2 + ny * d };
    }
    if (e.type === "circle" || e.type === "arc") {
      const out = Math.hypot(p[0] - e.cx, p[1] - e.cy) > e.r;
      const r = e.r + (out ? d : -d);
      if (r <= 0) return null;
      return Object.assign({}, e, { r: r, id: undefined });
    }
    if (e.type === "rect") {
      const out = !CAD.pointInside(e, p[0], p[1]);
      const k = out ? d : -d;
      if (e.w + 2 * k <= 0 || e.h + 2 * k <= 0) return null;
      return { type: "rect", layer: e.layer, x: e.x - k, y: e.y - k, w: e.w + 2 * k, h: e.h + 2 * k };
    }
    if (e.type === "polyline") return CAD.offsetPolyline(e, d, p);
    return null;
  }

  function restart(t) {
    t.pts = [];
    const fresh = TOOLS[t.name].start();
    Object.assign(t, fresh);
  }

  function setTool(name) {
    const def = TOOLS[name] || TOOLS.select;
    tool = def.start();
    if (tool.name === "select") tool.picking = false;
    else if (!def.noRepeat) lastCmd = tool.name;
    if (tool.pending) { tool.pending = false; tool.picking = true; if (def.afterPick(tool)) return; }
    setPrompt(tool.prompt);
    document.dispatchEvent(new CustomEvent("cad-tool", { detail: tool.name }));
    document.querySelectorAll("[data-tool],[data-tooldup]").forEach(function (b) {
      b.classList.toggle("active", (b.dataset.tool || b.dataset.tooldup) === tool.name);
    });
    draw();
  }
  let lastCmd = null, lastMid = 0;
  CAD.lastCommand = function () { return lastCmd; };
  function endTool() { setTool("select"); }
  // 빈 Enter/Space: 아무 명령도 없으면 마지막 명령 다시 (오토캐드와 같음)
  function repeatOrConfirm() {
    if (tool && tool.name === "select" && !tool.picking && lastCmd && TOOLS[lastCmd]) { setTool(lastCmd); return; }
    confirm();
  }
  CAD.repeatOrConfirm = repeatOrConfirm;
  CAD.setTool = setTool;
  CAD.currentTool = function () { return tool; };

  // 확인(Enter): 선택 단계 끝내기 / 여러 점 도구 끝내기
  function confirm() {
    if (!tool) return;
    const def = TOOLS[tool.name];
    if (tool.picking) {
      if (!S.selection.size) { message("먼저 도형을 눌러 선택하세요"); return; }
      if (def.afterPick) { def.afterPick(tool); return; }
      tool.picking = false;
      tool.prompt = def.start().prompt.replace(/.*누르고 확인/, "기준점");
      if (tool.name === "mirror") tool.prompt = "대칭선 첫 점";
      setPrompt(tool.prompt);
      return;
    }
    if (def.finish && def.finish(tool) === "keep") { setPrompt(tool.prompt); draw(); return; }
    if (tool.name !== "select") endTool();
  }
  function cancel() {
    if (boxPending) { boxPending = null; boxRect = null; setPrompt(tool ? tool.prompt : ""); draw(); return; }
    if (tool && tool.name === "select") { S.selection.clear(); CAD.changed(); }
    endTool();
  }
  CAD.confirm = confirm;
  CAD.cancel = cancel;

  function feedPoint(p, sx, sy) {
    const def = TOOLS[tool.name];
    if (CAD.recordPoint && sx !== undefined) CAD.recordPoint(p);
    if (def.point) def.point(tool, p, sx, sy);
    setPrompt(tool.prompt);
    draw();
  }

  // ---------- 명령줄 ----------
  function parseNumber(s) {
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
    return Number(s);
  }

  function runInput(raw) {
    const s = String(raw).trim();
    if (!s) { repeatOrConfirm(); return; }
    const up = s.toUpperCase();
    if (CAD.recordInput) CAD.recordInput(s);
    // 글자를 그대로 받는 도구 (하이퍼링크 주소·속성 값 등)
    if (tool && tool.name !== "select" && !tool.picking && TOOLS[tool.name].text && TOOLS[tool.name].text(tool, s)) { setPrompt(tool.prompt); draw(); return; }
    if (boxPending) {
      const m = s.match(/^(@?)(-?[\d.]+)\s*,\s*(-?[\d.]+)$/);
      if (m) {
        const a0 = toWorld(boxPending[0], boxPending[1]);
        const x = Number(m[2]) + (m[1] ? a0[0] : 0), y = Number(m[3]) + (m[1] ? a0[1] : 0);
        finishBox(toScreen(x, y));
        return;
      }
    }
    // 도구가 쓰는 글자(C=닫기 등)를 명령어보다 먼저
    if (tool && tool.name !== "select" && !tool.picking && TOOLS[tool.name].keyword && TOOLS[tool.name].keyword(tool, up)) { setPrompt(tool.prompt); draw(); return; }
    // 명령어
    for (const name in TOOLS) {
      const def = TOOLS[name];
      if ((def.alias || []).indexOf(up) >= 0 || def.label === s) { setTool(name); return; }
    }
    if (up === "E" || up === "ERASE" || up === "DEL") { eraseSelection(); return; }
    if (up === "ZE") { zoomExtents(); return; }
    if (up === "U" && tool && tool.pts && tool.pts.length) { tool.pts.pop(); draw(); return; }
    if (up === "U" || up === "UNDO") { CAD.undo(); return; }
    if (up === "REDO") { CAD.redo(); return; }
    if (tool && TOOLS[tool.name].keyword && TOOLS[tool.name].keyword(tool, up)) { setPrompt(tool.prompt); draw(); return; }
    if (!tool || tool.name === "select" || tool.picking) { message("모르는 명령: " + s); return; }

    // 숫자 하나: 도구가 숫자를 원하면 그대로, 아니면 커서 방향으로 그 거리
    const num = parseNumber(s);
    if (num !== null) {
      const def = TOOLS[tool.name];
      if (def.number && def.number(tool, num)) { setPrompt(tool.prompt); draw(); return; }
      const last = lastPoint();
      if (last) {
        let ang = 0;
        if (cursor) ang = Math.atan2(cursor.y - last[1], cursor.x - last[0]);
        if (opts.ortho) ang = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
        feedPoint([last[0] + num * Math.cos(ang), last[1] + num * Math.sin(ang)]);
        return;
      }
      message("좌표는 x,y 처럼 입력하세요");
      return;
    }
    // 좌표
    let m = s.match(/^@\s*([-+.\d]+)\s*<\s*([-+.\d]+)$/);
    const last = lastPoint() || [0, 0];
    if (m) {
      const d = Number(m[1]), a = (Number(m[2]) * Math.PI) / 180;
      feedPoint([last[0] + d * Math.cos(a), last[1] + d * Math.sin(a)]);
      return;
    }
    m = s.match(/^(@?)\s*([-+.\d]+)\s*,\s*([-+.\d]+)$/);
    if (m) {
      const x = Number(m[2]), y = Number(m[3]);
      if (!isFinite(x) || !isFinite(y)) { message("숫자를 확인하세요"); return; }
      feedPoint(m[1] ? [last[0] + x, last[1] + y] : [x, y]);
      return;
    }
    message("이해하지 못했어요: " + s);
  }
  CAD.runInput = runInput;
  // 도면 좌표 한 점을 누른 것처럼 (스크립트·동작 재생)
  CAD.feedWorldPoint = function (p) {
    if (!tool || tool.name === "select" || tool.picking) return false;
    const q = toScreen(p[0], p[1]);
    feedPoint(p, q[0], q[1]);
    return true;
  };

  function eraseSelection() {
    if (!S.selection.size) { message("지울 도형을 먼저 선택하세요"); return; }
    CAD.checkpoint();
    CAD.remove(Array.from(S.selection));
  }
  CAD.eraseSelection = eraseSelection;

  // ---------- 손가락·마우스 ----------
  const pointers = new Map();
  let gesture = null; // {type:'pan'|'pinch'|'tap', ...}

  function localXY(ev) {
    const r = canvas.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  }

  function onDown(ev) {
    canvas.setPointerCapture(ev.pointerId);
    const xy = localXY(ev);
    pointers.set(ev.pointerId, xy);
    if (pointers.size === 2) {
      const ps = Array.from(pointers.values());
      gesture = { type: "pinch", d: Math.hypot(ps[0][0] - ps[1][0], ps[0][1] - ps[1][1]), m: [(ps[0][0] + ps[1][0]) / 2, (ps[0][1] + ps[1][1]) / 2] };
      return;
    }
    if (pointers.size > 2) return;
    const panButton = ev.button === 1 || ev.button === 2;
    const gp = !panButton && gripAt(xy[0], xy[1]);
    if (gp) {
      gripDrag = { e: gp.e, g: gp.g, preview: null };
      gesture = { type: "grip", start: xy, last: xy, moved: false };
      cursor = resolve(xy[0], xy[1]);
      draw();
      return;
    }
    // 휠(가운데) 버튼 두 번 = 전체 보기 (오토캐드와 같음)
    if (ev.button === 1) {
      const now = Date.now();
      if (now - lastMid < 400) { lastMid = 0; zoomExtents(); return; }
      lastMid = now;
    }
    gesture = { type: panButton ? "pan" : "tap", start: xy, last: xy, moved: false, mouse: ev.pointerType === "mouse", button: ev.button };
    if (!panButton) {
      cursor = resolve(xy[0], xy[1]);
      draw();
    }
  }

  function onMove(ev) {
    const xy = localXY(ev);
    if (!pointers.has(ev.pointerId)) {
      // 마우스 움직임 (누르지 않음): 미리보기만
      if (ev.pointerType === "mouse") {
        mouseHover = true;
        cursor = resolve(xy[0], xy[1]);
        if (boxPending) boxRect = { a: boxPending, b: xy };
        updateCoords(); draw();
      }
      return;
    }
    pointers.set(ev.pointerId, xy);
    if (!gesture) return;
    if (gesture.type === "pinch" && pointers.size >= 2) {
      const ps = Array.from(pointers.values());
      const d = Math.hypot(ps[0][0] - ps[1][0], ps[0][1] - ps[1][1]);
      const m = [(ps[0][0] + ps[1][0]) / 2, (ps[0][1] + ps[1][1]) / 2];
      view.cx -= (m[0] - gesture.m[0]) / view.scale;
      view.cy += (m[1] - gesture.m[1]) / view.scale;
      if (gesture.d > 0) zoomAt(m[0], m[1], d / gesture.d);
      gesture.d = d; gesture.m = m;
      draw();
      return;
    }
    if (gesture.type === "grip") {
      cursor = resolve(xy[0], xy[1]);
      if (Math.hypot(xy[0] - gesture.start[0], xy[1] - gesture.start[1]) > 3) gesture.moved = true;
      try { gripDrag.preview = applyGrip(gripDrag.e, gripDrag.g, [cursor.x, cursor.y]); } catch (err) { gripDrag.preview = null; }
      updateCoords();
      draw();
      return;
    }
    const dx = xy[0] - gesture.last[0], dy = xy[1] - gesture.last[1];
    if (Math.hypot(xy[0] - gesture.start[0], xy[1] - gesture.start[1]) > 8) gesture.moved = true;
    // 선택 도구에서 끌면 화면 이동, 그리기 도구에서는 점 위치 미리보기
    const drawing = tool && tool.name !== "select" && !tool.picking;
    // 마우스 왼쪽으로 끌기 = 상자로 고르기 (오토캐드: → 창 안에 다 든 것, ← 걸친 것까지)
    if ((gesture.type === "box" || (gesture.type === "tap" && gesture.mouse && gesture.button === 0)) && !drawing && gesture.moved) {
      gesture.type = "box";
      boxPending = null;
      gesture.last = xy;
      boxRect = { a: gesture.start, b: xy };
      draw();
      return;
    }
    if (gesture.type === "pan" || (!drawing && gesture.moved)) {
      gesture.type = "pan";
      view.cx -= dx / view.scale;
      view.cy += dy / view.scale;
    } else {
      cursor = resolve(xy[0], xy[1]);
      updateCoords();
    }
    gesture.last = xy;
    draw();
  }

  function onUp(ev) {
    const xy = localXY(ev);
    pointers.delete(ev.pointerId);
    const g = gesture;
    if (pointers.size === 0) gesture = null;
    if (!g || g.type === "pinch") {
      if (pointers.size === 1) {
        // 손가락 하나 남으면 이어서 이동
        const rest = Array.from(pointers.values())[0];
        gesture = { type: "pan", start: rest, last: rest, moved: true };
      }
      return;
    }
    if (g.type === "grip") {
      const gd = gripDrag;
      gripDrag = null;
      if (g.moved && gd && gd.preview) {
        CAD.checkpoint();
        const id = gd.e.id;
        Object.keys(gd.e).forEach(function (k) { delete gd.e[k]; });
        Object.assign(gd.e, gd.preview, { id: id });
        CAD.changed();
      } else draw();
      return;
    }
    if (g.type === "box") {
      boxRect = null;
      const hits = boxSelect(g.start, xy);
      if (ev.shiftKey) hits.forEach(function (id) { S.selection.delete(id); }); // Shift+끌기 = 빼기
      else hits.forEach(function (id) { S.selection.add(id); });
      CAD.changed();
      if (hits.length && tool && tool.name === "select") message(hits.length + "개 골랐어요" + (S.selection.size !== hits.length ? " (모두 " + S.selection.size + "개)" : ""));
      return;
    }
    // 오른쪽 클릭(끌지 않음) = 바로 가기 메뉴
    if (g.type === "pan" && g.button === 2 && !g.moved) {
      document.dispatchEvent(new CustomEvent("cad-context", { detail: { x: ev.clientX, y: ev.clientY } }));
      return;
    }
    if (g.type !== "tap") return;
    const drawing = tool && tool.name !== "select" && !tool.picking;
    if (drawing) {
      cursor = resolve(xy[0], xy[1]);
      feedPoint([cursor.x, cursor.y], xy[0], xy[1]);
      if (ev.pointerType !== "mouse") { /* 손가락은 떼면 커서 유지 (미리보기용) */ }
    } else if (!g.moved) {
      // 마우스: 빈 곳 클릭 = 상자 시작, 다음 클릭 = 반대 구석 (오토캐드와 같음)
      if (boxPending) { finishBox(xy); return; }
      const e = pick(xy[0], xy[1]);
      if (!e && g.mouse && g.button === 0) {
        boxPending = xy; boxRect = { a: xy, b: xy };
        setPrompt("반대 구석 지정 (좌표 입력 가능 · Esc 취소)");
        draw();
        return;
      }
      if (e) {
        if (S.selection.has(e.id)) S.selection.delete(e.id); else S.selection.add(e.id);
      } else if (!tool || !tool.picking) S.selection.clear();
      CAD.changed();
    }
  }

  // 상자 고르기: 왼→오른쪽은 상자 안에 다 들어간 도형, 오른→왼쪽은 걸치기만 해도
  function boxSelect(sa, sb) {
    const p = toWorld(sa[0], sa[1]), q = toWorld(sb[0], sb[1]);
    const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), y0 = Math.min(p[1], q[1]), y1 = Math.max(p[1], q[1]);
    const cross = sb[0] < sa[0];
    const inside = function (v) { return v[0] >= x0 && v[0] <= x1 && v[1] >= y0 && v[1] <= y1; };
    const segHit = function (a, b) {
      if (inside(a) || inside(b)) return true;
      const E = [[[x0, y0], [x1, y0]], [[x1, y0], [x1, y1]], [[x1, y1], [x0, y1]], [[x0, y1], [x0, y0]]];
      return E.some(function (s) { return segX(a, b, s[0], s[1]); });
    };
    const out = [];
    S.doc.entities.forEach(function (e) {
      if (!CAD.layerVisible(e) || CAD.layerLocked(e)) return;
      let bb;
      try { bb = CAD.bbox(e); } catch (err) { return; }
      if (!bb || !isFinite(bb[0])) return;
      if (!cross) { if (bb[0] >= x0 && bb[2] <= x1 && bb[1] >= y0 && bb[3] <= y1) out.push(e.id); return; }
      if (bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1) return;
      if (bb[0] >= x0 && bb[2] <= x1 && bb[1] >= y0 && bb[3] <= y1) { out.push(e.id); return; }
      let pts = [];
      try { pts = CAD.outline(e) || []; } catch (err) { pts = []; }
      if (pts.length < 2) { out.push(e.id); return; } // 글자·치수 등: 상자와 겹치면
      const closed = CAD.isClosed(e);
      for (let i = 0; i < pts.length - 1 + (closed ? 1 : 0); i++) {
        if (segHit(pts[i], pts[(i + 1) % pts.length])) { out.push(e.id); return; }
      }
      // 닫힌 도형이 상자를 통째로 품는 경우
      if (closed && CAD.pointInPoly((x0 + x1) / 2, (y0 + y1) / 2, pts)) out.push(e.id);
    });
    return out;
  }
  function segX(a, b, c, d) {
    const o = function (p, q, r) { return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); };
    const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  CAD.boxSelect = function (sa, sb) { return boxSelect(sa, sb); };

  function updateCoords() {
    const el = document.getElementById("cad-coords");
    if (!el || !cursor) return;
    let t = "x " + CAD.fmt(cursor.x) + "  y " + CAD.fmt(cursor.y);
    const last = lastPoint();
    if (last) t += "  · 길이 " + CAD.fmt(Math.hypot(cursor.x - last[0], cursor.y - last[1])) + " · " + CAD.fmt((Math.atan2(cursor.y - last[1], cursor.x - last[0]) * 180) / Math.PI) + "°";
    el.textContent = t;
  }

  function resize() {
    if (!canvas) return;
    const r = canvas.parentElement.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const first = !W;
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    if (first) zoomExtents(); else drawNow();
  }

  function init() {
    canvas = document.getElementById("cad-canvas");
    ctx = canvas.getContext("2d");
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", function (ev) { pointers.delete(ev.pointerId); gesture = null; });
    canvas.addEventListener("pointerleave", function (ev) { if (ev.pointerType === "mouse" && !pointers.size) { cursor = null; mouseHover = false; draw(); } });
    canvas.addEventListener("contextmenu", function (ev) { ev.preventDefault(); });
    canvas.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      const xy = localXY(ev);
      zoomAt(xy[0], xy[1], Math.exp(-ev.deltaY * 0.0015));
    }, { passive: false });
    window.addEventListener("resize", resize);
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas.parentElement);
    document.addEventListener("cad-changed", draw);
    setTool("select");
    resize();
  }

  Object.assign(CAD, {
    init2d: init,
    draw: draw,
    drawNow: drawNow,
    renderTo: renderTo,
    zoomExtents: zoomExtents,
    zoomAt: function (k) { zoomAt(W / 2, H / 2, k); },
    resize2d: resize,
    selected: selected,
    threePointArc: threePointArc,
    canvasSize: function () { return [W, H]; },
  });
})();
