// 도면층 특성 관리자 (오토캐드 LA 창처럼): 현재·이름·켜기·동결·잠금·플롯·색상·선종류·선가중치·객체 수·설명
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;
  const LWS = [0, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2];
  const COLORS = [["#ff0000", "빨강"], ["#ffff00", "노랑"], ["#00ff00", "초록"], ["#00ffff", "하늘"], ["#0000ff", "파랑"], ["#ff00ff", "자홍"], ["#ffffff", "흰색"], ["#808080", "회색"], ["#c0c0c0", "밝은 회색"]];
  let el = null, selIdx = -1;

  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }
  function colorName(c) {
    const f = COLORS.find(function (x) { return x[0] === String(c).toLowerCase(); });
    return f ? f[1] : c;
  }
  function counts() {
    const n = {};
    S.doc.entities.forEach(function (e) { n[e.layer] = (n[e.layer] || 0) + 1; });
    return n;
  }

  function build() {
    el = document.createElement("div");
    el.id = "layer-mgr";
    el.className = "lm-back";
    el.hidden = true;
    el.innerHTML =
      '<div class="lm" role="dialog" aria-label="도면층 특성 관리자">' +
      '<div class="lm-head"><b>도면층 특성 관리자</b><span class="grow"></span><button type="button" class="ghost" data-lm="close">닫기</button></div>' +
      '<div class="lm-tools">' +
      '<button type="button" data-lm="new">+ 새 도면층</button>' +
      '<button type="button" data-lm="del">도면층 삭제</button>' +
      '<button type="button" data-lm="cur">현재로 설정</button>' +
      '<button type="button" data-lm="allon">모두 켜기·해제</button>' +
      '<button type="button" data-lm="preset">기계 도면 기본 층</button>' +
      '<span class="grow"></span><span class="lm-info"></span></div>' +
      '<div class="lm-scroll"><table class="lm-table"><thead><tr>' +
      "<th>상태</th><th>이름</th><th>켜기</th><th>동결</th><th>잠금</th><th>플롯</th><th>색상</th><th>선종류</th><th>선가중치</th><th>객체</th><th>설명</th>" +
      "</tr></thead><tbody></tbody></table></div>" +
      '<p class="lm-hint">상태 칸을 두 번 누르면 현재 층 · 켜기를 끄면 안 보임 · 동결은 안 보이고 계산에서도 빠짐 · 잠금은 보이지만 고를 수 없음 · 플롯을 끄면 PDF·SVG 출력에서 빠짐</p>' +
      "</div>";
    document.body.appendChild(el);
    el.addEventListener("click", onClick);
    el.addEventListener("dblclick", function (ev) {
      const tr = ev.target.closest("tr[data-i]");
      if (tr && ev.target.closest(".lm-cur")) setCurrent(Number(tr.dataset.i));
    });
    el.addEventListener("change", onChange);
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !el.hidden) close(); });
    document.addEventListener("cad-changed", function () { if (!el.hidden && !el.contains(document.activeElement)) render(); });
  }

  function icon(on, a, b, cls) { return '<button type="button" class="lm-ic ' + cls + (on ? " on" : "") + '" data-lm="' + cls + '" title="' + (on ? a : b) + '">' + (on ? a : b).split(" ")[0] + "</button>"; }

  function render() {
    const n = counts(), tb = el.querySelector("tbody");
    tb.innerHTML = S.doc.layers.map(function (l, i) {
      const cur = S.doc.current === l.name;
      const lt = l.lt && CAD.LINETYPES[l.lt] ? l.lt : "continuous";
      const known = COLORS.some(function (c) { return c[0] === String(l.color).toLowerCase(); });
      return '<tr data-i="' + i + '"' + (i === selIdx ? ' class="sel"' : "") + ">" +
        '<td class="lm-cur" title="두 번 누르면 현재 층">' + (cur ? "✓" : "") + "</td>" +
        '<td><input class="lm-name" data-f="name" value="' + esc(l.name) + '"' + (l.name === "0" ? " readonly" : "") + "></td>" +
        "<td>" + icon(!l.hidden, "💡 켜짐", "💡 꺼짐", "on") + "</td>" +
        "<td>" + icon(!l.frozen, "☀ 녹음", "❄ 동결", "frz") + "</td>" +
        "<td>" + icon(!l.locked, "🔓 풀림", "🔒 잠김", "lck") + "</td>" +
        "<td>" + icon(!l.noplot, "🖨 출력", "🚫 출력 안 함", "plt") + "</td>" +
        '<td class="lm-color"><label><span class="sw" style="background:' + esc(l.color) + '"></span><select data-f="color">' +
        COLORS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === String(l.color).toLowerCase() ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") +
        (known ? "" : '<option value="' + esc(l.color) + '" selected>' + esc(l.color) + "</option>") +
        '<option value="custom">직접 고르기…</option></select></label><input type="color" data-f="pick" value="' + esc(l.color) + '" hidden></td>' +
        '<td><select data-f="lt">' + Object.keys(CAD.LINETYPES).map(function (k) {
          return '<option value="' + k + '"' + (k === lt ? " selected" : "") + ">" + k.toUpperCase() + " · " + CAD.LINETYPES[k] + "</option>";
        }).join("") + "</select></td>" +
        '<td><select data-f="lw">' + LWS.map(function (v) { return '<option value="' + v + '"' + ((l.lw || 0) === v ? " selected" : "") + ">" + (v ? v + " mm" : "기본값") + "</option>"; }).join("") + "</select></td>" +
        '<td class="lm-n">' + (n[l.name] || 0) + "</td>" +
        '<td><input class="lm-desc" data-f="desc" value="' + esc(l.desc || "") + '" placeholder="설명"></td>' +
        "</tr>";
    }).join("");
    el.querySelector(".lm-info").textContent = "현재 도면층: " + S.doc.current + " · 전체 " + S.doc.layers.length + "개";
  }

  function setCurrent(i) {
    const l = S.doc.layers[i];
    if (!l) return;
    if (l.frozen) { CAD.message("동결된 층은 현재 층으로 할 수 없어요"); return; }
    S.doc.current = l.name;
    if (l.hidden) l.hidden = false;
    CAD.changed();
    render();
  }

  function onClick(ev) {
    if (ev.target === el) { close(); return; }
    const b = ev.target.closest("[data-lm]"), tr = ev.target.closest("tr[data-i]");
    if (tr) { selIdx = Number(tr.dataset.i); el.querySelectorAll("tr.sel").forEach(function (r) { r.classList.remove("sel"); }); tr.classList.add("sel"); }
    if (!b) return;
    const a = b.dataset.lm, l = tr ? S.doc.layers[Number(tr.dataset.i)] : null;
    if (a === "close") { close(); return; }
    if (a === "new") {
      let k = 1;
      while (CAD.layerByName("도면층" + k)) k++;
      CAD.checkpoint();
      CAD.addLayer("도면층" + k);
      selIdx = S.doc.layers.length - 1;
      CAD.changed(); render();
      const inp = el.querySelector('tr[data-i="' + selIdx + '"] .lm-name');
      if (inp) { inp.focus(); inp.select(); }
      return;
    }
    if (a === "del") { delLayer(selIdx); return; }
    if (a === "cur") { if (selIdx >= 0) setCurrent(selIdx); else CAD.message("먼저 층을 고르세요"); return; }
    if (a === "allon") {
      const anyOff = S.doc.layers.some(function (x) { return x.hidden; });
      CAD.checkpoint();
      S.doc.layers.forEach(function (x) { if (anyOff) x.hidden = false; else if (x.name !== S.doc.current) x.hidden = true; });
      CAD.changed(); render(); return;
    }
    if (a === "preset") { if (CAD.presetLayers) CAD.presetLayers(); render(); return; }
    if (!l) return;
    CAD.checkpoint();
    if (a === "on") { l.hidden = !l.hidden; if (l.hidden && l.name === S.doc.current) CAD.message("현재 층을 껐어요 (새로 그리는 도형이 안 보여요)"); }
    if (a === "frz") {
      if (!l.frozen && l.name === S.doc.current) { CAD.message("현재 층은 동결할 수 없어요"); return; }
      l.frozen = !l.frozen;
    }
    if (a === "lck") l.locked = !l.locked;
    if (a === "plt") l.noplot = !l.noplot;
    ["hidden", "frozen", "locked", "noplot"].forEach(function (k) { if (!l[k]) delete l[k]; });
    // 숨기거나 잠근 층의 도형은 선택에서 빼기
    if (l.hidden || l.frozen || l.locked) S.doc.entities.forEach(function (e) { if (e.layer === l.name) S.selection.delete(e.id); });
    CAD.changed(); render();
  }

  function onChange(ev) {
    const t = ev.target, tr = t.closest("tr[data-i]");
    if (!tr || !t.dataset.f) return;
    const l = S.doc.layers[Number(tr.dataset.i)], f = t.dataset.f;
    if (f === "color" && t.value === "custom") { const p = tr.querySelector('[data-f="pick"]'); p.click(); return; }
    CAD.checkpoint();
    if (f === "name") {
      const nn = t.value.trim();
      if (!nn || (nn !== l.name && CAD.layerByName(nn))) { CAD.message(nn ? "같은 이름의 층이 있어요" : "이름이 비었어요"); t.value = l.name; return; }
      const old = l.name;
      S.doc.entities.forEach(function (e) { if (e.layer === old) e.layer = nn; });
      Object.keys(S.doc.blocks || {}).forEach(function (k) { (S.doc.blocks[k].ents || []).forEach(function (e) { if (e.layer === old) e.layer = nn; }); S.doc.blocks[k].ver = (S.doc.blocks[k].ver || 0) + 1; });
      if (S.doc.current === old) S.doc.current = nn;
      l.name = nn;
    } else if (f === "color" || f === "pick") l.color = t.value;
    else if (f === "lt") { if (t.value === "continuous") delete l.lt; else l.lt = t.value; }
    else if (f === "lw") { const v = Number(t.value); if (v) l.lw = v; else delete l.lw; }
    else if (f === "desc") { if (t.value.trim()) l.desc = t.value.trim(); else delete l.desc; }
    CAD.changed(); render();
  }

  function delLayer(i) {
    const l = S.doc.layers[i];
    if (!l) { CAD.message("지울 층을 먼저 고르세요"); return; }
    if (l.name === "0") { CAD.message("0 층은 지울 수 없어요"); return; }
    if (l.name === S.doc.current) { CAD.message("현재 층은 지울 수 없어요 (다른 층을 현재로 한 뒤)"); return; }
    const n = S.doc.entities.filter(function (e) { return e.layer === l.name; }).length;
    if (n && !window.confirm("'" + l.name + "' 층의 도형 " + n + "개도 같이 지울까요?")) return;
    CAD.checkpoint();
    S.doc.entities = S.doc.entities.filter(function (e) { return e.layer !== l.name; });
    S.doc.layers.splice(i, 1);
    selIdx = -1;
    CAD.changed(); render();
  }

  function open() {
    if (!el) build();
    selIdx = S.doc.layers.findIndex(function (l) { return l.name === S.doc.current; });
    render();
    el.hidden = false;
  }
  function close() { if (el) el.hidden = true; }
  CAD.showLayerManager = open;
  CAD.closeLayerManager = close;
})();
