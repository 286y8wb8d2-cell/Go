// =============================================
// 자동 테스트 — 앱을 진짜 브라우저(크로미움)로 열어서 주요 기능이 망가지지 않았는지 확인
// 실행: (앱 폴더에서) python3 -m http.server 8765 &  →  node tests/run.cjs
// GitHub Actions(.github/workflows/test.yml)가 main에 올릴 때마다 자동으로 실행
// - 외부 시세 API·WebSocket은 tests/mocks.cjs의 가짜 응답으로 (인터넷 없이, 늘 같은 결과)
// - 테스트에 쓰는 숫자는 모두 지어낸 값 (개인 정보 없음)
// =============================================

const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const { install, fakeWs } = require("./mocks.cjs");

const BASE = process.env.APP_URL || "http://localhost:8765/index.html";
const FIX = path.join(__dirname, "fixtures");
const results = [];

function check(name, ok, detail) {
  results.push({ name: name, ok: Boolean(ok), detail: detail || "" });
  console.log((ok ? "  ✓ " : "  ✗ ") + name + (detail && !ok ? " — " + detail : ""));
}

// 테스트용 가짜 데이터
const SAMPLE = {
  "household-assets": [
    { id: "a1", name: "QQQ", kind: "us-stock", ticker: "QQQ", quantity: 2, avgPrice: 700000, currentPrice: 900000, dividendPerShare: 0, memo: "" },
    { id: "a2", name: "SCHD", kind: "etf", ticker: "SCHD", quantity: 20, avgPrice: 35000, currentPrice: 40000, dividendPerShare: 1400, memo: "" },
    { id: "a3", name: "비상금", kind: "cash", quantity: 1, avgPrice: 3000000, currentPrice: 3000000, dividendPerShare: 0, memo: "" },
  ],
  "household-crypto": [{ id: "c1", name: "비트코인", symbol: "BTC", quantity: 0.2, avgPrice: 100000000, currentPrice: 110000000, place: "", memo: "" }],
  "household-history": [{ month: addMonthsText(-1), assets: 4000000, crypto: 20000000, total: 24000000 }],
  "household-budget": {
    salary: 3000000, goal: 100000000, inflation: 2.5, horizon: 2030,
    scenarios: { low: 150000, base: 230000, high: 500000 },
    items: [
      { id: "i1", name: "생활비", amount: 600000, group: "living", start: "", end: "" },
      { id: "i2", name: "월세", amount: 500000, group: "housing", start: "", end: "" },
      { id: "i3", name: "휴대폰 할부", amount: 50000, group: "install", start: "", end: "2027-03" },
      { id: "i4", name: "적금", amount: 300000, group: "saving", start: "", end: "" },
    ],
    debts: [
      { id: "d1", name: "신용대출", balance: 10000000, rate: 6.5, kind: "amortize", monthly: 300000, maturity: "2029-12" },
      { id: "d2", name: "마이너스", balance: 2000000, rate: 5.5, kind: "interest", monthly: 0, maturity: addMonthsText(2) },
    ],
    events: [],
  },
};

function addMonthsText(n) {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
}

async function newPage(browser, options) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" }, options || {}));
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ERR_|404|Failed to load/.test(m.text())) page.errors.push(m.text());
  });
  page.on("dialog", (d) => d.accept());
  await fakeWs(page);
  await install(page, options && options.mock);
  return page;
}

async function loadWith(page, data) {
  await page.goto(BASE);
  await page.evaluate((data) => {
    localStorage.clear();
    Object.keys(data).forEach((key) => localStorage.setItem(key, JSON.stringify(data[key])));
  }, data);
  await page.reload();
  await page.waitForTimeout(1500);
}

// ---------------------------------------------
// 1. 모든 탭·작은 탭을 라이트/다크로 열어 보기: 오류 없음, 옆으로 넘치지 않음
// ---------------------------------------------
async function testAllTabs(browser) {
  for (const scheme of ["light", "dark"]) {
    const page = await newPage(browser, { colorScheme: scheme });
    await loadWith(page, SAMPLE);
    let overflow = [];
    for (const tab of ["home", "budget", "assets", "crypto", "scenario"]) {
      await page.click(`.tab-btn[data-tab="${tab}"]`);
      await page.waitForTimeout(300);
      const subs = await page.$$eval(`#tab-${tab} [data-subtab], #tab-${tab} [data-btc-view]`, (b) => b.map((x) => x.dataset.subtab || x.dataset.btcView));
      for (const sub of subs.length ? subs : [null]) {
        if (sub) {
          await page.click(sub.includes(":") ? `[data-subtab="${sub}"]` : `[data-btc-view="${sub}"]`);
          await page.waitForTimeout(250);
        }
        const width = await page.evaluate(() => document.documentElement.scrollWidth);
        if (width > 390) overflow.push(tab + "/" + sub + "=" + width);
      }
    }
    check(scheme + ": 모든 탭 오류 없음", page.errors.length === 0, page.errors.join(" | "));
    check(scheme + ": 옆으로 넘치는 화면 없음", overflow.length === 0, overflow.join(", "));
    await page.context().close();
  }
}

