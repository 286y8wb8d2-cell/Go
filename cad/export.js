// =============================================
// 파일로 내보내기 / 불러오기
// - PDF: 라이브러리 없이 직접 만듦 (선은 벡터, 한글 글자는 그림으로 넣음), 표준 축척 자동 선택 + 표제란
// - DXF: 오토캐드·LibreCAD·FreeCAD에서 열리는 R12 형식 (3D 높이는 두께 값으로 들어감)
// - SVG, 도면 파일(JSON), PNG(AI에게 보여 줄 그림)
// =============================================
(function () {
  const S = CAD.state;

  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function safeName() {
    return (S.doc.name || "drawing").replace(/[\\/:*?"<>|]/g, "_");
  }

  function visible() {
    return S.doc.entities.filter(function (e) { return CAD.layerVisible(e) && CAD.layerPlots(e); }); // 플롯 끈 층은 출력에서 빼기
  }

  // 흰 종이에 안 보이는 밝은 색은 검정으로
  function paperColor(hex, mono) {
    if (mono) return [0, 0, 0];
    const n = parseInt(String(hex).replace("#", ""), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (0.299 * r + 0.587 * g + 0.114 * b > 170) { r = g = b = 0; }
    return [r / 255, g / 255, b / 255];
  }

  // 그리기용 선 목록으로 펼치기: [{pts:[[x,y]...], closed, color}] + 글자 [{x,y,size,text,angle,color}]
  // 치수 문자 → DXF (Ø·±·°는 %%c·%%p·%%d, "<>"는 그대로 = 잰 값)
  function dxfDimText(e) { return e.txt ? e.txt.replace(/Ø/g, "%%c").replace(/±/g, "%%p").replace(/°/g, "%%d") : ""; }
  function flatten(list, mono) {
    const lines = [], texts = [], fills = [], imgs = [];
    list.forEach(function (e) {
      if (e.type === "image" && CAD.imageJpeg) { const j = CAD.imageJpeg(e); if (j) imgs.push(Object.assign({ e: e }, j)); }
      const color = paperColor(CAD.layerColor(e), mono);
      const elw = CAD.entityLw(e) || undefined;
      if (e.type === "text") { CAD.textRows(e).forEach(function (r) { texts.push({ x: r.x, y: r.y, size: e.size, text: r.text, angle: e.angle || 0, color: color }); }); return; }
      if (e.type === "dim") {
        const g = CAD.dimGeometry(e);
        // 보조선: 도형에서 조금 띄우고(ISO 0.625) 치수선 너머로 조금 더(1.25)
        const kk = e.ts ? e.ts / 2.5 : 1, exo = 0.625 * kk, exe = 1.25 * kk;
        [[[e.x1, e.y1], g.a], [[e.x2, e.y2], g.b]].forEach(function (pq) {
          const p = pq[0], q = pq[1], dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy);
          if (d < 1e-9) return;
          const ux = dx / d, uy = dy / d, sg = Math.min(exo, d * 0.5);
          lines.push({ pts: [[p[0] + ux * sg, p[1] + uy * sg], [q[0] + ux * exe, q[1] + uy * exe]], color: color, thin: true });
        });
        lines.push({ pts: [g.a, g.b], color: color, thin: true });
        const L = e.as || Math.min(g.len * 0.15, 3.5);
        const ux = (g.b[0] - g.a[0]) / (g.len || 1), uy = (g.b[1] - g.a[1]) / (g.len || 1);
        [[g.a, 1], [g.b, -1]].forEach(function (q) {
          const p = q[0], s = q[1], w = L * 0.3;
          fills.push({ pts: [p, [p[0] + s * ux * L - uy * w, p[1] + s * uy * L + ux * w], [p[0] + s * ux * L + uy * w, p[1] + s * uy * L - ux * w]], color: color });
        });
        const size = e.ts || Math.max(Math.min(g.len * 0.08, 10), 2.5);
        const label = CAD.dimLabel(e, CAD.fmt(g.len, e.dec)), tw = label.length * size * 0.6;
        const a = (g.angle * Math.PI) / 180;
        const off = size * 0.4;
        texts.push({
          x: g.mid[0] - Math.cos(a) * tw / 2 - Math.sin(a) * off,
          y: g.mid[1] - Math.sin(a) * tw / 2 + Math.cos(a) * off,
          size: size, text: label, angle: g.angle, color: color, dim: true, mid: g.mid, ts: e.ts, insp: e.insp,
        });
        return;
      }
      if (e.type === "dimdia" || e.type === "dimrad") {
        const g = CAD.radGeometry(e);
        lines.push({ pts: [g.start, g.end], color: color, thin: true });
        const L = e.as || Math.min(e.r * 0.5, 3.5), w = L * 0.3;
        const heads = [[g.tip, 1]];
        if (g.dia) heads.push([g.start, -1]);
        heads.forEach(function (q) {
          const p = q[0], k = q[1], ux = g.ux * k, uy = g.uy * k;
          fills.push({ pts: [p, [p[0] - ux * L - uy * w, p[1] - uy * L + ux * w], [p[0] - ux * L + uy * w, p[1] - uy * L - ux * w]], color: color });
        });
        const size = e.ts || Math.max(Math.min(e.r * 0.5, 10), 2.5);
        const tw = g.label.length * size * 0.6;
        texts.push({ x: g.right ? g.end[0] + size * 0.3 : g.end[0] - size * 0.3 - tw, y: g.end[1] - size * 0.35, size: size, text: g.label, angle: 0, color: color, ts: e.ts, rad: { anchor: g.end, right: g.right } });
        return;
      }
      const P = CAD.prims && CAD.prims(e);
      if (P) {
        const lt0 = CAD.layerLinetype(e);
        const pcol = function (x) { return x.color ? paperColor(x.color, mono) : color; };
        P.lines.forEach(function (l) { lines.push({ pts: l.pts, closed: l.closed, color: pcol(l), thin: l.thin, lt: l.geo ? lt0 : undefined, lw: l.thin ? undefined : elw }); });
        P.fills.forEach(function (f) { fills.push({ pts: f.pts || f.loops[0], loops: f.loops, color: f.bg ? [1, 1, 1] : pcol(f), bg: f.bg }); });
        P.texts.forEach(function (t) { texts.push(Object.assign({}, t, { color: pcol(t) })); });
        return;
      }
      const lt = CAD.layerLinetype(e);
      if (e.type === "circle") { lines.push({ pts: CAD.outline(e, 96), closed: true, color: color, lt: lt, lw: elw }); return; }
      if (e.type === "arc") { lines.push({ pts: CAD.outline(e, Math.max(8, Math.round(CAD.arcSweep(e) / 3))), color: color, lt: lt, lw: elw }); return; }
      lines.push({ pts: CAD.outline(e), closed: CAD.isClosed(e), color: color, lt: lt, lw: elw });
    });
    return { lines: lines, texts: texts, fills: fills, imgs: imgs };
  }

  // ---------- PDF ----------
  const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594] };
  const SCALES = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200, 1 / 500, 1 / 1000, 1 / 2000, 1 / 5000];

  function scaleLabel(s) {
    return s >= 1 ? CAD.fmt(s) + ":1" : "1:" + CAD.fmt(1 / s);
  }

  function makePdf(options) {
    options = options || {};
    const frames = options.frames === false || !CAD.frames ? [] : CAD.frames();
    if (frames.length) return makeSheetPdf(frames, options);
    const paper = PAPERS[options.paper] || PAPERS.A4;
    const portrait = options.orientation === "portrait";
    const pw = portrait ? paper[1] : paper[0], ph = portrait ? paper[0] : paper[1]; // mm
    const PT = 72 / 25.4;
    const margin = 10, titleH = 16;
    const area = [margin + 2, margin + titleH + 2, pw - margin - 2, ph - margin - 2]; // 종이 mm
    const list = visible();
    const ex = CAD.extents(list) || [0, 0, 100, 100];
    const dw = Math.max(ex[2] - ex[0], 1e-6), dh = Math.max(ex[3] - ex[1], 1e-6);
    const fit = Math.min((area[2] - area[0]) / dw, (area[3] - area[1]) / dh);
    let s = options.scale > 0 ? options.scale : SCALES.find(function (k) { return k <= fit; }) || fit;
    const ox = (area[0] + area[2]) / 2 - ((ex[0] + ex[2]) / 2) * s;
    const oy = (area[1] + area[3]) / 2 - ((ex[1] + ex[3]) / 2) * s;
    const P = function (x, y) { return [((ox + x * s) * PT).toFixed(2), ((oy + y * s) * PT).toFixed(2)]; };

    const flat = flatten(list, options.mono);
    const images = []; // 한글 글자 그림
    let c = "1 J 1 j\n";
    // 테두리와 표제란
    c += "0 0 0 RG 0.8 w " + (margin * PT).toFixed(2) + " " + (margin * PT).toFixed(2) + " " + ((pw - 2 * margin) * PT).toFixed(2) + " " + ((ph - 2 * margin) * PT).toFixed(2) + " re S\n";
    c += "0.5 w " + (margin * PT).toFixed(2) + " " + ((margin + titleH) * PT).toFixed(2) + " m " + ((pw - margin) * PT).toFixed(2) + " " + ((margin + titleH) * PT).toFixed(2) + " l S\n";
    // 표제란 칸: 오른쪽부터 날짜 · 축척 · 작성자 · 재질 · 도면번호, 남는 왼쪽이 도면 이름
    const widths = [28, 22, 28, 30, 34];
    const col = [];
    let xr = pw - margin;
    widths.forEach(function (w) { xr -= w; col.unshift(xr); });
    col.forEach(function (x) {
      c += (x * PT).toFixed(2) + " " + (margin * PT).toFixed(2) + " m " + (x * PT).toFixed(2) + " " + ((margin + titleH) * PT).toFixed(2) + " l S\n";
    });
    // 그림 (도면 클리핑)
    c += "q " + (margin * PT).toFixed(2) + " " + ((margin + titleH) * PT).toFixed(2) + " " + ((pw - 2 * margin) * PT).toFixed(2) + " " + ((ph - 2 * margin - titleH) * PT).toFixed(2) + " re W n\n";
    c += drawFlat(flat, P, s, PT, images);
    c += "Q\n";
    // 표제란 글자
    const today = new Date();
    const date = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    const meta = S.doc.meta || {};
    const gray = [0.45, 0.45, 0.45], black = [0, 0, 0];
    const cells = [
      [col[0], "도면번호 DWG NO.", meta.number || "-"],
      [col[1], "재질 MATERIAL", meta.material || "-"],
      [col[2], "작성 DRAWN", meta.author || "-"],
      [col[3], "축척 SCALE", scaleLabel(s)],
      [col[4], "날짜 DATE", date],
    ];
    cells.forEach(function (cell) {
      c += pdfText({ text: cell[1], angle: 0, color: gray }, [((cell[0] + 1.5) * PT).toFixed(2), ((margin + titleH - 4) * PT).toFixed(2)], 2 * PT, images);
      c += pdfText({ text: cell[2], angle: 0, color: black }, [((cell[0] + 1.5) * PT).toFixed(2), ((margin + 3.5) * PT).toFixed(2)], 3.4 * PT, images);
    });
    c += pdfText({ text: S.doc.name || "도면", angle: 0, color: black }, [((margin + 3) * PT).toFixed(2), ((margin + 7.5) * PT).toFixed(2)], 5 * PT, images);
    c += pdfText({ text: (meta.note ? meta.note + "  ·  " : "") + "단위 mm · " + (options.paper || "A4") + " · 3각법", angle: 0, color: gray }, [((margin + 3) * PT).toFixed(2), ((margin + 2.5) * PT).toFixed(2)], 2.4 * PT, images);
    return { bytes: buildPdf([{ content: c, w: pw * PT, h: ph * PT }], images), scale: s, label: scaleLabel(s), pages: 1 };
  }

  // 도곽이 있으면 도곽마다 한 장 (도곽 = 용지 크기 그대로, 배율 s = 축척)
  function makeSheetPdf(frames, options) {
    const PT = 72 / 25.4, images = [], pages = [];
    const all = visible();
    frames.slice().sort(function (p, q) { return p.y !== q.y ? q.y - p.y : p.x - q.x; }).forEach(function (fr) {
      const sz = CAD.frameSize(fr), k = 1 / fr.s, b = CAD.bbox(fr);
      const list = all.filter(function (e) {
        if (e.type === "insert" && e.frame) return e === fr;
        const q = CAD.bbox(e);
        return q[2] >= b[0] && q[0] <= b[2] && q[3] >= b[1] && q[1] <= b[3];
      });
      const P = function (x, y) { return [(((x - fr.x) * k) * PT).toFixed(2), (((y - fr.y) * k) * PT).toFixed(2)]; };
      let c = "1 J 1 j\nq 0 0 " + (sz[0] * PT).toFixed(2) + " " + (sz[1] * PT).toFixed(2) + " re W n\n";
      c += drawFlat(flatten(list, options.mono), P, k, PT, images) + "Q\n";
      pages.push({ content: c, w: sz[0] * PT, h: sz[1] * PT });
    });
    return { bytes: buildPdf(pages, images), scale: 1 / frames[0].s, label: CAD.frameScaleLabel(frames[0].s), pages: pages.length };
  }

  // 선·칠·글자를 PDF 명령으로 (P = 도면 좌표 → 종이 pt, s = 도면 1mm가 종이 몇 mm)
  function drawFlat(flat, P, s, PT, images) {
    let c = "";
    const PDASH = { center: [8, 2, 1.5, 2], hidden: [3, 1.5], dashed: [6, 2.5], phantom: [8, 2, 1.5, 2, 1.5, 2], dot: [0.3, 1.5] }; // 종이 mm (KS/ISO 128 비슷하게)
    // 부착한 그림(IMAGEATTACH): 맨 먼저 (선이 위에 오게)
    (flat.imgs || []).forEach(function (im) {
      const e = im.e, a = (e.rot || 0) * Math.PI / 180, o = P(e.x, e.y), u = P(e.x + Math.cos(a) * e.w, e.y + Math.sin(a) * e.w), v = P(e.x - Math.sin(a) * e.h, e.y + Math.cos(a) * e.h);
      const name = "Im" + (images.length + 1);
      images.push({ name: name, w: im.w, h: im.h, data: im.data });
      c += "q " + (u[0] - o[0]).toFixed(3) + " " + (u[1] - o[1]).toFixed(3) + " " + (v[0] - o[0]).toFixed(3) + " " + (v[1] - o[1]).toFixed(3) + " " + o[0] + " " + o[1] + " cm /" + name + " Do Q\n";
    });
    flat.lines.forEach(function (l) {
      const d = PDASH[l.lt];
      c += (d ? "[" + d.map(function (v) { return (v * PT).toFixed(2); }).join(" ") + "] 0 d " : "[] 0 d ");
      c += l.color.map(function (v) { return v.toFixed(3); }).join(" ") + " RG " + (l.lw ? (l.lw * PT).toFixed(2) : l.thin ? "0.25" : l.lt === "center" || l.lt === "phantom" ? "0.25" : "0.5") + " w ";
      l.pts.forEach(function (p, i) { const q = P(p[0], p[1]); c += q[0] + " " + q[1] + (i ? " l " : " m "); });
      c += l.closed ? "h S\n" : "S\n";
    });
    c += "[] 0 d\n";
    flat.fills.forEach(function (f) {
      c += f.color.map(function (v) { return v.toFixed(3); }).join(" ") + " rg ";
      (f.loops || [f.pts]).forEach(function (lp) {
        lp.forEach(function (p, i) { const q = P(p[0], p[1]); c += q[0] + " " + q[1] + (i ? " l " : " m "); });
        c += "h ";
      });
      c += f.loops ? "f*\n" : "f\n";
    });
    flat.texts.forEach(function (t) {
      if (t.dim) {
        // 치수 글자는 종이 위 2.5mm로 고정하고 치수선 가운데 위에
        const size = t.ts ? Math.max(1, t.ts * s) : 2.5, a = (t.angle * Math.PI) / 180, tw = t.text.length * size * 0.55;
        const m = P(t.mid[0], t.mid[1]);
        const px = Number(m[0]) + (-Math.cos(a) * tw / 2 - Math.sin(a) * size * 0.4) * PT;
        const py = Number(m[1]) + (-Math.sin(a) * tw / 2 + Math.cos(a) * size * 0.4) * PT;
        c += pdfText(t, [px.toFixed(2), py.toFixed(2)], size * PT, images);
        if (t.insp) {
          // 검사 치수: 글자를 둥근 테두리(여기서는 네모)로 감쌈
          const pad = size * 0.3, bw = tw + 2 * pad, bh = size * 1.3, x0 = px - pad * PT * Math.cos(a) + pad * 0.3 * PT * Math.sin(a), y0 = py - pad * PT * Math.sin(a) - pad * 0.3 * PT * Math.cos(a);
          const corner = function (u, v) { return (x0 + (u * Math.cos(a) - v * Math.sin(a)) * PT).toFixed(2) + " " + (y0 + (u * Math.sin(a) + v * Math.cos(a)) * PT).toFixed(2); };
          c += t.color.map(function (v) { return v.toFixed(3); }).join(" ") + " RG 0.25 w " + corner(0, 0) + " m " + corner(bw, 0) + " l " + corner(bw, bh) + " l " + corner(0, bh) + " l h S\n";
        }
        return;
      }
      if (t.rad) {
        const size = t.ts ? Math.max(1, t.ts * s) : 2.5, tw = t.text.length * size * 0.55;
        const m = P(t.rad.anchor[0], t.rad.anchor[1]);
        const px = Number(m[0]) + (t.rad.right ? 0.8 : -0.8 - tw) * PT, py = Number(m[1]) - size * 0.35 * PT;
        c += pdfText(t, [px.toFixed(2), py.toFixed(2)], size * PT, images);
        return;
      }
      const size = t.size * s; // 종이 mm
      if (size < 0.5) return;
      c += pdfText(t, P(t.x, t.y), size * PT, images);
    });
    return c;
  }

  // Helvetica(WinAnsi)로 바로 쓸 수 있는 글자 (영문·숫자·Ø·°·± 등 라틴-1)
  function isAscii(s) { return /^[\x20-\x7e\xa0-\xff]*$/.test(s); }

  function pdfText(t, pos, sizePt, images, mono) {
    const col = t.color.map(function (v) { return v.toFixed(3); }).join(" ");
    const a = ((t.angle || 0) * Math.PI) / 180;
    const ca = Math.cos(a).toFixed(4), sa = Math.sin(a).toFixed(4);
    if (isAscii(t.text)) {
      const esc = t.text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      return "BT " + col + " rg /F1 " + sizePt.toFixed(2) + " Tf " + ca + " " + sa + " " + (-sa) + " " + ca + " " + pos[0] + " " + pos[1] + " Tm (" + esc + ") Tj ET\n";
    }
    // 한글 등: 캔버스로 글자 그림을 만들어 넣음
    const img = textImage(t.text, t.color);
    if (!img) return "";
    const name = "Im" + (images.length + 1);
    images.push(Object.assign({ name: name }, img));
    const h = sizePt * 1.25, w = (h * img.w) / img.h;
    const dy = -sizePt * 0.25;
    // 회전 + 크기
    return "q " + (w * Math.cos(a)).toFixed(3) + " " + (w * Math.sin(a)).toFixed(3) + " " + (-h * Math.sin(a)).toFixed(3) + " " + (h * Math.cos(a)).toFixed(3) + " " +
      (Number(pos[0]) - dy * Math.sin(a)).toFixed(2) + " " + (Number(pos[1]) + dy * Math.cos(a)).toFixed(2) + " cm /" + name + " Do Q\n";
  }

  function textImage(text, color) {
    const px = 64;
    const cv = document.createElement("canvas");
    const cx = cv.getContext("2d");
    const font = px + "px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
    cx.font = font;
    const w = Math.max(1, Math.ceil(cx.measureText(text).width));
    cv.width = w;
    cv.height = Math.round(px * 1.25);
    cx.fillStyle = "#fff";
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.font = font;
    cx.fillStyle = "rgb(" + color.map(function (v) { return Math.round(v * 255); }).join(",") + ")";
    cx.textBaseline = "alphabetic";
    cx.fillText(text, 0, px);
    const url = cv.toDataURL("image/jpeg", 0.92);
    const bin = atob(url.split(",")[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { w: cv.width, h: cv.height, data: bytes };
  }

  function buildPdf(pages, images) {
    const enc = function (s) {
      const b = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
      return b;
    };
    const parts = [];
    let length = 0;
    const offsets = [];
    function push(x) { const b = typeof x === "string" ? enc(x) : x; parts.push(b); length += b.length; }
    function obj(n, body) { offsets[n] = length; push(n + " 0 obj\n"); [].concat(body).forEach(push); push("\nendobj\n"); }

    push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    // 1 목록 · 2 쪽들 · 3 글꼴 · 그다음 쪽마다 (쪽, 내용) · 마지막에 글자 그림
    const imgStart = 4 + pages.length * 2;
    let xobj = "";
    images.forEach(function (im, i) { xobj += "/" + im.name + " " + (imgStart + i) + " 0 R "; });
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [" + pages.map(function (pg, i) { return (4 + i * 2) + " 0 R"; }).join(" ") + "] /Count " + pages.length + " >>");
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    pages.forEach(function (pg, i) {
      const n = 4 + i * 2;
      obj(n, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pg.w.toFixed(2) + " " + pg.h.toFixed(2) + "] /Resources << /Font << /F1 3 0 R >> /XObject << " + xobj + ">> >> /Contents " + (n + 1) + " 0 R >>");
      obj(n + 1, ["<< /Length " + pg.content.length + " >>\nstream\n", pg.content, "\nendstream"]);
    });
    images.forEach(function (im, i) {
      obj(imgStart + i, ["<< /Type /XObject /Subtype /Image /Width " + im.w + " /Height " + im.h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + im.data.length + " >>\nstream\n", im.data, "\nendstream"]);
    });
    const count = imgStart + images.length;
    const xref = length;
    let x = "xref\n0 " + count + "\n0000000000 65535 f \n";
    for (let i = 1; i < count; i++) x += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
    push(x + "trailer\n<< /Size " + count + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
    const out = new Uint8Array(length);
    let p = 0;
    parts.forEach(function (b) { out.set(b, p); p += b.length; });
    return out;
  }

  // ---------- SVG ----------
  function makeSvg(mono) {
    const list = visible();
    const ex = CAD.extents(list) || [0, 0, 100, 100];
    const m = Math.max(ex[2] - ex[0], ex[3] - ex[1]) * 0.05 + 1;
    const x0 = ex[0] - m, y1 = ex[3] + m, w = ex[2] - ex[0] + 2 * m, h = ex[3] - ex[1] + 2 * m;
    const T = function (x, y) { return (x - x0).toFixed(3) + "," + (y1 - y).toFixed(3); };
    const rgb = function (c) { return "rgb(" + c.map(function (v) { return Math.round(v * 255); }).join(",") + ")"; };
    const flat = flatten(list, mono);
    const sw = (w / 600).toFixed(3);
    let out = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w.toFixed(3) + " " + h.toFixed(3) + '" width="' + w.toFixed(1) + 'mm" height="' + h.toFixed(1) + 'mm">\n<rect width="100%" height="100%" fill="#fff"/>\n';
    flat.lines.forEach(function (l) {
      const d = { center: [12, 3, 2, 3], hidden: [4, 2], dashed: [8, 3], phantom: [12, 3, 2, 3, 2, 3], dot: [0.5, 2] }[l.lt];
      const dash = d ? ' stroke-dasharray="' + d.map(function (v) { return (v * w / 400).toFixed(3); }).join(" ") + '"' : "";
      out += '<poly' + (l.closed ? "gon" : "line") + ' points="' + l.pts.map(function (p) { return T(p[0], p[1]); }).join(" ") + '" fill="none" stroke="' + rgb(l.color) + '" stroke-width="' + (l.thin ? sw / 2 : sw) + '"' + dash + "/>\n";
    });
    flat.fills.forEach(function (f) {
      if (f.loops) {
        out += '<path fill-rule="evenodd" d="' + f.loops.map(function (lp) { return "M" + lp.map(function (p) { return T(p[0], p[1]); }).join(" L") + "Z"; }).join(" ") + '" fill="' + rgb(f.color) + '"/>\n';
        return;
      }
      out += '<polygon points="' + f.pts.map(function (p) { return T(p[0], p[1]); }).join(" ") + '" fill="' + rgb(f.color) + '"/>\n';
    });
    flat.texts.forEach(function (t) {
      const p = T(t.x, t.y).split(",");
      const esc = t.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      out += '<text x="' + p[0] + '" y="' + p[1] + '" font-size="' + t.size.toFixed(3) + '" font-family="sans-serif" fill="' + rgb(t.color) + '"' + (t.angle ? ' transform="rotate(' + (-t.angle).toFixed(2) + " " + p[0] + " " + p[1] + ')"' : "") + ">" + esc + "</text>\n";
    });
    return out + "</svg>\n";
  }

  // ---------- DXF ----------
  const ACI = [[1, [255, 0, 0]], [2, [255, 255, 0]], [3, [0, 255, 0]], [4, [0, 255, 255]], [5, [0, 0, 255]], [6, [255, 0, 255]], [7, [255, 255, 255]], [8, [128, 128, 128]], [9, [192, 192, 192]], [30, [255, 127, 0]], [40, [255, 191, 0]], [140, [0, 127, 255]], [200, [127, 0, 255]], [94, [0, 127, 0]], [221, [255, 127, 191]]];
  function toAci(hex) {
    const n = parseInt(String(hex).replace("#", ""), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    let best = 7, bd = Infinity;
    ACI.forEach(function (a) {
      const d = (a[1][0] - r) ** 2 + (a[1][1] - g) ** 2 + (a[1][2] - b) ** 2;
      if (d < bd) { bd = d; best = a[0]; }
    });
    return best;
  }
  function fromAci(n) {
    const a = ACI.find(function (x) { return x[0] === n; });
    if (!a || n === 7) return null;
    return "#" + a[1].map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }
  // 오토캐드 색 번호(1~255) 전체 → #rrggbb (10~249는 색상 24가지 × 밝기 5단계 × 진하기 2단계)
  const ACI_GRAY = [51, 80, 105, 130, 190, 255];
  function aciHex(n) {
    n = Math.abs(n);
    let rgb;
    const fixed = ACI.find(function (x) { return x[0] === n && n < 10; });
    if (fixed) rgb = fixed[1];
    else if (n >= 250 && n <= 255) { const v = ACI_GRAY[n - 250]; rgb = [v, v, v]; }
    else if (n >= 10 && n <= 249) {
      const hue = (Math.floor(n / 10) - 1) * 15, k = n % 10, V = [255, 165, 127, 76, 38][Math.floor(k / 2)], sat = k % 2 ? 0.5 : 1;
      const f = function (m) { const kk = (m + hue / 60) % 6; return V * (1 - sat * Math.max(0, Math.min(kk, 4 - kk, 1))); };
      rgb = [f(5), f(3), f(1)].map(Math.round);
    } else return null;
    return "#" + rgb.map(function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }
  const DXF_LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
  function dxfLw(mm) {
    const v = mm * 100;
    return DXF_LW.reduce(function (a, b) { return Math.abs(b - v) < Math.abs(a - v) ? b : a; }, 25);
  }
  // 도형 색·굵기 → DXF 코드 (62 가까운 색 번호 + 420 정확한 색, 370 선 굵기)
  function styleCodes(e) {
    const out = [];
    if (e.color) out.push([62, toAci(e.color)], [420, parseInt(e.color.slice(1), 16)]);
    if (e.lw) out.push([370, dxfLw(e.lw)]);
    if (e.lt && DXF_LTYPES[e.lt]) out.push([6, DXF_LTYPES[e.lt][0]]);
    return out.length ? out : null;
  }

  function dxfText(s) {
    // 오토캐드 특수 기호: %%c=Ø, %%d=°, %%p=±
    s = s.replace(/[Øø⌀]/g, "%%c").replace(/°/g, "%%d").replace(/±/g, "%%p");
    return s.replace(/[^\x00-\x7e]/g, function (ch) { return "\\U+" + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0"); });
  }
  function undxfText(s) {
    s = s.replace(/%%[cC]/g, "Ø").replace(/%%[dD]/g, "°").replace(/%%[pP]/g, "±").replace(/%%[uUoOkK]/g, "").replace(/%%%/g, "%").replace(/\^[IJM]/g, " ");
    return s.replace(/\\U\+([0-9A-Fa-f]{4})/g, function (m, h) { return String.fromCharCode(parseInt(h, 16)); });
  }

  // 오토캐드 선 종류 (acadiso.lin과 같은 모양, mm)
  const DXF_LTYPES = {
    continuous: ["CONTINUOUS", "Solid line", []],
    center: ["CENTER", "Center ____ _ ____ _ ____", [31.75, -6.35, 6.35, -6.35]],
    hidden: ["HIDDEN", "Hidden __ __ __ __", [6.35, -3.175]],
    phantom: ["PHANTOM", "Phantom ____ _ _ ____", [31.75, -6.35, 6.35, -6.35, 6.35, -6.35]],
    dashed: ["DASHED", "Dashed __ __ __ __", [12.7, -6.35]],
    dot: ["DOT", "Dot . . . . . . .", [0, -6.35]],
  };

  // options.with3d: 3D 입체를 3DFACE(면)로 같이 넣음 → 오토캐드 3D 보기에서 그대로 보임
  function makeDxf(options) {
    options = options || {};
    const L = [], BL = [], EN = [];
    let T = L; // 지금 적는 곳 (머리·표 / 블록 / 도형)
    // R12 DXF는 한글을 \U+XXXX 형태로 적어야 오토캐드에서 깨지지 않음
    let sty = null;
    function g(code, val) {
      T.push(String(code), typeof val === "number" ? String(Math.round(val * 1e6) / 1e6) : dxfText(String(val)));
      if (code === 8 && sty && T === EN) sty.forEach(function (p) { T.push(String(p[0]), String(p[1])); });
    }
    const ex = CAD.extents() || [0, 0, 100, 100];
    const size = Math.max(ex[2] - ex[0], ex[3] - ex[1], 1);
    // 선 종류 축척: 도면 크기에 맞게 (A4에 꽉 차게 출력했을 때 점선 간격이 보기 좋도록)
    const ltscale = Math.max(0.01, Math.round((size / 280) * 100) / 100);
    g(0, "SECTION"); g(2, "HEADER");
    g(9, "$ACADVER"); g(1, "AC1009");
    g(9, "$INSUNITS"); g(70, 4);
    g(9, "$MEASUREMENT"); g(70, 1);
    g(9, "$LTSCALE"); g(40, ltscale);
    g(9, "$EXTMIN"); g(10, ex[0]); g(20, ex[1]); g(30, 0);
    g(9, "$EXTMAX"); g(10, ex[2]); g(20, ex[3]); g(30, 0);
    g(0, "ENDSEC");
    g(0, "SECTION"); g(2, "TABLES");
    g(0, "TABLE"); g(2, "LTYPE"); g(70, Object.keys(DXF_LTYPES).length);
    Object.keys(DXF_LTYPES).forEach(function (k) {
      const t = DXF_LTYPES[k];
      g(0, "LTYPE"); g(2, t[0]); g(70, 0); g(3, t[1]); g(72, 65); g(73, t[2].length);
      g(40, t[2].reduce(function (a, v) { return a + Math.abs(v); }, 0));
      t[2].forEach(function (v) { g(49, v); });
    });
    g(0, "ENDTAB");
    g(0, "TABLE"); g(2, "LAYER"); g(70, S.doc.layers.length);
    S.doc.layers.forEach(function (l) {
      const lt = DXF_LTYPES[l.lt] || DXF_LTYPES.continuous;
      g(0, "LAYER"); g(2, l.name); g(70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0)); g(62, l.hidden ? -toAci(l.color) : toAci(l.color)); g(6, lt[0]);
      if (l.lw) g(370, dxfLw(l.lw));
      if (l.noplot) g(290, 0);
    });
    g(0, "ENDTAB");
    g(0, "TABLE"); g(2, "STYLE"); g(70, 1);
    g(0, "STYLE"); g(2, "STANDARD"); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, "txt"); g(4, "");
    g(0, "ENDTAB");
    // 치수 스타일: 오토캐드에서 치수를 고치면 이 값으로 다시 그림 (글자 2.5 × 축척)
    const dims = S.doc.entities.filter(CAD.isDim);
    const dimTexts = flatten(dims, true).texts.map(function (t) { return t.size; }).sort(function (a, b) { return a - b; });
    const dimscale = dimTexts.length ? Math.max(0.01, Math.round((dimTexts[Math.floor(dimTexts.length / 2)] / 2.5) * 100) / 100) : 1;
    g(0, "TABLE"); g(2, "DIMSTYLE"); g(70, 1);
    g(0, "DIMSTYLE"); g(2, "STANDARD"); g(70, 0); g(3, ""); g(4, ""); g(5, ""); g(6, ""); g(7, "");
    g(40, dimscale); g(41, 2.5); g(42, 0.625); g(43, 3.75); g(44, 1.25); g(140, 2.5); g(141, 2.5); g(147, 0.625);
    g(73, 0); g(74, 0); g(77, 1); g(78, 8); g(172, 1);
    g(0, "ENDTAB");
    g(0, "ENDSEC");
    T = EN;
    let dimNo = 0;
    const written = {}, bnames = {};
    // 블록 이름은 영문·숫자만 (한글 이름은 B1, B2 …)
    function dxfBlockName(name) {
      if (bnames[name]) return bnames[name];
      const ok = /^[A-Za-z0-9_\-]+$/.test(name) ? name : "B" + (Object.keys(bnames).length + 1);
      return (bnames[name] = ok);
    }
    function writePrims(P, lay, zz) {
      // 블록 안 도형의 색 (블록 정의 안에서만; 바깥 도형은 sty가 넣음)
      const c8 = function (x) { g(8, lay); if (T !== EN && x.color) { g(62, toAci(x.color)); g(420, parseInt(x.color.slice(1), 16)); } };
      P.lines.forEach(function (l) {
        if (l.pts.length === 2 && !l.closed) { g(0, "LINE"); c8(l); g(10, l.pts[0][0]); g(20, l.pts[0][1]); g(30, zz); g(11, l.pts[1][0]); g(21, l.pts[1][1]); g(31, zz); return; }
        g(0, "POLYLINE"); c8(l); g(66, 1); g(10, 0); g(20, 0); g(30, zz); g(70, l.closed ? 1 : 0);
        l.pts.forEach(function (q) { g(0, "VERTEX"); g(8, lay); g(10, q[0]); g(20, q[1]); g(30, zz); });
        g(0, "SEQEND"); g(8, lay);
      });
      P.fills.forEach(function (f) {
        const q = f.pts;
        if (!q || q.length < 3 || f.bg) return; // 가리기는 R12에 없어서 테두리만
        const q3 = q[3] || q[2];
        g(0, "SOLID"); c8(f); g(10, q[0][0]); g(20, q[0][1]); g(30, zz); g(11, q[1][0]); g(21, q[1][1]); g(31, zz);
        g(12, q3[0]); g(22, q3[1]); g(32, zz); g(13, q[2][0]); g(23, q[2][1]); g(33, zz);
      });
      P.texts.forEach(function (t) { g(0, "TEXT"); c8(t); g(10, t.x); g(20, t.y); g(30, zz); g(40, t.size); g(1, t.text); if (t.angle) g(50, t.angle); });
    }
    S.doc.entities.forEach(function (e) {
      const z = e.z || 0;
      sty = styleCodes(e);
      // 3D를 면으로 넣을 때는 두께(39)를 빼서 겹치지 않게
      function head(type) { g(0, type); g(8, e.layer); if (e.height && !options.with3d) g(39, e.height); }
      function poly(pts, closed, bulges) {
        head("POLYLINE"); g(66, 1); g(10, 0); g(20, 0); g(30, z); g(70, closed ? 1 : 0);
        pts.forEach(function (p, i) {
          g(0, "VERTEX"); g(8, e.layer); g(10, p[0]); g(20, p[1]); g(30, z);
          if (bulges && bulges[i]) g(42, bulges[i]); // 곡선 구간 (오토캐드 bulge)
        });
        g(0, "SEQEND"); g(8, e.layer);
      }
      if (CAD.isDim(e)) {
        // 진짜 치수 객체(DIMENSION) + 모양을 담은 블록(*Dn): 오토캐드에서 치수로 선택·수정되고,
        // 도형과 함께 늘리면(STRETCH) 숫자가 저절로 바뀜. 블록이 있어 다른 프로그램에서도 똑같이 보임
        dimNo++;
        const bname = "*D" + dimNo;
        const f = flatten([e], true);
        const tx = f.texts[0];
        T = BL;
        g(0, "BLOCK"); g(8, "0"); g(2, bname); g(70, 1); g(10, 0); g(20, 0); g(30, 0); g(3, bname);
        f.lines.forEach(function (l) {
          for (let i = 0; i < l.pts.length - 1; i++) {
            const a = l.pts[i], b = l.pts[i + 1];
            g(0, "LINE"); g(8, "0"); g(62, 0); g(10, a[0]); g(20, a[1]); g(30, 0); g(11, b[0]); g(21, b[1]); g(31, 0);
          }
        });
        f.fills.forEach(function (t) {
          const q = t.pts;
          g(0, "SOLID"); g(8, "0"); g(62, 0);
          g(10, q[0][0]); g(20, q[0][1]); g(30, 0); g(11, q[1][0]); g(21, q[1][1]); g(31, 0);
          g(12, q[2][0]); g(22, q[2][1]); g(32, 0); g(13, q[2][0]); g(23, q[2][1]); g(33, 0);
        });
        f.texts.forEach(function (t) { g(0, "TEXT"); g(8, "0"); g(62, 0); g(10, t.x); g(20, t.y); g(30, 0); g(40, t.size); g(1, t.text); if (t.angle) g(50, t.angle); });
        g(0, "ENDBLK"); g(8, "0");
        T = EN;
        g(0, "DIMENSION"); g(8, e.layer); g(2, bname); g(3, "STANDARD");
        if (e.type === "dim") {
          const dg = CAD.dimGeometry(e);
          const m = tx.mid || dg.mid;
          g(10, dg.b[0]); g(20, dg.b[1]); g(30, 0);
          g(11, m[0]); g(21, m[1]); g(31, 0);
          // "회전 치수"를 두 점 방향 각도로: 정렬 치수와 같고, 어느 프로그램에서나 같은 값으로 다시 그려짐
          g(70, 32); g(1, dxfDimText(e));
          // 글자가 거꾸로 서지 않게 각도를 -90°~90° 쪽으로 (두 점 순서만 바꿈, 값은 같음)
          let an = (Math.atan2(e.y2 - e.y1, e.x2 - e.x1) * 180) / Math.PI, p1 = [e.x1, e.y1], p2 = [e.x2, e.y2];
          if (typeof e.dang === "number") an = dg.angle; // 가로·세로 치수는 그 방향 그대로 (두 점은 실제 위치)
          else if (an > 90.0001 || an <= -89.9999) { an = an > 0 ? an - 180 : an + 180; const t = p1; p1 = p2; p2 = t; }
          g(13, p1[0]); g(23, p1[1]); g(33, 0); g(14, p2[0]); g(24, p2[1]); g(34, 0);
          g(50, an);
        } else {
          const rg = CAD.radGeometry(e);
          const a = (e.ang * Math.PI) / 180, ux = Math.cos(a), uy = Math.sin(a);
          const far = [e.cx + e.r * ux, e.cy + e.r * uy];
          const tm = [tx.x + (tx.text.length * tx.size * 0.3), tx.y + tx.size / 2];
          const lead = Math.hypot(rg.end[0] - far[0], rg.end[1] - far[1]);
          if (e.type === "dimdia") {
            g(10, e.cx - e.r * ux); g(20, e.cy - e.r * uy); g(30, 0);
            g(11, tm[0]); g(21, tm[1]); g(31, 0);
            g(70, 35); g(1, dxfDimText(e));
            g(15, far[0]); g(25, far[1]); g(35, 0);
          } else {
            g(10, e.cx); g(20, e.cy); g(30, 0);
            g(11, tm[0]); g(21, tm[1]); g(31, 0);
            g(70, 36); g(1, dxfDimText(e));
            g(15, far[0]); g(25, far[1]); g(35, 0);
          }
          g(40, lead);
        }
        return;
      }
      switch (e.type) {
        case "line": head("LINE"); g(10, e.x1); g(20, e.y1); g(30, z); g(11, e.x2); g(21, e.y2); g(31, z); break;
        case "circle": head("CIRCLE"); g(10, e.cx); g(20, e.cy); g(30, z); g(40, e.r); break;
        case "arc": head("ARC"); g(10, e.cx); g(20, e.cy); g(30, z); g(40, e.r); g(50, ((e.a1 % 360) + 360) % 360); g(51, ((e.a2 % 360) + 360) % 360); break;
        case "rect": poly(CAD.outline(e), true); break;
        case "polyline": poly(e.pts, e.closed, e.bulges); break;
        case "text":
          // 여러 줄 글자는 줄마다 TEXT 하나씩 (어느 프로그램에서나 그대로 보임)
          CAD.textRows(e).forEach(function (r) { head("TEXT"); g(10, r.x); g(20, r.y); g(30, z); g(40, e.size); g(1, r.text); if (e.angle) g(50, e.angle); });
          break;
        case "insert": {
          const bn = dxfBlockName(e.name);
          if (!written[bn]) {
            written[bn] = true;
            const keep = T;
            T = BL;
            g(0, "BLOCK"); g(8, "0"); g(2, bn); g(70, 0); g(10, 0); g(20, 0); g(30, 0); g(3, bn);
            writePrims(CAD.prims({ type: "insert", name: e.name, x: 0, y: 0, s: 1, rot: 0, mx: 1, layer: "0" }, { noFill: true }), "0", 0);
            g(0, "ENDBLK"); g(8, "0");
            T = keep;
          }
          head("INSERT"); g(2, bn); g(10, e.x); g(20, e.y); g(30, z);
          g(41, e.s); g(42, e.s * (e.mx < 0 ? -1 : 1)); g(43, e.s); if (e.rot) g(50, e.rot);
          break;
        }
        case "point": head("POINT"); g(10, e.x); g(20, e.y); g(30, z); break;
        case "xline": head(e.ray ? "RAY" : "XLINE"); g(10, e.x); g(20, e.y); g(30, z); g(11, e.ux); g(21, e.uy); g(31, 0); break;
        default: {
          // 새 도형: 선 → LINE/POLYLINE, 칠 → SOLID, 글자 → TEXT
          const P = CAD.prims && CAD.prims(e, { noFill: true });
          if (P) writePrims(P, e.layer, z);
        }
      }
    });
    sty = null;
    if (options.with3d && CAD.meshTriangles) {
      CAD.meshTriangles().forEach(function (m) {
        m.tris.forEach(function (t) {
          g(0, "3DFACE"); g(8, m.layer);
          [t[0], t[1], t[2], t[2]].forEach(function (v, i) { g(10 + i, v[0]); g(20 + i, v[1]); g(30 + i, v[2]); });
        });
      });
    }
    g(0, "ENDSEC"); g(0, "EOF");
    T = L;
    g(0, "SECTION"); g(2, "BLOCKS");
    Array.prototype.push.apply(L, BL);
    g(0, "ENDSEC");
    g(0, "SECTION"); g(2, "ENTITIES");
    Array.prototype.push.apply(L, EN);
    return L.join("\r\n") + "\r\n";
  }

// ---------- DXF 읽기 ----------
  // 오토캐드 도면(R12 ~ 2018)의 모형 공간: 선·원·호·폴리선·타원·스플라인·해치·글자(TEXT/MTEXT)·치수·지시선·솔리드,
  // 블록(BLOCK/INSERT, 배열 INSERT, 속성 ATTRIB). 종이 공간(배치) 도형은 건너뜀.
  const D2R = Math.PI / 180;
  function parseDxf(text) {
    const lines = text.split(/\r?\n/);
    const pairs = [];
    for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i], 10), undxfText(lines[i + 1].trim())]);
    const layers = {}, blocks = {}, skippedTypes = {};
    const out = [];
    let section = null, i = 0, skipped = 0, paper = 0, units = 0;
    const paperEnts = [];
    // 치수 스타일: 기본값(헤더 $DIM…) + 스타일 표(DIMSTYLE) + 치수마다 덮어쓴 값(XDATA DSTYLE)
    const dimHdr = { 140: 2.5, 41: 2.5, 40: 1 }, dimStyles = {};
    const HDR_DIM = { $DIMTXT: 140, $DIMASZ: 41, $DIMSCALE: 40, $DIMDEC: 271 };
    function readEntity() {
      const type = pairs[i][1];
      const d = { type: type, codes: [] };
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) { d.codes.push(pairs[i]); i++; }
      return d;
    }
    function val(d, code, def) {
      const p = d.codes.find(function (c) { return c[0] === code; });
      return p ? p[1] : def;
    }
    function num(d, code, def) { const v = parseFloat(val(d, code, def)); return isFinite(v) ? v : def; }
    function nums(d, code) { return d.codes.filter(function (c) { return c[0] === code; }).map(function (c) { return parseFloat(c[1]); }); }
    function skip(type) { skipped++; skippedTypes[type] = (skippedTypes[type] || 0) + 1; }

    // 원·호·폴리선 등은 "물체 좌표(OCS)"로 저장됨. 돌출 방향이 -Z면(대칭 복사한 도형) x를 뒤집어야 함
    function flipped(d) { return num(d, 230, 1) < 0; }

    // 균일 B-스플라인/NURBS 값 (de Boor)
    function nurbs(ctrl, knots, w, p, N) {
      const n = ctrl.length;
      if (n < 2) return ctrl.slice();
      if (!knots || knots.length !== n + p + 1) { knots = []; for (let k = 0; k < n + p + 1; k++) knots.push(k < p + 1 ? 0 : k > n - 1 ? n - p : k - p); }
      const t0 = knots[p], t1 = knots[n], res = [];
      for (let s = 0; s <= N; s++) {
        let t = t0 + ((t1 - t0) * s) / N;
        if (s === N) t = t1 - 1e-10 * Math.max(1, Math.abs(t1));
        let k = p;
        while (k < n - 1 && knots[k + 1] <= t) k++;
        const dd = [];
        for (let j = 0; j <= p; j++) {
          const c = ctrl[k - p + j], ww = w && w.length === n ? w[k - p + j] : 1;
          dd.push([c[0] * ww, c[1] * ww, ww]);
        }
        for (let r = 1; r <= p; r++) {
          for (let j = p; j >= r; j--) {
            const ii = k - p + j, den = knots[ii + p - r + 1] - knots[ii], a = den ? (t - knots[ii]) / den : 0;
            dd[j] = [0, 1, 2].map(function (q) { return (1 - a) * dd[j - 1][q] + a * dd[j][q]; });
          }
        }
        res.push([dd[p][0] / dd[p][2], dd[p][1] / dd[p][2]]);
      }
      return res;
    }
    function ellipsePoints(c, m, ratio, t0, t1, n) {
      const L = Math.hypot(m[0], m[1]), ang = Math.atan2(m[1], m[0]), ca = Math.cos(ang), sa = Math.sin(ang);
      if (t1 <= t0) t1 += Math.PI * 2;
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const t = t0 + ((t1 - t0) * k) / n, x = L * Math.cos(t), y = L * ratio * Math.sin(t);
        pts.push([c[0] + x * ca - y * sa, c[1] + x * sa + y * ca]);
      }
      return pts;
    }
    // MTEXT 서식 코드 지우기 → 줄 목록
    function mtextLines(s) {
      s = s.replace(/\\\\/g, "\u0001").replace(/\\[Pp]/g, "\n").replace(/\\~/g, " ")
        .replace(/\\S([^;^#/]*)[\^#/]([^;]*);/g, "$1/$2")
        .replace(/\\[ACcFfHhQqTtWwp][^;]*;/g, "").replace(/\\[LlOoKkNn]/g, "").replace(/[{}]/g, "").replace(/\u0001/g, "\\");
      return s.split("\n");
    }
    function textW(t, h) { return String(t).length * h * 0.62; }

    // HATCH 경계 → 점 목록들
    function hatchLoops(d) {
      const c = d.codes, loops = [];
      let k = c.findIndex(function (x) { return x[0] === 91; });
      if (k < 0) return loops;
      const nPaths = parseInt(c[k][1], 10);
      k++;
      const get = function () { return c[k++]; };
      const F = function () { return parseFloat(get()[1]); };
      const seek = function (code) { while (k < c.length && c[k][0] !== code) k++; };
      for (let pth = 0; pth < nPaths && k < c.length; pth++) {
        seek(92);
        const flags = parseInt(get()[1], 10), pts = [];
        if (flags & 2) {
          // 폴리선 경계
          seek(72); const hasB = parseInt(get()[1], 10); seek(73); get(); seek(93);
          const nv = parseInt(get()[1], 10), vs = [];
          for (let v = 0; v < nv; v++) {
            seek(10); const x = F(); const y = F(); let b = 0;
            if (hasB && c[k] && c[k][0] === 42) b = F();
            vs.push([x, y, b]);
          }
          vs.forEach(function (v, j) {
            const nx = vs[(j + 1) % vs.length];
            pts.push([v[0], v[1]]);
            if (v[2]) {
              const g = CAD.bulgeArc([v[0], v[1]], [nx[0], nx[1]], v[2]);
              const n = Math.max(4, Math.ceil(Math.abs(g.sweep) / (Math.PI / 24)));
              for (let q = 1; q < n; q++) { const a = g.start + (g.sweep * q) / n; pts.push([g.cx + g.r * Math.cos(a), g.cy + g.r * Math.sin(a)]); }
            }
          });
        } else {
          seek(93);
          const ne = parseInt(get()[1], 10);
          for (let e = 0; e < ne && k < c.length; e++) {
            seek(72);
            const et = parseInt(get()[1], 10);
            let seg = [];
            if (et === 1) { const x1 = F(), y1 = F(), x2 = F(), y2 = F(); seg = [[x1, y1], [x2, y2]]; }
            else if (et === 2) {
              const cx = F(), cy = F(), r = F(), s = F(), en = F(), ccw = parseInt(get()[1], 10);
              let a0 = s, a1 = en;
              if (!ccw) { a0 = -s; a1 = -en; }
              let sw = ccw ? a1 - a0 : a1 - a0;
              if (ccw && sw <= 0) sw += 360;
              if (!ccw && sw >= 0) sw -= 360;
              const n = Math.max(4, Math.ceil(Math.abs(sw) / 7.5));
              for (let q = 0; q <= n; q++) { const a = (a0 + (sw * q) / n) * D2R; seg.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
            } else if (et === 3) {
              const cx = F(), cy = F(), mx = F(), my = F(), ratio = F(), s = F(), en = F(), ccw = parseInt(get()[1], 10);
              let t0 = s * D2R, t1 = en * D2R;
              if (!ccw) { t0 = -s * D2R; t1 = -en * D2R; }
              const ptsE = ccw ? ellipsePoints([cx, cy], [mx, my], ratio, t0, t1, 32) : ellipsePoints([cx, cy], [mx, my], ratio, t1, t0, 32).reverse();
              seg = ptsE;
            } else if (et === 4) {
              seek(94); const deg = parseInt(get()[1], 10);
              seek(95); const nk = parseInt(get()[1], 10); seek(96); const nc = parseInt(get()[1], 10);
              const knots = [], ctrl = [], w = [];
              for (let q = 0; q < nk; q++) { seek(40); knots.push(F()); }
              for (let q = 0; q < nc; q++) { seek(10); const x = F(), y = F(); ctrl.push([x, y]); if (c[k] && c[k][0] === 42) w.push(F()); }
              seg = nurbs(ctrl, knots, w.length === nc ? w : null, deg, Math.max(16, nc * 6));
            }
            seg.forEach(function (q) { const l = pts[pts.length - 1]; if (!l || Math.hypot(l[0] - q[0], l[1] - q[1]) > 1e-9) pts.push(q); });
          }
        }
        // 원본 경계 개수(97)와 핸들(330)은 건너뜀
        if (pts.length > 2) {
          const f0 = pts[0], fl = pts[pts.length - 1];
          if (Math.hypot(f0[0] - fl[0], f0[1] - fl[1]) < 1e-9) pts.pop();
          loops.push(pts);
        }
      }
      return loops;
    }

    // 한 도형 → 이 앱의 도형들 (sink에 넣음)
    function conv(d, sink) {
      const layer = val(d, 8, "0");
      if (!(layer in layers)) layers[layer] = null;
      const base = { layer: layer };
      // 도형마다 색(420 정확한 색 > 62 색 번호, 256=층 따름 0=블록 따름)과 선 굵기(370, 1/100 mm)
      const tc = val(d, 420, null), ci = parseInt(val(d, 62, "256"), 10);
      if (tc !== null && isFinite(parseInt(tc, 10))) base.color = "#" + (parseInt(tc, 10) & 0xffffff).toString(16).padStart(6, "0");
      else if (ci >= 1 && ci <= 255) { const hx = aciHex(ci); if (hx) base.color = hx; }
      const lwv = parseInt(val(d, 370, "-1"), 10);
      if (lwv > 0) base.lw = lwv / 100;
      const ltn = String(val(d, 6, "")).toUpperCase(), LTE = { CENTER: "center", CENTER2: "center", HIDDEN: "hidden", HIDDEN2: "hidden", DASHED: "dashed", PHANTOM: "phantom", DASHDOT: "center", DOT: "dot", CONTINUOUS: "continuous" };
      if (LTE[ltn]) base.lt = LTE[ltn];
      const h = num(d, 39, 0);
      if (h) base.height = Math.abs(h);
      const z = num(d, 30, 0);
      if (z) base.z = z;
      const fl = flipped(d);
      const X = function (x) { return fl ? -x : x; };
      const t = d.type;
      if (t === "LINE") sink.push(Object.assign(base, { type: "line", x1: num(d, 10, 0), y1: num(d, 20, 0), x2: num(d, 11, 0), y2: num(d, 21, 0) }));
      else if (t === "CIRCLE") sink.push(Object.assign(base, { type: "circle", cx: X(num(d, 10, 0)), cy: num(d, 20, 0), r: num(d, 40, 1) }));
      else if (t === "POINT") { delete base.height; sink.push(Object.assign(base, { type: "point", x: num(d, 10, 0), y: num(d, 20, 0) })); }
      else if (t === "XLINE" || t === "RAY") {
        delete base.height; delete base.z;
        const ux = num(d, 11, 1), uy = num(d, 21, 0);
        if (Math.hypot(ux, uy) > 1e-12) sink.push(Object.assign(base, { type: "xline", x: num(d, 10, 0), y: num(d, 20, 0), ux: ux, uy: uy, ray: t === "RAY" }));
      }
      else if (t === "ARC") {
        let a1 = num(d, 50, 0), a2 = num(d, 51, 360);
        if (fl) { const s = a1; a1 = 180 - a2; a2 = 180 - s; }
        sink.push(Object.assign(base, { type: "arc", cx: X(num(d, 10, 0)), cy: num(d, 20, 0), r: num(d, 40, 1), a1: a1, a2: a2 }));
      } else if (t === "LWPOLYLINE") {
        const pts = [];
        let cur = null;
        d.codes.forEach(function (c) {
          if (c[0] === 10) { cur = [X(parseFloat(c[1])), 0, 0]; pts.push(cur); }
          if (c[0] === 20 && cur) cur[1] = parseFloat(c[1]);
          if (c[0] === 42 && cur) cur[2] = (parseFloat(c[1]) || 0) * (fl ? -1 : 1);
        });
        delete base.z;
        const el = num(d, 38, 0);
        if (el) base.z = el;
        if (pts.length >= 2) sink.push(Object.assign(base, { type: "polyline", pts: pts, closed: (parseInt(val(d, 70, "0"), 10) & 1) === 1 }));
      } else if (t === "POLYLINE") {
        const pts = d.verts.map(function (v) { return [X(v[0]), v[1], v[2] * (fl ? -1 : 1)]; });
        if (pts.length >= 2) sink.push(Object.assign(base, { type: "polyline", pts: pts, closed: (parseInt(val(d, 70, "0"), 10) & 1) === 1 }));
      } else if (t === "ELLIPSE") {
        const c = [num(d, 10, 0), num(d, 20, 0)], m = [num(d, 11, 1), num(d, 21, 0)], ratio = num(d, 40, 1);
        let t0 = num(d, 41, 0), t1 = num(d, 42, Math.PI * 2);
        delete base.height;
        const full = Math.abs(Math.abs(t1 - t0) - Math.PI * 2) < 1e-6;
        if (full) {
          const cx = fl ? -c[0] : c[0], mx = fl ? -m[0] : m[0], L = Math.hypot(mx, m[1]);
          sink.push(Object.assign(base, { type: "ellipse", cx: cx, cy: c[1], rx: L, ry: L * ratio, rot: Math.atan2(m[1], mx) / D2R }));
        } else {
          const pts = ellipsePoints(c, m, ratio, t0, t1, 48).map(function (q) { return [X(q[0]), q[1]]; });
          sink.push(Object.assign(base, { type: "polyline", pts: pts, closed: false }));
        }
      } else if (t === "SPLINE") {
        delete base.height;
        const deg = parseInt(val(d, 71, "3"), 10), xs = nums(d, 10), ys = nums(d, 20), knots = nums(d, 40), w = nums(d, 41);
        const closed = (parseInt(val(d, 70, "0"), 10) & 1) === 1;
        let pts;
        if (xs.length >= 2) {
          const ctrl = xs.map(function (x, k) { return [x, ys[k] || 0]; });
          pts = nurbs(ctrl, knots, w.length === ctrl.length ? w : null, Math.min(deg, ctrl.length - 1), Math.min(400, Math.max(24, ctrl.length * 10)));
        } else {
          const fx = nums(d, 11), fy = nums(d, 21);
          if (fx.length < 2) { skip(t); return; }
          sink.push(Object.assign(base, { type: "spline", pts: fx.map(function (x, k) { return [x, fy[k] || 0]; }), closed: closed }));
          return;
        }
        if (closed && pts.length > 2) pts.pop();
        sink.push(Object.assign(base, { type: "polyline", pts: pts, closed: closed }));
      } else if (t === "HATCH") {
        delete base.height; delete base.z;
        const loops = hatchLoops(d);
        if (!loops.length) { skip(t); return; }
        const name = String(val(d, 2, "")).toUpperCase(), solid = parseInt(val(d, 70, "0"), 10) === 1 || name === "SOLID";
        const angs = nums(d, 53), ox = nums(d, 45), oy = nums(d, 46);
        let pattern = "ansi31", ha = num(d, 52, 0), hs = 3.175 * num(d, 41, 1);
        if (angs.length) {
          ha = angs[0] - 45;
          const sp = Math.hypot(ox[0] || 0, oy[0] || 0);
          if (sp > 1e-9) hs = sp;
          if (angs.length > 1 && angs.some(function (a) { return Math.abs(((a - angs[0]) % 180 + 180) % 180) > 1; })) pattern = "ansi37";
        }
        if (solid) pattern = "solid";
        if (/GRADIENT/.test(name)) pattern = "solid";
        sink.push(Object.assign(base, { type: "hatch", loops: loops, pattern: pattern, hs: hs, ha: ha }));
      } else if (t === "SOLID" || t === "TRACE") {
        delete base.height;
        const q = [10, 11, 13, 12].map(function (cd) { return [X(num(d, cd, 0)), num(d, cd + 10, 0)]; });
        const loop = q.filter(function (p, k) { return !k || Math.hypot(p[0] - q[k - 1][0], p[1] - q[k - 1][1]) > 1e-9; });
        if (loop.length >= 3) sink.push(Object.assign(base, { type: "hatch", loops: [loop], pattern: "solid", hs: 3, ha: 0 }));
      } else if (t === "LEADER") {
        delete base.height; delete base.z;
        const xs = nums(d, 10), ys = nums(d, 20);
        if (xs.length >= 2) sink.push(Object.assign(base, { type: "leader", pts: xs.map(function (x, k) { return [x, ys[k] || 0]; }), text: "", size: 2.5 }));
      } else if (t === "DIMENSION") {
        // 치수 객체 → 이 앱의 치수 (가로·세로·정렬 / 각도 / 지름 / 반지름)
        const kind = parseInt(val(d, 70, "0"), 10) & 7;
        const P = function (c) { return [num(d, c, 0), num(d, c + 10, 0)]; };
        delete base.z; delete base.height;
        const ds = Object.assign({}, dimHdr, dimStyles[String(val(d, 3, "STANDARD")).toUpperCase()] || {});
        const xi = d.codes.findIndex(function (c) { return c[0] === 1000 && /^DSTYLE$/i.test(c[1]); });
        if (xi >= 0) for (let k = xi + (d.codes[xi + 1] && d.codes[xi + 1][0] === 1002 ? 2 : 1); k + 1 < d.codes.length && d.codes[k][0] === 1070; k += 2) ds[parseInt(d.codes[k][1], 10)] = parseFloat(d.codes[k + 1][1]);
        const dsc = ds[40] > 0 ? ds[40] : 1;
        if (ds[140] > 0) base.ts = ds[140] * dsc;
        if (ds[41] > 0) base.as = ds[41] * dsc;
        if (ds[271] >= 0) base.dec = ds[271];
        if (kind === 0 || kind === 1) {
          const a = P(13), q = P(10);
          let b = P(14);
          const dtx = String(val(d, 1, "") || "").replace(/\\P/g, " ").replace(/\{|\}/g, "").replace(/%%c/gi, "Ø").replace(/%%p/gi, "±").replace(/%%d/gi, "°");
          if (dtx && dtx !== "<>") base.txt = dtx;
          if (kind === 0) {
            // 회전(가로·세로) 치수: 두 점은 그대로, 방향 각도(dang)로 잰 길이
            const an = num(d, 50, 0), r = an * D2R, nx = -Math.sin(r), ny = Math.cos(r);
            const dir = (b[0] - a[0]) * Math.cos(r) + (b[1] - a[1]) * Math.sin(r), perp = (b[0] - a[0]) * nx + (b[1] - a[1]) * ny;
            if (Math.abs(perp) > 1e-9 && Math.abs(dir) > 1e-9) {
              sink.push(Object.assign(base, { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], dang: an, off: (q[0] - a[0]) * nx + (q[1] - a[1]) * ny }));
              return;
            }
          }
          const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
          const off = ((q[0] - a[0]) * -dy + (q[1] - a[1]) * dx) / len;
          sink.push(Object.assign(base, { type: "dim", x1: a[0], y1: a[1], x2: b[0], y2: b[1], off: off }));
        } else if (kind === 2 || kind === 5) {
          let c, rays, arcP;
          const ang = function (p) { return Math.atan2(p[1] - c[1], p[0] - c[0]) / D2R; };
          if (kind === 2) {
            c = CAD.lineHit(P(13), P(14), P(10), P(15));
            if (!c) { skip("DIMENSION"); return; }
            arcP = P(16);
            const a = Math.atan2(P(14)[1] - P(13)[1], P(14)[0] - P(13)[0]) / D2R, b = Math.atan2(P(15)[1] - P(10)[1], P(15)[0] - P(10)[0]) / D2R;
            rays = [a, a + 180, b, b + 180];
          } else { c = P(15); arcP = P(10); rays = [ang(P(13)), ang(P(14))]; }
          const n = function (x) { return ((x % 360) + 360) % 360; };
          const r = rays.map(n).sort(function (p, q) { return p - q; }), A = n(ang(arcP));
          let sec = [r[0], r[1]];
          for (let k = 0; k < r.length; k++) {
            const lo = r[k], hi = k + 1 < r.length ? r[k + 1] : r[0] + 360;
            if ((A >= lo && A <= hi) || (A + 360 >= lo && A + 360 <= hi)) { sec = [lo, hi]; break; }
          }
          const rad = Math.hypot(arcP[0] - c[0], arcP[1] - c[1]);
          if (rad > 0) sink.push(Object.assign(base, { type: "dimang", cx: c[0], cy: c[1], r: rad, a1: sec[0], a2: sec[1] }));
        } else if (kind === 3) {
          const a = P(10), b = P(15);
          const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
          sink.push(Object.assign(base, { type: "dimdia", cx: cx, cy: cy, r: Math.hypot(b[0] - cx, b[1] - cy), ang: Math.atan2(b[1] - cy, b[0] - cx) / D2R }));
        } else if (kind === 4) {
          const c = P(10), b = P(15);
          sink.push(Object.assign(base, { type: "dimrad", cx: c[0], cy: c[1], r: Math.hypot(b[0] - c[0], b[1] - c[1]), ang: Math.atan2(b[1] - c[1], b[0] - c[0]) / D2R }));
        } else skip("DIMENSION(좌표)");
      } else if (t === "TEXT" || t === "ATTRIB") {
        if (t === "ATTRIB" && (parseInt(val(d, 70, "0"), 10) & 1)) return; // 숨은 속성
        delete base.height; delete base.z;
        const s = String(val(d, 1, "")), hh = num(d, 40, 2.5), hz = parseInt(val(d, 72, "0"), 10), vt = parseInt(val(d, t === "ATTRIB" ? 74 : 73, "0"), 10);
        let x = X(num(d, 10, 0)), y = num(d, 20, 0), an = num(d, 50, 0);
        if (fl) { an = 180 - an; while (an > 90) an -= 180; while (an <= -90) an += 180; }
        if (hz || vt) {
          x = X(num(d, 11, x)); y = num(d, 21, y);
          // 맞춤점에서 글자 왼쪽 아래(기준선)까지: 글자 방향으로 dx, 수직으로 dy
          let dx = 0, dy = 0;
          if (hz === 1 || hz === 4) dx = -textW(s, hh) / 2;
          else if (hz === 2) dx = -textW(s, hh);
          if (vt === 2 || hz === 4) dy = -hh / 2;
          else if (vt === 3) dy = -hh;
          const ca = Math.cos(an * D2R), sa = Math.sin(an * D2R);
          x += dx * ca - dy * sa; y += dx * sa + dy * ca;
        }
        if (s.trim()) sink.push(Object.assign(base, { type: "text", x: x, y: y, size: hh, text: s, angle: an }));
      } else if (t === "MTEXT") {
        delete base.height; delete base.z;
        const raw = d.codes.filter(function (c) { return c[0] === 3; }).map(function (c) { return c[1]; }).join("") + String(val(d, 1, ""));
        const hh = num(d, 40, 2.5), at = parseInt(val(d, 71, "1"), 10), gap = hh * 1.667 * num(d, 44, 1);
        const ls = mtextLines(raw).filter(function (l, k, arr) { return l.trim() || k < arr.length - 1; });
        const x0 = num(d, 10, 0), y0 = num(d, 20, 0), total = (ls.length - 1) * gap + hh;
        // 글자 방향: 11/21(방향 벡터)이 있으면 그것, 아니면 50(각도)
        const an = val(d, 11, null) !== null ? Math.atan2(num(d, 21, 0), num(d, 11, 1)) / D2R : num(d, 50, 0);
        const ca = Math.cos(an * D2R), sa = Math.sin(an * D2R);
        const top = at <= 3 ? 0 : at <= 6 ? total / 2 : total; // 삽입점에서 첫 줄 위까지
        ls.forEach(function (l, k) {
          if (!l.trim()) return;
          let dx = 0;
          if (at % 3 === 2) dx = -textW(l, hh) / 2;
          else if (at % 3 === 0) dx = -textW(l, hh);
          const dy = top - hh - k * gap;
          sink.push(Object.assign({}, base, { type: "text", x: x0 + dx * ca - dy * sa, y: y0 + dx * sa + dy * ca, size: hh, text: l, angle: an }));
        });
      } else if (t === "INSERT") {
        delete base.height;
        const name = String(val(d, 2, ""));
        let sx = num(d, 41, 1), sy = num(d, 42, 1), rot = num(d, 50, 0);
        let x = num(d, 10, 0);
        if (fl) { x = -x; sx = -sx; rot = 180 - rot; }
        let mx = 1;
        if (sx < 0 && sy < 0) { rot += 180; sx = -sx; sy = -sy; }
        else if (sy < 0) { mx = -1; sy = -sy; }
        else if (sx < 0) { mx = -1; sx = -sx; rot += 180; }
        const s = Math.abs(sx - sy) < 1e-9 ? sx : Math.sqrt(sx * sy); // 가로·세로 배율이 다르면 평균 (근사)
        const cols = Math.max(1, parseInt(val(d, 70, "1"), 10) || 1), rows = Math.max(1, parseInt(val(d, 71, "1"), 10) || 1);
        const cs = num(d, 44, 0), rs = num(d, 45, 0), r0 = num(d, 50, 0) * D2R;
        for (let rr = 0; rr < rows; rr++) for (let cc = 0; cc < cols; cc++) {
          const dx = cc * cs, dy = rr * rs;
          sink.push(Object.assign({}, base, { type: "insert", name: name, x: x + dx * Math.cos(r0) - dy * Math.sin(r0), y: num(d, 20, 0) + dx * Math.sin(r0) + dy * Math.cos(r0), s: s || 1, rot: rot, mx: mx, _nonUniform: Math.abs(sx - sy) > 1e-9 }));
        }
        (d.attribs || []).forEach(function (a) { conv(a, sink); });
      } else if (t === "ATTDEF" || t === "VIEWPORT" || t === "ACAD_PROXY_ENTITY") { if (t !== "ATTDEF" && t !== "VIEWPORT") skip(t); }
      else skip(t);
    }

    // 다음 도형 읽기 (POLYLINE·INSERT 뒤에 따라오는 VERTEX·ATTRIB까지 묶음)
    function readFull() {
      const d = readEntity();
      if (d.type === "POLYLINE") {
        d.verts = [];
        while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === "VERTEX") {
          const v = readEntity();
          if (parseInt(val(v, 70, "0"), 10) & 16) continue; // 스플라인 조정점
          d.verts.push([num(v, 10, 0), num(v, 20, 0), num(v, 42, 0)]);
        }
        if (i < pairs.length && pairs[i][1] === "SEQEND") readEntity();
      } else if (d.type === "INSERT" && val(d, 66, "0") === "1") {
        d.attribs = [];
        while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === "ATTRIB") d.attribs.push(readEntity());
        if (i < pairs.length && pairs[i][1] === "SEQEND") readEntity();
      }
      return d;
    }

    let blk = null;
    while (i < pairs.length) {
      const p = pairs[i];
      if (p[0] === 0 && p[1] === "SECTION") { section = pairs[i + 1] && pairs[i + 1][1]; i += 2; continue; }
      if (p[0] === 0 && p[1] === "ENDSEC") { section = null; i++; continue; }
      if (p[0] === 9 && p[1] === "$INSUNITS" && section === "HEADER") { units = parseInt(pairs[i + 1][1], 10) || 0; i += 2; continue; }
      if (p[0] === 9 && HDR_DIM[p[1]] && section === "HEADER") { const v = parseFloat(pairs[i + 1][1]); if (isFinite(v)) dimHdr[HDR_DIM[p[1]]] = v; i += 2; continue; }
      if (p[0] === 0 && section === "TABLES" && p[1] === "DIMSTYLE") {
        const d = readEntity();
        const st = {};
        [140, 41, 40, 271].forEach(function (c) { const v = parseFloat(val(d, c, "")); if (isFinite(v)) st[c] = v; });
        dimStyles[String(val(d, 2, "")).toUpperCase()] = st;
        continue;
      }
      if (p[0] === 0 && section === "TABLES" && p[1] === "LAYER") {
        const d = readEntity();
        const name = val(d, 2, "0");
        const lc = Math.abs(parseInt(val(d, 62, "7"), 10)), ltc = val(d, 420, null), llw = parseInt(val(d, 370, "-3"), 10);
        layers[name] = {
          color: ltc !== null ? "#" + (parseInt(ltc, 10) & 0xffffff).toString(16).padStart(6, "0") : lc === 7 ? null : aciHex(lc),
          lt: String(val(d, 6, "CONTINUOUS")).toUpperCase(), off: parseInt(val(d, 62, "7"), 10) < 0, lw: llw > 0 ? llw / 100 : 0,
          frozen: Boolean(parseInt(val(d, 70, "0"), 10) & 1), locked: Boolean(parseInt(val(d, 70, "0"), 10) & 4), noplot: val(d, 290, "1") === "0",
        };
        continue;
      }
      if (p[0] === 0 && section === "BLOCKS") {
        if (p[1] === "BLOCK") {
          const d = readEntity();
          const name = String(val(d, 2, ""));
          // 모형·종이 공간과 치수 모양(*D)은 블록으로 쓰지 않음
          blk = /^\*(MODEL_SPACE|PAPER_SPACE|D\d)/i.test(name) || !name ? null : { name: name, base: [num(d, 10, 0), num(d, 20, 0)], ents: [] };
          continue;
        }
        if (p[1] === "ENDBLK") { if (blk) blocks[blk.name] = blk; blk = null; readEntity(); continue; }
        if (p[0] === 0) { const d = readFull(); if (blk) conv(d, blk.ents); continue; }
      }
      if (p[0] === 0 && section === "ENTITIES") {
        const d = readFull();
        if (val(d, 67, "0") === "1") { paper++; conv(d, paperEnts); continue; } // 종이 공간(배치): 숨긴 "배치" 층으로
        conv(d, out);
        continue;
      }
      i++;
    }
    return { entities: out, paperEntities: paperEnts, layers: layers, blocks: blocks, skipped: skipped, skippedTypes: skippedTypes, paper: paper, units: units };
  }

  const DXF_UNITS = { 1: "인치", 2: "피트", 4: "mm", 5: "cm", 6: "m" };
  function importDxf(text) {
    const r = parseDxf(text);
    if (!r.entities.length && !r.paperEntities.length) throw new Error("DXF에서 읽을 수 있는 도형이 없어요");
    CAD.checkpoint();
    const S2 = CAD.state;
    const LT = { CENTER: "center", CENTER2: "center", CENTERX2: "center", HIDDEN: "hidden", HIDDEN2: "hidden", DASHED: "dashed", DASHED2: "dashed", DASHEDX2: "dashed", PHANTOM: "phantom", PHANTOM2: "phantom", DASHDOT: "center", DOT: "dot", DOT2: "dot", DOTX2: "dot" };
    Object.keys(r.layers).forEach(function (name) {
      const info = r.layers[name] || {};
      const l = CAD.addLayer(name, info.color || undefined);
      if (LT[info.lt]) l.lt = LT[info.lt];
      if (info.off) l.hidden = true;
      if (info.lw) l.lw = info.lw;
      if (info.frozen) l.frozen = true;
      if (info.locked) l.locked = true;
      if (info.noplot) l.noplot = true;
    });
    // 배치(종이 공간) 도형: 표제란 등. 모형과 섞이지 않게 "배치" 층에 숨겨 둠 (층 창에서 켜면 보임)
    if (r.paperEntities.length) {
      const pl = CAD.addLayer("배치", "#9aa0a6");
      pl.hidden = true;
      r.paperEntities.forEach(function (e) { e.layer = "배치"; });
    }
    // 블록 정의 (기준점이 (0,0)이 되게)
    const blocks = S2.doc.blocks || (S2.doc.blocks = {});
    let bad = 0;
    Object.keys(r.blocks).forEach(function (name) {
      const b = r.blocks[name], ents = [];
      b.ents.forEach(function (src) {
        try {
          const e = CAD.normalize(src);
          if (b.base[0] || b.base[1]) CAD.move([e], -b.base[0], -b.base[1]);
          ents.push(e);
        } catch (err) { bad++; }
      });
      const old = blocks[name];
      blocks[name] = { ents: ents, ver: ((old && old.ver) || 0) + 1 };
    });
    // 도형은 한 번에 넣고 마지막에 한 번만 다시 그림 (큰 도면도 빠르게)
    let n = 0, approx = 0;
    r.entities.concat(r.paperEntities).forEach(function (src) {
      try {
        if (src._nonUniform) approx++;
        const e = CAD.normalize(src);
        e.id = S2.doc.nextId++;
        S2.doc.entities.push(e);
        n++;
      } catch (err) { bad++; }
    });
    CAD.changed();
    return { count: n - r.paperEntities.length, skipped: r.skipped + bad, skippedTypes: r.skippedTypes, blocks: Object.keys(r.blocks).length, paper: r.paper, units: DXF_UNITS[r.units] || "", approx: approx };
  }

  // ---------- AI에게 보여 줄 그림 ----------
  function snapshotPng(width, height) {
    width = width || 900; height = height || 640;
    const cv = document.createElement("canvas");
    cv.width = width; cv.height = height;
    const cx = cv.getContext("2d");
    const list = visible();
    const ex = CAD.extents(list) || [0, 0, 100, 100];
    const w = Math.max(ex[2] - ex[0], 1), h = Math.max(ex[3] - ex[1], 1);
    const v = { cx: (ex[0] + ex[2]) / 2, cy: (ex[1] + ex[3]) / 2, scale: Math.min((width * 0.85) / w, (height * 0.85) / h) };
    CAD.renderTo(cx, width, height, v, { grid: true, selection: S.selection, lineWidth: 2 });
    cx.fillStyle = "#fff";
    cx.font = "13px sans-serif";
    cx.fillText("(" + CAD.fmt(ex[0]) + ", " + CAD.fmt(ex[1]) + ")", 6, height - 8);
    cx.textAlign = "right";
    cx.fillText("(" + CAD.fmt(ex[2]) + ", " + CAD.fmt(ex[3]) + ")", width - 6, 18);
    return cv.toDataURL("image/png");
  }

  Object.assign(CAD, {
    download: download,
    safeName: safeName,
    makePdf: makePdf,
    makeSvg: makeSvg,
    makeDxf: makeDxf,
    parseDxf: parseDxf,
    importDxf: importDxf,
    snapshotPng: snapshotPng,
    PAPERS: PAPERS,
    exportPdf: function (o) {
      const r = makePdf(o);
      download(safeName() + ".pdf", new Blob([r.bytes], { type: "application/pdf" }));
      return r;
    },
    exportSvg: function (mono) { download(safeName() + ".svg", makeSvg(mono), "image/svg+xml"); },
    exportDxf: function (o) { download(safeName() + ".dxf", makeDxf(o), "application/dxf"); },
    exportJson: function () { download(safeName() + ".cad.json", JSON.stringify(S.doc, null, 1), "application/json"); },
  });
})();
