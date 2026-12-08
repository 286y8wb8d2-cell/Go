// 새 도면 서식: 빈 도면 · 기계 도면 A3/A4 (기본 층 + KS 치수 스타일 + 도곽) · 건축 1:100 (층 + 큰 치수 글자 + 도곽)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;
  let el = null;

  const TEMPLATES = {
    blank: { name: "빈 도면", desc: "층 0만 있는 깨끗한 도면" },
    mechA3: { name: "기계 도면 A3 가로", desc: "외형선·중심선·숨은선·치수·글자 층 · KS 치수(3.5mm) · A3 도곽 1:1" },
    mechA4: { name: "기계 도면 A4 세로", desc: "기계 층 · KS 치수 · A4 세로 도곽 1:1 (작은 부품)" },
    arch: { name: "건축 평면 1:100", desc: "벽·창호·치수·글자·중심선 층 · 1:100용 치수(글자 250mm) · A3 도곽 1:100" },
  };
  const ARCH_LAYERS = [["벽", "#ffffff", "continuous", 0.5], ["창호", "#00ffff", "continuous", 0.25], ["중심선", "#ff0000", "center", 0.18], ["치수", "#00ff00", "continuous", 0.18], ["글자", "#ffff00", "continuous", 0.18], ["가구", "#c0c0c0", "continuous", 0.18]];

  function apply(key) {
    if (CAD.files) CAD.files.saveNow();
    const d = CAD.newDoc();
    if (key !== "blank") d.name = TEMPLATES[key].name.replace(/ (가로|세로)$/, "");
    CAD.replaceDoc(d);
    if (key === "mechA3" || key === "mechA4") {
      CAD.presetLayers();
      S.doc.dimStyle = { ts: 3.5, as: 3 };
      CAD.placeFrame(key === "mechA3" ? "A3" : "A4", key === "mechA4", 1, [0, 0]);
      S.doc.current = "외형선";
    } else if (key === "arch") {
      ARCH_LAYERS.forEach(function (p) { const l = CAD.addLayer(p[0], p[1]); if (p[2] !== "continuous") l.lt = p[2]; l.lw = p[3]; });
      S.doc.dimStyle = { ts: 250, as: 200, dec: 0 };
      CAD.opts.textSize = 300;
      CAD.placeFrame("A3", false, 100, [0, 0]);
      S.doc.current = "벽";
    }
    CAD.changed();
    if (CAD.zoomExtents) CAD.zoomExtents();
    CAD.message("'" + TEMPLATES[key].name + "' 서식으로 새 도면을 시작했어요" + (key === "blank" ? "" : " · 지금 층: " + S.doc.current));
  }

  function build() {
    el = document.createElement("div");
    el.id = "tpl-dlg";
    el.className = "lm-back";
    el.hidden = true;
    el.innerHTML = '<div class="lm tpl" role="dialog" aria-label="새 도면"><div class="lm-head"><b>새 도면 — 서식 고르기</b><span class="grow"></span><button type="button" class="ghost" data-tpl="close">닫기</button></div>' +
      '<div class="tpl-list">' + Object.keys(TEMPLATES).map(function (k) { return '<button type="button" data-tpl="' + k + '"><b>' + TEMPLATES[k].name + "</b><span>" + TEMPLATES[k].desc + "</span></button>"; }).join("") + "</div>" +
      '<p class="lm-hint">지금 도면은 메뉴의 \'내 도면\'에 저장돼 있어요.</p></div>';
    document.body.appendChild(el);
    el.addEventListener("click", function (ev) {
      if (ev.target === el) return close();
      const b = ev.target.closest("[data-tpl]");
      if (!b) return;
      close();
      if (b.dataset.tpl !== "close") apply(b.dataset.tpl);
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !el.hidden) close(); });
  }
  function open() {
    if (!el) build();
    const menu = document.getElementById("menu");
    if (menu && !menu.hidden) { const x = menu.querySelector('[data-close="menu"]'); if (x) x.click(); }
    el.hidden = false;
  }
  function close() { if (el) el.hidden = true; }

  // "새 도면" 버튼은 서식 고르기 창으로
  document.addEventListener("click", function (ev) {
    const b = ev.target.closest && ev.target.closest('[data-file="new"]');
    if (!b) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    open();
  }, true);
  // 명령 NEW·QNEW는 files.js가 이 버튼을 누름
  CAD.newFromTemplate = apply;
})();