// ---------------------------------------------
// 2. 홈: 순자산·할 일·리포트
// ---------------------------------------------
async function testHome(browser) {
  const page = await newPage(browser);
  await loadWith(page, SAMPLE);
  const label = await page.textContent("#dash-label");
  check("홈: 부채가 있으면 순자산으로 표시", /순자산/.test(label), label);
  const todos = await page.$$eval("#dash-todo-list li", (l) => l.map((x) => x.textContent));
  check("홈: 이번 달 할 일 나옴", todos.length > 0, String(todos.length));
  check("홈: 곧 오는 만기 알림", todos.some((t) => /마이너스 만기/.test(t)), todos.join(" / "));
  const report = await page.textContent("#dash-report-headline");
  check("홈: 월간 리포트 요약", /순자산이 약/.test(report), report);
  await page.click('#dash-report-chips button:has-text("올해")');
  const yearHead = await page.textContent("#dash-report-headline");
  check("홈: 올해 결산 요약", /년 들어 순자산이 약/.test(yearHead), yearHead);
  check("홈: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 3. 가계부 실제 지출: 카드 명세서 CSV(EUC-KR)·웹페이지 표(.xls), 중복 건너뛰기, 취소·할부 처리
// ---------------------------------------------
async function testCard(browser) {
  const page = await newPage(browser);
  await loadWith(page, SAMPLE);
  await page.click('.tab-btn[data-tab="budget"]');
  await page.click('[data-subtab="budget:card"]');
  await page.setInputFiles("#card-file-input", path.join(FIX, "card-sample.csv"));
  await page.waitForTimeout(800);
  const status1 = await page.textContent("#card-import-status");
  check("카드: CSV 12건 읽음", /12건/.test(status1), status1);
  await page.setInputFiles("#card-file-input", path.join(FIX, "card-sample.csv"));
  await page.waitForTimeout(800);
  const status2 = await page.textContent("#card-import-status");
  check("카드: 같은 파일은 건너뜀", /이미 있던 12건/.test(status2), status2);
  await page.setInputFiles("#card-file-input", path.join(FIX, "card-sample.xls"));
  await page.waitForTimeout(800);
  check("카드: 웹페이지 표(.xls) 읽음", /5건/.test(await page.textContent("#card-import-status")));
  // 10월: 취소(-45,000)는 빼고 할부(1,200,000)는 제외 → 161,200원
  const total = await page.evaluate(() => getBudgetCardMonth("2026-10").total);
  check("카드: 10월 지출 합계 (취소 반영, 할부 제외)", total === 161200, String(total));
  check("카드: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 4. 비트코인 매수 기록 → 평균 매입가, 보유 코인 잠금
// ---------------------------------------------
async function testTrades(browser) {
  const page = await newPage(browser);
  await loadWith(page, SAMPLE);
  await page.click('.tab-btn[data-tab="crypto"]');
  await page.click('[data-btc-view="market"]');
  await page.waitForTimeout(500);
  await page.click("#btc-trade-start-btn");
  await page.fill("#btc-trade-amount", "1000000");
  await page.dispatchEvent("#btc-trade-amount", "input");
  await page.fill("#btc-trade-price", "125000000");
  await page.dispatchEvent("#btc-trade-price", "input");
  check("매수 기록: 금액·체결가로 수량 자동 계산", (await page.inputValue("#btc-trade-qty")) === "0.008", await page.inputValue("#btc-trade-qty"));
  await page.click("#btc-trade-form button[type=submit]");
  await page.waitForTimeout(300);
  // (0.2 × 1억 + 0.008 × 1.25억) ÷ 0.208 = 100,961,538
  const synced = await page.evaluate(() => cryptos[0]);
  check("매수 기록: 평균 매입가·수량이 보유 코인에 반영", synced.quantity === 0.208 && synced.avgPrice === 100961538, JSON.stringify(synced));
  // 보유 코인 수정 시 수량·평단 칸은 잠김
  await page.evaluate(() => startCryptoEdit(cryptos[0]));
  check("매수 기록: 비트코인 수량 칸 잠김", await page.$eval("#crypto-quantity", (e) => e.readOnly));
  check("매수 기록: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 5. 앱 잠금: 비밀번호 정하기 → 다시 열면 잠금 → 틀림/맞음
// ---------------------------------------------
async function testLock(browser) {
  const page = await newPage(browser);
  await loadWith(page, SAMPLE);
  const press = async (pin) => {
    for (const d of pin) await page.click(`[data-lock-key="${d}"]`);
    await page.waitForTimeout(150);
  };
  await page.click("#settings-btn");
  await page.click("#lock-set-btn");
  await press("2580");
  await press("2580");
  await page.reload();
  await page.waitForTimeout(800);
  check("잠금: 다시 열면 잠금 화면", await page.isVisible("#lock-screen"));
  check("잠금: 잠긴 동안 내용 가림", (await page.$eval("main", (e) => getComputedStyle(e).visibility)) === "hidden");
  await press("1111");
  check("잠금: 틀리면 안내", /달라요/.test(await page.textContent("#lock-message")));
  await press("2580");
  check("잠금: 맞으면 풀림", !(await page.isVisible("#lock-screen")));
  await page.click("#privacy-btn");
  check("금액 숨기기: 흐리게", (await page.$eval("#dash-total", (e) => getComputedStyle(e).filter)).includes("blur"));
  check("잠금: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 6. 빠른 시세: 새 가격이 오면 금액이 바뀌고 "실시간" 표시
// ---------------------------------------------
async function testQuotes(browser) {
  let price = 640;
  const quotes = () => ({ updated: new Date().toISOString(), q: { QQQ: [price, 0.8, Math.floor(Date.now() / 1000), null, null] } });
  const page = await newPage(browser, { mock: { quotes: quotes } });
  await loadWith(page, SAMPLE);
  await page.click('.tab-btn[data-tab="assets"]');
  check("빠른 시세: 실시간 표시", /실시간/.test(await page.textContent("#asset-market-status")));
  const before = await page.evaluate(() => assets.find((a) => a.ticker === "QQQ").currentPrice);
  price = 660;
  await page.evaluate(() => refreshMarketQuotes());
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => assets.find((a) => a.ticker === "QQQ").currentPrice);
  check("빠른 시세: 새 가격으로 현재가 바뀜", after > before, before + " → " + after);
  check("빠른 시세: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 7. 가로 화면 차트, 캘린더 파일, 세금·목표 비중 계산
// ---------------------------------------------
async function testMisc(browser) {
  const page = await newPage(browser);
  await loadWith(page, SAMPLE);
  await page.click('.tab-btn[data-tab="crypto"]');
  await page.click('[data-btc-view="chart"]');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(500);
  check("차트: 가로로 돌리면 화면 가득", await page.evaluate(() => document.body.classList.contains("btc-chart-full")));
  await page.setViewportSize({ width: 390, height: 844 });
  const cal = await page.evaluate(() => buildBudgetCalendar());
  check("캘린더: 앞으로 올 일정 .ics", cal.count > 0 && cal.text.includes("BEGIN:VCALENDAR") && cal.text.split("BEGIN:VEVENT").length - 1 === cal.count, String(cal.count));
  await page.click('.tab-btn[data-tab="scenario"]');
  await page.click('[data-subtab="scenario:tax"]');
  check("세금: 해외주식 손익 계산", /\+/.test(await page.textContent("#tax-unrealized")));
  await page.click('[data-subtab="scenario:rebal"]');
  check("목표 비중: 표 4줄", (await page.$$("#rebal-body tr")).length === 4);
  check("기타: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// ---------------------------------------------
// 8. 인터넷 없이 열기 (서비스 워커)
// ---------------------------------------------
async function testOffline(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForTimeout(1500);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForTimeout(1000);
  check("오프라인: 인터넷 없이 열림", (await page.$$(".tab-btn")).length === 5);
  await ctx.close();
}

// ---------------------------------------------
// 9. 운동 앱: 기록 탭 월간 리포트 (최근 6개월 막대 + 이번 달 vs 지난달)
// ---------------------------------------------
async function testWorkoutMonthly(browser) {
  const page = await newPage(browser);
  await page.goto(BASE.replace("index.html", "workout/index.html"));
  await page.evaluate(() => {
    const now = new Date();
    const key = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    const log = {};
    for (let i = 0; i < 6; i++) log[key(new Date(now.getFullYear(), now.getMonth() - 1, 1 + i * 3))] = i % 2 ? "upper" : "easy";
    log[key(new Date(now.getFullYear(), now.getMonth(), 1))] = "lower";
    localStorage.setItem("workout-state", JSON.stringify({ firstWeek: null, lsdDay: 5, weeks: {}, log: log, profile: WK_PROFILE_DEFAULT }));
  });
  await page.reload();
  await page.waitForTimeout(1200);
  await page.click('button[data-tab="log"]');
  await page.waitForTimeout(500);
  const card = await page.$("#wk-monthly");
  check("운동 월간 리포트: 보임", card && !(await card.evaluate((e) => e.hidden)));
  check("운동 월간 리포트: 막대 6개", (await page.$$("#wk-monthly .wk-mon-bar")).length === 6);
  const rows = await page.$$eval("#wk-monthly tbody tr", (r) => r.map((x) => x.textContent));
  check("운동 월간 리포트: 지난달 6일·이번 달 1일", /6일/.test(rows[0]) && /1일/.test(rows[0]), rows.join(" / "));
  const yr = await page.$("#wk-year");
  check("운동 올해 기록: 보임", yr && !(await yr.evaluate((e) => e.hidden)));
  const expectYear = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("workout-state")).log).filter((k) => k.slice(0, 4) === String(new Date().getFullYear())).length);
  const yrHead = await page.textContent("#wk-year .wk-mon-head");
  check("운동 올해 기록: 올해 운동한 날 수", yrHead.indexOf("올해 " + expectYear + "일") >= 0, yrHead);
  check("운동 올해 기록: 칸에 러닝·근력 색", (await page.$$("#wk-year rect.run")).length > 0 && (await page.$$("#wk-year rect.str")).length > 0);
  check("운동 월간 리포트: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// 웹 CAD (cad/): 명령줄로 그리기 · 내보내기(PDF·DXF·STL) · 시뮬레이션 · AI 도구 호출(가짜 응답)
const FAKE_SDK = `
class APIError extends Error {}
class AuthenticationError extends APIError {}
class PermissionDeniedError extends APIError {}
class RateLimitError extends APIError {}
class APIConnectionError extends APIError {}
let n = 0;
export default class Anthropic {
  constructor(o) {
    this.beta = { messages: { create: async (req) => {
      (window.__aiReqs = window.__aiReqs || []).push(JSON.parse(JSON.stringify(req)));
      n++;
      if (n === 1) return { model: "claude-opus-5-5", usage: { input_tokens: 1000, cache_creation_input_tokens: 4000, cache_read_input_tokens: 0, output_tokens: 500 }, stop_reason: "tool_use", content: [
        { type: "text", text: "판을 그릴게요" },
        { type: "tool_use", id: "t1", name: "add_entities", input: { entities: [
          { type: "rect", x: 0, y: 0, w: 100, h: 50, height: 20, layer: "외곽" },
          { type: "circle", cx: 50, cy: 25, r: 10 },
          { type: "circle", cx: 50, cy: 25, r: -1 } ] } },
        { type: "tool_use", id: "t2", name: "look", input: {} } ] };
      return { model: "claude-opus-5-5", usage: { input_tokens: 200, cache_creation_input_tokens: 1500, cache_read_input_tokens: 5000, output_tokens: 100 }, stop_reason: "end_turn", content: [{ type: "text", text: "완료했어요" }] };
    } } };
  }
}
Anthropic.APIError = APIError; Anthropic.AuthenticationError = AuthenticationError; Anthropic.PermissionDeniedError = PermissionDeniedError;
Anthropic.RateLimitError = RateLimitError; Anthropic.APIConnectionError = APIConnectionError;
`;

async function testCad(browser) {
  const page = await newPage(browser);
  await page.route("https://esm.sh/**", (route) => route.fulfill({ status: 200, contentType: "application/javascript", body: FAKE_SDK, headers: { "access-control-allow-origin": "*" } }));
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  // 명령줄로 선 그리기: L → 0,0 → 100,0 → @0,50 → 확인
  for (const cmd of ["L", "0,0", "100,0", "@0,50"]) {
    await page.fill("#cmd-input", cmd);
    await page.press("#cmd-input", "Enter");
  }
  await page.click("#btn-ok");
  let ents = await page.evaluate(() => CAD.state.doc.entities);
  check("CAD: 명령줄로 선 2개", ents.length === 2 && ents[1].x2 === 100 && ents[1].y2 === 50, JSON.stringify(ents));
  // 원: C → 50,50 → 20
  for (const cmd of ["C", "50,50", "20"]) { await page.fill("#cmd-input", cmd); await page.press("#cmd-input", "Enter"); }
  ents = await page.evaluate(() => CAD.state.doc.entities);
  check("CAD: 원 반지름 입력", ents.length === 3 && ents[2].r === 20);
  // 화면 터치로 사각형 (두 번 누르기)
  await page.click('[data-tool="rect"]');
  const box = await page.$eval("#cad-canvas", (c) => { const r = c.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
  await page.mouse.click(box[0] + 60, box[1] + 60);
  await page.mouse.click(box[0] + 140, box[1] + 120);
  ents = await page.evaluate(() => CAD.state.doc.entities);
  check("CAD: 화면을 눌러 사각형", ents.length === 4 && ents[3].type === "rect" && ents[3].w > 0);
  await page.click("#btn-esc");
  await page.click('[data-act="undo"]');
  check("CAD: 되돌리기", (await page.evaluate(() => CAD.state.doc.entities.length)) === 3);
  // 내보내기
  const out = await page.evaluate(() => {
    const pdf = CAD.makePdf({ paper: "A4" });
    const head = String.fromCharCode.apply(null, pdf.bytes.slice(0, 5));
    const dxf = CAD.makeDxf();
    const back = CAD.parseDxf(dxf);
    return { head: head, label: pdf.label, n: back.entities.length, svg: CAD.makeSvg().indexOf("<svg") === 0 };
  });
  check("CAD: PDF 만들기", out.head === "%PDF-" && /1:|:1/.test(out.label), JSON.stringify(out));
  check("CAD: DXF 내보내기→다시 읽기", out.n === 3, JSON.stringify(out));
  check("CAD: SVG", out.svg);
  // 예제 판 → 3D STL, 커패시터 → 전기장 해석 (확인 창은 newPage가 자동으로 누름)
  await page.click("#btn-menu");
  await page.click('[data-example="plate"]');
  await page.click('[data-view="3d"]');
  await page.waitForTimeout(300);
  const tris = await page.evaluate(() => CAD.makeStl().triangles);
  check("CAD: 3D 입체 → STL", tris > 50, String(tris));
  check("CAD: 예제를 열면 빈 화면 안내 숨김", await page.evaluate(() => { const e = document.querySelector(".empty-card"); return !e || e.hidden || getComputedStyle(e).display === "none"; }));
  const v3 = await page.evaluate(() => {
    CAD.state.doc.meta = { number: "A-001", material: "SS400", author: "test", note: "" };
    const c = CAD.state.doc.entities.find((e) => e.type === "circle");
    CAD.add({ type: "dimdia", cx: c.cx, cy: c.cy, r: c.r, ang: 45 });
    const l = CAD.state.doc.layers[0]; l.lt = "center";
    const dxf = CAD.makeDxf();
    const dxf3 = CAD.makeDxf({ with3d: true });
    const step = CAD.makeStep("plate");
    const obj = CAD.makeObj();
    const pdf = CAD.makePdf({ paper: "A4" });
    const pdfText = Array.from(pdf.bytes.slice(0, 200000), (x) => String.fromCharCode(x)).join("");
    delete l.lt;
    return {
      ltype: /\nLTYPE\r?\n/.test(dxf) && /\nCENTER\r?\n/.test(dxf), dia: dxf.indexOf("%%c") >= 0, face: /\n3DFACE\r?\n/.test(dxf3),
      step: step.solids, brep: /MANIFOLD_SOLID_BREP/.test(step.text) && /CYLINDRICAL_SURFACE/.test(step.text) && /^ISO-10303-21;/.test(step.text),
      obj: obj.triangles > 50 && /^v /m.test(obj.text) && /^f /m.test(obj.text), pdf: pdfText.indexOf("A-001") >= 0 && pdfText.indexOf("SS400") >= 0,
    };
  });
  check("CAD: 지름 치수·선 종류 → DXF (LTYPE·%%c)", v3.ltype && v3.dia, JSON.stringify(v3));
  check("CAD: DXF 3D 면 포함", v3.face);
  check("CAD: STEP 솔리드 (원통면 포함)", v3.step >= 1 && v3.brep, JSON.stringify(v3));
  check("CAD: OBJ", v3.obj);
  check("CAD: PDF 표제란 (도면번호·재질)", v3.pdf);
  // v4: 모깎기(명령줄 F → 10 → P → 사각형 누르기), 합치기, 곡선 폴리선 → STEP 원통면 / DXF 진짜 치수
  await page.click('[data-view="2d"]');
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "rect", x: 0, y: 0, w: 100, h: 60, height: 8 }); CAD.zoomExtents(); });
  for (const cmd of ["F", "10", "P"]) { await page.fill("#cmd-input", cmd); await page.press("#cmd-input", "Enter"); }
  const edge = await page.evaluate(() => CAD.toScreen(100, 30));
  const cbox = await page.$eval("#cad-canvas", (c) => { const r = c.getBoundingClientRect(); return [r.left, r.top]; });
  await page.mouse.click(cbox[0] + edge[0], cbox[1] + edge[1]);
  const fil = await page.evaluate(() => { const e = CAD.state.doc.entities[0]; return { type: e.type, arcs: (e.bulges || []).filter((b) => Math.abs(b - 0.41421356) < 1e-6).length, area: CAD.measure(e).area }; });
  check("CAD: 모깎기 R10 (모든 꼭짓점)", fil.type === "polyline" && fil.arcs === 4 && Math.abs(fil.area - (6000 - (400 - 100 * Math.PI))) < 1e-6, JSON.stringify(fil));
  const v4 = await page.evaluate(() => {
    CAD.add({ type: "line", x1: 200, y1: 0, x2: 250, y2: 0 });
    CAD.add({ type: "arc", cx: 250, cy: 10, r: 10, a1: -90, a2: 0 });
    CAD.add({ type: "line", x1: 260, y1: 10, x2: 260, y2: 50 });
    CAD.add({ type: "line", x1: 260, y1: 50, x2: 200, y2: 50 });
    CAD.add({ type: "line", x1: 200, y1: 50, x2: 200, y2: 0 });
    CAD.state.selection = new Set(CAD.state.doc.entities.slice(1).map((e) => e.id));
    CAD.setTool("join");
    const j = CAD.state.doc.entities.find((e) => e.type === "polyline" && e.pts.length === 5);
    if (j) j.height = 5;
    CAD.add({ type: "polyline", closed: true, pts: [[30, 25], [60, 25], [60, 35], [30, 35]], bulges: [0, 1, 0, 1] }); // 장공 구멍
    CAD.add({ type: "dimrad", cx: 90, cy: 50, r: 10, ang: 45 });
    CAD.add({ type: "dim", x1: 0, y1: 0, x2: 100, y2: 0, off: -10 });
    const step = CAD.makeStep("v4");
    const dxf = CAD.makeDxf();
    const back = CAD.parseDxf(dxf);
    return {
      joined: Boolean(j && j.closed && Math.abs(CAD.measure(j).area - (3000 - (100 - 25 * Math.PI))) < 1e-6), n: CAD.state.doc.entities.length,
      solids: step.solids, cyl: (step.text.match(/CYLINDRICAL_SURFACE/g) || []).length,
      dimension: (dxf.match(/\nDIMENSION\r?\n/g) || []).length, blocks: /\nBLOCKS\r?\n/.test(dxf) && /\n\*D1\r?\n/.test(dxf), bulge: /\n42\r?\n0\.414214\r?\n/.test(dxf),
      backDims: back.entities.filter((e) => e.type === "dim" || e.type === "dimrad").map((e) => e.type + ":" + Math.round(e.type === "dim" ? Math.hypot(e.x2 - e.x1, e.y2 - e.y1) : e.r)).join(","),
      backBulge: back.entities.some((e) => e.type === "polyline" && e.pts.some((q) => Math.abs(q[2] - 0.41421356) < 1e-5)),
    };
  });
  check("CAD: 합치기 → 닫힌 곡선 폴리선", v4.joined, JSON.stringify(v4));
  check("CAD: STEP 곡선 외곽 → 원통면 (모깎기 4 + 합친 1 + 장공 2)", v4.solids === 2 && v4.cyl >= 7, JSON.stringify(v4));
  check("CAD: DXF 진짜 치수(DIMENSION+블록)·곡선(bulge)", v4.dimension === 2 && v4.blocks && v4.bulge, JSON.stringify(v4));
  check("CAD: DXF 다시 읽기 (치수·곡선 유지)", v4.backDims === "dimrad:10,dim:100" && v4.backBulge, JSON.stringify(v4));
  await page.click("#btn-menu");
  await page.click('[data-example="cap"]');
  const sim = await page.evaluate(() => CAD.simRunToEnd({ kind: "electro", res: 3000 }, 3000));
  check("CAD: 전기장 시뮬레이션 수렴", /수렴/.test(sim) && /100 V/.test(sim), sim);
  const res = await page.evaluate(() => ({ vtk: CAD.simVtk(), csv: CAD.simCsv() }));
  check("CAD: 결과 VTK (ParaView)", /^# vtk DataFile/.test(res.vtk) && /RECTILINEAR_GRID/.test(res.vtk) && /SCALARS potential/.test(res.vtk), res.vtk.slice(0, 200));
  check("CAD: 결과 CSV (엑셀)", res.csv.split("\n").length > 100 && /x_mm/.test(res.csv.slice(0, 400)), res.csv.slice(0, 300));
  // 3D 해석: 평행판 축전기 (간격 10mm, 100V) → 가운데 전기장 = 10 V/mm
  await page.click("#btn-menu");
  await page.click('[data-example="cap3d"]');
  await page.click('[data-view="sim"]');
  await page.click("#sim-run");
  await page.waitForFunction(() => /수렴/.test(document.getElementById("sim-stats").textContent), null, { timeout: 20000 });
  const s3 = await page.evaluate(() => ({ text: document.getElementById("sim-stats").textContent, ez: CAD.simProbe(30, 20, 7).field[2], bar: !document.getElementById("sim-slice").hidden, vtk: CAD.simVtk().slice(0, 200) }));
  check("CAD: 3D 전기장 (평행판 가운데 10 V/mm ±2%)", /3D 격자/.test(s3.text) && /정전용량/.test(s3.text) && Math.abs(s3.ez - 10) < 0.2 && s3.bar, JSON.stringify(s3));
  check("CAD: 3D 결과 VTK (RECTILINEAR_GRID)", /RECTILINEAR_GRID/.test(s3.vtk) && /DIMENSIONS \d+ \d+ \d+/.test(s3.vtk));
  await page.selectOption("#sim-axis", "y");
  check("CAD: 3D 단면 바꾸기", /앞에서 본 단면/.test(await page.evaluate(() => CAD.simJob().view.label)));
  const cfd = await page.evaluate(() => { CAD.showView("sim"); return CAD.simRunToEnd({ kind: "cfd", res: 3000, re: 80 }, 1500); });
  check("CAD: 유체 시뮬레이션", /레이놀즈수/.test(cfd) && !/불안정/.test(cfd), cfd);
  // v5: 재질·발열·3D 자기장·3D 유체
  const v5 = await page.evaluate(() => {
    function load(ents) {
      const d = CAD.newDoc();
      d.entities = ents.map((e, i) => Object.assign(CAD.normalize(e), { id: i + 1 }));
      d.nextId = ents.length + 1;
      CAD.replaceDoc(d);
    }
    CAD.showView("sim");
    // 2D 직렬 유전체: 아래 절반 ε=4, 위 절반 공기, 100V → 경계(y=5)의 전압 = 80V
    load([{ type: "rect", x: 0, y: -2, w: 100, h: 2, v: 100 }, { type: "rect", x: 0, y: 10, w: 100, h: 2, v: 0 }, { type: "rect", x: 0, y: 0, w: 100, h: 5, eps: 4 }]);
    CAD.simRunToEnd({ kind: "electro" }, 6000);
    const diel = CAD.simProbe(50, 5, 0).value;
    // 3D 원형 코일 R=20mm, 100A → 가운데 B = μ0·I/(2R) = 3.1416 mT
    load([{ type: "circle", cx: 0, cy: 0, r: 20, i: 100 }]);
    const loopText = CAD.simRunToEnd({ kind: "magnet", dimension: "3d" }, 15000);
    const bAir = Math.abs(CAD.simProbe(0, 0, 0).field[2]) * 1000;
    // 철심(μ=1000)을 넣으면 가운데 자기장이 커짐
    load([{ type: "circle", cx: 0, cy: 0, r: 20, i: 100 }, { type: "circle", cx: 0, cy: 0, r: 5, z: -20, height: 40, mat: "steel", mu: 1000 }]);
    CAD.simRunToEnd({ kind: "magnet", dimension: "3d" }, 15000);
    const bIron = Math.abs(CAD.simProbe(0, 0, 0).field[2]) * 1000;
    // 3D 발열: 알루미늄 판 위 10W 칩, 판은 25°C 고정
    load([{ type: "rect", x: 0, y: 0, w: 60, h: 40, z: 0, height: 3, t: 25 }, { type: "rect", x: 25, y: 15, w: 10, h: 10, z: 3, height: 1, mat: "silicon", k: 150, p: 10 }]);
    const heat = CAD.simRunToEnd({ kind: "heat", dimension: "3d", ambient: 25 }, 8000);
    const chipT = CAD.simProbe(30, 20, 3.5).value;
    // 3D 유체: 정육면체(20mm), 공중, 레이놀즈수 50 → 항력계수 1~3
    load([{ type: "rect", x: 0, y: 0, w: 20, h: 20, z: 0, height: 20 }]);
    const cfd3 = CAD.simRunToEnd({ kind: "cfd", dimension: "3d", res: 5000, re: 50, ground: false }, 12000);
    const co = CAD.cfd3dCoeffs(CAD.simJob());
    const vtk3 = CAD.simVtk().slice(0, 300);
    const label = CAD.simSlice("y", 0.5);
    return { diel, loopText, bAir, bIron, heat, chipT, cfd3, cd: co.cd, steps: CAD.simJob().step, vtk3, label };
  });
  check("CAD: 2D 재질(유전체) 직렬 전압 80V ±3%", Math.abs(v5.diel - 80) < 2.4, JSON.stringify(v5.diel));
  check("CAD: 3D 자기장 원형 코일 가운데 3.14 mT ±3%", /수렴/.test(v5.loopText) && Math.abs(v5.bAir - 3.1416) < 0.095, v5.bAir + " " + v5.loopText);
  check("CAD: 3D 자기장 철심이 자기장을 키움", v5.bIron > v5.bAir * 2, v5.bAir + " → " + v5.bIron);
  check("CAD: 3D 발열(칩 10W)", /발열 합 10 W/.test(v5.heat) && v5.chipT > 25.05 && v5.chipT < 40, v5.chipT + " " + v5.heat);
  check("CAD: 3D 유체 (정육면체 Cd 1~3, 안정)", /3D 격자/.test(v5.cfd3) && !/불안정/.test(v5.cfd3) && v5.cd > 1 && v5.cd < 3 && v5.steps > 300, v5.cd + " " + v5.cfd3);
  check("CAD: 3D 유체 VTK·단면", /STRUCTURED_POINTS/.test(v5.vtk3) && /DIMENSIONS \d+ \d+ \d+/.test(v5.vtk3) && /앞에서 본 단면/.test(v5.label), v5.vtk3.slice(0, 160) + " " + v5.label);
  // 재질 고르기 → ε·k·μ 채워짐
  await page.evaluate(() => {
    const d = CAD.newDoc();
    d.entities = [Object.assign(CAD.normalize({ type: "rect", x: 0, y: 0, w: 10, h: 10 }), { id: 1 })];
    d.nextId = 2;
    CAD.replaceDoc(d);
    CAD.showView("2d");
    CAD.state.selection.add(1);
    CAD.changed();
  });
  if (!(await page.$('#props [data-prop="mat"]'))) await page.click("#props-toggle");
  await page.selectOption('#props [data-prop="mat"]', "steel");
  const matE = await page.evaluate(() => ({ e: CAD.byId(1), m: CAD.MATERIALS.steel }));
  check("CAD: 재질에 흑연(Graphite) 있음", await page.evaluate(() => CAD.MATERIALS.graphite && CAD.MATERIALS.graphite.k === 120 && !!document.querySelector('#props [data-prop="mat"] option[value="graphite"]')));
  check("CAD: 재질 고르면 비투자율·열전도·유전율 채움", matE.e.mat === "steel" && matE.e.mu === matE.m.mu && matE.e.k === matE.m.k && matE.e.eps === matE.m.eps, JSON.stringify(matE));
  // 3D 화면에서 도형을 눌러 고르고 두께 넣기
  await page.evaluate(() => {
    const d = CAD.newDoc();
    d.entities = [Object.assign(CAD.normalize({ type: "rect", x: 0, y: 0, w: 60, h: 40 }), { id: 1 })];
    d.nextId = 2;
    CAD.replaceDoc(d);
    CAD.state.selection.clear();
  });
  await page.click('[data-view="3d"]');
  await page.waitForTimeout(300);
  const tapAt = await page.evaluate(() => {
    const r = document.querySelector("#cad-3d canvas").getBoundingClientRect();
    for (let y = r.top + 10; y < r.bottom; y += 8) for (let x = r.left + 10; x < r.right; x += 8) {
      if (CAD.pick3d(x, y, false) === 1) { CAD.state.selection.clear(); CAD.changed(); return [x, y]; }
    }
    return null;
  });
  if (tapAt) await page.mouse.click(tapAt[0], tapAt[1]);
  await page.waitForTimeout(200);
  const in3d = await page.evaluate(() => Boolean(document.querySelector("#view-3d #props")) && CAD.state.selection.has(1));
  if (in3d) { await page.fill('#props [data-prop="height"]', "10"); await page.press('#props [data-prop="height"]', "Enter"); }
  const h3 = await page.evaluate(() => CAD.byId(1).height);
  check("CAD: 3D 화면에서 도형 눌러 고르고 두께 넣기", tapAt && in3d && h3 === 10, JSON.stringify({ tapAt, in3d, h3 }));
  // 해석 화면: 3D는 네 종류 모두, 유체 3D면 '바닥 있음'
  await page.click('[data-view="sim"]');
  await page.selectOption("#sim-form [name=kind]", "cfd");
  await page.selectOption("#sim-form [name=space]", "3d");
  check("CAD: 해석 화면 3D 유체 선택지(바닥 있음)", await page.isVisible("#sim-form [name=ground]") && await page.isVisible("#sim-form [name=space]"));
  await page.selectOption("#sim-form [name=kind]", "heat");
  check("CAD: 해석 화면 열 바깥 매질 선택", await page.isVisible("#sim-form [name=kbg]") && !(await page.isVisible("#sim-form [name=ground]")));
  // AI: 가짜 응답으로 도구 실행 흐름 확인
  await page.evaluate(() => { localStorage.setItem("cad-api-key", "test-key"); CAD.replaceDoc(CAD.newDoc()); });
  await page.click('[data-view="2d"]');
  await page.click("#btn-ai");
  await page.fill("#ai-input", "판 그려 줘");
  await page.click("#ai-send");
  await page.waitForFunction(() => /완료했어요/.test(document.getElementById("ai-log").textContent), null, { timeout: 5000 });
  const ai = await page.evaluate(() => ({ ents: CAD.state.doc.entities, reqs: window.__aiReqs, layers: CAD.state.doc.layers.map((l) => l.name) }));
  const rect = ai.ents.find((e) => e.type === "rect");
  check("AI: 도구로 도형 추가 (사각형 세로 h와 3D 높이 구분)", ai.ents.length === 2 && rect && rect.h === 50 && rect.height === 20 && ai.layers.indexOf("외곽") >= 0, JSON.stringify(ai.ents));
  const second = ai.reqs[1];
  const results = second && second.messages[second.messages.length - 1].content;
  check("AI: 도구 결과(오류 표시·그림) 돌려줌", results && results.length === 2 && /errors/.test(results[0].content) && /#2/.test(results[0].content) && results[1].content.some((c) => c.type === "image"));
  check("AI: 요청 설정 (모델·거절 대비 fallback)", ai.reqs[0].model === "claude-opus-5-5" && ai.reqs[0].fallbacks === "default" && ai.reqs[0].tools.length >= 10);
  check("AI: 재사용(캐싱) 표시", ai.reqs[0].cache_control && ai.reqs[0].cache_control.type === "ephemeral" && ai.reqs[0].system[0].cache_control);
  // 요금: (1000*4 + 500*20 + 4000*5)/1e6 + (200*4 + 100*20 + 5000*0.2 + 1500*5)/1e6 = 0.034 + 0.0113 = $0.0453 → ₩63 (1400원)
  const cost = await page.textContent("#ai-log .ai-msg.cost");
  check("AI: 요금 표시 (이번 요청·재사용·오늘)", /₩63 \(\$0\.045\)/.test(cost) && /재사용 43%/.test(cost) && /오늘 ₩63/.test(cost), cost);
  await page.click('[data-act="undo"]');
  check("AI: 되돌리기 한 번에 AI 작업 취소", (await page.evaluate(() => CAD.state.doc.entities.length)) === 0);
  check("CAD: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// v7: 편집 명령 · 도형/주석 · 블록/도곽 · 3D 모델링
async function testCadV7(browser) {
  const page = await newPage(browser);
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  const r = await page.evaluate(() => {
    const o = {};
    const D = CAD.state.doc;
    const reset = () => { D.entities = []; D.blocks = {}; CAD.changed(); };
    // 자르기: 가로선 가운데를 세로선 두 개 사이에서 자름
    reset();
    CAD.add({ type: "line", x1: 0, y1: 0, x2: 100, y2: 0 });
    CAD.add({ type: "line", x1: 30, y1: -10, x2: 30, y2: 10 });
    CAD.add({ type: "line", x1: 70, y1: -10, x2: 70, y2: 10 });
    CAD.trimAt(D.entities[0], [50, 0]);
    o.trim = D.entities.filter((e) => e.y1 === 0 && e.y2 === 0).map((e) => [e.x1, e.x2].sort((a, b) => a - b).join("-")).sort().join(",");
    // 배열
    reset();
    CAD.add({ type: "circle", cx: 0, cy: 0, r: 2 });
    CAD.arrayRect(D.entities.slice(), 3, 2, 10, 10);
    o.array = D.entities.length;
    // 해치 (구멍 빼고) · 타원 넓이
    reset();
    CAD.add({ type: "rect", x: 0, y: 0, w: 100, h: 60 });
    CAD.add({ type: "circle", cx: 50, cy: 30, r: 10 });
    CAD.add({ type: "hatch", loops: CAD.hatchRegionAt([5, 5]), pattern: "ansi31", hs: 3 });
    o.hatch = Math.round(CAD.measure(D.entities[2]).area);
    o.hatchLines = CAD.prims(D.entities[2]).lines.length;
    CAD.add({ type: "ellipse", cx: 0, cy: 0, rx: 30, ry: 10, rot: 20 });
    o.ellipse = Math.round(CAD.measure(D.entities[3]).area);
    ["leader", "dimang", "fcf", "rough", "spline"].forEach((t) => {
      const src = { leader: { pts: [[0, 0], [10, 10]], text: "C2" }, dimang: { cx: 0, cy: 0, r: 20, a1: 0, a2: 60 }, fcf: { x: 0, y: 0, sym: "평행도", tol: "0.02", dat: "A" }, rough: { x: 0, y: 0, ra: "Ra 1.6" }, spline: { pts: [[0, 0], [10, 10], [20, 0]] } }[t];
      CAD.add(Object.assign({ type: t }, src));
    });
    const svg = CAD.makeSvg();
    o.svgHatch = (svg.match(/<polyline/g) || []).length > 40 && /60°/.test(svg) && /∥/.test(svg);
    // 블록 · 도곽 · 여러 장 PDF · DXF INSERT
    reset();
    CAD.add({ type: "circle", cx: 0, cy: 0, r: 5 });
    CAD.add({ type: "line", x1: -7, y1: 0, x2: 7, y2: 0 });
    o.blockErr = CAD.defineBlock("bolt", D.entities.slice(), [0, 0], false);
    CAD.add({ type: "insert", name: "bolt", x: 100, y: 50, s: 2, rot: 90 });
    o.insertBox = CAD.bbox(D.entities[1]).map((v) => Math.round(v)).join(",");
    CAD.placeFrame("A4", false, 0, null);
    CAD.placeFrame("A3", false, 0, [2000, 0]);
    o.pages = CAD.makePdf({}).pages;
    o.pagesOff = CAD.makePdf({ frames: false }).pages;
    o.dxfInsert = (CAD.makeDxf().match(/\r?\nINSERT\r?\n/g) || []).length;
    o.explode = CAD.explodeInsert(D.entities[1]);
    // 3D: 빼기 · 회전체
    reset();
    CAD.add({ type: "rect", x: 0, y: 0, w: 100, h: 100, height: 20 });
    CAD.add({ type: "circle", cx: 50, cy: 50, r: 20, height: 40, z: -10 });
    CAD.setBoolean(D.entities[0].id, [D.entities[1].id], "subtract");
    CAD.showView("3d");
    const vol = () => CAD.meshTriangles().map((m) => { let V = 0; m.tris.forEach(([a, b, c]) => { V += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; }); return Math.round(Math.abs(V)); });
    o.subtract = vol();
    reset();
    CAD.add({ type: "rect", x: 10, y: 0, w: 10, h: 20 });
    CAD.setRevolve(D.entities[0], [0, 0, 0, 1], 360);
    o.revolve = vol();
    CAD.showView("2d");
    return o;
  });
  check("CAD v7: 자르기(TRIM) 가운데 잘라 냄", r.trim === "0-30,70-100", r.trim);
  check("CAD v7: 직사각형 배열 3×2", r.array === 6, r.array);
  check("CAD v7: 해치는 구멍을 빼고 칠함", r.hatch === 6000 - 314 && r.hatchLines > 20, r.hatch + " " + r.hatchLines);
  check("CAD v7: 타원 넓이", r.ellipse === 942, r.ellipse);
  check("CAD v7: 각도 치수·기하공차·지시선이 SVG에", r.svgHatch === true);
  check("CAD v7: 블록 정의·넣기(배율·회전)", r.blockErr === null && r.insertBox === "90,36,110,64" && r.explode === 2, JSON.stringify(r));
  check("CAD v7: 도곽마다 PDF 한 장", r.pages === 2 && r.pagesOff === 1, r.pages + " " + r.pagesOff);
  check("CAD v7: DXF에 블록 INSERT (정의한 자리 + 넣은 것 + 도곽 2)", r.dxfInsert === 4, r.dxfInsert);
  // 200000 - π·20²·20 ≈ 174867 (원을 다각형으로 그려 조금 큼)
  check("CAD v7: 3D 빼기(구멍 뚫기) 부피", r.subtract.length === 1 && Math.abs(r.subtract[0] - 174867) < 300, JSON.stringify(r.subtract));
  check("CAD v7: 회전체 부피 (π·(20²-10²)·20)", r.revolve.length === 1 && Math.abs(r.revolve[0] - 18850) < 150, JSON.stringify(r.revolve));
  // 명령줄: 정다각형 · 폴리선 C로 닫기 (C가 원 명령보다 먼저)
  for (const cmd of ["POL", "6", "0,0", "20"]) { await page.fill("#cmd-input", cmd); await page.press("#cmd-input", "Enter"); }
  const pg = await page.evaluate(() => { const e = CAD.state.doc.entities.at(-1); return e.type === "polyline" && e.pts.length === 6 && e.closed; });
  check("CAD v7: 정다각형 명령 (POL)", pg);
  await page.evaluate(() => CAD.cancel());
  for (const cmd of ["PL", "0,0", "10,0", "10,10", "C"]) { await page.fill("#cmd-input", cmd); await page.press("#cmd-input", "Enter"); }
  const pl = await page.evaluate(() => { const e = CAD.state.doc.entities.at(-1); return e.type === "polyline" && e.closed && e.pts.length === 3; });
  check("CAD v7: 폴리선 그리다 C = 닫기", pl);
  // 3D 화면 버튼: 단면
  await page.evaluate(() => CAD.showView("3d"));
  await page.click('[data-v3="section"]');
  check("CAD v7: 3D 단면 보기 버튼", (await page.textContent('[data-v3="section"]')) === "단면 X" && (await page.isVisible("#sec-pos")));
  // v9: 오토캐드식 LIMITS → Z → A, Space = Enter, 빈 Enter = 마지막 명령 다시, F8, Ctrl+C/V
  await page.evaluate(() => { CAD.showView("2d"); CAD.cancel(); CAD.state.doc.entities = []; CAD.changed(); });
  for (const c of ["limits", "0,0", "297,210", "z", "a"]) { await page.fill("#cmd-input", c); await page.press("#cmd-input", "Enter"); }
  const lim = await page.evaluate(() => ({ L: CAD.state.doc.limits, cx: CAD.view.cx, cy: CAD.view.cy, tool: CAD.currentTool().name }));
  check("CAD v9: LIMITS 0,0 297,210 → Z → A", JSON.stringify(lim.L) === "[0,0,297,210]" && lim.cx === 148.5 && lim.cy === 105 && lim.tool === "select", JSON.stringify(lim));
  await page.fill("#cmd-input", "C"); await page.press("#cmd-input", " ");
  for (const c of ["10,10", "5"]) { await page.fill("#cmd-input", c); await page.press("#cmd-input", " "); }
  await page.evaluate(() => CAD.cancel());
  await page.press("#cmd-input", "Enter");
  const rep = await page.evaluate(() => CAD.currentTool().name);
  check("CAD v9: Space = Enter, 빈 Enter = 마지막 명령(원) 다시", rep === "circle" && (await page.evaluate(() => CAD.state.doc.entities.length)) === 1, rep);
  await page.evaluate(() => CAD.cancel());
  const o0 = await page.evaluate(() => CAD.opts.ortho);
  await page.press("#cmd-input", "F8");
  check("CAD v9: F8 = 직교 켜기/끄기", (await page.evaluate(() => CAD.opts.ortho)) === !o0);
  await page.evaluate(() => { document.activeElement.blur(); CAD.state.selection.add(CAD.state.doc.entities[0].id); });
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await page.fill("#cmd-input", "100,100"); await page.press("#cmd-input", "Enter");
  const pasted = await page.evaluate(() => CAD.state.doc.entities.map((e) => e.cx));
  check("CAD v9: Ctrl+C → Ctrl+V 붙여넣기", pasted.length === 2 && pasted[1] === 105, JSON.stringify(pasted));
  check("CAD v9: 도구 줄은 위, 화면 탭은 아래", await page.evaluate(() => document.querySelector(".toolbar.tools").getBoundingClientRect().top < 120 && document.querySelector("header.top").getBoundingClientRect().top > 700));
  await page.fill("#cmd-input", "?"); await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(50);
  check("CAD v9: ? = 단축키 표", await page.isVisible("#keys-sheet") && /LIMITS/.test(await page.textContent("#keys-sheet")));
  check("CAD v7: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// v10: 실제 오토캐드 DXF 열기 (공개 예제: ezdxf 프로젝트의 AutoCAD 저장 파일 + 직접 만든 기능 파일)
async function testCadDxf(browser) {
  const page = await newPage(browser);
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  const read = (n) => require("fs").readFileSync(require("path").join(__dirname, "fixtures", "dxf", n + ".dxf"), "utf8");
  const load = (t) => page.evaluate((txt) => {
    CAD.state.doc.entities = []; CAD.state.doc.blocks = {};
    const r = CAD.importDxf(txt);
    const types = {};
    CAD.state.doc.entities.forEach((e) => { types[e.type] = (types[e.type] || 0) + 1; });
    return Object.assign(r, { types });
  }, t);
  const h1 = await load(read("hatches_1"));
  check("DXF: 오토캐드 해치 파일 (해치 10개, 단위 인치 알림)", h1.types.hatch === 10 && h1.skipped === 0 && h1.units === "인치", JSON.stringify(h1));
  const h2 = await load(read("hatches_2"));
  const h2area = await page.evaluate(() => CAD.state.doc.entities.filter((e) => e.type === "hatch").map((e) => Math.round(CAD.measure(e).area)));
  check("DXF: 곡선 경계 해치 (선·호·타원·스플라인 모서리)", h2.types.hatch === 2 && h2area.every((a) => a > 0) && Math.abs(h2area[0] - h2area[1]) / h2area[0] < 0.05, JSON.stringify(h2area));
  const tx = await load(read("text"));
  const rot = await page.evaluate(() => CAD.state.doc.entities.filter((e) => e.type === "text" && e.angle).length);
  check("DXF: 글자 파일 (TEXT·MTEXT·회전·블록·종이 공간 건너뜀)", tx.types.text > 100 && rot > 10 && tx.blocks === 2 && tx.paper === 2 && tx.skipped === 0, JSON.stringify(tx) + " rot " + rot);
  const co = await load(read("colors"));
  check("DXF: 블록 넣기(INSERT) 파일", co.types.insert === 4 && co.blocks === 3 && co.skipped === 0, JSON.stringify(co));
  const ft = await load(read("features"));
  const v = await page.evaluate(() => {
    const E = CAD.state.doc.entities, by = (t) => E.filter((e) => e.type === t);
    return {
      bb: CAD.bbox(by("insert")[0]).map(Math.round).join(","), inserts: by("insert").length,
      ell: by("ellipse").map((e) => e.rx + "/" + e.ry).join(), arc: by("arc").map((e) => [e.cx, e.a1, e.a2].join("/")).join(),
      texts: by("text").map((e) => e.text + "@" + (e.angle || 0)).join("|"), ang: by("dimang").map((e) => Math.round(e.a1) + "-" + Math.round(e.a2)).join(),
      cl: (CAD.layerByName("CL") || {}).lt + ":" + Boolean((CAD.layerByName("CL") || {}).hidden),
    };
  });
  check("DXF: 블록 기준점·배율·회전 + 배열 INSERT 3×2 + 속성", v.bb === "90,-14,110,14" && v.inserts === 7 && /M8x20/.test(v.texts), JSON.stringify(v));
  check("DXF: 타원·대칭된 호(돌출 -Z)·각도 치수", v.ell === "20/10" && v.arc === "200/90/180" && v.ang === "0-90", JSON.stringify(v));
  check("DXF: MTEXT 서식 지우고 줄 나눔, %%c, 회전 글자", /Line one@0\|Second line@0\|a1\/2b@0\|Ø10 THRU@90/.test(v.texts), v.texts);
  check("DXF: 층 선 종류·꺼진 층, 종이 공간 건너뜀", v.cl === "center:true" && ft.paper === 1 && ft.units === "mm", v.cl + " " + JSON.stringify(ft));
  check("DXF: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

// v11: 내 도면 목록 · 저장본 · 백업
async function testCadFiles(browser) {
  const page = await newPage(browser);
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  const r = await page.evaluate(async () => {
    CAD.replaceDoc(CAD.newDoc()); CAD.state.doc.name = "도면A";
    CAD.add({ type: "line", x1: 0, y1: 0, x2: 10, y2: 0 });
    await CAD.files.saveNow();
    const fidA = CAD.state.doc.fid;
    CAD.replaceDoc(CAD.newDoc()); CAD.state.doc.name = "도면B";
    CAD.add({ type: "circle", cx: 0, cy: 0, r: 5 }); CAD.add({ type: "circle", cx: 9, cy: 0, r: 5 });
    await CAD.files.saveNow();
    const l = await CAD.files.list();
    await CAD.files.open(fidA);
    const snaps = await CAD.files.snaps(fidA);
    const n = await CAD.files.restore({ app: "web-cad-backup", files: [{ name: "도면C", entities: [], layers: [{ name: "0", color: "#888888" }] }] });
    return { names: l.map((x) => x.name + ":" + x.count).sort().join(","), back: CAD.state.doc.entities.map((e) => e.type).join(), snaps: snaps.length, n, total: (await CAD.files.list()).length };
  });
  check("CAD v11: 내 도면 목록에 저장·열기", r.names === "도면A:1,도면B:2" && r.back === "line", JSON.stringify(r));
  check("CAD v11: 자동 저장본 · 백업 불러오기", r.snaps >= 1 && r.n === 1 && r.total === 3, JSON.stringify(r));
  await page.reload();
  await page.waitForTimeout(800);
  check("CAD v11: 다시 열어도 목록 남음", (await page.evaluate(async () => (await CAD.files.list()).length)) === 3);
  await page.click("#btn-menu");
  await page.waitForTimeout(300);
  check("CAD v11: 파일 메뉴에 내 도면 목록", /도면A/.test(await page.textContent("#file-list")));
  check("CAD v11: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function testCadDesktop(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(700);
  const side = await page.evaluate(() => { const b = document.getElementById("props").getBoundingClientRect(), c = document.getElementById("cad-canvas").getBoundingClientRect(); return { pw: b.width, right: b.left >= c.right - 2 }; });
  check("CAD v12: 넓은 화면은 오른쪽 속성 창", side.pw >= 280 && side.right, JSON.stringify(side));
  await page.evaluate(() => { CAD.add({ type: "line", x1: 0, y1: 0, x2: 50, y2: 0 }); CAD.add({ type: "line", x1: 0, y1: 0, x2: 0, y2: 900 }); CAD.view.scale = 50; CAD.changed(); });
  const box = await page.locator("#cad-canvas").boundingBox();
  await page.mouse.click(box.x + 200, box.y + 200, { button: "right" });
  await page.waitForTimeout(200);
  const items = await page.locator(".ctx-menu button").allTextContents();
  check("CAD v12: 오른쪽 클릭 메뉴", items.some((t) => /전체 보기/.test(t)), items.join(","));
  await page.keyboard.press("Escape");
  check("CAD v12: Esc로 메뉴 닫힘", (await page.locator(".ctx-menu").count()) === 0);
  const s0 = await page.evaluate(() => CAD.view.scale);
  await page.mouse.move(box.x + 300, box.y + 300);
  for (let i = 0; i < 2; i++) { await page.mouse.down({ button: "middle" }); await page.mouse.up({ button: "middle" }); }
  await page.waitForTimeout(200);
  const s1 = await page.evaluate(() => CAD.view.scale);
  check("CAD v12: 휠 버튼 두 번 = 전체 보기", s1 < s0, s0 + " → " + s1);
  const tb = await page.evaluate(() => { const t = document.querySelector("#view-2d .toolbar.tools"); const r = t.getBoundingClientRect(); return { cut: [...t.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().right > r.right + 1).length }; });
  check("CAD v15: 넓은 화면에서 도구가 잘리지 않음", tb.cut === 0, JSON.stringify(tb));
  // 리본: 탭을 바꾸면 그 묶음만, 마우스 올리면 이름·단축키, 명령 기록
  const rib = await page.evaluate(() => {
    const vis = (sel) => [...document.querySelectorAll(sel)].filter((b) => b.offsetParent !== null).length;
    const home = vis('.ribbon [data-tool="line"]');
    document.querySelector('[data-rtab-btn="annot"]').click();
    const annot = [vis('.ribbon [data-tool="line"]'), vis('.ribbon [data-tool="dimang"]')];
    document.querySelector('[data-rtab-btn="home"]').click();
    return { home, annot, tip: document.querySelector('[data-tool="line"]').title, layer: document.getElementById("rb-layer").options.length };
  });
  check("CAD v17: 리본 탭 (홈·주석)", rib.home === 1 && rib.annot[0] === 0 && rib.annot[1] === 1, JSON.stringify(rib));
  check("CAD v17: 툴팁에 단축키 · 현재 층 고르기", /\(L/.test(rib.tip) && rib.layer >= 1, JSON.stringify(rib));
  await page.fill("#cmd-input", "c");
  await page.press("#cmd-input", "Enter");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  check("CAD v17: 명령 기록 줄", /명령: C/.test(await page.textContent("#cmd-history")), await page.textContent("#cmd-history"));
  await page.evaluate(() => CAD.cancel());
  // 마우스로 끌어 상자 고르기: 왼→오른 = 다 든 것만, 오른→왼 = 걸친 것까지
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: 0, y1: 0, x2: 10, y2: 0 }); CAD.add({ type: "line", x1: 0, y1: 5, x2: 100, y2: 5 }); CAD.view.cx = 0; CAD.view.cy = 0; CAD.view.scale = 4; CAD.state.selection.clear(); CAD.changed(); });
  const cb = await page.locator("#cad-canvas").boundingBox();
  const W2 = (x, y) => [cb.x + cb.width / 2 + x * 4, cb.y + cb.height / 2 - y * 4];
  const drag = async (a, b) => { await page.mouse.move(a[0], a[1]); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 3 }); await page.mouse.move(b[0], b[1], { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(100); };
  const v0 = await page.evaluate(() => [CAD.view.cx, CAD.view.cy]);
  await drag(W2(-5, 10), W2(20, -5));
  const win = await page.evaluate(() => ({ n: CAD.state.selection.size, v: [CAD.view.cx, CAD.view.cy] }));
  check("CAD v16: 끌기(왼→오른) = 상자 안 도형만 선택", win.n === 1 && win.v[0] === v0[0] && win.v[1] === v0[1], JSON.stringify(win));
  await page.evaluate(() => { CAD.state.selection.clear(); CAD.changed(); });
  await drag(W2(20, 10), W2(-5, -5));
  check("CAD v16: 끌기(오른→왼) = 걸친 도형까지", (await page.evaluate(() => CAD.state.selection.size)) === 2);
  await page.evaluate(() => { CAD.state.selection.clear(); CAD.changed(); });
  // 클릭 → 클릭: 빈 곳을 누르면 상자 시작, "반대 구석 지정", 다음 클릭에서 고름
  await page.mouse.click(...W2(-5, 10));
  await page.mouse.move(...W2(5, 0), { steps: 2 });
  await page.mouse.move(...W2(20, -5), { steps: 3 });
  const pend = await page.textContent("#cad-prompt");
  await page.mouse.click(...W2(20, -5));
  await page.waitForTimeout(100);
  check("CAD v18: 클릭·클릭 상자 고르기 (반대 구석 지정)", /반대 구석/.test(pend) && (await page.evaluate(() => CAD.state.selection.size)) === 1, pend);
  await page.evaluate(() => { CAD.state.selection.clear(); CAD.changed(); });
  await page.mouse.click(...W2(-5, 10));
  await page.fill("#cmd-input", "200,-5");
  await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(100);
  check("CAD v18: 반대 구석을 좌표로 입력", (await page.evaluate(() => CAD.state.selection.size)) === 2);
  await page.evaluate(() => { CAD.state.selection.clear(); CAD.changed(); });
  const mb = await page.evaluate(() => { const t = document.querySelector("body > .top"), m = document.querySelector("main"); return t.getBoundingClientRect().top < m.getBoundingClientRect().top && getComputedStyle(document.querySelector(".mb-items")).display !== "none"; });
  check("CAD v18: 넓은 화면은 맨 위 메뉴 막대", mb);
  await page.click("#btn-menu");
  await page.waitForTimeout(200);
  const ad = await page.evaluate(() => ({ hidden: document.getElementById("ad-slot").hidden, ext: [...document.scripts].filter((x) => /daumcdn|googlesyndication/.test(x.src)).length }));
  check("CAD v15: 광고 ID가 없으면 광고·외부 스크립트 없음", ad.hidden && ad.ext === 0, JSON.stringify(ad));
  await page.keyboard.press("Escape");
  await page.evaluate(() => { document.getElementById("menu").hidden = true; });
  check("CAD v12: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function testCadStyles(browser) {
  const page = await newPage(browser);
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  const txt = require("fs").readFileSync(require("path").join(__dirname, "fixtures", "dxf", "styles.dxf"), "utf8");
  const r = await page.evaluate((t) => {
    CAD.replaceDoc(CAD.newDoc());
    const res = CAD.importDxf(t);
    const E = CAD.state.doc.entities, L = E.filter((e) => e.type === "line" && e.layer !== "배치"), D = E.filter((e) => e.type === "dim");
    const lay = CAD.layerByName("OUTLINE"), pl = CAD.layerByName("배치");
    const out = CAD.makeDxf({});
    // 다시 읽어도 색·굵기가 그대로인지
    CAD.replaceDoc(CAD.newDoc()); CAD.importDxf(out);
    const L2 = CAD.state.doc.entities.filter((e) => e.type === "line");
    return { count: res.count, paper: res.paper, c: L.map((e) => e.color || "-"), lw: L.map((e) => CAD.entityLw(e)), layColor: lay && lay.color,
      ts: D.map((e) => e.ts), as: D.map((e) => e.as), dec: D.map((e) => e.dec), pl: pl && pl.hidden, back: L2.map((e) => (e.color || "-") + "/" + (e.lw || 0)).join(",") };
  }, txt);
  check("CAD v13: DXF 도형 색 (색 번호·정확한 색·층 따름)", r.c.join() === "#00ff00,#123456,-" && r.layColor === "#ff0000", JSON.stringify(r));
  check("CAD v13: 선 굵기 (도형·층)", r.lw.join() === "0.7,0.5,0.5", JSON.stringify(r.lw));
  check("CAD v13: 치수 스타일 (글자·화살표·소수 자리·덮어쓰기)", r.ts.join() === "10,14" && r.as[0] === 4 && r.dec[0] === 1, JSON.stringify([r.ts, r.as, r.dec]));
  check("CAD v13: 배치 도형은 숨긴 '배치' 층에", r.paper === 1 && r.pl === true && r.count === 5, JSON.stringify(r));
  check("CAD v13: DXF로 저장해도 색·굵기 유지", /#00ff00\/0\.7/.test(r.back) && /#123456/.test(r.back), r.back);
  // 화면에 실제로 그 색으로 그려지는지 (가운데 굵은 초록 선)
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: -1000, y1: 0, x2: 1000, y2: 0, color: "#00ff00", lw: 1 }); CAD.view.cx = 0; CAD.view.cy = 0; CAD.changed(); });
  await page.waitForTimeout(150);
  const px = await page.evaluate(() => {
    const c = document.getElementById("cad-canvas"), g = c.getContext("2d"), d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 200 && d[i] < 80 && d[i + 2] < 80) n++;
    return n;
  });
  check("CAD v13: 화면에 도형 색으로 그림", px > 500, String(px));
  await page.click("#props-toggle").catch(() => {});
  await page.evaluate(() => { CAD.state.selection.add(CAD.state.doc.entities[0].id); CAD.changed(); });
  await page.waitForTimeout(100);
  const hasProps = await page.evaluate(() => Boolean(document.querySelector('#props [data-prop="color"]') && document.querySelector('#props [data-prop="lw"]')));
  check("CAD v13: 속성 창에 색·선 굵기", hasProps);
  check("CAD v13: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function testCadDwg(browser) {
  // 진짜 변환기(8MB, GPL) 대신 같은 모양의 가짜 변환기로: 받기 → 지문 확인 → DWG→DXF → 읽기 흐름을 확인
  const fs = require("fs"), path = require("path"), crypto = require("crypto");
  const dxf = fs.readFileSync(path.join(__dirname, "fixtures", "dxf", "styles.dxf"), "utf8");
  const mockJs = "export default async function (o) { if (!o.wasmBinary) throw new Error('no wasm'); const files = {}; return {" +
    " FS: { writeFile(n, d) { files[n] = d; }, readFile(n) { if (!files[n]) throw new Error('none'); return files[n]; }, unlink(n) { delete files[n]; } }," +
    " dwg_write_dxf(a, b) { const h = String.fromCharCode.apply(null, files[a].slice(0, 6)); if (h.indexOf('AC10') !== 0) return 2; files[b] = new TextEncoder().encode(" + JSON.stringify(dxf) + "); return 0; } }; }";
  const mockWasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
  const sha = (b) => crypto.createHash("sha256").update(b).digest("base64");
  const page = await newPage(browser);
  let fetched = 0;
  await page.route("https://cdn.jsdelivr.net/**", (r) => {
    fetched++;
    const js = r.request().url().endsWith(".js");
    r.fulfill({ body: js ? mockJs : mockWasm, contentType: js ? "text/javascript" : "application/wasm" });
  });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  // 지문이 다르면 실행하지 않아야 함
  await page.setInputFiles("#file-open", { name: "part.dwg", mimeType: "application/octet-stream", buffer: Buffer.from("AC1032 fake dwg") });
  await page.waitForFunction(() => /열 수 없어요|DWG에서/.test(document.getElementById("cad-message").textContent), null, { timeout: 10000 });
  check("CAD v14: 변환기 지문이 다르면 멈춤", /원본과 달라요/.test(await page.textContent("#cad-message")), await page.textContent("#cad-message"));
  await page.evaluate((h) => { CAD.dwg.files.js.sha = h[0]; CAD.dwg.files.wasm.sha = h[1]; }, [sha(mockJs), sha(mockWasm)]);
  await page.setInputFiles("#file-open", { name: "part.dwg", mimeType: "application/octet-stream", buffer: Buffer.from("AC1032 fake dwg 2") });
  await page.waitForFunction(() => /DWG에서/.test(document.getElementById("cad-message").textContent), null, { timeout: 10000 }).catch(() => {});
  const r = await page.evaluate(() => ({ name: CAD.state.doc.name, n: CAD.state.doc.entities.filter((e) => e.layer !== "배치").length, msg: document.getElementById("cad-message").textContent }));
  check("CAD v14: DWG 열기 (변환 → 새 도면)", r.name === "part" && r.n === 5 && /DWG에서 도형 5개/.test(r.msg), JSON.stringify(r));
  // 두 번째는 저장소에서 (다시 받지 않음)
  const before = fetched;
  await page.evaluate(() => CAD.dwg.toDxf(new TextEncoder().encode("AC1015 again").buffer));
  check("CAD v14: 변환기는 한 번만 받음", fetched === before, before + " → " + fetched);
  // 한국어 옛 DXF(EUC-KR) 글자
  const kr = await page.evaluate(() => {
    const head = "0\nSECTION\n2\nHEADER\n9\n$DWGCODEPAGE\n3\nANSI_949\n0\nENDSEC\n";
    const pre = new TextEncoder().encode(head), body = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]); // "한글"
    const u = new Uint8Array(pre.length + body.length); u.set(pre); u.set(body, pre.length);
    return CAD.dwg.decode(u).slice(-2);
  });
  check("CAD v14: EUC-KR DXF 한글 읽기", kr === "한글", kr);
  check("CAD v14: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function testCadLayers(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.presetLayers(); CAD.add({ type: "line", x1: 0, y1: 0, x2: 50, y2: 0, layer: "외형선" }); CAD.add({ type: "line", x1: 0, y1: 10, x2: 50, y2: 10, layer: "중심선" }); });
  await page.fill("#cmd-input", "LA");
  await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(200);
  const rows = await page.locator("#layer-mgr tbody tr").count();
  check("CAD v19: LA = 도면층 특성 관리자", (await page.isVisible("#layer-mgr")) && rows === 7, String(rows));
  // 중심선 층(3번째 줄): 잠금 · 플롯 끄기 · 이름 바꾸기 · 선가중치
  const row = page.locator('#layer-mgr tr[data-i="2"]');
  await row.locator('[data-lm="lck"]').click();
  await row.locator('[data-lm="plt"]').click();
  await row.locator('[data-f="lw"]').selectOption("0.35");
  await row.locator('[data-f="name"]').fill("CL");
  await row.locator('[data-f="name"]').press("Tab");
  const st = await page.evaluate(() => {
    const l = CAD.layerByName("CL"), e = CAD.state.doc.entities[1];
    return { locked: l && l.locked, noplot: l && l.noplot, lw: l && l.lw, entLayer: e.layer, plotted: CAD.state.doc.entities.filter(CAD.layerPlots).length };
  });
  check("CAD v19: 잠금·플롯·선가중치·이름 바꾸기", st.locked && st.noplot && st.lw === 0.35 && st.entLayer === "CL" && st.plotted === 1, JSON.stringify(st));
  await page.click('#layer-mgr [data-lm="close"]');
  // 잠긴 층은 클릭해도 안 골라짐
  await page.evaluate(() => { CAD.view.cx = 25; CAD.view.cy = 5; CAD.view.scale = 8; CAD.changed(); });
  const cb = await page.locator("#cad-canvas").boundingBox();
  await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2 - 5 * 8);
  await page.waitForTimeout(100);
  check("CAD v19: 잠긴 층 도형은 고를 수 없음", (await page.evaluate(() => CAD.state.selection.size)) === 0);
  await page.keyboard.press("Escape");
  // 동결 = 안 보임, DXF로 저장·열기해도 동결·잠금·플롯 유지
  const rt = await page.evaluate(() => {
    CAD.layerByName("숨은선").frozen = true;
    const vis = CAD.layerVisible({ layer: "숨은선" });
    const d = CAD.makeDxf({});
    CAD.replaceDoc(CAD.newDoc()); CAD.importDxf(d);
    const a = CAD.layerByName("CL"), b = CAD.layerByName("숨은선");
    return { vis, locked: a && a.locked, noplot: a && a.noplot, frozen: b && b.frozen, lt: CAD.layerByName("숨은선").lt };
  });
  check("CAD v19: 동결은 안 보임 · DXF로 저장해도 유지", rt.vis === false && rt.locked && rt.noplot && rt.frozen && rt.lt === "hidden", JSON.stringify(rt));
  check("CAD v19: 오류 없음", page.errors.length === 0, page.errors.join(" | "));
  await page.context().close();
}

async function testCadDrawings(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "rect", x: 0, y: 0, w: 100, h: 60, height: 20 }); CAD.add({ type: "circle", cx: 50, cy: 30, r: 10 }); });
  const fv = await page.evaluate(() => { const f = CAD.projectView("front", {}); return { vis: f.vis.length, hid: f.hid.length }; });
  check("CAD v20: 정면도 = 외곽 4선 + 구멍 숨은선 2개", fv.vis === 4 && fv.hid === 2, JSON.stringify(fv));
  await page.fill("#cmd-input", "VB");
  await page.press("#cmd-input", "Enter");
  await page.fill("#cmd-input", "1:2");
  await page.press("#cmd-input", "Enter");
  await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const es = CAD.state.doc.entities, by = (l) => es.filter((e) => e.layer === l);
    const circ = by("외형선").filter((e) => e.type === "circle");
    return { hid: by("숨은선").length, texts: by("글자").map((e) => e.text), r: circ.length ? circ[0].r : 0, lt: CAD.layerByName("숨은선").lt };
  });
  check("CAD v20: VB 명령 → 3각법 도면 (축척 1:2, 원·숨은선 층)", st.hid >= 4 && st.texts.length === 4 && st.texts[0].indexOf("1:2") > 0 && Math.abs(st.r - 5) < 0.1 && st.lt === "hidden", JSON.stringify(st));
  const sec = await page.evaluate(() => {
    CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "rect", x: 0, y: 0, w: 100, h: 60, height: 20 }); CAD.add({ type: "circle", cx: 50, cy: 30, r: 10 });
    const r = CAD.makeViews({ section: true, iso: false }), es = CAD.state.doc.entities, h = es.find((e) => e.type === "hatch");
    const area = h ? h.loops.reduce((s, l) => s + Math.abs(l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2), 0) : 0;
    return { views: r.views, loops: h ? h.loops.length : 0, area: Math.round(area), A: es.filter((e) => e.text === "A").length, hidFront: es.filter((e) => e.layer === "숨은선").length };
  });
  // 가운데(y=30)에서 자르면 폭 100 - 구멍 20 = 80, 높이 20 → 빗금 넓이 1600 (고리 2개), 숨은선은 우측면도의 2개만
  check("CAD v25: 단면도 A-A (잘린 면 빗금, 자르는 선 A)", sec.views[0] === "단면 A-A" && sec.loops === 2 && Math.abs(sec.area - 1600) < 2 && sec.A === 2 && sec.hidFront === 2, JSON.stringify(sec));
  await page.fill("#cmd-input", "D");
  await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(150);
  await page.click('#dimstyle-dlg [data-ds="ks"]');
  await page.selectOption('#dimstyle-dlg [data-dsf="dec"]', "1");
  await page.click('#dimstyle-dlg [data-ds="new"]');
  for (const v of ["DIM", "0,0", "50,0", "25,-10"]) { await page.fill("#cmd-input", v); await page.press("#cmd-input", "Enter"); }
  await page.keyboard.press("Escape");
  const ds = await page.evaluate(() => { const d = CAD.state.doc.entities.filter((e) => e.type === "dim").pop(); return { ts: d.ts, as: d.as, dec: d.dec, label: CAD.dimLabel(d, CAD.fmt(CAD.dimGeometry(d).len, d.dec)), style: CAD.state.doc.dimStyle }; });
  check("CAD v25: 치수 스타일 D (KS 3.5/3, 소수 1자리 → 새 치수)", ds.ts === 3.5 && ds.as === 3 && ds.dec === 1 && ds.label === "50.0", JSON.stringify(ds));
  await page.close();
}

async function testCadParts(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.view.cx = 0; CAD.view.cy = 0; CAD.view.scale = 4; CAD.changed(); });
  await page.fill("#cmd-input", "PART");
  await page.press("#cmd-input", "Enter");
  await page.waitForTimeout(200);
  await page.click('#part-dlg [data-kind="bolt"]');
  await page.selectOption('#part-dlg [data-pf="size"]', "M10");
  await page.selectOption('#part-dlg [data-pf="len"]', "40");
  const txt = await page.textContent("#part-dlg .pt-std");
  check("CAD v21: PART = 표준 부품 창 (M10×40 볼트)", (await page.isVisible("#part-dlg")) && txt.indexOf("M10×40") >= 0, txt);
  await page.click('#part-dlg [data-pt="go"]');
  const cb = await page.locator("#cad-canvas").boundingBox();
  await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.keyboard.press("Escape");
  const st = await page.evaluate(() => {
    const es = CAD.state.doc.entities, ex = CAD.extents(es.filter((e) => e.layer === "외형선"));
    return { n: es.length, layers: [...new Set(es.map((e) => e.layer))].sort().join(","), w: ex[2] - ex[0], h: ex[3] - ex[1] };
  });
  // 머리 높이 k 6.4 + 길이 40, 맞모서리 e = 16 × 1.1547
  check("CAD v21: 볼트 넣기 (외형선·중심선·가는선, 치수 규격대로)", st.n === 12 && st.layers === "가는선,외형선,중심선" && Math.abs(st.w - 46.4) < 0.01 && Math.abs(st.h - 18.475) < 0.01, JSON.stringify(st));
  const br = await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); const ids = CAD.insertPart({ kind: "bearing", size: "6204", view: "end" }, [0, 0]); const c = CAD.state.doc.entities.filter((e) => e.type === "circle").map((e) => e.r).sort((a, b) => b - a); const k = CAD.insertPart({ kind: "shaftkey", size: "30" }, [100, 0]); return { r0: c[0], rmin: c[c.length - 1], hatch: CAD.state.doc.entities.some((e) => e.type === "hatch") }; });
  check("CAD v21: 베어링 6204 (Ø47/Ø20) · 축 키홈 해칭", br.r0 === 23.5 && br.rmin === 10 && br.hatch, JSON.stringify(br));
  await page.close();
}

