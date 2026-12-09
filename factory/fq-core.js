// =============================================
// 생산·품질 대시보드 — 계산 엔진 (화면과 상관없는 부분)
// - 엑셀(trap-qc-template.xlsx와 같은 모양) 읽기 / 내보내기 (SheetJS를 그때만 불러옴)
// - 수율·OEE, X̄-R 관리도 + 관리도 규칙(Western Electric), Cp·Cpk, 파레토, PM·MTBF, 알림, 주간 보고서
// - 가짜 데이터 만들기 (공부용, 늘 같은 모양이 나오게 씨앗 고정)
// 계산식은 엑셀 템플릿(make_template.py)과 같게 맞춤 → 숫자가 엑셀과 같아야 함
// 전역 이름은 FQ 하나만 씀
// =============================================

const FQ = (function () {
  const SHEETJS = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
  const STORE = "fq-data"; // 이 기기에만 저장 (회사 데이터가 밖으로 나가지 않게)
  // 관리도 계수 (군 크기 5) — 출처: Montgomery, Introduction to Statistical Quality Control, 부록 VI
  const COEF = { 2: [1.88, 0, 3.267, 1.128], 3: [1.023, 0, 2.574, 1.693], 4: [0.729, 0, 2.282, 2.059], 5: [0.577, 0, 2.114, 2.326], 6: [0.483, 0, 2.004, 2.534] };
  const COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];

  // ---------------------------------------------
  // 날짜 도구 ("2026-12-04" 글자로 다룸)
  // ---------------------------------------------
  function ymd(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseDay(text) {
    const p = String(text).split("-").map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function addDays(text, n) {
    const d = parseDay(text);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }
  function diffDays(a, b) {
    return Math.round((parseDay(a) - parseDay(b)) / 86400000);
  }
  function mondayOf(text) {
    const d = parseDay(text);
    const wd = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - wd);
    return ymd(d);
  }
  // 엑셀 날짜(일련번호·글자·Date) → "YYYY-MM-DD"
  function toDay(v) {
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number" && isFinite(v)) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    if (v instanceof Date) return ymd(v);
    const m = String(v).trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    return m ? m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0") : "";
  }
  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, ""));
    return isFinite(n) ? n : null;
  }
  function text(v) {
    return v === null || v === undefined ? "" : String(v).trim();
  }

  // ---------------------------------------------
  // 저장
  // ---------------------------------------------
  function load() {
    try {
      const d = JSON.parse(localStorage.getItem(STORE));
      return d && Array.isArray(d.prod) ? d : null;
    } catch (e) {
      return null;
    }
  }
  function save(data) {
    localStorage.setItem(STORE, JSON.stringify(data));
  }
  function clear() {
    localStorage.removeItem(STORE);
  }

  // ---------------------------------------------
  // 가짜 데이터 (make_template.py의 make_fake와 같은 모양)
  // ---------------------------------------------
  function baseInfo() {
    return {
      equip: [
        { code: "EQ-W1", name: "용접기 1호", proc: "용접", planMin: 480, ct: 6, pmDays: 30 },
        { code: "EQ-W2", name: "용접기 2호", proc: "용접", planMin: 480, ct: 6, pmDays: 30 },
        { code: "EQ-A1", name: "조립대 1호", proc: "조립", planMin: 480, ct: 8, pmDays: 90 },
        { code: "EQ-L1", name: "He 누설검사기", proc: "검사", planMin: 480, ct: 5, pmDays: 14 },
      ],
      items: [
        { code: "F-OD", name: "플랜지 외경", unit: "mm", lsl: 99.8, target: 100, usl: 100.2 },
        { code: "BEAD", name: "용접 비드 높이", unit: "mm", lsl: 1, target: 1.5, usl: 2 },
        { code: "FLAT", name: "플랜지 평면도", unit: "mm", lsl: null, target: 0, usl: 0.05 },
      ],
      types: ["용접 기공", "He 누설", "치수 불량", "외관 스크래치", "이물", "조립 불량"],
      targets: { yield: 0.95, oee: 0.8 },
    };
  }

  function makeFake(endDay, weeks, seed) {
    let s = seed || 7;
    const rnd = function () {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    const gauss = function (m, sd) {
      const u = Math.max(rnd(), 1e-9);
      return m + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
    };
    const pick = function (list) {
      return list[Math.floor(rnd() * list.length)];
    };
    const info = baseInfo();
    const plans = { "EQ-W1": 76, "EQ-W2": 76, "EQ-A1": 57, "EQ-L1": 91 };
    // 끝 날짜: 주말이면 그 전 금요일
    let end = endDay || ymd(new Date());
    while ([0, 6].indexOf(parseDay(end).getDay()) >= 0) end = addDays(end, -1);
    const days = [];
    for (let d = addDays(end, -(weeks || 8) * 7 + 1); d <= end; d = addDays(d, 1)) {
      if ([0, 6].indexOf(parseDay(d).getDay()) < 0) days.push(d);
    }
    const prod = [], insp = [], defects = [], maint = [], fails = [];
    const weights = {
      용접: [["용접 기공", 6], ["치수 불량", 2], ["외관 스크래치", 1], ["이물", 1]],
      조립: [["조립 불량", 5], ["치수 불량", 2], ["외관 스크래치", 2], ["이물", 1]],
      검사: [["He 누설", 8], ["외관 스크래치", 1], ["이물", 1]],
    };
    const causes = { "용접 기공": "보호가스 유량 부족 의심", "He 누설": "용접부 미세 기공", "치수 불량": "지그 마모", "조립 불량": "체결 토크 누락", "외관 스크래치": "취급 부주의", 이물: "세척 불충분" };
    days.forEach(function (day, di) {
      const late = di >= days.length - 8;
      info.equip.forEach(function (eq) {
        let down = pick([0, 0, 10, 15, 20, 30]);
        let reason = down ? pick(["자재 대기", "지그 교체", "품질 점검", "청소·정리", "교육"]) : "";
        if (rnd() < (eq.code === "EQ-W2" && late ? 0.12 : 0.03)) {
          down = pick([90, 120, 150]);
          reason = "고장";
          fails.push({ date: day, eq: eq.code, stop: down });
        }
        const cap = Math.floor((eq.planMin - down) / eq.ct);
        const made = Math.max(0, Math.min(cap, Math.floor(plans[eq.code] * (0.86 + rnd() * 0.17))));
        let rate = 0.02 + (rnd() * 0.025 - 0.01);
        if (eq.code === "EQ-W2" && late) rate += 0.05;
        if (eq.code === "EQ-L1") rate = 0.015 + rnd() * 0.02;
        const bad = Math.round(made * rate);
        prod.push({ date: day, eq: eq.code, product: pick(["TRAP-200", "TRAP-300"]), plan: plans[eq.code], made: made, bad: bad, down: down, reason: reason });
        let left = bad;
        const w = weights[eq.proc];
        const total = w.reduce(function (a, b) { return a + b[1]; }, 0);
        while (left > 0) {
          let x = rnd() * total;
          let kind = w[0][0];
          for (const pair of w) {
            if ((x -= pair[1]) < 0) { kind = pair[0]; break; }
          }
          const q = Math.min(left, 1 + Math.floor(rnd() * 3));
          defects.push({ date: day, lot: "L" + day.slice(2).replace(/-/g, "") + "-" + eq.code.slice(-2), eq: eq.code, type: kind, qty: q, cause: rnd() < 0.6 ? causes[kind] : "", action: "", status: diffDays(end, day) > 5 ? "완료" : "진행" });
          left -= q;
        }
      });
      const lot = "L" + day.slice(2).replace(/-/g, "") + "-01";
      info.items.forEach(function (it) {
        const x = [];
        for (let k = 0; k < 5; k++) {
          if (it.code === "F-OD") x.push(gauss(100, 0.045));
          else if (it.code === "BEAD") x.push(gauss(1.5 + (late ? 0.16 : 0), 0.09));
          else x.push(Math.abs(gauss(0.018, 0.007)));
        }
        insp.push({ date: day, lot: lot, item: it.code, x: x.map(function (v) { return Math.round(v * 1000) / 1000; }) });
      });
    });
    info.equip.forEach(function (eq) {
      let d = addDays(days[0], -Math.floor(rnd() * eq.pmDays));
      const last = eq.code === "EQ-L1" ? addDays(end, -20) : end;
      while (d <= last) {
        maint.push({ date: d, eq: eq.code, kind: "PM", desc: "정기 점검 (주기 " + eq.pmDays + "일)", stop: 60, who: "보전팀" });
        d = addDays(d, eq.pmDays);
      }
    });
    fails.forEach(function (f) {
      maint.push({ date: f.date, eq: f.eq, kind: "고장", desc: f.eq.indexOf("EQ-W") === 0 ? "와이어 송급 불량 수리" : "센서 교체", stop: f.stop, who: "보전팀" });
    });
    maint.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return Object.assign(info, { prod: prod, insp: insp, defects: defects, maint: maint, source: "가짜 데이터 (" + days[0] + " ~ " + end + ")", savedAt: Date.now() });
  }

  // ---------------------------------------------
  // 엑셀 읽기 / 내보내기
  // ---------------------------------------------
  let sheetJsPromise = null;
  function loadSheetJs() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!sheetJsPromise) {
      sheetJsPromise = new Promise(function (resolve, reject) {
        const tag = document.createElement("script");
        tag.src = SHEETJS;
        tag.onload = function () { resolve(window.XLSX); };
        tag.onerror = function () {
          sheetJsPromise = null;
          reject(new Error("엑셀 읽기 도구를 불러오지 못했어요 (인터넷 연결 확인)"));
        };
        document.head.appendChild(tag);
      });
    }
    return sheetJsPromise;
  }

  // 시트 → 줄 목록(칸 배열)
  function rowsOf(XLSX, wb, name) {
    const ws = wb.Sheets[name];
    return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true }) : null;
  }
  // 표 머리글(예: "설비코드")을 찾아 그 아래 줄들을 읽음 (첫 칸이 빌 때까지)
  function readBlock(rows, headName, width) {
    for (let r = 0; r < Math.min(rows.length, 30); r++) {
      const row = rows[r] || [];
      const c = row.findIndex(function (v) { return text(v) === headName; });
      if (c < 0) continue;
      const out = [];
      for (let k = r + 1; k < rows.length; k++) {
        const line = rows[k] || [];
        if (text(line[c]) === "") break;
        out.push(line.slice(c, c + width));
      }
      return out;
    }
    return [];
  }
  // 데이터 시트: 첫 줄 머리글 이름으로 칸을 찾음
  function readTable(rows, names) {
    if (!rows || !rows.length) return [];
    const header = (rows[0] || []).map(text);
    const idx = names.map(function (n) { return header.indexOf(n); });
    const out = [];
    for (let r = 1; r < rows.length; r++) {
      const row = rows[r] || [];
      if (idx[0] < 0 || text(row[idx[0]]) === "") continue;
      out.push(idx.map(function (i) { return i >= 0 ? row[i] : null; }));
    }
    return out;
  }

  function parseWorkbook(XLSX, wb, fileName) {
    const base = rowsOf(XLSX, wb, "기준정보");
    const prodRows = rowsOf(XLSX, wb, "생산일보");
    if (!base || !prodRows) throw new Error("'기준정보'와 '생산일보' 시트가 있는 파일이어야 해요 (템플릿 모양)");
    const data = { equip: [], items: [], types: [], targets: { yield: 0.95, oee: 0.85 }, prod: [], insp: [], defects: [], maint: [] };
    data.equip = readBlock(base, "설비코드", 6).map(function (r) {
      return { code: text(r[0]), name: text(r[1]), proc: text(r[2]), planMin: num(r[3]) || 480, ct: num(r[4]) || 0, pmDays: num(r[5]) || 0 };
    });
    data.items = readBlock(base, "항목코드", 6).map(function (r) {
      return { code: text(r[0]), name: text(r[1]), unit: text(r[2]), lsl: num(r[3]), target: num(r[4]), usl: num(r[5]) };
    });
    data.types = readBlock(base, "불량 유형", 1).map(function (r) { return text(r[0]); });
    readBlock(base, "목표·계수", 2).forEach(function (r) {
      if (text(r[0]) === "수율 목표" && num(r[1]) !== null) data.targets.yield = num(r[1]);
      if (text(r[0]) === "OEE 목표" && num(r[1]) !== null) data.targets.oee = num(r[1]);
    });
    data.prod = readTable(prodRows, ["일자", "설비코드", "품목", "계획수량", "생산수량", "불량수량", "비가동(분)", "비가동사유"])
      .map(function (r) {
        return { date: toDay(r[0]), eq: text(r[1]), product: text(r[2]), plan: num(r[3]) || 0, made: num(r[4]) || 0, bad: num(r[5]) || 0, down: num(r[6]) || 0, reason: text(r[7]) };
      })
      .filter(function (r) { return r.date && r.eq; });
    data.insp = readTable(rowsOf(XLSX, wb, "검사기록"), ["일자", "로트번호", "항목코드", "x1", "x2", "x3", "x4", "x5"])
      .map(function (r) {
        return { date: toDay(r[0]), lot: text(r[1]), item: text(r[2]), x: r.slice(3, 8).map(num).filter(function (v) { return v !== null; }) };
      })
      .filter(function (r) { return r.date && r.item && r.x.length >= 2; });
    data.defects = readTable(rowsOf(XLSX, wb, "불량기록"), ["일자", "로트번호", "설비코드", "불량유형", "수량", "원인", "조치", "상태"])
      .map(function (r) {
        return { date: toDay(r[0]), lot: text(r[1]), eq: text(r[2]), type: text(r[3]), qty: num(r[4]) || 0, cause: text(r[5]), action: text(r[6]), status: text(r[7]) };
      })
      .filter(function (r) { return r.date && r.type; });
    data.maint = readTable(rowsOf(XLSX, wb, "설비보전"), ["작업일", "설비코드", "구분", "내용", "정지시간(분)", "담당"])
      .map(function (r) {
        return { date: toDay(r[0]), eq: text(r[1]), kind: text(r[2]), desc: text(r[3]), stop: num(r[4]) || 0, who: text(r[5]) };
      })
      .filter(function (r) { return r.date && r.eq; });
    if (data.equip.length === 0) throw new Error("기준정보에서 설비 목록(설비코드 표)을 찾지 못했어요");
    data.source = fileName || "엑셀 파일";
    data.savedAt = Date.now();
    return data;
  }

  async function readFile(file) {
    const XLSX = await loadSheetJs();
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: "array" });
    return parseWorkbook(XLSX, wb, file.name);
  }

  // 지금 데이터를 템플릿과 같은 칸 위치로 내보냄 (값만, 수식·차트는 템플릿에 붙여 넣어 쓰기)
  async function exportWorkbook(data) {
    const XLSX = await loadSheetJs();
    const wb = XLSX.utils.book_new();
    const base = [["기준정보 (웹 대시보드에서 내보냄 — 템플릿의 같은 칸에 붙여 넣으면 수식이 계산돼요)"], [],
      ["설비코드", "설비명", "공정", "계획가동(분/일)", "표준CT(분/개)", "PM주기(일)", null, "항목코드", "항목명", "단위", "하한(LSL)", "목표", "상한(USL)", null, "불량 유형", null, "목표·계수", "값"]];
    for (let i = 0; i < 10; i++) {
      const e = data.equip[i], it = data.items[i];
      const row = e ? [e.code, e.name, e.proc, e.planMin, e.ct, e.pmDays] : [null, null, null, null, null, null];
      row.push(null);
      row.push.apply(row, it ? [it.code, it.name, it.unit, it.lsl, it.target, it.usl] : [null, null, null, null, null, null]);
      row.push(null, data.types[i] || null, null);
      if (i === 0) row.push("수율 목표", data.targets.yield);
      else if (i === 1) row.push("OEE 목표", data.targets.oee);
      base.push(row);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(base), "기준정보");
    const sheet = function (name, head, rows) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head].concat(rows)), name);
    };
    sheet("생산일보", ["일자", "설비코드", "품목", "계획수량", "생산수량", "불량수량", "비가동(분)", "비가동사유"], data.prod.map(function (r) { return [r.date, r.eq, r.product, r.plan, r.made, r.bad, r.down, r.reason]; }));
    sheet("검사기록", ["일자", "로트번호", "항목코드", "x1", "x2", "x3", "x4", "x5"], data.insp.map(function (r) { return [r.date, r.lot, r.item].concat(r.x); }));
    sheet("불량기록", ["일자", "로트번호", "설비코드", "불량유형", "수량", "원인", "조치", "상태"], data.defects.map(function (r) { return [r.date, r.lot, r.eq, r.type, r.qty, r.cause, r.action, r.status]; }));
    sheet("설비보전", ["작업일", "설비코드", "구분", "내용", "정지시간(분)", "담당"], data.maint.map(function (r) { return [r.date, r.eq, r.kind, r.desc, r.stop, r.who]; }));
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }

  // ---------------------------------------------
  // 생산 계산 (엑셀 생산일보의 자동 칸과 같은 식)
  // ---------------------------------------------
  function equipOf(data, code) {
    return data.equip.find(function (e) { return e.code === code; }) || { code: code, name: code, planMin: 480, ct: 0, pmDays: 0 };
  }
  function prodMetrics(data, r) {
    const eq = equipOf(data, r.eq);
    const good = r.made - r.bad;
    const run = eq.planMin - r.down;
    const avail = eq.planMin > 0 ? run / eq.planMin : 0;
    const perf = run > 0 ? Math.min(1, (r.made * eq.ct) / run) : 0;
    const yld = r.made > 0 ? good / r.made : null;
    const oee = r.made > 0 ? avail * perf * yld : 0;
    return { good: good, achieve: r.plan > 0 ? r.made / r.plan : null, yield: yld, run: run, avail: avail, perf: perf, oee: oee };
  }
  function inRange(r, range) {
    return (!range || ((!range.from || r.date >= range.from) && (!range.to || r.date <= range.to)));
  }
  function lastDay(data) {
    let last = "";
    ["prod", "insp", "defects"].forEach(function (k) {
      data[k].forEach(function (r) { if (r.date > last) last = r.date; });
    });
    return last;
  }
  function firstDay(data) {
    let first = "9999";
    data.prod.forEach(function (r) { if (r.date < first) first = r.date; });
    return first === "9999" ? "" : first;
  }
  // 기간 요약 + 설비별
  function summary(data, range) {
    const rows = data.prod.filter(function (r) { return inRange(r, range); });
    const t = { plan: 0, made: 0, bad: 0, down: 0, oeeSum: 0, n: 0, days: {} };
    const byEq = {};
    rows.forEach(function (r) {
      const m = prodMetrics(data, r);
      t.plan += r.plan; t.made += r.made; t.bad += r.bad; t.down += r.down; t.oeeSum += m.oee; t.n += 1; t.days[r.date] = true;
      const e = byEq[r.eq] || (byEq[r.eq] = { code: r.eq, plan: 0, made: 0, bad: 0, down: 0, oeeSum: 0, n: 0 });
      e.plan += r.plan; e.made += r.made; e.bad += r.bad; e.down += r.down; e.oeeSum += m.oee; e.n += 1;
    });
    const fin = function (o) {
      o.good = o.made - o.bad;
      o.achieve = o.plan > 0 ? o.made / o.plan : null;
      o.yield = o.made > 0 ? o.good / o.made : null;
      o.oee = o.n > 0 ? o.oeeSum / o.n : null; // 엑셀 대시보드와 같게 하루·설비 OEE의 평균
      return o;
    };
    fin(t);
    t.dayCount = Object.keys(t.days).length;
    t.byEq = data.equip.map(function (e) { return byEq[e.code] ? fin(byEq[e.code]) : null; }).filter(Boolean);
    const fails = data.maint.filter(function (m) { return m.kind === "고장" && inRange(m, range); });
    t.byEq.forEach(function (e) {
      e.fails = fails.filter(function (m) { return m.eq === e.code; }).length;
    });
    return t;
  }
  // 날짜별 (그래프용): [{ date, yield, oee, made }]
  function daily(data, range) {
    const map = {};
    data.prod.filter(function (r) { return inRange(r, range); }).forEach(function (r) {
      const m = prodMetrics(data, r);
      const d = map[r.date] || (map[r.date] = { date: r.date, made: 0, bad: 0, oeeSum: 0, n: 0 });
      d.made += r.made; d.bad += r.bad; d.oeeSum += m.oee; d.n += 1;
    });
    return Object.keys(map).sort().map(function (k) {
      const d = map[k];
      return { date: k, made: d.made, yield: d.made > 0 ? (d.made - d.bad) / d.made : null, oee: d.oeeSum / d.n };
    });
  }
  // 비가동 사유별 합계 (많은 순)
  function downtime(data, range) {
    const map = {};
    data.prod.filter(function (r) { return inRange(r, range) && r.down > 0; }).forEach(function (r) {
      const k = r.reason || "사유 없음";
      map[k] = (map[k] || 0) + r.down;
    });
    return Object.keys(map).map(function (k) { return { reason: k, minutes: map[k] }; }).sort(function (a, b) { return b.minutes - a.minutes; });
  }

  // ---------------------------------------------
  // 관리도 (X̄-R) + 규칙 + 공정능력
  // ---------------------------------------------
  const RULES = {
    1: "관리한계(3σ) 밖",
    2: "연속 3점 중 2점이 2σ 밖 (같은 쪽)",
    3: "연속 5점 중 4점이 1σ 밖 (같은 쪽)",
    4: "연속 8점이 중심선 한쪽",
    5: "범위(R)가 관리한계 밖 — 산포가 커짐",
  };
  function spc(data, itemCode) {
    const item = data.items.find(function (i) { return i.code === itemCode; });
    const groups = data.insp.filter(function (r) { return r.item === itemCode; })
      .slice()
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.lot < b.lot ? -1 : a.lot > b.lot ? 1 : 0; })
      .map(function (r) {
        const sum = r.x.reduce(function (a, b) { return a + b; }, 0);
        return { date: r.date, lot: r.lot, x: r.x, xbar: sum / r.x.length, r: Math.max.apply(null, r.x) - Math.min.apply(null, r.x), n: r.x.length };
      });
    if (!item || groups.length === 0) return { item: item, groups: groups, ok: false };
    const n = Math.round(groups.reduce(function (a, g) { return a + g.n; }, 0) / groups.length);
    const c = COEF[n] || COEF[5];
    const cl = groups.reduce(function (a, g) { return a + g.xbar; }, 0) / groups.length;
    const rbar = groups.reduce(function (a, g) { return a + g.r; }, 0) / groups.length;
    const ucl = cl + c[0] * rbar, lcl = cl - c[0] * rbar;
    const sigma = rbar / c[3];
    const sx = (ucl - cl) / 3; // X̄의 1σ (규칙 2·3에 씀)
    const res = { item: item, groups: groups, ok: true, n: n, cl: cl, rbar: rbar, ucl: ucl, lcl: lcl, uclR: c[2] * rbar, lclR: c[1] * rbar, sigma: sigma, sx: sx };
    const hasL = item.lsl !== null && item.lsl !== undefined, hasU = item.usl !== null && item.usl !== undefined;
    res.cp = hasL && hasU && sigma > 0 ? (item.usl - item.lsl) / (6 * sigma) : null;
    res.cpk = sigma > 0 ? (hasL && hasU ? Math.min(item.usl - cl, cl - item.lsl) / (3 * sigma) : hasU ? (item.usl - cl) / (3 * sigma) : hasL ? (cl - item.lsl) / (3 * sigma) : null) : null;
    res.grade = res.cpk === null ? "" : res.cpk >= 1.33 ? "충분" : res.cpk >= 1 ? "보통" : "부족";
    // 규칙 검사: 점마다 어긴 규칙 번호 목록
    const z = groups.map(function (g) { return (g.xbar - cl) / sx; });
    groups.forEach(function (g, i) {
      const hit = [];
      if (g.xbar > ucl || g.xbar < lcl) hit.push(1);
      [1, -1].forEach(function (side) {
        if (i >= 2 && z[i] * side > 2) {
          const cnt = [z[i - 2], z[i - 1], z[i]].filter(function (v) { return v * side > 2; }).length;
          if (cnt >= 2 && hit.indexOf(1) < 0) hit.push(2);
        }
        if (i >= 4 && z[i] * side > 1) {
          const cnt = z.slice(i - 4, i + 1).filter(function (v) { return v * side > 1; }).length;
          if (cnt >= 4) hit.push(3);
        }
        if (i >= 7 && z.slice(i - 7, i + 1).every(function (v) { return v * side > 0; })) hit.push(4);
      });
      if (g.r > res.uclR) hit.push(5);
      g.rules = hit.filter(function (v, k, a) { return a.indexOf(v) === k; }).sort();
      g.spec = g.x.some(function (v) { return (hasL && v < item.lsl) || (hasU && v > item.usl); });
    });
    res.violations = groups.filter(function (g) { return g.rules.length > 0; });
    res.specOut = groups.filter(function (g) { return g.spec; });
    return res;
  }

  // ---------------------------------------------
  // 불량 파레토
  // ---------------------------------------------
  function pareto(data, range) {
    const map = {};
    let total = 0;
    data.defects.filter(function (r) { return inRange(r, range); }).forEach(function (r) {
      map[r.type] = (map[r.type] || 0) + r.qty;
      total += r.qty;
    });
    let cum = 0;
    return Object.keys(map)
      .map(function (k) { return { type: k, qty: map[k] }; })
      .sort(function (a, b) { return b.qty - a.qty || data.types.indexOf(a.type) - data.types.indexOf(b.type); })
      .map(function (row) {
        cum += row.qty;
        row.share = total ? row.qty / total : 0;
        row.cum = total ? cum / total : 0;
        return row;
      });
  }

  // ---------------------------------------------
  // 설비 보전: 다음 PM, MTBF·MTTR
  // ---------------------------------------------
  function maintenance(data, today) {
    const day = today || ymd(new Date());
    return data.equip.map(function (eq) {
      const logs = data.maint.filter(function (m) { return m.eq === eq.code; });
      const pms = logs.filter(function (m) { return m.kind === "PM"; }).map(function (m) { return m.date; }).sort();
      const lastPm = pms.length ? pms[pms.length - 1] : "";
      const nextPm = lastPm && eq.pmDays ? addDays(lastPm, eq.pmDays) : "";
      const left = nextPm ? diffDays(nextPm, day) : null;
      const fails = logs.filter(function (m) { return m.kind === "고장"; });
      const runMin = data.prod.filter(function (r) { return r.eq === eq.code; }).reduce(function (a, r) { return a + (eq.planMin - r.down); }, 0);
      const stop = fails.reduce(function (a, m) { return a + m.stop; }, 0);
      return {
        code: eq.code, name: eq.name, pmDays: eq.pmDays, lastPm: lastPm, nextPm: nextPm, left: left,
        status: left === null ? "기록 없음" : left < 0 ? "지남" : left <= 7 ? "임박" : "정상",
        fails: fails.length, runMin: runMin, mtbf: fails.length ? runMin / fails.length / 60 : null, mttr: fails.length ? stop / fails.length : null,
      };
    });
  }

  // ---------------------------------------------
  // 알림: 지금 챙겨야 할 것 (심각한 것부터)
  // ---------------------------------------------
  function alerts(data, today) {
    const out = [];
    const end = lastDay(data);
    if (!end) return out;
    const recent = { from: addDays(end, -13), to: end }; // 최근 2주
    data.items.forEach(function (it) {
      const s = spc(data, it.code);
      if (!s.ok) return;
      const specOut = s.specOut.filter(function (g) { return inRange(g, recent); });
      if (specOut.length) out.push({ level: 3, area: "품질", text: it.name + ": 규격 이탈 " + specOut.length + "로트 (" + specOut.map(function (g) { return g.lot; }).slice(-3).join(", ") + ")", go: "quality:" + it.code });
      const v = s.violations.filter(function (g) { return inRange(g, recent); });
      if (v.length) {
        const rules = [];
        v.forEach(function (g) { g.rules.forEach(function (r) { if (rules.indexOf(r) < 0) rules.push(r); }); });
        out.push({ level: rules.indexOf(1) >= 0 ? 3 : 2, area: "품질", text: it.name + ": 관리도 이상 신호 " + v.length + "점 — " + rules.sort().map(function (r) { return RULES[r]; }).join(" · "), go: "quality:" + it.code });
      }
      if (s.cpk !== null && s.cpk < 1) out.push({ level: 2, area: "품질", text: it.name + ": 공정능력 부족 (Cpk " + s.cpk.toFixed(2) + ")", go: "quality:" + it.code });
    });
    maintenance(data, today).forEach(function (m) {
      if (m.status === "지남") out.push({ level: 3, area: "설비", text: m.name + ": PM이 " + -m.left + "일 지났어요 (예정 " + m.nextPm + ")", go: "equip" });
      else if (m.status === "임박") out.push({ level: 1, area: "설비", text: m.name + ": PM " + (m.left === 0 ? "오늘" : m.left + "일 뒤") + " (" + m.nextPm + ")", go: "equip" });
    });
    const week = { from: addDays(end, -6), to: end };
    const prev = { from: addDays(end, -13), to: addDays(end, -7) };
    const now = summary(data, week);
    now.byEq.forEach(function (e) {
      if (e.yield !== null && e.yield < data.targets.yield - 1e-9) out.push({ level: 2, area: "생산", text: equipOf(data, e.code).name + ": 최근 1주 수율 " + pct(e.yield) + " (목표 " + pct(data.targets.yield, 0) + ")", go: "prod" });
      if (e.fails >= 2) out.push({ level: 2, area: "설비", text: equipOf(data, e.code).name + ": 최근 1주 고장 " + e.fails + "번", go: "equip" });
    });
    if (now.oee !== null && now.oee < data.targets.oee - 1e-9) out.push({ level: 1, area: "생산", text: "최근 1주 평균 OEE " + pct(now.oee) + " (목표 " + pct(data.targets.oee, 0) + ")", go: "prod" });
    const badNow = data.defects.filter(function (r) { return inRange(r, week); }).reduce(function (a, r) { return a + r.qty; }, 0);
    const badPrev = data.defects.filter(function (r) { return inRange(r, prev); }).reduce(function (a, r) { return a + r.qty; }, 0);
    if (badPrev > 0 && badNow > badPrev * 1.3 && badNow - badPrev >= 5) out.push({ level: 2, area: "불량", text: "불량이 지난주보다 " + Math.round((badNow / badPrev - 1) * 100) + "% 늘었어요 (" + badPrev + " → " + badNow + "개)", go: "defect" });
    const open = data.defects.filter(function (r) { return r.status === "진행"; }).length;
    if (open > 0) out.push({ level: 1, area: "불량", text: "조치 중인 불량 " + open + "건", go: "defect" });
    return out.sort(function (a, b) { return b.level - a.level; });
  }

  // ---------------------------------------------
  // 주간 보고서 (월~일)
  // ---------------------------------------------
  function weeks(data) {
    const set = {};
    data.prod.forEach(function (r) { set[mondayOf(r.date)] = true; });
    return Object.keys(set).sort().reverse();
  }
  function report(data, monday, today) {
    const range = { from: monday, to: addDays(monday, 6) };
    const prevRange = { from: addDays(monday, -7), to: addDays(monday, -1) };
    const s = summary(data, range);
    const p = summary(data, prevRange);
    const quality = data.items.map(function (it) {
      const q = spc(data, it.code);
      if (!q.ok) return { item: it, ok: false };
      const inWeek = q.groups.filter(function (g) { return inRange(g, range); });
      return { item: it, ok: true, cpk: q.cpk, grade: q.grade, lots: inWeek.length, signals: inWeek.filter(function (g) { return g.rules.length; }).length, specOut: inWeek.filter(function (g) { return g.spec; }).length };
    });
    const par = pareto(data, range);
    const maint = maintenance(data, today);
    const fixes = data.maint.filter(function (m) { return m.kind === "고장" && inRange(m, range); });
    // 다음 주 할 일: 숫자에서 자동으로
    const todo = [];
    s.byEq.forEach(function (e) {
      if (e.yield !== null && e.yield < data.targets.yield - 1e-9) todo.push(equipOf(data, e.code).name + " 수율 개선 (지금 " + pct(e.yield) + ")" + (par[0] ? " — 주요 불량 '" + par[0].type + "' 원인 확인" : ""));
    });
    quality.forEach(function (q) {
      if (q.ok && q.signals > 0) todo.push(q.item.name + " 관리도 이상 " + q.signals + "점 — 4M(사람·설비·자재·방법) 변경점 확인");
      if (q.ok && q.cpk !== null && q.cpk < 1.33) todo.push(q.item.name + " 공정능력 향상 (Cpk " + q.cpk.toFixed(2) + ")");
    });
    maint.forEach(function (m) {
      if (m.status === "지남" || (m.status === "임박" && m.left <= 7)) todo.push(m.name + " PM " + (m.status === "지남" ? "즉시 실시 (" + -m.left + "일 지남)" : "예정 " + m.nextPm));
    });
    if (par[0] && todo.length < 5) todo.push("불량 1위 '" + par[0].type + "'(" + par[0].qty + "개, " + pct(par[0].share, 0) + ") 재발 방지 대책");
    return { range: range, s: s, p: p, quality: quality, pareto: par, maint: maint, fixes: fixes, todo: todo };
  }
  // 메신저에 붙여 넣기 좋은 글
  function reportText(data, rep) {
    const s = rep.s, p = rep.p;
    const diff = function (a, b) { return a === null || b === null ? "" : " (지난주 " + (a - b >= 0 ? "+" : "") + ((a - b) * 100).toFixed(1) + "%p)"; };
    const lines = [];
    lines.push("[생산·품질 주간 보고] " + rep.range.from + " ~ " + rep.range.to);
    lines.push("");
    lines.push("■ 생산");
    lines.push("- 생산 " + s.made.toLocaleString("ko-KR") + "개 / 계획 " + s.plan.toLocaleString("ko-KR") + "개 (달성률 " + pct(s.achieve) + ")");
    lines.push("- 수율 " + pct(s.yield) + diff(s.yield, p.yield) + ", 목표 " + pct(data.targets.yield, 0));
    lines.push("- 평균 OEE " + pct(s.oee) + diff(s.oee, p.oee) + ", 목표 " + pct(data.targets.oee, 0));
    lines.push("- 비가동 " + s.down.toLocaleString("ko-KR") + "분");
    lines.push("");
    lines.push("■ 품질");
    rep.quality.forEach(function (q) {
      if (!q.ok) return;
      lines.push("- " + q.item.name + ": Cpk " + (q.cpk === null ? "-" : q.cpk.toFixed(2)) + " (" + q.grade + "), 로트 " + q.lots + ", 이상 신호 " + q.signals + ", 규격 이탈 " + q.specOut);
    });
    lines.push("");
    lines.push("■ 불량 TOP 3");
    rep.pareto.slice(0, 3).forEach(function (r, i) {
      lines.push((i + 1) + ". " + r.type + " " + r.qty + "개 (" + pct(r.share, 0) + ")");
    });
    if (!rep.pareto.length) lines.push("- 없음");
    lines.push("");
    lines.push("■ 설비");
    lines.push("- 고장 " + rep.fixes.length + "건" + (rep.fixes.length ? ": " + rep.fixes.map(function (f) { return equipOf(data, f.eq).name + " " + f.stop + "분"; }).join(", ") : ""));
    rep.maint.filter(function (m) { return m.status === "지남" || m.status === "임박"; }).forEach(function (m) {
      lines.push("- " + m.name + " PM " + (m.status === "지남" ? -m.left + "일 지남" : m.left + "일 뒤"));
    });
    lines.push("");
    lines.push("■ 다음 주 할 일");
    (rep.todo.length ? rep.todo : ["특이사항 없음 — 현 상태 유지"]).forEach(function (t, i) {
      lines.push((i + 1) + ". " + t);
    });
    return lines.join("\n");
  }

  function pct(v, digits) {
    return v === null || v === undefined || !isFinite(v) ? "-" : (v * 100).toFixed(digits === undefined ? 1 : digits) + "%";
  }

  return {
    COLORS: COLORS, RULES: RULES, load: load, save: save, clear: clear, makeFake: makeFake, readFile: readFile, parseWorkbook: parseWorkbook,
    loadSheetJs: loadSheetJs, exportWorkbook: exportWorkbook, prodMetrics: prodMetrics, summary: summary, daily: daily, downtime: downtime,
    spc: spc, pareto: pareto, maintenance: maintenance, alerts: alerts, weeks: weeks, report: report, reportText: reportText,
    lastDay: lastDay, firstDay: firstDay, addDays: addDays, diffDays: diffDays, mondayOf: mondayOf, ymd: ymd, pct: pct, equipOf: equipOf,
  };
})();
