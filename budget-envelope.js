// =============================================
// 가계부 "실제 지출" — 봉투 예산
// 분류(식비·카페·마트…)마다 한 달에 쓸 돈을 봉투에 담아 두고, 카드 내역으로 얼마 남았는지 봄
// - 남은 돈(또는 넘친 돈)은 다음 달 봉투로 넘어감 (끄면 매달 새로 시작)
//   넘기는 계산은 봉투를 처음 정한 달부터, 카드 내역을 불러온 달만 셈 (안 불러온 달은 건너뜀)
// - 카드 분류·내역은 budget-card.js 것을 그대로 씀 (이 파일은 그 뒤에 불러옴)
// ※ 이름은 모두 budgetEnv~ / BUDGET_ENV~ 로 시작
// =============================================

const BUDGET_ENV_KEY = "household-envelope"; // { amounts: { food: 300000 }, rollover: true, since: "2026-12" } — 백업에 포함

function loadBudgetEnv() {
  const data = { amounts: {}, rollover: true, since: "" };
  try {
    const saved = JSON.parse(localStorage.getItem(BUDGET_ENV_KEY));
    if (saved && typeof saved === "object") {
      if (saved.amounts && typeof saved.amounts === "object") {
        BUDGET_CARD_CATS.forEach(function (cat) {
          const v = saved.amounts[cat.key];
          if (Number.isFinite(v) && v > 0) data.amounts[cat.key] = v;
        });
      }
      if (typeof saved.rollover === "boolean") data.rollover = saved.rollover;
      if (typeof saved.since === "string" && /^\d{4}-\d{2}$/.test(saved.since)) data.since = saved.since;
    }
  } catch (error) {
    // 깨져 있으면 빈 봉투
  }
  return data;
}

let budgetEnv = loadBudgetEnv();

function saveBudgetEnv() {
  try {
    localStorage.setItem(BUDGET_ENV_KEY, JSON.stringify(budgetEnv));
  } catch (error) {
    alert("저장하지 못했어요. 저장 공간을 확인해 주세요.");
  }
  document.dispatchEvent(new CustomEvent("data-saved", { detail: { key: BUDGET_ENV_KEY } }));
}

function getBudgetEnvTotal() {
  return Object.keys(budgetEnv.amounts).reduce(function (sum, key) {
    return sum + budgetEnv.amounts[key];
  }, 0);
}

// 그달 봉투 상태 → [{ cat, amount, carry, available, spent, left }] (봉투를 정한 분류만)
// 다른 파일도 씀 (dash-report.js에서 쓸 수 있게 계산만 따로)
function getBudgetEnvMonth(month) {
  const keys = BUDGET_CARD_CATS.filter(function (cat) {
    return budgetEnv.amounts[cat.key] > 0;
  });
  if (keys.length === 0) return [];
  // 넘겨받은 돈: since부터 지난달까지, 카드 내역이 있는 달마다 (봉투 − 쓴 돈)
  const carry = {};
  if (budgetEnv.rollover && budgetEnv.since && budgetEnv.since < month) {
    const dataMonths = getBudgetCardMonths().filter(function (m) {
      return m >= budgetEnv.since && m < month;
    });
    dataMonths.forEach(function (m) {
      const data = getBudgetCardMonth(m);
      keys.forEach(function (cat) {
        carry[cat.key] = (carry[cat.key] || 0) + budgetEnv.amounts[cat.key] - (data.byCat[cat.key] || 0);
      });
    });
  }
  const data = getBudgetCardMonth(month);
  return keys.map(function (cat) {
    const amount = budgetEnv.amounts[cat.key];
    const c = carry[cat.key] || 0;
    const spent = data.byCat[cat.key] || 0;
    return { cat: cat, amount: amount, carry: c, available: amount + c, spent: spent, left: amount + c - spent };
  });
}

// =============================================
// 화면
// =============================================