async function testCadDetail(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: 0, y1: 0, x2: 100, y2: 0 }); CAD.add({ type: "circle", cx: 50, cy: 0, r: 3 }); CAD.add({ type: "circle", cx: 50, cy: 10, r: 6 }); });
  for (const v of ["DETAIL", "50,0", "8", "5", "50,-100"]) { await page.fill("#cmd-input", v); await page.press("#cmd-input", "Enter"); }
  await page.waitForTimeout(150);
  const st = await page.evaluate(() => {
    const es = CAD.state.doc.entities.slice(3);
    const ln = es.find((e) => e.type === "line"), circ = es.filter((e) => e.type === "circle").map((e) => e.r).sort((a, b) => a - b), arc = es.find((e) => e.type === "arc");
    return { len: ln ? Math.hypot(ln.x2 - ln.x1, ln.y2 - ln.y1) : 0, circ, arcR: arc ? arc.r : 0, label: (es.find((e) => e.type === "text" && e.text.indexOf("상세") === 0) || {}).text };
  });
  // 선: 원(r8) 안 16mm × 5배 = 80 · 작은 원 r3 → 15 · 큰 원(위로 걸침)은 호 r30 · 테두리 원 8·40
  check("CAD v22: DETAIL 상세도 (정확히 자르고 5배 확대)", Math.abs(st.len - 80) < 1e-6 && JSON.stringify(st.circ) === "[8,15,40]" && Math.abs(st.arcR - 30) < 1e-9 && st.label === "상세 A (5:1)", JSON.stringify(st));
  await page.close();
}

