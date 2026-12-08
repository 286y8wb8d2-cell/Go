// 치수 스타일 (오토캐드 DIMSTYLE·D처럼): 치수 글자 높이·화살표 크기·소수 자리를 도면 전체에서 한 번에
// 정한 값은 새 치수에 쓰이고, "모든 치수에 적용"을 누르면 이미 있는 치수도 바뀜
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state, T = CAD.TOOLS;
  let el = null;

  function style() { return S.doc.dimStyle || {}; }
  // 새 치수에 스타일 채우기 (직접 준 값이 먼저)
  const baseAdd = CAD.add;
  CAD.add = function (src, noCheckpoint) {
    if (src && /^dim/.test(src.type)) {
      const st = style(), o = Object.assign({}, src);
      ["ts", "as", "dec"].forEach(function (k) { if (o[k] === undefined && st[k] !== undefined) o[k] = st[k]; });
      return baseAdd(o, noCheckpoint);
    }
    return baseAdd(src, noCheckpoint);
  };

  function build() {
    el = document.createElement("div");
    el.id = "dimstyle-dlg";
    el.className = "lm-back";
    el.hidden = true;
    el.innerHTML =
      '<div class="lm ds" role="dialog" aria-label="치수 스타일">' +
      '<div class="lm-head"><b>치수 스타일</b><span class="grow"></span><button type="button" class="ghost" data-ds="close">닫기</button></div>' +
      '<div class="ds-body">' +
      '<label>치수 글자 높이 mm <input type="number" step="any" min="0" data-dsf="ts" placeholder="자동"></label>' +
      '<label>화살표 크기 mm <input type="number" step="any" min="0" data-dsf="as" placeholder="자동"></label>' +
      '<label>소수 자리 <select data-dsf="dec"><option value="">자동</option><option>0</option><option>1</option><option>2</option><option>3</option><option>4</option></select></label>' +
      '<p class="lm-hint">KS 기계 제도: 글자 3.5mm · 화살표 3mm가 흔해요. 1:10 도면이면 35·30처럼 축척만큼 키우세요.</p>' +
      '<div class="ds-btns"><button type="button" data-ds="ks">KS 기본값</button><button type="button" data-ds="new" class="primary">새 치수에 적용</button><button type="button" data-ds="all">모든 치수에 적용</button></div>' +
      "</div></div>";
    document.body.appendChild(el);
    el.addEventListener("click", function (ev) {
      if (ev.target === el) return close();
      const b = ev.target.closest("[data-ds]");
      if (!b) return;
      const a = b.dataset.ds;
      if (a === "close") return close();
      if (a === "ks") { set("ts", 3.5); set("as", 3); set("dec", ""); return; }
      const st = read();
      CAD.checkpoint();
      if (Object.keys(st).length) S.doc.dimStyle = st; else delete S.doc.dimStyle;
      let n = 0;
      if (a === "all") S.doc.entities.forEach(function (e) {
        if (!CAD.isDim(e) || e.type === "leader") return;
        ["ts", "as", "dec"].forEach(function (k) { if (st[k] !== undefined) e[k] = st[k]; else delete e[k]; });
        n++;
      });
      CAD.changed();
      CAD.message(a === "all" ? "치수 " + n + "개에 스타일을 적용했어요" : "새로 그리는 치수에 이 스타일을 써요");
      close();
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !el.hidden) close(); });
  }
  function set(k, v) { el.querySelector('[data-dsf="' + k + '"]').value = v; }
  function read() {
    const o = {};
    ["ts", "as", "dec"].forEach(function (k) {
      const v = el.querySelector('[data-dsf="' + k + '"]').value;
      if (v !== "" && Number(v) >= 0 && (k === "dec" || Number(v) > 0)) o[k] = Number(v);
    });
    return o;
  }
  function open() {
    if (!el) build();
    const st = style();
    ["ts", "as", "dec"].forEach(function (k) { set(k, st[k] !== undefined ? st[k] : ""); });
    el.hidden = false;
  }
  function close() { if (el) el.hidden = true; }

  if (T) T.dimstyle = {
    label: "치수 스타일", alias: ["D", "DIMSTYLE", "DST", "DDIM", "치수스타일"], noRepeat: true,
    start: function () { setTimeout(function () { CAD._v2d.endTool(); open(); }); return { name: "dimstyle", prompt: "" }; },
  };
  CAD.showDimStyle = open;
})();