const budgetEnvSummary = document.getElementById("env-summary");
const budgetEnvList = document.getElementById("env-list");
const budgetEnvForm = document.getElementById("env-form");
const budgetEnvInputs = document.getElementById("env-inputs");
const budgetEnvRollover = document.getElementById("env-rollover");
const budgetEnvFormHint = document.getElementById("env-form-hint");
const budgetEnvFormBox = document.getElementById("env-form-box");

// 입력칸: 분류마다 한 칸 (처음 한 번 만들고, 값만 채움)
function buildBudgetEnvInputs() {
  budgetEnvInputs.innerHTML = "";
  BUDGET_CARD_CATS.forEach(function (cat) {
    const row = document.createElement("label");
    row.className = "env-input-row";
    const swatch = document.createElement("span");
    swatch.className = "alloc-swatch";
    swatch.style.background = cat.color;
    const name = document.createElement("span");
    name.className = "env-input-name";
    name.textContent = cat.name;
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "any";
    input.inputMode = "numeric";
    input.placeholder = "0";
    input.dataset.envCat = cat.key;
    input.setAttribute("aria-label", cat.name + " 봉투(원/월)");
    input.addEventListener("input", updateBudgetEnvFormHint);
    row.append(swatch, name, input);
    budgetEnvInputs.appendChild(row);
  });
}

function fillBudgetEnvInputs() {
  budgetEnvInputs.querySelectorAll("[data-env-cat]").forEach(function (input) {
    const v = budgetEnv.amounts[input.dataset.envCat];
    input.value = v > 0 ? v : "";
  });
  budgetEnvRollover.checked = budgetEnv.rollover;
  updateBudgetEnvFormHint();
}

// 입력 중인 봉투 합계 vs 카드 예산
function updateBudgetEnvFormHint() {
  let total = 0;
  budgetEnvInputs.querySelectorAll("[data-env-cat]").forEach(function (input) {
    const v = Number(input.value);
    if (v > 0) total += v;
  });
  const plan = getBudgetCardBudget(); // budget-card.js
  let text = "봉투 합계 " + formatManwon(total);
  if (plan > 0) {
    const diff = plan - total;
    text += " · 카드 예산 " + formatManwon(plan) + (diff >= 0 ? " 중 " + formatManwon(diff) + " 남음" : "보다 " + formatManwon(-diff) + " 많음");
  }
  budgetEnvFormHint.textContent = text;
}