async function testCadShare(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  const url = BASE.replace(/index\.html$/, "") + "cad/index.html";
  await page.goto(url);
  await page.waitForTimeout(600);
  const link = await page.evaluate(async () => {
    CAD.replaceDoc(CAD.newDoc()); CAD.state.doc.name = "공유 시험";
    for (let i = 0; i < 50; i++) CAD.add({ type: "circle", cx: i * 10, cy: 0, r: 4 + (i % 3) });
    return CAD.share.link();
  });
  const fresh = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await fresh.goto(url);
  await fresh.waitForTimeout(400);
  await fresh.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: 0, y1: 0, x2: 9, y2: 9 }); });
  await fresh.goto(link);
  await fresh.waitForTimeout(800);
  const st = await fresh.evaluate(() => ({ n: CAD.state.doc.entities.length, name: CAD.state.doc.name, hash: location.hash, r: CAD.state.doc.entities[1] && CAD.state.doc.entities[1].r }));
  check("CAD v22: 공유 링크 (압축 #d=, 열면 새 도면)", link.indexOf("#d=z") > 0 && link.length < 1500 && st.n === 50 && st.name === "공유 시험 (공유)" && st.hash === "" && st.r === 5, JSON.stringify(Object.assign({ len: link.length }, st)));
  await fresh.close();
  await page.close();
}

