// 광고 자리 (파일 메뉴 맨 아래 한 곳만 — 그리는 화면은 가리지 않음)
// 아래 ID를 채우기 전에는 아무것도 불러오지 않음. 채우면 그 서비스만 켜짐 (위에서부터 하나)
(function () {
  const CAD = (window.CAD = window.CAD || {});
  const ADS = {
    adfit: "",          // 카카오 애드핏 광고 단위 ID (예: DAN-xxxxxxxx)
    adsenseClient: "",  // 구글 애드센스 게시자 ID (예: ca-pub-0000000000000000)
    adsenseSlot: "",    // 애드센스 광고 단위 번호
    coupang: "",        // 쿠팡 파트너스 배너 iframe 주소 (https://coupa.ng/... 또는 https://ads-partners.coupang.com/widgets.html?id=...)
  };
  function addScript(src, attrs) {
    const s = document.createElement("script");
    s.async = true; s.src = src;
    Object.keys(attrs || {}).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    document.head.appendChild(s);
  }
  function mount() {
    const slot = document.getElementById("ad-slot");
    if (!slot || slot.dataset.ready) return;
    let html = "";
    if (ADS.adfit) {
      html = '<ins class="kakao_ad_area" style="display:none" data-ad-unit="' + ADS.adfit + '" data-ad-width="320" data-ad-height="100"></ins>';
    } else if (ADS.adsenseClient && ADS.adsenseSlot) {
      html = '<ins class="adsbygoogle" style="display:block" data-ad-client="' + ADS.adsenseClient + '" data-ad-slot="' + ADS.adsenseSlot + '" data-ad-format="auto" data-full-width-responsive="true"></ins>';
    } else if (/^https:\/\/(coupa\.ng|ads-partners\.coupang\.com)\//.test(ADS.coupang)) {
      html = '<iframe src="' + ADS.coupang + '" width="320" height="100" frameborder="0" scrolling="no" referrerpolicy="unsafe-url" loading="lazy"></iframe>' +
        '<p class="ad-note">이 게시물은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다.</p>';
    } else return; // 설정 없음 → 광고 없음
    slot.innerHTML = '<p class="ad-label">광고</p>' + html;
    slot.hidden = false;
    slot.dataset.ready = "1";
    if (ADS.adfit) addScript("https://t1.daumcdn.net/kas/static/ba.min.js");
    else if (ADS.adsenseClient) {
      addScript("https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADS.adsenseClient, { crossorigin: "anonymous" });
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    }
  }
  // 메뉴를 처음 열 때 불러옴 (앱 시작은 느려지지 않게)
  document.addEventListener("click", function (ev) { if (ev.target.closest && ev.target.closest("#btn-menu")) setTimeout(mount, 0); });
  CAD.ads = { config: ADS, mount: mount };
})();
