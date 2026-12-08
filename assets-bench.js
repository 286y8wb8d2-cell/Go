// =============================================
// 금융자산 › 추이 — 시장과 비교 (지수 벤치마크)
// "지금 가진 종목을 그 수량 그대로 1년(2년) 동안 들고 있었다면"의 수익률을
// 코스피 · S&P 500 · 나스닥과 같은 그래프에 그려 비교
// - 시세 파일(market.js)의 월말 종가 24개(closes)를 씀 → 서버나 새 데이터가 필요 없음
// - 해외 종목은 그달 원/달러 환율로 원화 환산 (지수는 각자 통화 그대로)
// ※ 이름은 모두 assetBench~ / ASSET_BENCH~ 로 시작
// =============================================

const ASSET_BENCH_SERIES = [
  { key: "mine", name: "내 포트폴리오", className: "series-1" },
  { key: "^KS11", name: "코스피", className: "series-2" },
  { key: "^GSPC", name: "S&P 500", className: "series-3" },
  { key: "^IXIC", name: "나스닥", className: "series-4" },
];
const ASSET_BENCH_PERIOD_KEY = "household-bench-period"; // 1년/2년 고른 것 (화면 설정이라 백업 안 함)
const ASSET_BENCH_CHART = { width: 340, height: 200, left: 46, right: 12, top: 12, bottom: 26 };

const assetBenchBox = document.getElementById("asset-bench-box");
const assetBenchSummary = document.getElementById("asset-bench-summary");
const assetBenchChart = document.getElementById("asset-bench-chart");
const assetBenchReadout = document.getElementById("asset-bench-readout");
const assetBenchLegend = document.getElementById("asset-bench-legend");
const assetBenchNote = document.getElementById("asset-bench-note");
const assetBenchEmpty = document.getElementById("asset-bench-empty");
const assetBenchPeriodButtons = document.querySelectorAll("[data-bench-period]");

let assetBenchMonths = Number(localStorage.getItem(ASSET_BENCH_PERIOD_KEY)) === 24 ? 24 : 12;
let assetBenchSelected = null; // 고른 점 (null이면 마지막)
let assetBenchLast = null; // 마지막으로 계산한 결과 (그래프 다시 그릴 때)

// 종가 목록의 끝에서 count+1개 (모자라면 null)
function assetBenchTail(closes, count) {
  const values = (closes || []).filter(function (v) {
    return Number.isFinite(v) && v > 0;
  });
  return values.length >= count + 1 ? values.slice(values.length - count - 1) : null;
}

// 계산: { points: count+1, lines: { mine: [수익률 %...], "^KS11": [...] }, used: [종목명], skipped: [종목명] }
// 시세가 없거나 티커 종목이 하나도 없으면 null
function assetBenchCompute(requested) {
  if (!marketData) return null;
  // 시세 파일의 종가는 월말 24개 → 2년이면 23개월까지만 (S&P 500 길이 기준)
  const base = marketData.markets["^GSPC"] && assetBenchTail(marketData.markets["^GSPC"].closes, 1) && marketData.markets["^GSPC"].closes.filter(function (v) {
    return Number.isFinite(v) && v > 0;
  }).length;
  const count = Math.max(1, Math.min(requested, base ? base - 1 : requested));
  const fxTail = assetBenchTail(marketData.markets[MARKET_FX_SYMBOL] && marketData.markets[MARKET_FX_SYMBOL].closes, count);
  const fxNow = getMarketFx();
  const values = new Array(count + 1).fill(0);
  const used = [];
  const skipped = [];
  assets.forEach(function (asset) {
    if (!asset.ticker || !(asset.quantity > 0)) return;
    const quote = getMarketQuote(asset.ticker);
    if (!quote) return;
    const tail = assetBenchTail(quote.closes, count);
    if (!tail || (quote.currency !== "KRW" && quote.currency !== "USD") || (quote.currency === "USD" && !fxTail && !fxNow)) {
      skipped.push(asset.name);
      return;
    }
    tail.forEach(function (close, i) {
      const fx = quote.currency === "USD" ? (fxTail ? fxTail[i] : fxNow) : 1;
      values[i] += asset.quantity * close * fx;
    });
    used.push(asset.name);
  });
  if (used.length === 0 || values[0] <= 0) return { points: count + 1, lines: null, used: used, skipped: skipped };

  const lines = {};
  lines.mine = values.map(function (v) {
    return (v / values[0] - 1) * 100;
  });
  ASSET_BENCH_SERIES.forEach(function (series) {
    if (series.key === "mine") return;
    const market = marketData.markets[series.key];
    const tail = market && assetBenchTail(market.closes, count);
    if (tail) {
      lines[series.key] = tail.map(function (v) {
        return (v / tail[0] - 1) * 100;
      });
    }
  });
  return { points: count + 1, lines: lines, used: used, skipped: skipped };
}