async function testCadDims(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); });
  const run = async (v) => { await page.fill("#cmd-input", v); await page.press("#cmd-input", "Enter"); };
  for (const v of ["DIM", "60,20", "100,40", "80,60", "60,20", "100,40", "120,30"]) await run(v);
  await page.keyboard.press("Escape");
  for (const v of ["DIM", "0,0", "60,0", "30,-10"]) await run(v);
  await page.keyboard.press("Escape");
  for (const v of ["DCO", "100,0"]) await run(v);
  await page.keyboard.press("Escape");
  const st = await page.evaluate(() => CAD.state.doc.entities.filter((e) => e.type === "dim").map((e) => { const g = CAD.dimGeometry(e); return [e.dang === undefined ? "a" : e.dang, Math.round(g.len * 1000) / 1000, Math.round(g.a[1] * 1000) / 1000]; }));
  check("CAD v23: DIM 가로·세로 자동 + DCO 연속 치수", JSON.stringify(st) === JSON.stringify([[0, 40, 60], [90, 20, 20], ["a", 60, -10], [0, 40, -10]]), JSON.stringify(st));
  // 치수 문자 바꾸기 + DXF 저장·열기에서 유지
  const rt = await page.evaluate(() => {
    const d = CAD.state.doc.entities.find((e) => e.dang === 90);
    d.txt = "Ø<> h7";
    const lab = CAD.dimLabel(d, CAD.fmt(CAD.dimGeometry(d).len, d.dec));
    const dxf = CAD.makeDxf();
    CAD.replaceDoc(CAD.newDoc());
    CAD.importDxf(dxf);
    const back = CAD.state.doc.entities.filter((e) => e.type === "dim").map((e) => [e.dang, e.txt || "", Math.round(CAD.dimGeometry(e).len * 1000) / 1000]);
    return { lab, back, hasCode: dxf.indexOf("%%c<> h7") > 0 };
  });
  check("CAD v23: 치수 문자(Ø<> h7)·세로 치수 DXF로 유지", rt.lab === "Ø20 h7" && rt.hasCode && rt.back.some((b) => b[0] === 90 && b[1] === "Ø<> h7" && b[2] === 20), JSON.stringify(rt));
  await page.close();
}

