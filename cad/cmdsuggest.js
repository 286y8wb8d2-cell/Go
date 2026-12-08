// 명령줄 자동 완성 (오토캐드 2015 이후처럼): 글자를 치면 맞는 명령 목록이 위에 뜸
// ↑↓ 고르기 · Tab 또는 Enter = 고른 명령 실행 · 한글 이름으로도 찾음 (예: "치수", "부품")
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const T = CAD.TOOLS;
  if (!T) return;
  const input = document.getElementById("cmd-input"), form = document.getElementById("cmd-form");
  if (!input || !form) return;
  const list = document.createElement("ul");
  list.id = "cmd-suggest";
  list.className = "cmd-suggest";
  list.hidden = true;
  form.parentElement.insertBefore(list, form);
  let items = [], idx = -1, moved = false;

  function idle() { const t = CAD.currentTool && CAD.currentTool(); return !t || t.name === "select"; }
  function search(q) {
    const up = q.toUpperCase(), out = [];
    Object.keys(T).forEach(function (k) {
      const d = T[k];
      if (k === "select" || !d.alias || !d.alias.length) return;
      let score = -1, hit = d.alias[0];
      d.alias.forEach(function (a) {
        const sc = a === up ? 100 - a.length : a.indexOf(up) === 0 ? 50 - a.length : -1;
        if (sc > score) { score = sc; hit = a; }
      });
      if (score < 0 && d.label && d.label.indexOf(q) >= 0) { score = 20; hit = d.alias[0]; }
      if (score >= 0) out.push({ name: k, alias: hit, label: d.label, all: d.alias, score: score });
    });
    return out.sort(function (a, b) { return b.score - a.score || a.alias.length - b.alias.length; }).slice(0, 8);
  }
  function render() {
    if (!items.length) { list.hidden = true; return; }
    list.innerHTML = items.map(function (it, i) {
      const more = it.all.filter(function (a) { return a !== it.alias; }).slice(0, 3).join(" · ");
      return '<li data-i="' + i + '"' + (i === idx ? ' class="on"' : "") + "><b>" + it.alias + "</b><span>" + it.label + "</span>" + (more ? "<small>" + more + "</small>" : "") + "</li>";
    }).join("");
    list.hidden = false;
  }
  function hide() { items = []; idx = -1; moved = false; list.hidden = true; }
  function update() {
    const q = input.value.trim();
    if (!q || !idle() || !/^[A-Za-z가-힣?]+$/.test(q)) return hide();
    items = search(q);
    idx = items.length ? 0 : -1;
    moved = false;
    render();
  }
  function run(it) {
    hide();
    input.value = "";
    CAD.runInput(it.alias);
  }
  input.addEventListener("input", update);
  input.addEventListener("blur", function () { setTimeout(hide, 150); });
  // 다른 keydown 처리(Space = Enter 등)보다 먼저
  input.addEventListener("keydown", function (ev) {
    if (list.hidden || !items.length || ev.isComposing) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault(); ev.stopImmediatePropagation();
      idx = (idx + (ev.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
      moved = true;
      render();
    } else if (ev.key === "Tab" || (ev.key === "Enter" && moved)) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      run(items[Math.max(0, idx)]);
    } else if (ev.key === "Escape") { hide(); }
  }, true);
  list.addEventListener("mousedown", function (ev) {
    const li = ev.target.closest("li");
    if (!li) return;
    ev.preventDefault();
    run(items[Number(li.dataset.i)]);
  });
  form.addEventListener("submit", hide, true);
  CAD.cmdSuggest = { search: search };
})();
