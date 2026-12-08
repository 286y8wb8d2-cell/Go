// 공유 링크: 도면을 압축해 주소(#d=…) 안에 담음 → 서버 없이 링크만 보내면 상대가 바로 열어 봄
// (도면 내용은 링크 자체에 들어 있어 어디에도 올라가지 않음)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const S = CAD.state;

  function b64url(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function unb64url(t) {
    const s = atob(t.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((t.length + 3) % 4));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  async function pipe(bytes, stream) {
    const r = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await r.arrayBuffer());
  }
  const canZip = typeof CompressionStream === "function";

  // 숫자를 0.0001mm까지 줄여 링크를 짧게
  function trimNums(k, v) { return typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v; }

  async function encode(doc) {
    const d = Object.assign({}, doc);
    delete d.fid;
    const json = new TextEncoder().encode(JSON.stringify(d, trimNums));
    if (canZip) return "z" + b64url(await pipe(json, new CompressionStream("deflate-raw")));
    return "j" + b64url(json);
  }
  async function decode(t) {
    const kind = t[0], raw = unb64url(t.slice(1));
    const bytes = kind === "z" ? await pipe(raw, new DecompressionStream("deflate-raw")) : raw;
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (!d || !Array.isArray(d.entities)) throw new Error("도면이 아니에요");
    return d;
  }

  async function link() {
    const base = location.href.replace(/#.*$/, "");
    return base + "#d=" + (await encode(S.doc));
  }

  // 링크 만들어 복사 (휴대폰은 공유 창)
  async function share() {
    if (!S.doc.entities.length) { CAD.message("빈 도면은 공유할 게 없어요"); return null; }
    const url = await link();
    const kb = Math.round(url.length / 1024);
    const warn = url.length > 60000 ? " · 링크가 길어요(" + kb + "KB). 메신저에 따라 잘릴 수 있으니 큰 도면은 파일(저장)로 보내세요" : "";
    let done = false;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ title: S.doc.name || "도면", url: url }); done = true; CAD.message("공유했어요" + warn); } catch (err) { /* 취소 */ }
    }
    if (!done) {
      try { await navigator.clipboard.writeText(url); CAD.message("공유 링크를 복사했어요. 메신저에 붙여 넣으면 상대가 바로 열 수 있어요" + warn); done = true; } catch (err) { /* 복사 막힘 */ }
    }
    if (!done) window.prompt("이 링크를 복사해서 보내세요", url);
    return url;
  }

  // 링크로 열었을 때: 지금 도면은 '내 도면'에 남기고 공유 도면을 새 도면으로
  async function openFromHash() {
    const m = /^#d=([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!m) return false;
    try {
      const d = await decode(m[1]);
      if (CAD.files) await CAD.files.saveNow();
      d.name = (d.name || "공유 도면") + " (공유)";
      CAD.replaceDoc(d);
      if (CAD.zoomExtents) CAD.zoomExtents();
      CAD.message("공유받은 도면 '" + d.name + "'을(를) 열었어요 · 원래 도면은 메뉴 '내 도면'에 있어요");
    } catch (err) {
      CAD.message("공유 링크를 열 수 없어요: " + err.message);
    }
    history.replaceState(null, "", location.href.replace(/#.*$/, ""));
    return true;
  }

  document.addEventListener("click", function (ev) {
    const b = ev.target.closest("[data-share]");
    if (b) share();
  });
  if (CAD.TOOLS) CAD.TOOLS.share = {
    label: "공유 링크", alias: ["SHARE", "공유", "LINK"], noRepeat: true,
    start: function () { setTimeout(function () { CAD._v2d.endTool(); share(); }); return { name: "share", prompt: "" }; },
  };
  window.addEventListener("hashchange", openFromHash);
  setTimeout(openFromHash, 0);

  CAD.share = { link: link, share: share, encode: encode, decode: decode, open: openFromHash };
})();