async function testCadTextTable(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.view.cx = 60; CAD.view.cy = -20; CAD.view.scale = 6; CAD.changed(); });
  // 글자: 누른 자리에 입력 칸 → 여러 줄
  await page.fill("#cmd-input", "T");
  await page.press("#cmd-input", "Enter");
  const cb = await page.locator("#cad-canvas").boundingBox();
  await page.mouse.click(cb.x + 150, cb.y + 120);
  const vis = await page.isVisible("#text-edit");
  await page.keyboard.type("재질 SM45C");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("열처리 HRC40");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const tx = await page.evaluate(() => { const t = CAD.state.doc.entities.find((e) => e.type === "text"); const dxf = CAD.makeDxf(); return { text: t && t.text, dxfTexts: (dxf.match(/\r?\nTEXT\r?\n/g) || []).length, h: CAD.bbox(t)[3] - CAD.bbox(t)[1] }; });
  check("CAD v24: 글자 바로 쓰기 (여러 줄, DXF는 줄마다 TEXT)", vis && tx.text === "재질 SM45C\n열처리 HRC40" && tx.dxfTexts === 2 && tx.h > 20, JSON.stringify(tx));
  // 두 번 눌러 고치기
  const tp = await page.evaluate(() => { const t = CAD.state.doc.entities.find((e) => e.type === "text"); return CAD.toScreen(t.x + 4, t.y + 3); });
  await page.mouse.dblclick(cb.x + tp[0], cb.y + tp[1]);
  await page.keyboard.press("Control+a");
  await page.keyboard.type("고친 글자");
  await page.keyboard.press("Enter");
  const t2 = await page.evaluate(() => CAD.state.doc.entities.find((e) => e.type === "text").text);
  check("CAD v24: 글자 두 번 눌러 고치기", t2 === "고친 글자", t2);
  // 부품표: 넣은 표준 부품으로 채움 · Tab으로 다음 칸
  await page.evaluate(() => { CAD.insertPart({ kind: "bolt", size: "M8", len: 30 }, [300, 0]); CAD.insertPart({ kind: "bolt", size: "M8", len: 30 }, [300, 40]); CAD.insertPart({ kind: "washer", size: "M8" }, [350, 0]); });
  for (const v of ["BOM", "0,0"]) { await page.fill("#cmd-input", v); await page.press("#cmd-input", "Enter"); }
  await page.waitForTimeout(100);
  await page.keyboard.press("Tab");
  await page.keyboard.type("SM45C");
  await page.keyboard.press("Enter");
  const tb = await page.evaluate(() => { const t = CAD.state.doc.entities.find((e) => e.type === "table"); const P = CAD.prims(t); return { rows: t.cells, texts: P.texts.length, dxfOk: CAD.makeDxf().indexOf("SM45C") > 0 }; });
  check("CAD v24: 부품표 (부품 자동 채움·수량, Tab 다음 칸)", tb.rows[1][1] === "육각 볼트 M8×30" && tb.rows[1][3] === "2" && tb.rows[1][2] === "SM45C" && tb.rows[2][1] === "평와셔 M8" && tb.dxfOk, JSON.stringify(tb));
  await page.close();
}

