// DWG 바로 열기: 처음 쓸 때만 변환기(LibreDWG, 약 8MB)를 내려받아 DWG → DXF로 바꾼 뒤 DXF 읽기로 넘김
// - 변환기는 jsDelivr(npm 공개 패키지)에서 받고, 받은 파일의 지문(SHA-256)이 맞을 때만 실행
// - 한 번 받으면 브라우저 저장소(Cache)에 두어 다음부터는 바로·인터넷 없이도 열림
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const PKG = "https://cdn.jsdelivr.net/npm/@mlightcad/libredwg-web@0.9.10/wasm/";
  const FILES = {
    js: { url: PKG + "libredwg-web.js", sha: "2BSbZf1GqdRTMj7+TI3zFCPwy/4Ko0yAUY02khM5ZUU=" },
    wasm: { url: PKG + "libredwg-web.wasm", sha: "ZDF1kq0OMZUkpZGSpm54K1GU+oS6B5qF3Z2/AjjX0/I=" },
  };
  const CACHE = "web-cad-dwg-0.9.10";
  let modP = null;

  async function sha256(buf) {
    const h = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    let s = "";
    h.forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s);
  }

  // 저장소에 있으면 꺼내고, 없으면 받아서 지문 확인 후 저장
  async function getFile(f, onProgress) {
    let cache = null;
    try { cache = await caches.open(CACHE); } catch (e) { /* 저장소를 못 쓰면 매번 받음 */ }
    let res = cache ? await cache.match(f.url) : null;
    let buf;
    if (res) buf = await res.arrayBuffer();
    if (!buf || (await sha256(buf)) !== f.sha) {
      res = await fetch(f.url);
      if (!res.ok) throw new Error("변환기를 받지 못했어요 (" + res.status + ")");
      buf = await readWithProgress(res, onProgress);
      if ((await sha256(buf)) !== f.sha) throw new Error("받은 변환기 파일이 원본과 달라요 (안전을 위해 멈춤)");
      if (cache) { try { await cache.put(f.url, new Response(buf)); } catch (e) { /* 공간 부족 등 */ } }
    }
    return buf;
  }
  async function readWithProgress(res, onProgress) {
    const total = Number(res.headers.get("content-length")) || 0;
    if (!res.body || !res.body.getReader || !onProgress) return res.arrayBuffer();
    const reader = res.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      parts.push(r.value); got += r.value.length;
      onProgress(got, total);
    }
    const out = new Uint8Array(got);
    let o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out.buffer;
  }

  function loadModule(onProgress) {
    if (!modP) {
      modP = (async function () {
        const js = await getFile(FILES.js);
        const wasm = await getFile(FILES.wasm, onProgress);
        const url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
        try {
          const m = await import(url);
          return await m.default({ wasmBinary: new Uint8Array(wasm), locateFile: function () { return FILES.wasm.url; }, print: function () {}, printErr: function () {} });
        } finally { URL.revokeObjectURL(url); }
      })();
      modP.catch(function () { modP = null; }); // 실패하면 다음에 다시 시도
    }
    return modP;
  }

  // 글자 코드: UTF-8이 아니면 도면의 코드 페이지(한국어 ANSI_949 등)로
  const CODEPAGES = { ANSI_949: "euc-kr", ANSI_932: "shift_jis", ANSI_936: "gbk", ANSI_950: "big5", ANSI_1251: "windows-1251", ANSI_1250: "windows-1250" };
  function decodeDxf(bytes) {
    const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(u); } catch (e) { /* 아래로 */ }
    const head = new TextDecoder("latin1").decode(u.subarray(0, Math.min(u.length, 20000)));
    const m = head.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/);
    const enc = (m && CODEPAGES[m[1].toUpperCase()]) || "windows-1252";
    try { return new TextDecoder(enc).decode(u); } catch (e) { return new TextDecoder("windows-1252").decode(u); }
  }

  function isDwg(bytes) {
    const u = new Uint8Array(bytes, 0, Math.min(6, bytes.byteLength));
    return String.fromCharCode.apply(null, u).indexOf("AC10") === 0;
  }

  async function dwgToDxf(bytes, onProgress) {
    const m = await loadModule(onProgress);
    const name = "in" + Date.now() + ".dwg", out = name.replace(".dwg", ".dxf");
    m.FS.writeFile(name, new Uint8Array(bytes));
    try {
      const rc = m.dwg_write_dxf(name, out);
      let data = null;
      try { data = m.FS.readFile(out); } catch (e) { /* 없음 */ }
      // 오류 번호가 커도(심각) 결과가 있으면 읽어 봄 — 일부 도형만 못 읽는 경우가 많음
      if (!data || !data.length) throw new Error("DWG를 변환하지 못했어요 (오류 " + rc + "). 오토캐드에서 DXF로 저장해 열어 주세요");
      return decodeDxf(data);
    } finally {
      try { m.FS.unlink(name); } catch (e) { /* */ }
      try { m.FS.unlink(out); } catch (e) { /* */ }
    }
  }

  CAD.dwg = { toDxf: dwgToDxf, isDwg: isDwg, decode: decodeDxf, files: FILES };
})();