// 한 줄 요약: "지수 3개 중 2개보다 좋았어요"
function assetBenchSummaryText(result) {
  const mine = result.lines.mine[result.points - 1];
  const months = result.points - 1;
  const period = months % 12 === 0 ? months / 12 + "년" : months + "개월";
  const others = ASSET_BENCH_SERIES.filter(function (s) {
    return s.key !== "mine" && result.lines[s.key];
  });
  const beaten = others.filter(function (s) {
    return mine > result.lines[s.key][result.points - 1];
  });
  let text = "지금 종목을 " + period + " 동안 그대로 들고 있었다면 " + formatPercent(mine) + ".";
  if (others.length > 0) {
    if (beaten.length === others.length) text += " 비교한 지수를 모두 앞섰어요 👍";
    else if (beaten.length === 0) text += " 비교한 지수보다 모두 뒤졌어요.";
    else text += " 지수 " + others.length + "개 중 " + beaten.length + "개(" + beaten.map(function (s) { return s.name; }).join(", ") + ")보다 좋았어요.";
  }
  return text;
}

// 가로 위치 i → "1년 전" / "6개월 전" / "지금"
function assetBenchAgoText(index, points) {
  const ago = points - 1 - index;
  if (ago === 0) return "지금";
  if (ago % 12 === 0) return ago / 12 + "년 전";
  return ago + "개월 전";
}

function renderAssetBenchChart() {
  const result = assetBenchLast;
  assetBenchChart.innerHTML = "";
  if (!result || !result.lines) return;
  const c = ASSET_BENCH_CHART;
  const plotWidth = c.width - c.left - c.right;
  const plotHeight = c.height - c.top - c.bottom;
  const keys = ASSET_BENCH_SERIES.filter(function (s) {
    return result.lines[s.key];
  });

  // 세로축: 가장 낮은 값 ~ 가장 높은 값 (0은 항상 포함), 10% 단위 근처로 깔끔하게
  let min = 0;
  let max = 0;
  keys.forEach(function (s) {
    result.lines[s.key].forEach(function (v) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    });
  });
  const step = niceMax(Math.max(max - min, 1) / 4); // history.js
  const yMin = Math.floor(min / step) * step;
  const yMax = Math.ceil(max / step) * step || step;
  function x(i) {
    return c.left + (i / (result.points - 1)) * plotWidth;
  }
  function y(v) {
    return c.top + plotHeight - ((v - yMin) / (yMax - yMin)) * plotHeight;
  }

  for (let v = yMin; v <= yMax + step / 2; v += step) {
    assetBenchChart.appendChild(createSvg("line", { x1: c.left, x2: c.width - c.right, y1: y(v), y2: y(v), class: Math.abs(v) < step / 2 ? "chart-grid bench-zero" : "chart-grid" }));
    const label = createSvg("text", { x: c.left - 6, y: y(v) + 4, class: "chart-axis-label", "text-anchor": "end" });
    label.textContent = (v > 0 ? "+" : "") + Math.round(v) + "%";
    assetBenchChart.appendChild(label);
  }
  // 아래 글자: 처음 · 가운데 · 지금
  [0, Math.round((result.points - 1) / 2), result.points - 1].forEach(function (i) {
    const anchor = i === 0 ? "start" : i === result.points - 1 ? "end" : "middle";
    const label = createSvg("text", { x: x(i), y: c.height - 8, class: "chart-axis-label", "text-anchor": anchor });
    label.textContent = assetBenchAgoText(i, result.points);
    assetBenchChart.appendChild(label);
  });

  // 지수 먼저, 내 포트폴리오는 맨 위에 (굵게)
  keys.slice().reverse().forEach(function (s) {
    const points = result.lines[s.key].map(function (v, i) {
      return x(i).toFixed(1) + "," + y(v).toFixed(1);
    }).join(" ");
    assetBenchChart.appendChild(createSvg("polyline", { points: points, class: "chart-line " + s.className + (s.key === "mine" ? " bench-mine" : "") }));
  });

  const sel = assetBenchSelected === null ? result.points - 1 : assetBenchSelected;
  assetBenchChart.appendChild(createSvg("line", { x1: x(sel), x2: x(sel), y1: c.top, y2: c.top + plotHeight, class: "chart-crosshair" }));
  keys.forEach(function (s) {
    assetBenchChart.appendChild(createSvg("circle", { cx: x(sel), cy: y(result.lines[s.key][sel]), r: 4, class: "chart-dot " + s.className }));
  });

  // 읽기 칸: 고른 때부터 지금까지가 아니라, 처음부터 고른 때까지의 수익률
  assetBenchReadout.innerHTML = "";
  const title = document.createElement("span");
  title.className = "readout-title";
  title.textContent = assetBenchAgoText(sel, result.points);
  assetBenchReadout.appendChild(title);
  keys.forEach(function (s) {
    const item = document.createElement("span");
    item.className = "readout-item";
    const key = document.createElement("span");
    key.className = "readout-key " + s.className;
    const value = document.createElement("strong");
    const v = result.lines[s.key][sel];
    value.textContent = formatPercent(v);
    value.className = getProfitClass(v);
    const name = document.createElement("span");
    name.className = "readout-name";
    name.textContent = s.name;
    item.append(key, value, name);
    assetBenchReadout.appendChild(item);
  });
}