async function testCadExtra(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: 0, y1: 0, x2: 100, y2: 0 }); CAD.add({ type: "circle", cx: 50, cy: 50, r: 20 }); CAD.view.cx = 50; CAD.view.cy = 30; CAD.view.scale = 5; CAD.changed(); });
  const run = async (v) => { await page.fill("#cmd-input", v); await page.press("#cmd-input", "Enter"); };
  const cb = await page.locator("#cad-canvas").boundingBox();
  const click = async (x, y) => { const p = await page.evaluate(([x, y]) => CAD.toScreen(x, y), [x, y]); await page.mouse.click(cb.x + p[0], cb.y + p[1]); };
  await run("DIV"); await click(30, 0); await run("4");
  await run("ME"); await click(70, 50); await run("31.4");
  await run("XL"); await run("H"); await run("0,80"); await page.keyboard.press("Escape");
  await run("RAY"); await run("0,0"); await run("10,10"); await page.keyboard.press("Escape");
  await run("LEN"); await run("10"); await click(95, 0); await page.keyboard.press("Escape");
  const r = await page.evaluate(() => {
    const es = CAD.state.doc.entities, xs = es.filter((e) => e.type === "point").map((e) => Math.round(e.x)).slice(0, 3);
    const dxf = CAD.makeDxf(), ex = CAD.extents(es);
    CAD.replaceDoc(CAD.newDoc()); CAD.importDxf(dxf);
    const back = CAD.state.doc.entities.reduce((a, e) => (a[e.type] = (a[e.type] || 0) + 1, a), {});
    return { xs, n: es.filter((e) => e.type === "point").length, lineEnd: es[0].x2, ex: Math.round(ex[2] - ex[0]), back };
  });
  // 4등분 점 25·50·75 + 원 둘레 31.4 간격 4개 · 무한선은 전체 보기 크기에 안 들어감 · DXF POINT/XLINE/RAY 왕복
  check("CAD v26: 등분·길이 등분·무한선·광선·길이 바꾸기 (+DXF)", JSON.stringify(r.xs) === "[25,50,75]" && r.n === 7 && r.lineEnd === 110 && r.ex === 110 && r.back.point === 7 && r.back.xline === 2, JSON.stringify(r));
  // 정렬: 선을 (0,0)-(10,0) → (100,100)-(100,120) 에 맞춤 (S = 크기도)
  const al = await page.evaluate(() => { CAD.replaceDoc(CAD.newDoc()); CAD.add({ type: "line", x1: 0, y1: 0, x2: 10, y2: 0 }); CAD.state.selection.add(CAD.state.doc.entities[0].id); return true; });
  for (const v of ["AL", "S", "0,0", "100,100", "10,0", "100,120"]) await run(v);
  const ln = await page.evaluate(() => { const e = CAD.state.doc.entities[0]; return [e.x1, e.y1, e.x2, e.y2].map((v) => Math.round(v * 1000) / 1000); });
  check("CAD v26: 정렬 AL (옮기기·돌리기·크기)", al && JSON.stringify(ln) === "[100,100,100,120]", JSON.stringify(ln));
  await page.close();
}

async function testCadSuggest(browser) {
  const page = await newPage(browser, { viewport: { width: 1400, height: 900 } });
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.click("#cmd-input");
  await page.keyboard.type("DI");
  const first = await page.evaluate(() => [...document.querySelectorAll("#cmd-suggest li b")].map((b) => b.textContent).slice(0, 3).join(","));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const tool = await page.evaluate(() => CAD.currentTool().name);
  await page.keyboard.press("Escape");
  await page.fill("#cmd-input", "");
  await page.keyboard.type("부품");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(150);
  check("CAD v27: 명령 자동 완성 (DI → 목록, ↓ Enter, 한글 '부품' Tab)", first === "DI,DIM,DIA" && tool === "dim" && (await page.isVisible("#part-dlg")), first + " " + tool);
  await page.keyboard.press("Escape");
  // 새 도면 → 서식: 기계 도면 A3
  await page.click('.mb-items [data-file="new"]');
  await page.click('#tpl-dlg [data-tpl="mechA3"]');
  const st = await page.evaluate(() => ({ cur: CAD.state.doc.current, ds: CAD.state.doc.dimStyle, frames: CAD.frames().length, layers: CAD.state.doc.layers.map((l) => l.name).join(",") }));
  check("CAD v27: 새 도면 서식 (기계 A3: 층·KS 치수·도곽)", st.cur === "외형선" && st.ds.ts === 3.5 && st.frames === 1 && st.layers.indexOf("중심선") >= 0, JSON.stringify(st));
  await page.close();
}