function renderBudgetEnv() {
  const month = budgetCardMonth || getBudgetThisMonth(); // budget-card.js, budget.js
  const rows = getBudgetEnvMonth(month);
  budgetEnvList.innerHTML = "";
  if (rows.length === 0) {
    budgetEnvSummary.textContent = "분류마다 한 달에 쓸 돈을 봉투에 담아 두면, 남은 돈을 한눈에 볼 수 있어요. 아래에서 봉투 금액을 정해 보세요.";
    budgetEnvSummary.className = "budget-note";
    budgetEnvFormBox.open = true;
    return;
  }

  const over = rows.filter(function (r) {
    return r.left < 0;
  });
  const leftTotal = rows.reduce(function (sum, r) {
    return sum + r.left;
  }, 0);
  budgetEnvSummary.textContent =
    "봉투 " + rows.length + "개 중 " + (over.length === 0 ? "넘친 봉투 없음 👍" : over.length + "개 넘침 (" + over.map(function (r) { return r.cat.name; }).join(", ") + ")") +
    " · 모두 합쳐 " + (leftTotal >= 0 ? formatManwon(leftTotal) + " 남음" : formatManwon(-leftTotal) + " 넘침");
  budgetEnvSummary.className = "budget-note" + (over.length > 0 ? " warn" : "");

  rows.forEach(function (r) {
    const li = document.createElement("li");
    li.className = "env-item" + (r.left < 0 ? " env-over" : "");
    const head = document.createElement("div");
    head.className = "env-head";
    const swatch = document.createElement("span");
    swatch.className = "alloc-swatch";
    swatch.style.background = r.cat.color;
    const name = document.createElement("span");
    name.className = "env-name";
    name.textContent = r.cat.name;
    const left = document.createElement("strong");
    left.className = "env-left";
    left.textContent = r.left >= 0 ? formatManwon(r.left) + " 남음" : formatManwon(-r.left) + " 넘침";
    head.append(swatch, name, left);

    const bar = document.createElement("div");
    bar.className = "btc-progress env-bar";
    bar.setAttribute("aria-hidden", "true");
    const fill = document.createElement("div");
    fill.className = "btc-progress-fill" + (r.left < 0 ? " card-over" : "");
    const ratio = r.available > 0 ? r.spent / r.available : r.spent > 0 ? 1 : 0;
    fill.style.width = Math.min(100, ratio * 100).toFixed(1) + "%";
    if (r.left >= 0) fill.style.background = r.cat.color;
    bar.appendChild(fill);

    const sub = document.createElement("p");
    sub.className = "env-sub";
    let subText = formatManwon(r.spent) + " 씀 / " + formatManwon(r.available);
    if (r.carry !== 0) subText += " (봉투 " + formatManwon(r.amount) + (r.carry > 0 ? " + 지난달 남은 " + formatManwon(r.carry) : " − 지난달 넘친 " + formatManwon(-r.carry)) + ")";
    sub.textContent = subText;
    li.append(head, bar, sub);
    budgetEnvList.appendChild(li);
  });

  // 봉투를 안 정한 분류에 쓴 돈
  const data = getBudgetCardMonth(month);
  const loose = BUDGET_CARD_CATS.filter(function (cat) {
    return !(budgetEnv.amounts[cat.key] > 0) && data.byCat[cat.key] > 0;
  });
  if (loose.length > 0) {
    const li = document.createElement("li");
    li.className = "env-loose";
    li.textContent = "봉투 없는 분류에 쓴 돈: " + loose.map(function (cat) {
      return cat.name + " " + formatManwon(data.byCat[cat.key]);
    }).join(", ");
    budgetEnvList.appendChild(li);
  }
}

budgetEnvForm.addEventListener("submit", function (event) {
  event.preventDefault();
  const amounts = {};
  let bad = false;
  budgetEnvInputs.querySelectorAll("[data-env-cat]").forEach(function (input) {
    if (input.value.trim() === "") return;
    const v = Number(input.value);
    if (!(v >= 0) || v > 1000000000) bad = true;
    else if (v > 0) amounts[input.dataset.envCat] = v;
  });
  if (bad) {
    alert("봉투 금액은 0 이상으로 넣어 주세요.");
    return;
  }
  const hadAny = Object.keys(budgetEnv.amounts).length > 0;
  budgetEnv.amounts = amounts;
  budgetEnv.rollover = budgetEnvRollover.checked;
  // 처음 정하는 달부터 넘기기를 셈 (보고 있는 달이 더 이르면 그 달부터)
  if (!hadAny || !budgetEnv.since) {
    const month = budgetCardMonth || getBudgetThisMonth();
    budgetEnv.since = month < getBudgetThisMonth() ? month : getBudgetThisMonth();
  }
  if (Object.keys(amounts).length === 0) budgetEnv.since = "";
  saveBudgetEnv();
  budgetEnvFormBox.open = false;
  renderBudgetEnv();
});

budgetEnvRollover.addEventListener("change", function () {
  budgetEnv.rollover = budgetEnvRollover.checked;
  saveBudgetEnv();
  renderBudgetEnv();
});

// 카드 내역·분류·예산이 바뀌거나, 백업을 불러오면 다시
document.addEventListener("data-saved", function (event) {
  if (event.detail.key === BUDGET_ENV_KEY) {
    budgetEnv = loadBudgetEnv();
    fillBudgetEnvInputs();
    renderBudgetEnv();
  } else if (event.detail.key === BUDGET_CARD_KEY || event.detail.key === BUDGET_STORAGE_KEY) {
    updateBudgetEnvFormHint();
    renderBudgetEnv();
  }
});

buildBudgetEnvInputs();
fillBudgetEnvInputs();
renderBudgetEnv();