function renderAssetBench() {
  assetBenchPeriodButtons.forEach(function (button) {
    button.setAttribute("aria-pressed", Number(button.dataset.benchPeriod) === assetBenchMonths ? "true" : "false");
  });
  const result = assetBenchCompute(assetBenchMonths);
  assetBenchLast = result;
  if (assetBenchSelected !== null && (!result || assetBenchSelected >= result.points)) assetBenchSelected = null;

  const ok = Boolean(result && result.lines);
  assetBenchBox.hidden = !ok;
  assetBenchEmpty.hidden = ok;
  if (!ok) {
    assetBenchEmpty.textContent = !marketData
      ? "시세를 불러오면 비교 그래프가 나와요."
      : "티커가 있는 종목(예: QQQ, 005930)이 있어야 비교할 수 있어요. 종목 탭에서 티커를 넣어 보세요." +
        (result && result.skipped.length ? " (시세 기간이 짧은 종목: " + result.skipped.join(", ") + ")" : "");
    return;
  }
  assetBenchSummary.textContent = assetBenchSummaryText(result);

  // 범례: 이름 + 기간 수익률
  assetBenchLegend.innerHTML = "";
  ASSET_BENCH_SERIES.forEach(function (s) {
    if (!result.lines[s.key]) return;
    const li = document.createElement("li");
    const line = document.createElement("span");
    line.className = "legend-line " + s.className;
    const v = result.lines[s.key][result.points - 1];
    const rate = document.createElement("strong");
    rate.className = getProfitClass(v);
    rate.textContent = formatPercent(v);
    li.append(line, s.name + " ", rate);
    assetBenchLegend.appendChild(li);
  });

  const notes = ["지금 수량 그대로 계산 (중간에 사고판 것·배당은 빼고)", "해외 종목은 그달 환율로 원화 환산", "티커 있는 " + result.used.length + "종목"];
  if (result.skipped.length) notes.push("시세 기간이 짧아 뺀 종목: " + result.skipped.join(", "));
  assetBenchNote.textContent = notes.join(" · ");
  renderAssetBenchChart();
}

// 손가락·마우스 위치 → 가장 가까운 달
function assetBenchSelectAt(clientX) {
  if (!assetBenchLast || !assetBenchLast.lines) return;
  const rect = assetBenchChart.getBoundingClientRect();
  const c = ASSET_BENCH_CHART;
  const px = ((clientX - rect.left) / rect.width) * c.width;
  const ratio = (px - c.left) / (c.width - c.left - c.right);
  const index = Math.max(0, Math.min(assetBenchLast.points - 1, Math.round(ratio * (assetBenchLast.points - 1))));
  if (index !== assetBenchSelected) {
    assetBenchSelected = index;
    renderAssetBenchChart();
  }
}

assetBenchChart.addEventListener("pointerdown", function (event) {
  assetBenchSelectAt(event.clientX);
});
assetBenchChart.addEventListener("pointermove", function (event) {
  if (event.buttons || event.pointerType === "touch") assetBenchSelectAt(event.clientX);
});
assetBenchChart.addEventListener("keydown", function (event) {
  if (!assetBenchLast || !assetBenchLast.lines) return;
  const current = assetBenchSelected === null ? assetBenchLast.points - 1 : assetBenchSelected;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    assetBenchSelected = Math.max(0, Math.min(assetBenchLast.points - 1, current + (event.key === "ArrowLeft" ? -1 : 1)));
    renderAssetBenchChart();
  }
});

assetBenchPeriodButtons.forEach(function (button) {
  button.addEventListener("click", function () {
    assetBenchMonths = Number(button.dataset.benchPeriod);
    assetBenchSelected = null;
    try {
      localStorage.setItem(ASSET_BENCH_PERIOD_KEY, String(assetBenchMonths));
    } catch (error) {
      // 무시
    }
    renderAssetBench();
  });
});

document.addEventListener("market-updated", renderAssetBench);
document.addEventListener("data-saved", function (event) {
  if (event.detail.key === ASSET_STORAGE_KEY) renderAssetBench();
});

renderAssetBench();