async function testCadAnnot(browser) {
  const page = await newPage(browser, { viewport: { width: 1500, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    CAD.add({ type: "circle", cx: 0, cy: 0, r: 20 });
    CAD.add({ type: "arc", cx: 100, cy: 0, r: 30, a1: 0, a2: 90 });
    CAD.add({ type: "line", x1: 0, y1: -60, x2: 40, y2: -60 });
    CAD.add({ type: "line", x1: 40, y1: -60, x2: 100, y2: -60 });
    CAD.changed();
    document.querySelector('[data-act="fit"]').click();
  });
  await page.waitForTimeout(200);
  const at = async (x, y) => {
    const p = await page.evaluate(([x, y]) => { const r = document.getElementById("cad-canvas").getBoundingClientRect(), s = CAD.toScreen(x, y); return [r.left + s[0], r.top + s[1]]; }, [x, y]);
    await page.mouse.click(p[0], p[1]);
    await page.waitForTimeout(60);
  };
  await page.click('[data-rtab-btn="annot"]');
  const panels = await page.evaluate(() => [...document.querySelectorAll('.rb-panel[data-rtab="annot"]')].filter((p) => p.offsetParent).map((p) => p.querySelector(".rb-title").textContent).join(","));
  // 지름 치수: 리본 단추 → 원 → 위치
  await page.click('[data-tooldup="dimdia"]');
  await at(20, 0);
  await at(35, 25);
  await page.keyboard.press("Escape");
  // 호 길이: 명령 DAR → 호 → 위치
  await page.click("#cmd-input");
  await page.keyboard.type("DAR");
  await page.keyboard.press("Enter");
  await at(100 + 30 * Math.cos(Math.PI / 4), 30 * Math.sin(Math.PI / 4));
  await at(100 + 40 * Math.cos(Math.PI / 4), 40 * Math.sin(Math.PI / 4));
  await page.keyboard.press("Escape");
  const r1 = await page.evaluate(() => {
    const d = CAD.state.doc.entities;
    const dia = d.find((e) => e.type === "dimdia"), arc = d.find((e) => e.type === "dimarc");
    return { dia: dia && dia.r, diaLayer: dia && dia.layer, arc: arc && CAD.measure(arc)["호 길이"], arcR: arc && Math.round(arc.R), color: (CAD.layerByName("치수") || {}).color };
  });
  check("CAD v28: 주석 탭 묶음 + 지름 치수·호 길이 치수 (치수 층 자동)", panels.indexOf("문자") >= 0 && panels.indexOf("치수 스타일") >= 0 && r1.dia === 20 && r1.diaLayer === "치수" && r1.color === "#00ffff" && r1.arc === "47.12" && r1.arcR === 40, panels + " " + JSON.stringify(r1));
  // 빠른 치수: 선 두 개 고르고 QDIM → 아래쪽 클릭 → 연속 치수 2개 (40, 60)
  await page.evaluate(() => { const d = CAD.state.doc.entities.filter((e) => e.type === "line"); CAD.state.selection = new Set(d.map((e) => e.id)); CAD.changed(); });
  await page.fill("#cmd-input", "");
  await page.keyboard.type("QDIM");
  await page.keyboard.press("Enter");
  await page.evaluate(() => { CAD.view.cy = -40; CAD.view.scale *= 0.7; CAD.changed(); });
  await at(50, -75);
  const q = await page.evaluate(() => CAD.state.doc.entities.filter((e) => e.type === "dim").map((e) => Math.round(CAD.dimGeometry(e).len)).join(","));
  // 세로좌표·꺾기·데이텀·찾기 바꾸기·치수 간격·스타일 고르기·DXF
  const r2 = await page.evaluate(() => {
    const D = CAD.state.doc.entities;
    CAD.add({ type: "dimord", x: 40, y: -60, lx: 40, ly: -90, oax: "x" });
    CAD.add({ type: "dimjog", cx: 0, cy: 0, r: 20, ang: 30, jx: 5, jy: 2 });
    CAD.add({ type: "datum", x: 20, y: -60, lx: 20, ly: -50, letter: "B" });
    CAD.add({ type: "text", x: 0, y: 50, text: "재질 SS400", size: 5 });
    CAD.add({ type: "leader", pts: [[0, 0], [10, 10]], text: "SS400 4개" });
    const ord = CAD.measure(D[D.length - 5]).세로좌표;
    const n = CAD.replaceText("SS400", "SM45C");
    const found = CAD.findText("sm45c").length;
    const a = CAD.add({ type: "dim", x1: 0, y1: 0, x2: 50, y2: 0, dang: 0, off: 10 }) || D[D.length - 1];
    const b = D[D.length - 1] === a ? a : D[D.length - 1];
    CAD.add({ type: "dim", x1: 0, y1: 0, x2: 80, y2: 0, dang: 0, off: 30 });
    const c = D[D.length - 1];
    const sp = CAD.spaceDims(b, [c], 8);
    const gap = Math.round((CAD.dimGeometry(c).a[1] - CAD.dimGeometry(b).a[1]) * 100) / 100;
    CAD.state.selection = new Set([c.id]);
    const sel = document.getElementById("rb-dimstyle");
    sel.value = "ks"; sel.dispatchEvent(new Event("change"));
    const dxf = CAD.makeDxf();
    return { ord: ord, n: n, found: found, sp: sp, gap: gap, ds: CAD.state.doc.dimStyle.ts, cts: c.ts, selText: sel.options[sel.selectedIndex].text, dxf: dxf.indexOf("47.12") > 0 && dxf.indexOf("R20") > 0 && /\nB\r?\n/.test(dxf) };
  });
  check("CAD v28: 빠른 치수·세로좌표·데이텀·찾기·바꾸기·치수 간격·스타일 고르기·DXF", q === "40,60" && r2.ord === "X 40" && r2.n === 2 && r2.found === 2 && r2.sp === 1 && r2.gap === 8 && r2.ds === 3.5 && r2.cts === 3.5 && r2.dxf && !errs.length, q + " " + JSON.stringify(r2) + " " + errs.join("|"));
  await page.close();
}

async function testCadAcad2(browser) {
  const page = await newPage(browser, { viewport: { width: 1500, height: 900 } });
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto(BASE.replace(/index\.html$/, "") + "cad/index.html");
  await page.waitForTimeout(600);
  // 리본: 오토캐드와 같은 7개 탭
  const tabs = await page.evaluate(() => [...document.querySelectorAll("[data-rtab-btn]")].map((b) => b.textContent).join(","));
  check("CAD v29: 리본 탭 7개", tabs === "홈,삽입,주석,파라메트릭,뷰,관리,출력", tabs);
  const missing = await page.evaluate(() => [...document.querySelectorAll("[data-tooldup],[data-tool]")].map((b) => b.dataset.tool || b.dataset.tooldup).filter((n) => !CAD.TOOLS[n]));
  check("CAD v29: 리본 단추마다 명령 있음", missing.length === 0, missing.join(","));
  await page.evaluate(() => {
    CAD.add({ type: "line", x1: 0, y1: 0, x2: 40, y2: 30 });
    CAD.add({ type: "circle", cx: 100, cy: 0, r: 20 });
    CAD.add({ type: "circle", cx: 160, cy: 40, r: 10 });
    CAD.changed();
    document.querySelector('[data-act="fit"]').click();
    CAD.view.scale *= 0.7;
    CAD.changed();
  });
  await page.waitForTimeout(150);
  const at = async (x, y) => {
    const p = await page.evaluate(([x, y]) => { const r = document.getElementById("cad-canvas").getBoundingClientRect(), s = CAD.toScreen(x, y); return [r.left + s[0], r.top + s[1]]; }, [x, y]);
    await page.mouse.click(p[0], p[1]);
    await page.waitForTimeout(60);
  };
  // 파라메트릭: 수평 맞추기 → 길이 50 그대로, 치수로 길이 80
  await page.click('[data-rtab-btn="param"]');
  await page.click('[data-tooldup="gchorizontal"]');
  await at(20, 15);
  const hz = await page.evaluate(() => { const e = CAD.state.doc.entities[0]; return [e.y1 === e.y2, Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1))]; });
  check("CAD v29: 수평 맞추기", hz[0] && hz[1] === 50, JSON.stringify(hz));
  await page.keyboard.press("Escape");
  await page.click('[data-tooldup="gclength"]');
  await page.evaluate(() => { const e = CAD.state.doc.entities[0]; window.__mid = [(e.x1 + e.x2) / 2, e.y1]; });
  const mid = await page.evaluate(() => window.__mid);
  await at(mid[0], mid[1]);
  await page.evaluate(() => CAD.runInput("80"));
  const len = await page.evaluate(() => { const e = CAD.state.doc.entities[0]; return Math.round(Math.hypot(e.x2 - e.x1, e.y2 - e.y1)); });
  check("CAD v29: 치수로 길이 정하기", len === 80, String(len));
  await page.keyboard.press("Escape");
  // 동심: 큰 원 기준으로 작은 원 중심 맞추기
  await page.click('[data-tooldup="gcconcentric"]');
  await at(120, 0);
  await at(170, 40);
  const con = await page.evaluate(() => { const c = CAD.state.doc.entities[2]; return [c.cx, c.cy]; });
  check("CAD v29: 동심 맞추기", con[0] === 100 && con[1] === 0, JSON.stringify(con));
  await page.keyboard.press("Escape");
  const r = await page.evaluate(() => {
    const S = CAD.state, out = {};
    // 계산기
    out.calc = [CAD.calc("2*(3+4)^2"), CAD.calc("sqrt(16)+abs(-1)"), Math.round(CAD.calc("sin(30)") * 1000) / 1000];
    // 빠른 선택
    out.qsel = CAD.qselect({ type: "circle" }).length;
    // 그룹: 원 두 개를 묶으면 하나만 눌러도 같이 골라짐
    S.selection = new Set([S.doc.entities[1].id, S.doc.entities[2].id]);
    CAD.setTool("group"); CAD.runInput("");
    out.grp = S.doc.entities[1].grp && S.doc.entities[1].grp === S.doc.entities[2].grp;
    CAD.setTool("select");
    S.selection = new Set([S.doc.entities[1].id]); CAD.changed();
    out.grpSel = S.selection.size;
    S.selection = new Set(); CAD.changed();
    // 도면층 끄기
    CAD.addLayer("A");
    S.doc.entities[0].layer = "A";
    S.selection = new Set([S.doc.entities[0].id]);
    CAD.setTool("layoff"); CAD.runInput("");
    out.off = Boolean(CAD.layerByName("A").hidden);
    CAD.setTool("layon");
    // 블록 속성 → 넣기 → 데이터 추출
    CAD.add({ type: "attdef", x: 0, y: 0, tag: "no", prompt: "번호", def: "1" });
    const ad = S.doc.entities[S.doc.entities.length - 1];
    out.tag = ad.tag;
    CAD.defineBlock("BOLT", [ad, { type: "circle", cx: 0, cy: 0, r: 3 }], [0, 0], true);
    out.attdefs = CAD.blockAttdefs("BOLT").length;
    CAD.add({ type: "insert", name: "BOLT", x: 300, y: 0, attrs: { NO: "7" } });
    CAD.add({ type: "insert", name: "BOLT", x: 320, y: 0, attrs: { NO: "7" } });
    CAD.add({ type: "insert", name: "BOLT", x: 340, y: 0, attrs: { NO: "8" } });
    const ex = CAD.extractData();
    out.extract = ex.tags.join(",") + "|" + ex.rows.map((x) => x.at.NO + "x" + x.n).join(",");
    // 필드
    out.field = CAD.fieldText("{도형수}") === String(S.doc.entities.length);
    // 하이퍼링크: https만
    CAD.add({ type: "line", x1: 0, y1: 100, x2: 10, y2: 100, url: "https://example.com" });
    CAD.add({ type: "line", x1: 0, y1: 110, x2: 10, y2: 110, url: "javascript:alert(1)" });
    const n = S.doc.entities.length;
    out.url = [S.doc.entities[n - 2].url, S.doc.entities[n - 1].url === undefined];
    // 가리기·이미지(작은 JPEG) → PDF에 그림이 들어감
    CAD.add({ type: "wipeout", pts: [[400, 0], [450, 0], [450, 30], [400, 30]] });
    const cv = document.createElement("canvas"); cv.width = 8; cv.height = 4;
    const g = cv.getContext("2d"); g.fillStyle = "#e34948"; g.fillRect(0, 0, 8, 4);
    CAD.add({ type: "image", x: 500, y: 0, w: 80, h: 40, src: cv.toDataURL("image/jpeg", 0.8), pw: 8, ph: 4, name: "red" });
    out.img = S.doc.entities.filter((e) => e.type === "image" || e.type === "wipeout").length;
    // 이름 있는 뷰
    CAD.saveView("전체");
    const sc = CAD.view.scale;
    CAD.view.scale = sc * 3; CAD.restoreView("전체");
    out.view = Math.abs(CAD.view.scale - sc) < 1e-9;
    // 스크립트: 선 하나
    const before = S.doc.entities.length;
    CAD.runScript("; 시험\nLINE\n0,-50\n60,-50\n\n");
    const L = S.doc.entities[S.doc.entities.length - 1];
    out.script = S.doc.entities.length === before + 1 && L.type === "line" && L.x2 === 60 && L.y2 === -50;
    // 단축키 편집
    out.alias = CAD.applyAliases("QQ=circle\n이상한줄").ok.length === 1 && CAD.TOOLS.circle.alias.indexOf("QQ") >= 0;
    // 도면 검사·중복 정리
    CAD.add({ type: "line", x1: 0, y1: -50, x2: 60, y2: -50 });
    CAD.add({ type: "line", x1: 60, y1: -50, x2: 0, y2: -50 });
    out.audit = CAD.audit().dup.length;
    out.overkill = CAD.overkill();
    // 도면층 변환
    out.std = CAD.guessStdLayer("dimension");
    return out;
  });
  await page.waitForTimeout(100);
  r.on = await page.evaluate(() => !CAD.layerByName("A").hidden);
  check("CAD v29: 계산기", JSON.stringify(r.calc) === "[98,5,0.5]", JSON.stringify(r.calc));
  check("CAD v29: 빠른 선택", r.qsel === 2, String(r.qsel));
  check("CAD v29: 그룹으로 같이 선택", r.grp && r.grpSel === 2, JSON.stringify([r.grp, r.grpSel]));
  check("CAD v29: 도면층 끄기·켜기", r.off && r.on, JSON.stringify([r.off, r.on]));
  check("CAD v29: 블록 속성·데이터 추출", r.tag === "NO" && r.attdefs === 1 && r.extract === "NO|7x2,8x1", JSON.stringify([r.tag, r.attdefs, r.extract]));
  check("CAD v29: 필드·하이퍼링크", r.field && r.url[0] === "https://example.com" && r.url[1], JSON.stringify([r.field, r.url]));
  check("CAD v29: 이미지·가리기 도형", r.img === 2, String(r.img));
  check("CAD v29: 이름 있는 뷰", r.view);
  check("CAD v29: 스크립트 실행", r.script);
  check("CAD v29: 단축키 편집", r.alias);
  check("CAD v29: 도면 검사·중복 정리", r.audit >= 2 && r.overkill >= 2, JSON.stringify([r.audit, r.overkill]));
  check("CAD v29: 도면층 표준 이름 짐작", typeof r.std === "string" && r.std.length > 0, String(r.std));
  const ex = await page.evaluate(() => {
    const pdf = CAD.makePdf({ paper: "A4" });
    let txt = ""; for (let i = 0; i < pdf.bytes.length; i++) txt += String.fromCharCode(pdf.bytes[i]);
    return { pdfImg: /\/Subtype\s*\/Image/.test(txt), dxf: CAD.parseDxf(CAD.makeDxf()).entities.length > 5 };
  });
  check("CAD v29: PDF에 그림, DXF 내보내기", ex.pdfImg && ex.dxf, JSON.stringify(ex));
  // 동작 기록 → 재생: 원 하나를 다시 그림
  for (const s of ["ACTRECORD", "C", "700,0", "5", "ACTRECORD"]) { await page.evaluate((s) => CAD.runInput(s), s); await page.waitForTimeout(40); }
  let rec = await page.evaluate(() => { const m = CAD.macro().length; const n = CAD.state.doc.entities.length; CAD.runInput("ACTPLAY"); return [m, n]; });
  await page.waitForTimeout(80);
  rec[1] = (await page.evaluate(() => CAD.state.doc.entities.length)) - rec[1];
  check("CAD v29: 동작 기록·재생", rec[0] >= 3 && rec[1] === 1, JSON.stringify(rec));
  check("CAD v29: 오류 없음", errs.length === 0, errs.join(" | "));
  await page.close();
}

// 그냥 이거 (meal/): 메뉴 고르기 → 이유로 바꾸기 → 둘 중 하나 → 저장, 장보기, 알레르기 거르기
async function testMeal(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  // 웹 글꼴은 테스트에 필요 없음
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await page.goto("http://localhost:8765/meal/");
  for (let i = 0; i < 3; i++) await page.click('[data-a=rej][data-v=meh]');
  const two = await page.locator(".duo button").count();
  await page.click(".duo button");
  const name = await page.textContent("#now h2");
  await page.reload();
  check("메뉴: 세 번 바꾸면 둘 중 하나, 정한 메뉴 저장", two === 2 && (await page.textContent("#now h2")) === name, name);
  await page.click("nav [data-v=taste]");
  await page.click('[data-a=avoid][data-v="난"]');
  await page.click('[data-a=avoid][data-v="밀"]');
  await page.click("nav [data-v=week]");
  const leak = await page.evaluate(() => [...document.querySelectorAll(".days .n")].map((b) => BY[b.dataset.v]).filter((d) => d.has.has("난") || d.has.has("밀")).map((d) => d.id));
  const days = await page.locator(".days .n").count();
  check("메뉴: 7일 계획에서 못 먹는 것 빼기", days === 7 && leak.length === 0, days + " " + leak.join());
  await page.click("[data-a=weekcart]");
  check("메뉴: 장보기에 합치기", (await page.locator(".shop input[type=checkbox]").count()) > 5);
  const before = +(await page.textContent("nav i"));
  await page.click("[data-a=buy]");
  await page.click("[data-a=cheap]");
  const href = await page.getAttribute(".maps a", "href");
  await page.click("[data-a=skip]");
  await page.click("[data-a=got]");
  check("메뉴: 온라인으로 사기 - 쇼핑몰 연결, 담으면 하나 줄기", href.includes("coupang.com/np/search?q=") && href.includes("salePriceAsc") && +(await page.textContent("nav i")) === before - 1, href);
  for (let i = 1; i < before; i++) await page.click("[data-a=got]");
  check("메뉴: 다 담으면 장바구니 열기", (await page.textContent("#dlgt")) === "다 담았어요");
  await page.click("[data-a=close]");
  // 둘 다 싫어: 누른 이유는 남기고 하나씩 계속
  await page.click("nav [data-v=now]");
  await page.click("[data-a=mode][data-v=o]");
  for (let i = 0; i < 3; i++) await page.click("[data-a=rej][data-v=meh]");
  const no = await page.locator(".duo b").allTextContents();
  await page.click("[data-a=neither]");
  const next = await page.textContent("#now h2");
  check("메뉴: 둘 다 싫어 → 다른 메뉴 하나", no.length === 2 && !no.includes(next) && (await page.locator(".duo").count()) === 0, next);
  check("메뉴: 오류 없음", errs.length === 0, errs.join(" | "));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch();
  const tests = [testAllTabs, testHome, testCard, testTrades, testLock, testQuotes, testMisc, testWorkoutMonthly, testCad, testCadV7, testCadDxf, testCadFiles, testCadDesktop, testCadStyles, testCadDwg, testCadLayers, testCadDrawings, testCadParts, testCadDetail, testCadShare, testCadDims, testCadTextTable, testCadExtra, testCadSuggest, testCadAnnot, testCadAcad2, testMeal, testOffline];
  for (const test of tests) {
    console.log("▶ " + test.name);
    try {
      await test(browser);
    } catch (error) {
      check(test.name + " 실행", false, String(error.message || error).split("\n")[0]);
    }
  }
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log("\n" + (results.length - failed.length) + "/" + results.length + " 통과");
  process.exit(failed.length > 0 ? 1 : 0);
})();
