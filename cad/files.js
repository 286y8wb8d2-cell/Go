// =============================================
// 내 도면 목록 · 자동 저장본 · 전체 백업
// - 도면마다 이름표(fid). 바뀔 때마다 IndexedDB(브라우저 안 데이터베이스)에 저장 → 목록에서 이름으로 열기
// - 3분마다 저장본(스냅샷)을 남김. 도면마다 최근 10개
// - 전체 백업: 모든 도면을 파일 하나(.json)로 받아 두고 다른 기기에서 불러오기
// =============================================
(function () {
  const S = CAD.state;
  const SNAP_MS = 3 * 60 * 1000, SNAP_KEEP = 10;
  let db = null, ready = null;

  function open() {
    if (ready) return ready;
    ready = new Promise(function (res) {
      if (!window.indexedDB) { res(null); return; }
      const rq = indexedDB.open("web-cad", 1);
      rq.onupgradeneeded = function () {
        const d = rq.result;
        d.createObjectStore("files", { keyPath: "fid" });
        const sn = d.createObjectStore("snaps", { keyPath: "key", autoIncrement: true });
        sn.createIndex("fid", "fid");
      };
      rq.onsuccess = function () { db = rq.result; res(db); };
      rq.onerror = function () { res(null); };
    });
    // 브라우저가 공간이 모자랄 때 지우지 않도록 부탁 (되는 기기에서만)
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    return ready;
  }
  function tx(store, mode, fn) {
    return open().then(function (d) {
      if (!d) return null;
      return new Promise(function (res, rej) {
        const t = d.transaction(store, mode), st = t.objectStore(store);
        let out;
        const r = fn(st);
        if (r) r.onsuccess = function () { out = r.result; };
        t.oncomplete = function () { res(out); };
        t.onerror = function () { rej(t.error); };
      });
    });
  }
  function all(store) { return tx(store, "readonly", function (st) { return st.getAll(); }).then(function (l) { return l || []; }); }

  function ensureFid() { if (!S.doc.fid) S.doc.fid = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); return S.doc.fid; }
  function worthSaving(d) { return d.entities.length > 0 || (d.name && d.name !== "새 도면"); }

  // ---------- 저장 ----------
  const lastSnap = {};
  let timer = null;
  function saveNow() {
    clearTimeout(timer);
    const d = S.doc;
    if (!worthSaving(d)) return Promise.resolve(false);
    const fid = ensureFid(), json = JSON.stringify(d), now = Date.now();
    const rec = { fid: fid, name: d.name || "새 도면", updated: now, count: d.entities.length, size: json.length, doc: json };
    let p = tx("files", "readwrite", function (st) { return st.put(rec); });
    if (!lastSnap[fid] || now - lastSnap[fid] > SNAP_MS) {
      lastSnap[fid] = now;
      p = p.then(function () { return addSnap(fid, rec.name, json, now); });
    }
    return p.then(function () { return true; }).catch(function () { return false; });
  }
  function addSnap(fid, name, json, time) {
    return tx("snaps", "readwrite", function (st) { return st.add({ fid: fid, name: name, time: time, count: JSON.parse(json).entities.length, doc: json }); })
      .then(function () { return snapsOf(fid); })
      .then(function (list) {
        const old = list.slice(SNAP_KEEP);
        if (!old.length) return null;
        return tx("snaps", "readwrite", function (st) { old.forEach(function (s) { st.delete(s.key); }); return null; });
      });
  }
  function snapsOf(fid) {
    return tx("snaps", "readonly", function (st) { return st.index("fid").getAll(fid); }).then(function (l) {
      return (l || []).sort(function (a, b) { return b.time - a.time; });
    });
  }
  document.addEventListener("cad-changed", function () {
    clearTimeout(timer);
    timer = setTimeout(saveNow, 1200);
  });
  window.addEventListener("pagehide", function () { saveNow(); });
  document.addEventListener("visibilitychange", function () { if (document.hidden) saveNow(); });

  // ---------- 목록 ----------
  function list() { return all("files").then(function (l) { return l.sort(function (a, b) { return b.updated - a.updated; }); }); }
  function openFile(fid) {
    return saveNow().then(function () { return tx("files", "readonly", function (st) { return st.get(fid); }); }).then(function (rec) {
      if (!rec) throw new Error("도면을 찾을 수 없어요");
      const d = JSON.parse(rec.doc);
      d.fid = fid;
      CAD.replaceDoc(d);
      S.undo = []; S.redo = [];
      CAD.zoomExtents();
      return rec;
    });
  }
  function removeFile(fid) {
    return tx("files", "readwrite", function (st) { return st.delete(fid); })
      .then(function () { return snapsOf(fid); })
      .then(function (l) { return tx("snaps", "readwrite", function (st) { l.forEach(function (s) { st.delete(s.key); }); return null; }); });
  }
  function duplicate(fid, name) {
    return tx("files", "readonly", function (st) { return st.get(fid); }).then(function (rec) {
      const d = JSON.parse(rec.doc);
      d.fid = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      d.name = name || rec.name + " 복사본";
      const json = JSON.stringify(d);
      return tx("files", "readwrite", function (st) { return st.put({ fid: d.fid, name: d.name, updated: Date.now(), count: d.entities.length, size: json.length, doc: json }); }).then(function () { return d.fid; });
    });
  }
  // 다른 이름으로 저장: 지금 도면을 새 이름표로 (원래 것은 그대로 남음)
  function saveAs(name) {
    return saveNow().then(function () {
      S.doc.fid = "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      S.doc.name = name;
      CAD.changed();
      return saveNow();
    });
  }

  // ---------- 백업 ----------
  function backup() {
    return saveNow().then(list).then(function (l) {
      const data = { app: "web-cad-backup", version: 1, exportedAt: new Date().toISOString(), files: l.map(function (r) { return JSON.parse(r.doc); }) };
      const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
      CAD.download("웹CAD-백업-" + stamp + ".json", JSON.stringify(data), "application/json");
      return l.length;
    });
  }
  function restore(data) {
    if (!data || data.app !== "web-cad-backup" || !Array.isArray(data.files)) throw new Error("웹 CAD 백업 파일이 아니에요");
    return Promise.all(data.files.map(function (d) {
      if (!d || !Array.isArray(d.entities)) return null;
      d.fid = d.fid || "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const json = JSON.stringify(d);
      return tx("files", "readwrite", function (st) { return st.put({ fid: d.fid, name: d.name || "도면", updated: Date.now(), count: d.entities.length, size: json.length, doc: json }); });
    })).then(function (r) { return r.length; });
  }
  CAD.files = { saveNow: saveNow, list: list, open: openFile, remove: removeFile, duplicate: duplicate, saveAs: saveAs, snaps: snapsOf, backup: backup, restore: restore };

  // ---------- 화면 (파일 메뉴) ----------
  const $ = function (id) { return document.getElementById(id); };
  function when(t) {
    const d = new Date(t), now = new Date();
    const hm = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    return d.toDateString() === now.toDateString() ? "오늘 " + hm : d.getMonth() + 1 + "/" + d.getDate() + " " + hm;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function render() {
    const box = $("file-list");
    if (!box) return;
    list().then(function (l) {
      if (!l.length) { box.innerHTML = '<p class="hint small-hint">아직 저장된 도면이 없어요. 그리기 시작하면 저절로 저장돼요.</p>'; return; }
      box.innerHTML = l.map(function (r) {
        const cur = r.fid === S.doc.fid;
        return '<div class="file-row' + (cur ? " cur" : "") + '" data-fid="' + r.fid + '"><div class="fname"><b>' + esc(r.name) + "</b><span>" + when(r.updated) + " · 도형 " + r.count + (cur ? " · 지금 여는 중" : "") + "</span></div>" +
          (cur ? "" : '<button type="button" data-fact="open">열기</button>') +
          '<button type="button" data-fact="rename" class="ghost">이름</button><button type="button" data-fact="dup" class="ghost">복제</button><button type="button" data-fact="del" class="ghost">삭제</button></div>';
      }).join("");
    });
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        const mb = function (v) { return (v / 1048576).toFixed(1) + "MB"; };
        $("storage-info").textContent = "이 기기 저장 공간 " + mb(e.usage || 0) + " 사용 · 앱을 지우거나 사파리 기록을 지우면 사라질 수 있으니 가끔 '전체 백업 받기'로 파일을 받아 두세요.";
      }).catch(function () {});
    }
  }
  function renderSnaps() {
    const box = $("snap-list");
    snapsOf(ensureFid()).then(function (l) {
      box.hidden = false;
      if (!l.length) { box.innerHTML = '<p class="hint small-hint">이 도면의 저장본이 아직 없어요 (3분마다 남겨요).</p>'; return; }
      box.innerHTML = "<b class=\"snap-title\">'" + esc(S.doc.name) + "' 저장본</b>" + l.map(function (s) {
        return '<div class="file-row" data-key="' + s.key + '"><div class="fname"><b>' + when(s.time) + "</b><span>도형 " + s.count + '</span></div><button type="button" data-sact="restore">이 때로 되돌리기</button></div>';
      }).join("");
    });
  }
  function bind() {
    const box = $("file-list");
    if (!box) return;
    box.addEventListener("click", function (ev) {
      const b = ev.target.closest("[data-fact]");
      if (!b) return;
      const fid = b.closest("[data-fid]").dataset.fid, act = b.dataset.fact;
      if (act === "open") openFile(fid).then(function (r) { CAD.message("'" + r.name + "' 열었어요"); render(); }).catch(function (e) { CAD.message(e.message); });
      if (act === "rename") {
        const row = b.closest("[data-fid]"), old = row.querySelector("b").textContent;
        const name = window.prompt("도면 이름", old);
        if (!name) return;
        if (fid === S.doc.fid) { S.doc.name = name; CAD.changed(); saveNow().then(render); const n = $("doc-name"); if (n) n.value = name; }
        else tx("files", "readonly", function (st) { return st.get(fid); }).then(function (rec) {
          const d = JSON.parse(rec.doc); d.name = name; rec.name = name; rec.doc = JSON.stringify(d);
          return tx("files", "readwrite", function (st) { return st.put(rec); });
        }).then(render);
      }
      if (act === "dup") duplicate(fid).then(render);
      if (act === "del") {
        if (!window.confirm("이 도면을 목록에서 지울까요? (저장본도 같이 지워져요)")) return;
        removeFile(fid).then(function () { if (fid === S.doc.fid) S.doc.fid = null; render(); });
      }
    });
    $("snap-list").addEventListener("click", function (ev) {
      const b = ev.target.closest("[data-sact]");
      if (!b) return;
      const key = Number(b.closest("[data-key]").dataset.key);
      tx("snaps", "readonly", function (st) { return st.get(key); }).then(function (s) {
        if (!s || !window.confirm(when(s.time) + " 저장본으로 되돌릴까요? (되돌리기 버튼으로 다시 돌아올 수 있어요)")) return;
        const d = JSON.parse(s.doc);
        d.fid = S.doc.fid;
        CAD.replaceDoc(d);
        CAD.zoomExtents();
        CAD.message(when(s.time) + " 저장본으로 되돌렸어요");
      });
    });
    document.querySelectorAll("[data-files]").forEach(function (b) {
      b.addEventListener("click", function () {
        const a = b.dataset.files;
        if (a === "snaps") { const box2 = $("snap-list"); if (!box2.hidden) { box2.hidden = true; return; } saveNow().then(renderSnaps); }
        if (a === "backup") backup().then(function (n) { CAD.message("도면 " + n + "개를 백업 파일로 받았어요"); });
        if (a === "restore") {
          const inp = document.createElement("input");
          inp.type = "file"; inp.accept = ".json,application/json";
          inp.onchange = function () {
            const f = inp.files[0];
            if (!f) return;
            f.text().then(function (t) { return restore(JSON.parse(t)); }).then(function (n) { CAD.message("도면 " + n + "개를 목록에 넣었어요"); render(); })
              .catch(function (e) { CAD.message("불러오지 못했어요: " + e.message); });
          };
          inp.click();
        }
      });
    });
    // 메뉴를 열 때마다 목록 새로 그림
    const menu = $("menu");
    if (menu && window.MutationObserver) new MutationObserver(function () { if (!menu.hidden) { render(); $("snap-list").hidden = true; } }).observe(menu, { attributes: true, attributeFilter: ["hidden"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind); else bind();
  // 처음 열 때 지금 도면도 목록에 (예전 버전에서 그리던 것)
  setTimeout(saveNow, 1500);

  // ---------- 명령 ----------
  const T = CAD.TOOLS, V = CAD._v2d;
  function opener(name, label, alias, fn) {
    T[name] = { label: label, alias: alias, noRepeat: true, start: function () { setTimeout(function () { V.endTool(); fn(); }); return { name: name, prompt: "" }; } };
  }
  opener("qsave", "저장", ["QSAVE", "SAVE"], function () { saveNow().then(function (ok) { CAD.message(ok ? "'" + S.doc.name + "' 저장했어요 (이 기기)" : "빈 도면은 저장하지 않아요"); }); });
  opener("saveas", "다른 이름으로 저장", ["SAVEAS"], function () {
    const name = window.prompt("새 이름", S.doc.name + " (2)");
    if (name) saveAs(name).then(function () { CAD.message("'" + name + "'(으)로 저장했어요"); });
  });
  opener("opendwg", "열기", ["OPEN"], function () { const b = $("btn-menu"); if (b) b.click(); setTimeout(function () { const l = $("file-list"); if (l) l.scrollIntoView({ block: "center" }); }, 100); });
  opener("newdwg", "새 도면", ["NEW", "QNEW"], function () { const b = document.querySelector('[data-file="new"]'); if (b) b.click(); });
})();
