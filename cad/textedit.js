// 글자 바로 쓰기·고치기: 도면 위에 입력 칸이 떠서 그 자리에서 씀 (팝업 창 대신)
// 글자 도구로 누른 곳에 쓰기 · 글자·치수를 두 번 누르면 고치기 · Enter = 끝, Shift+Enter = 줄 바꿈, Esc = 취소
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS, V = CAD._v2d;
  if (!T || !V) return;
  let box = null, done = null, tabOk = false;

  function build() {
    box = document.createElement("textarea");
    box.id = "text-edit";
    box.className = "text-edit";
    box.rows = 1;
    box.setAttribute("autocomplete", "off");
    box.setAttribute("spellcheck", "false");
    box.hidden = true;
    box.addEventListener("keydown", function (ev) {
      ev.stopPropagation();
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); finish(true); }
      else if (ev.key === "Tab" && tabOk && !ev.isComposing) { ev.preventDefault(); finish(true, ev.shiftKey ? "backtab" : "tab"); }
      else if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
    });
    box.addEventListener("input", fit);
    box.addEventListener("blur", function () { if (!box.hidden) finish(true); });
  }
  function fit() {
    const rows = box.value.split("\n");
    box.rows = Math.max(1, rows.length);
    box.style.width = Math.max(6, Math.max.apply(null, rows.map(function (l) { return l.length; })) * 1.15 + 2) + "em";
  }
  // 화면 좌표(캔버스 기준) sx, sy에 글자 크기 px로 칸을 띄움
  function open(sx, sy, px, value, placeholder, cb, o) {
    if (!box) build();
    tabOk = Boolean(o && o.tab);
    const wrap = document.getElementById("cad-canvas").parentElement;
    if (box.parentElement !== wrap) wrap.appendChild(box);
    done = cb;
    box.value = value || "";
    box.placeholder = placeholder || "글자 입력 (Enter 끝 · Shift+Enter 줄 바꿈)";
    const fs = Math.max(13, Math.min(40, px));
    box.style.fontSize = fs + "px";
    box.style.left = Math.max(0, Math.min(wrap.clientWidth - 120, sx)) + "px";
    box.style.top = Math.max(0, Math.min(wrap.clientHeight - fs * 1.6, sy - fs * 1.25)) + "px";
    box.hidden = false;
    fit();
    box.focus();
    box.select();
  }
  function finish(ok, how) {
    if (!box || box.hidden) return;
    box.hidden = true;
    const cb = done;
    done = null;
    const h = how || (ok ? "enter" : "cancel");
    const c = document.getElementById("cmd-input");
    if (c && h !== "tab" && h !== "backtab" && matchMedia("(pointer: fine)").matches) c.focus();
    if (cb) cb(ok ? box.value.replace(/\s+$/, "") : null, h);
  }

  // 글자 도구: 누른 곳에 바로 쓰기
  T.text.point = function (t, p) {
    const sp = CAD.toScreen(p[0], p[1]), px = CAD.opts.textSize * CAD.view.scale;
    open(sp[0], sp[1], px, "", null, function (s) {
      if (s) CAD.add({ type: "text", x: p[0], y: p[1], text: s, size: CAD.opts.textSize });
    });
  };

  // 고치기: 글자는 내용, 치수는 치수 문자(<> = 잰 값)
  function edit(e) {
    if (e.type === "text") {
      const sp = CAD.toScreen(e.x, e.y);
      open(sp[0], sp[1], e.size * CAD.view.scale, e.text, null, function (s) {
        if (s === null || s === e.text) return;
        CAD.checkpoint();
        if (!s) S.doc.entities = S.doc.entities.filter(function (x) { return x !== e; });
        else e.text = s;
        CAD.changed();
      });
      return true;
    }
    if (e.type === "leader" || e.type === "datum") {
      const k = e.type === "leader" ? "text" : "letter", q = e.type === "leader" ? e.pts[e.pts.length - 1] : [e.lx, e.ly], sp = CAD.toScreen(q[0], q[1]);
      open(sp[0], sp[1], e.size * CAD.view.scale, e[k] || "", null, function (s) {
        if (s === null || s === e[k] || (k === "letter" && !s.trim())) return;
        CAD.checkpoint();
        e[k] = k === "letter" ? s.trim().slice(0, 3) : s;
        CAD.changed();
      });
      return true;
    }
    if (CAD.isDim(e) || /^dim/.test(e.type)) {
      const b = CAD.bbox(e), sp = CAD.toScreen((b[0] + b[2]) / 2, (b[1] + b[3]) / 2);
      open(sp[0], sp[1], 16, e.txt || "<>", "<> = 잰 값 (예: Ø<> h7)", function (s) {
        if (s === null) return;
        const v = s.trim() && s.trim() !== "<>" ? s : "";
        if ((e.txt || "") === v) return;
        CAD.checkpoint();
        if (v) e.txt = v; else delete e.txt;
        CAD.changed();
      });
      return true;
    }
    return false;
  }
  document.addEventListener("dblclick", function (ev) {
    const cv = document.getElementById("cad-canvas");
    if (ev.target !== cv) return;
    const r = cv.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top, e = V.pick(sx, sy);
    if (!e) return;
    if (e.type === "table" && CAD.tableCellAt) {
      const w = [CAD.view.cx + (sx - cv.clientWidth / 2) / CAD.view.scale, CAD.view.cy - (sy - cv.clientHeight / 2) / CAD.view.scale];
      const c = CAD.tableCellAt(e, w[0], w[1]);
      if (c) { CAD.editTableCell(e, c[0], c[1]); ev.preventDefault(); }
      return;
    }
    if (edit(e)) ev.preventDefault();
  });

  CAD.textEditor = { open: open, edit: edit, close: function () { finish(false); } };
})();
