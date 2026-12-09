# -*- coding: utf-8 -*-
"""
포집장치(트랩) 생산·품질관리 엑셀 템플릿 만들기
- trap-qc-sample.xlsx  : 가짜 데이터가 들어 있는 예시 (공부용)
- trap-qc-template.xlsx: 같은 구조의 빈 템플릿 (회사 데이터용 — 채운 파일은 저장소에 올리지 않기!)

실행: python3 factory/make_template.py   (openpyxl 필요)
모든 계산은 엑셀 수식이라, 입력 칸(노란 칸)만 바꾸면 결과가 다시 계산됨.
웹 대시보드(factory/index.html)는 입력 칸만 읽고 같은 계산을 다시 함.
"""
import datetime as dt
import os
import random

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = "맑은 고딕"
ROWS = 1000  # 입력 칸 줄 수 (수식이 미리 채워져 있는 범위)
LAST = ROWS + 1

# ---------------------------------------------------------------
# 기준 정보 (가짜 공장: 트랩 용접·조립·누설검사)
# ---------------------------------------------------------------
EQUIP = [  # 코드, 이름, 공정, 계획가동(분/일), 표준CT(분/개), PM주기(일), 하루 계획수량
    ("EQ-W1", "용접기 1호", "용접", 480, 6.0, 30, 76),
    ("EQ-W2", "용접기 2호", "용접", 480, 6.0, 30, 76),
    ("EQ-A1", "조립대 1호", "조립", 480, 8.0, 90, 57),
    ("EQ-L1", "He 누설검사기", "검사", 480, 5.0, 14, 91),
]
ITEMS = [  # 코드, 이름, 단위, LSL, 목표, USL (한쪽 규격은 None)
    ("F-OD", "플랜지 외경", "mm", 99.80, 100.00, 100.20),
    ("BEAD", "용접 비드 높이", "mm", 1.00, 1.50, 2.00),
    ("FLAT", "플랜지 평면도", "mm", None, 0.00, 0.05),
]
DEFECT_TYPES = ["용접 기공", "He 누설", "치수 불량", "외관 스크래치", "이물", "조립 불량"]
DOWN_REASONS = ["자재 대기", "지그 교체", "고장", "품질 점검", "청소·정리", "교육"]
PRODUCTS = ["TRAP-200", "TRAP-300"]
TARGETS = [("수율 목표", 0.95, "0%"), ("OEE 목표", 0.80, "0%")]
# 관리도 계수 (군 크기 n=5). 출처: 표준 관리도 계수표 (Montgomery, Introduction to Statistical Quality Control, 부록 VI)
COEF = [("A2", 0.577), ("D3", 0.0), ("D4", 2.114), ("d2", 2.326)]

# 스타일
F_BASE = Font(name=FONT, size=10)
F_BOLD = Font(name=FONT, size=10, bold=True)
F_TITLE = Font(name=FONT, size=14, bold=True)
F_HEAD = Font(name=FONT, size=10, bold=True, color="FFFFFF")
F_INPUT = Font(name=FONT, size=10, color="0000FF")
F_NOTE = Font(name=FONT, size=9, color="666666")
FILL_HEAD = PatternFill("solid", fgColor="2A78D6")
FILL_CALC_HEAD = PatternFill("solid", fgColor="555B66")
FILL_INPUT = PatternFill("solid", fgColor="FFF6CC")
FILL_RED = PatternFill("solid", fgColor="F8D0D0")
FILL_ORANGE = PatternFill("solid", fgColor="FBE2C8")
FILL_YELLOW = PatternFill("solid", fgColor="FFF2A8")
FILL_GREEN = PatternFill("solid", fgColor="D6F0E2")
THIN = Side(style="thin", color="CCCCCC")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def head(ws, row, col, names, calc_from=None):
    """머리글 줄: 입력 칸은 파랑, 자동 계산 칸(calc_from번째부터)은 회색"""
    for i, name in enumerate(names):
        c = ws.cell(row=row, column=col + i, value=name)
        c.font = F_HEAD
        c.fill = FILL_CALC_HEAD if (calc_from is not None and i >= calc_from) else FILL_HEAD
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = BORDER


def widths(ws, values):
    for i, w in enumerate(values):
        ws.column_dimensions[get_column_letter(i + 1)].width = w


def input_style(ws, ref):
    for row in ws[ref]:
        for c in row:
            c.fill = FILL_INPUT
            c.font = F_INPUT
            c.border = BORDER


def calc_style(ws, ref, fmt=None):
    for row in ws[ref]:
        for c in row:
            c.font = F_BASE
            if fmt:
                c.number_format = fmt


def list_validation(ws, formula, ref):
    dv = DataValidation(type="list", formula1=formula, allow_blank=True)
    dv.error = "목록에 있는 값을 골라 주세요"
    ws.add_data_validation(dv)
    dv.add(ref)


def chart_fix(chart, axes=True):
    chart.roundedCorners = False
    if chart.legend is not None:
        chart.legend.overlay = False
        chart.legend.position = "b"
    if axes:
        chart.x_axis.delete = False
        chart.y_axis.delete = False


# ---------------------------------------------------------------
# 가짜 데이터 (늘 같은 결과가 나오게 씨앗 고정)
# ---------------------------------------------------------------
def make_fake(end=dt.date(2026, 12, 4), weeks=8, seed=7):
    rnd = random.Random(seed)
    days = []
    d = end - dt.timedelta(days=weeks * 7 - 1)
    while d <= end:
        if d.weekday() < 5:
            days.append(d)
        d += dt.timedelta(days=1)

    prod, insp, defects, maint = [], [], [], []
    failures = []
    for di, day in enumerate(days):
        late = di >= len(days) - 8  # 마지막 8일: 용접기 2호가 나빠지는 상황
        for code, name, proc, plan_min, ct, pm, plan_qty in EQUIP:
            down = rnd.choice([0, 0, 10, 15, 20, 30])
            reason = rnd.choice(["자재 대기", "지그 교체", "품질 점검", "청소·정리", "교육"]) if down else ""
            if rnd.random() < (0.12 if (code == "EQ-W2" and late) else 0.03):
                down = rnd.choice([90, 120, 150])
                reason = "고장"
                failures.append((day, code, down))
            run = plan_min - down
            capacity = int(run / ct)
            made = max(0, min(capacity, int(plan_qty * rnd.uniform(0.86, 1.03))))
            rate = 0.02 + rnd.uniform(-0.01, 0.015)
            if code == "EQ-W2" and late:
                rate += 0.05
            if code == "EQ-L1":
                rate = 0.015 + rnd.uniform(0, 0.02)
            bad = int(round(made * rate))
            prod.append([day, code, rnd.choice(PRODUCTS), plan_qty, made, bad, down, reason])
            # 불량 내역: 설비 공정에 맞는 유형으로 나눔
            weights = {
                "용접": {"용접 기공": 6, "치수 불량": 2, "외관 스크래치": 1, "이물": 1},
                "조립": {"조립 불량": 5, "치수 불량": 2, "외관 스크래치": 2, "이물": 1},
                "검사": {"He 누설": 8, "외관 스크래치": 1, "이물": 1},
            }[proc]
            left = bad
            lot = "L%s-%s" % (day.strftime("%y%m%d"), code[-2:])
            while left > 0:
                kind = rnd.choices(list(weights), weights=list(weights.values()))[0]
                q = min(left, rnd.randint(1, 3))
                cause = {"용접 기공": "보호가스 유량 부족 의심", "He 누설": "용접부 미세 기공", "치수 불량": "지그 마모",
                         "조립 불량": "체결 토크 누락", "외관 스크래치": "취급 부주의", "이물": "세척 불충분"}[kind]
                defects.append([day, lot, code, kind, q, cause if rnd.random() < 0.6 else "", "", "완료" if day < end - dt.timedelta(days=5) else "진행"])
                left -= q
        # 검사: 하루 한 로트, 항목마다 5개 측정
        lot = "L%s-01" % day.strftime("%y%m%d")
        for code, name, unit, lsl, target, usl in ITEMS:
            if code == "F-OD":
                vals = [rnd.gauss(100.00, 0.045) for _ in range(5)]
            elif code == "BEAD":
                mean = 1.50 + (0.16 if late else 0.0)  # 마지막 8일 비드가 높아짐 (용접기 2호 이상과 연결)
                vals = [rnd.gauss(mean, 0.09) for _ in range(5)]
            else:
                vals = [abs(rnd.gauss(0.018, 0.007)) for _ in range(5)]
            insp.append([day, lot, code] + [round(v, 3) for v in vals])
    # 보전: PM은 주기마다 (누설검사기는 일부러 늦어지게), 고장은 수리 기록
    for code, name, proc, plan_min, ct, pm, plan_qty in EQUIP:
        d = days[0] - dt.timedelta(days=rnd.randint(0, pm - 1))
        last_allowed = end - dt.timedelta(days=20) if code == "EQ-L1" else end
        while d <= last_allowed:
            if d >= days[0] - dt.timedelta(days=pm):
                maint.append([d, code, "PM", "정기 점검 (주기 %d일)" % pm, 60, "보전팀"])
            d += dt.timedelta(days=pm)
    for day, code, down in failures:
        what = "와이어 송급 불량 수리" if code.startswith("EQ-W") else "센서 교체"
        maint.append([day, code, "고장", what, down, "보전팀"])
    maint.sort(key=lambda r: (r[0], r[1]))
    return days, prod, insp, defects, maint


# ---------------------------------------------------------------
# 시트 만들기
# ---------------------------------------------------------------
def build(path, with_data):
    wb = Workbook()
    days, prod, insp, defects, maint = make_fake() if with_data else ([], [], [], [], [])

    # ---------------- 안내 ----------------
    ws = wb.active
    ws.title = "안내"
    widths(ws, [3, 26, 70])
    ws["B2"] = "포집장치(트랩) 생산·품질관리 시트"
    ws["B2"].font = F_TITLE
    rows = [
        ("이 파일은?", "생산일보·검사·불량·설비보전을 넣으면 수율, OEE, 관리도, 공정능력(Cpk), 파레토, 보전 알림, 주간 보고서가 자동으로 나와요."),
        ("노란 칸 · 파란 글씨", "직접 넣는 칸이에요. 줄을 이어서 아래로 계속 넣으면 돼요 (%d줄까지 수식 준비됨)." % ROWS),
        ("회색 머리글 칸", "자동 계산 칸이에요. 고치지 마세요."),
        ("빨간 · 주황 칸", "이상 알림이에요 (수율·OEE 미달, 규격·관리한계 이탈, PM 지남)."),
        ("① 기준정보", "설비·검사 항목 규격·불량 유형·목표를 먼저 정해요."),
        ("② 생산일보", "날짜·설비별 계획/생산/불량 수량과 비가동 시간을 넣어요 → 달성률·수율·OEE."),
        ("③ 검사기록", "로트마다 측정값 5개(x1~x5) → 평균·범위, 규격 이탈·관리 이탈 판정."),
        ("④ 공정능력", "항목마다 관리한계(UCL·LCL)와 Cp·Cpk (1.33 이상이면 충분)."),
        ("⑤ 관리도", "B2에서 항목을 고르면 최근 25로트의 X̄-R 관리도가 나와요."),
        ("⑥ 불량기록 · 파레토", "불량을 유형별로 넣으면, 대시보드 기간의 파레토(많은 순 + 누적%)."),
        ("⑦ 설비보전 · 보전현황", "PM·고장 기록 → 다음 PM 날짜, 남은 일, MTBF·MTTR."),
        ("⑧ 대시보드 (= 주간 보고서)", "시작일·종료일만 바꾸면 그 기간 요약. A4 한 장으로 인쇄돼요."),
        ("OEE (설비종합효율)", "시간가동률 × 성능가동률 × 양품률. 시간가동률 = (계획가동 − 비가동)/계획가동, 성능가동률 = 생산수량 × 표준CT / 가동시간."),
        ("관리한계 계산", "X̄ 관리도: X̿ ± A2·R̄, R 관리도: D3·R̄ ~ D4·R̄, σ = R̄/d2 (군 크기 5). 계수 출처: Montgomery, Introduction to Statistical Quality Control, 부록 VI."),
        ("실무 팁", "관리한계는 안정된 기간(보통 20~25군)으로 정해 고정해 두는 게 원칙이에요. 이 시트는 공부용으로 전체 데이터로 계산해요."),
        ("웹 대시보드", "https://286y8wb8d2-cell.github.io/Go/factory/ 에서 이 파일을 불러오면 휴대폰에서 관리도 규칙 위반까지 자동으로 찾아요 (파일은 휴대폰 안에서만 읽음)."),
        ("주의", "회사 데이터를 넣은 파일은 공개된 곳(깃허브 등)에 올리지 마세요." + (" 이 파일의 숫자는 모두 지어낸 가짜 데이터예요." if with_data else "")),
    ]
    for i, (k, v) in enumerate(rows):
        ws.cell(row=4 + i, column=2, value=k).font = F_BOLD
        c = ws.cell(row=4 + i, column=3, value=v)
        c.font = F_BASE
        c.alignment = Alignment(wrap_text=True, vertical="top")
        ws.row_dimensions[4 + i].height = 30

    # ---------------- 기준정보 ----------------
    ws = wb.create_sheet("기준정보")
    widths(ws, [10, 14, 8, 11, 11, 10, 3, 10, 14, 7, 10, 9, 10, 3, 14, 3, 12, 9])
    ws["A1"] = "기준정보 — 노란 칸을 공장에 맞게 바꾸세요 (각 표 10줄까지)"
    ws["A1"].font = F_BOLD
    head(ws, 3, 1, ["설비코드", "설비명", "공정", "계획가동(분/일)", "표준CT(분/개)", "PM주기(일)"])
    head(ws, 3, 8, ["항목코드", "항목명", "단위", "하한(LSL)", "목표", "상한(USL)"])
    head(ws, 3, 15, ["불량 유형"])
    head(ws, 3, 17, ["목표·계수", "값"])
    for i in range(10):
        r = 4 + i
        if i < len(EQUIP):
            for j, v in enumerate(EQUIP[i][:6]):
                ws.cell(row=r, column=1 + j, value=v)
        if i < len(ITEMS):
            for j, v in enumerate(ITEMS[i]):
                ws.cell(row=r, column=8 + j, value=v)
        if i < len(DEFECT_TYPES):
            ws.cell(row=r, column=15, value=DEFECT_TYPES[i])
    input_style(ws, "A4:F13")
    input_style(ws, "H4:M13")
    input_style(ws, "O4:O13")
    for r in range(4, 14):
        for col in "KLM":
            ws["%s%d" % (col, r)].number_format = "0.000"
    ws["J4"].comment = Comment("상한만 있는 항목(평면도처럼 작을수록 좋은 것)은 하한을 비워 두세요.", "템플릿")
    for i, (k, v, fmt) in enumerate(TARGETS):
        ws.cell(row=4 + i, column=17, value=k).font = F_BASE
        c = ws.cell(row=4 + i, column=18, value=v)
        c.number_format = fmt
    input_style(ws, "R4:R5")
    for i, (k, v) in enumerate(COEF):
        ws.cell(row=7 + i, column=17, value="관리도 " + k).font = F_BASE
        c = ws.cell(row=7 + i, column=18, value=v)
        c.font = F_BASE
        c.number_format = "0.000"
    ws["Q11"] = "계수는 군 크기 n=5 기준"
    ws["Q11"].font = F_NOTE
    ws["Q7"].comment = Comment("출처: Montgomery, Introduction to Statistical Quality Control, 부록 VI (n=5). 군 크기를 바꾸면 이 값도 바꿔야 해요.", "템플릿")
    EQ = "기준정보!$A$4:$A$13"
    PLAN = "기준정보!$D$4:$D$13"
    CT = "기준정보!$E$4:$E$13"
    IT = "기준정보!$H$4:$H$13"
    Y_T = "기준정보!$R$4"
    O_T = "기준정보!$R$5"

    # ---------------- 생산일보 ----------------
    ws = wb.create_sheet("생산일보")
    widths(ws, [11, 9, 10, 8, 8, 8, 8, 10, 8, 8, 8, 9, 9, 9, 8, 18])
    head(ws, 1, 1, ["일자", "설비코드", "품목", "계획수량", "생산수량", "불량수량", "비가동(분)", "비가동사유",
                    "양품수량", "달성률", "수율", "가동시간(분)", "시간가동률", "성능가동률", "OEE", "알림"], calc_from=8)
    ws.freeze_panes = "B2"
    for i, row in enumerate(prod):
        for j, v in enumerate(row):
            ws.cell(row=2 + i, column=1 + j, value=v)
    if not with_data:  # 빈 템플릿: 형식을 보여 주는 예시 한 줄
        for j, v in enumerate([dt.date(2026, 12, 1), "EQ-W1", "TRAP-200", 70, 66, 2, 15, "지그 교체"]):
            ws.cell(row=2, column=1 + j, value=v)
    for r in range(2, LAST + 1):
        L = "INDEX(%s,MATCH($B%d,%s,0))" % (PLAN, r, EQ)
        C = "INDEX(%s,MATCH($B%d,%s,0))" % (CT, r, EQ)
        ws["I%d" % r] = '=IF($A{0}="","",E{0}-F{0})'.format(r)
        ws["J%d" % r] = '=IF($A{0}="","",IF(D{0}>0,E{0}/D{0},""))'.format(r)
        ws["K%d" % r] = '=IF($A{0}="","",IF(E{0}>0,I{0}/E{0},""))'.format(r)
        ws["L%d" % r] = '=IF($A{0}="","",{1}-G{0})'.format(r, L)
        ws["M%d" % r] = '=IF($A{0}="","",L{0}/{1})'.format(r, L)
        ws["N%d" % r] = '=IF($A{0}="","",IF(L{0}>0,MIN(1,E{0}*{1}/L{0}),0))'.format(r, C)
        ws["O%d" % r] = '=IF($A{0}="","",IF(E{0}>0,M{0}*N{0}*K{0},0))'.format(r)
        ws["P%d" % r] = ('=IF($A{0}="","",TRIM(IF(AND(E{0}>0,ROUND(K{0},6)<{1}),"수율↓ ","")&IF(ROUND(O{0},6)<{2},"OEE↓ ","")'
                         '&IF(G{0}>=90,"장시간 정지","")))').format(r, Y_T, O_T)
    input_style(ws, "A2:H%d" % LAST)
    for row in ws["A2:A%d" % LAST]:
        row[0].number_format = "yyyy-mm-dd"
    calc_style(ws, "I2:I%d" % LAST, "#,##0")
    calc_style(ws, "J2:K%d" % LAST, "0.0%")
    calc_style(ws, "L2:L%d" % LAST, "#,##0")
    calc_style(ws, "M2:O%d" % LAST, "0.0%")
    calc_style(ws, "P2:P%d" % LAST)
    ws.conditional_formatting.add("K2:K%d" % LAST, FormulaRule(formula=['AND(ISNUMBER(K2),ROUND(K2,6)<%s)' % Y_T], fill=FILL_RED))
    ws.conditional_formatting.add("O2:O%d" % LAST, FormulaRule(formula=['AND(ISNUMBER(O2),ROUND(O2,6)<%s)' % O_T], fill=FILL_ORANGE))
    ws.conditional_formatting.add("P2:P%d" % LAST, FormulaRule(formula=['LEN(P2)>0'], font=Font(name=FONT, color="C00000", bold=True)))
    list_validation(ws, "=" + EQ, "B2:B%d" % LAST)
    list_validation(ws, '"%s"' % ",".join(DOWN_REASONS), "H2:H%d" % LAST)

    # ---------------- 검사기록 ----------------
    ws = wb.create_sheet("검사기록")
    widths(ws, [11, 13, 9, 8, 8, 8, 8, 8, 9, 8, 6, 10, 11])
    head(ws, 1, 1, ["일자", "로트번호", "항목코드", "x1", "x2", "x3", "x4", "x5", "평균(X̄)", "범위(R)", "순번", "키", "판정"], calc_from=8)
    ws.freeze_panes = "D2"
    for i, row in enumerate(insp):
        for j, v in enumerate(row):
            ws.cell(row=2 + i, column=1 + j, value=v)
    if not with_data:
        for j, v in enumerate([dt.date(2026, 12, 1), "L261201-01", "F-OD", 100.02, 99.97, 100.05, 99.99, 100.01]):
            ws.cell(row=2, column=1 + j, value=v)
    SPC = "공정능력"
    for r in range(2, LAST + 1):
        lsl = "INDEX(기준정보!$K$4:$K$13,MATCH($C{0},{1},0))".format(r, IT)
        usl = "INDEX(기준정보!$M$4:$M$13,MATCH($C{0},{1},0))".format(r, IT)
        ucl = "INDEX({1}!$F$4:$F$13,MATCH($C{0},{1}!$A$4:$A$13,0))".format(r, SPC)
        lcl = "INDEX({1}!$G$4:$G$13,MATCH($C{0},{1}!$A$4:$A$13,0))".format(r, SPC)
        ws["I%d" % r] = '=IF($A{0}="","",AVERAGE(D{0}:H{0}))'.format(r)
        ws["J%d" % r] = '=IF($A{0}="","",MAX(D{0}:H{0})-MIN(D{0}:H{0}))'.format(r)
        ws["K%d" % r] = '=IF($A{0}="","",COUNTIF($C$2:C{0},C{0}))'.format(r)
        ws["L%d" % r] = '=IF($A{0}="","",C{0}&"-"&K{0})'.format(r)
        ws["M%d" % r] = ('=IF($A{0}="","",IF(OR(AND({1}<>"",MIN(D{0}:H{0})<{1}),AND({2}<>"",MAX(D{0}:H{0})>{2})),"규격 이탈",'
                         'IF(OR(I{0}>{3},I{0}<{4}),"관리 이탈","")))').format(r, lsl, usl, ucl, lcl)
    input_style(ws, "A2:H%d" % LAST)
    for row in ws["A2:A%d" % LAST]:
        row[0].number_format = "yyyy-mm-dd"
    for row in ws["D2:H%d" % LAST]:
        for c in row:
            c.number_format = "0.000"
    calc_style(ws, "I2:J%d" % LAST, "0.000")
    calc_style(ws, "K2:M%d" % LAST)
    ws.conditional_formatting.add("M2:M%d" % LAST, CellIsRule(operator="equal", formula=['"규격 이탈"'], fill=FILL_RED))
    ws.conditional_formatting.add("M2:M%d" % LAST, CellIsRule(operator="equal", formula=['"관리 이탈"'], fill=FILL_ORANGE))
    list_validation(ws, "=" + IT, "C2:C%d" % LAST)

    # ---------------- 공정능력 ----------------
    ws = wb.create_sheet("공정능력")
    widths(ws, [10, 14, 7, 9, 9, 9, 9, 9, 9, 9, 9, 9, 8, 8, 9])
    ws["A1"] = "공정능력 — 항목별 관리한계와 Cp·Cpk (모두 자동 계산)"
    ws["A1"].font = F_BOLD
    ws["A2"] = "Cpk 1.33 이상 = 충분, 1.00~1.33 = 보통(주의), 1.00 미만 = 부족(개선 필요). 한쪽 규격은 있는 쪽만 계산."
    ws["A2"].font = F_NOTE
    head(ws, 3, 1, ["항목코드", "항목명", "군 수", "X̿ (중심)", "R̄", "UCL(X̄)", "LCL(X̄)", "UCL(R)", "LCL(R)", "σ 추정", "하한(LSL)", "상한(USL)", "Cp", "Cpk", "판정"], calc_from=0)
    IN = "검사기록!$C$2:$C$%d" % LAST
    for i in range(10):
        r = 4 + i
        src = 4 + i
        ws["A%d" % r] = '=IF(기준정보!H{0}="","",기준정보!H{0})'.format(src)
        ws["B%d" % r] = '=IF(A{0}="","",기준정보!I{1})'.format(r, src)
        ws["C%d" % r] = '=IF(A{0}="","",COUNTIF({1},A{0}))'.format(r, IN)
        ws["D%d" % r] = '=IF(OR(A{0}="",C{0}=0),"",AVERAGEIF({1},A{0},검사기록!$I$2:$I${2}))'.format(r, IN, LAST)
        ws["E%d" % r] = '=IF(OR(A{0}="",C{0}=0),"",AVERAGEIF({1},A{0},검사기록!$J$2:$J${2}))'.format(r, IN, LAST)
        ws["F%d" % r] = '=IF(D{0}="","",D{0}+기준정보!$R$7*E{0})'.format(r)
        ws["G%d" % r] = '=IF(D{0}="","",D{0}-기준정보!$R$7*E{0})'.format(r)
        ws["H%d" % r] = '=IF(D{0}="","",기준정보!$R$9*E{0})'.format(r)
        ws["I%d" % r] = '=IF(D{0}="","",기준정보!$R$8*E{0})'.format(r)
        ws["J%d" % r] = '=IF(D{0}="","",E{0}/기준정보!$R$10)'.format(r)
        ws["K%d" % r] = '=IF(OR(A{0}="",기준정보!K{1}=""),"",기준정보!K{1})'.format(r, src)
        ws["L%d" % r] = '=IF(OR(A{0}="",기준정보!M{1}=""),"",기준정보!M{1})'.format(r, src)
        ws["M%d" % r] = '=IF(OR(D{0}="",K{0}="",L{0}=""),"",IF(J{0}>0,(L{0}-K{0})/(6*J{0}),""))'.format(r)
        ws["N%d" % r] = ('=IF(OR(D{0}="",J{0}<=0),"",IF(AND(K{0}<>"",L{0}<>""),MIN(L{0}-D{0},D{0}-K{0})/(3*J{0}),'
                         'IF(L{0}<>"",(L{0}-D{0})/(3*J{0}),IF(K{0}<>"",(D{0}-K{0})/(3*J{0}),""))))').format(r)
        ws["O%d" % r] = '=IF(N{0}="","",IF(N{0}>=1.33,"충분",IF(N{0}>=1,"보통","부족")))'.format(r)
    calc_style(ws, "A4:O13", "0.000")
    calc_style(ws, "C4:C13", "0")
    calc_style(ws, "M4:N13", "0.00")
    ws.conditional_formatting.add("N4:N13", FormulaRule(formula=['AND(ISNUMBER(N4),N4<1)'], fill=FILL_RED))
    ws.conditional_formatting.add("N4:N13", FormulaRule(formula=['AND(ISNUMBER(N4),N4>=1,N4<1.33)'], fill=FILL_YELLOW))
    ws.conditional_formatting.add("N4:N13", FormulaRule(formula=['AND(ISNUMBER(N4),N4>=1.33)'], fill=FILL_GREEN))

    # ---------------- 관리도 ----------------
    ws = wb.create_sheet("관리도")
    widths(ws, [8, 8, 13, 9, 9, 9, 9, 9, 9, 9, 9])
    ws["A1"] = "X̄-R 관리도 — B2에서 항목을 고르세요 (최근 25로트)"
    ws["A1"].font = F_BOLD
    ws["A2"] = "항목"
    ws["A2"].font = F_BOLD
    ws["B2"] = "BEAD"
    input_style(ws, "B2:B2")
    list_validation(ws, "=" + IT, "B2")
    ws["C2"] = '=IFERROR(INDEX(기준정보!$I$4:$I$13,MATCH(B2,{0},0)),"")'.format(IT)
    ws["A3"] = "군 수"
    ws["B3"] = '=COUNTIF(검사기록!$C$2:$C${0},B2)'.format(LAST)
    ws["D2"] = "점이 빨간 선(UCL·LCL) 밖이면 공정에 특별한 원인이 생긴 신호예요."
    ws["D2"].font = F_NOTE
    head(ws, 5, 1, ["순서", "순번", "로트", "X̄", "R", "CL", "UCL", "LCL", "R̄", "UCL(R)", "LCL(R)"], calc_from=0)
    lim = lambda col: "INDEX(공정능력!${0}$4:${0}$13,MATCH($B$2,공정능력!$A$4:$A$13,0))".format(col)
    for k in range(1, 26):
        r = 5 + k
        ws["A%d" % r] = k
        ws["B%d" % r] = '=IF($B$3<25,IF({0}<=$B$3,{0},""),$B$3-25+{0})'.format(k)
        key = '$B$2&"-"&B%d' % r
        for col, src in (("C", "B"), ("D", "I"), ("E", "J")):
            ws["%s%d" % (col, r)] = '=IF(B{0}="","",INDEX(검사기록!${1}$2:${1}${2},MATCH({3},검사기록!$L$2:$L${2},0)))'.format(r, src, LAST, key)
        for col, src in (("F", "D"), ("G", "F"), ("H", "G"), ("I", "E"), ("J", "H"), ("K", "I")):
            ws["%s%d" % (col, r)] = '=IF(B{0}="","",{1})'.format(r, lim(src))
    calc_style(ws, "A6:K30", "0.000")
    calc_style(ws, "A6:B30", "0")
    ws.conditional_formatting.add("D6:D30", FormulaRule(formula=['AND(ISNUMBER(D6),OR(D6>G6,D6<H6))'], fill=FILL_RED))
    ws.conditional_formatting.add("E6:E30", FormulaRule(formula=['AND(ISNUMBER(E6),E6>J6)'], fill=FILL_RED))
    cats = Reference(ws, min_col=3, min_row=6, max_row=30)
    xbar = LineChart()
    xbar.title = "X̄ 관리도"
    xbar.height, xbar.width = 7.5, 18
    xbar.add_data(Reference(ws, min_col=4, max_col=4, min_row=5, max_row=30), titles_from_data=True)
    for col in (6, 7, 8):
        xbar.add_data(Reference(ws, min_col=col, max_col=col, min_row=5, max_row=30), titles_from_data=True)
    xbar.set_categories(cats)
    colors = ["2A78D6", "1BAF7A", "E34948", "E34948"]
    for s, color in zip(xbar.series, colors):
        s.graphicalProperties.line.solidFill = color
        s.graphicalProperties.line.width = 22000 if color == "2A78D6" else 12000
        s.smooth = False
    xbar.series[0].marker.symbol = "circle"
    xbar.series[0].marker.size = 5
    xbar.series[2].graphicalProperties.line.dashStyle = "dash"
    xbar.series[3].graphicalProperties.line.dashStyle = "dash"
    xbar.y_axis.number_format = "0.00"
    chart_fix(xbar)
    xbar.title.overlay = False
    ws.add_chart(xbar, "M2")
    rch = LineChart()
    rch.title = "R 관리도"
    rch.height, rch.width = 6, 18
    for col in (5, 9, 10):
        rch.add_data(Reference(ws, min_col=col, max_col=col, min_row=5, max_row=30), titles_from_data=True)
    rch.set_categories(cats)
    for s, color in zip(rch.series, ["EB6834", "1BAF7A", "E34948"]):
        s.graphicalProperties.line.solidFill = color
        s.smooth = False
    rch.series[2].graphicalProperties.line.dashStyle = "dash"
    rch.y_axis.number_format = "0.00"
    chart_fix(rch)
    rch.title.overlay = False
    ws.add_chart(rch, "M18")

    # ---------------- 불량기록 ----------------
    ws = wb.create_sheet("불량기록")
    widths(ws, [11, 13, 9, 13, 7, 24, 20, 8])
    head(ws, 1, 1, ["일자", "로트번호", "설비코드", "불량유형", "수량", "원인", "조치", "상태"])
    ws.freeze_panes = "A2"
    for i, row in enumerate(defects):
        for j, v in enumerate(row):
            ws.cell(row=2 + i, column=1 + j, value=v)
    if not with_data:
        for j, v in enumerate([dt.date(2026, 12, 1), "L261201-W1", "EQ-W1", "용접 기공", 2, "보호가스 유량 부족", "유량계 점검", "진행"]):
            ws.cell(row=2, column=1 + j, value=v)
    input_style(ws, "A2:H%d" % LAST)
    for row in ws["A2:A%d" % LAST]:
        row[0].number_format = "yyyy-mm-dd"
    list_validation(ws, "=" + EQ, "C2:C%d" % LAST)
    list_validation(ws, "=기준정보!$O$4:$O$13", "D2:D%d" % LAST)
    list_validation(ws, '"진행,완료"', "H2:H%d" % LAST)

    # ---------------- 설비보전 ----------------
    ws = wb.create_sheet("설비보전")
    widths(ws, [11, 9, 7, 26, 11, 9])
    head(ws, 1, 1, ["작업일", "설비코드", "구분", "내용", "정지시간(분)", "담당"])
    ws.freeze_panes = "A2"
    for i, row in enumerate(maint):
        for j, v in enumerate(row):
            ws.cell(row=2 + i, column=1 + j, value=v)
    if not with_data:
        for j, v in enumerate([dt.date(2026, 12, 1), "EQ-W1", "PM", "정기 점검", 60, "보전팀"]):
            ws.cell(row=2, column=1 + j, value=v)
    input_style(ws, "A2:F%d" % LAST)
    for row in ws["A2:A%d" % LAST]:
        row[0].number_format = "yyyy-mm-dd"
    list_validation(ws, "=" + EQ, "B2:B%d" % LAST)
    list_validation(ws, '"PM,고장"', "C2:C%d" % LAST)

    # ---------------- 보전현황 ----------------
    ws = wb.create_sheet("보전현황")
    widths(ws, [10, 14, 9, 11, 11, 9, 8, 9, 12, 11, 12, 11])
    ws["A1"] = "보전현황 — 다음 PM과 고장 지표 (오늘 날짜 기준, 자동 계산)"
    ws["A1"].font = F_BOLD
    ws["A2"] = "MTBF = 가동시간 ÷ 고장 건수 (클수록 좋음), MTTR = 고장 정지시간 ÷ 고장 건수 (작을수록 좋음)"
    ws["A2"].font = F_NOTE
    head(ws, 3, 1, ["설비코드", "설비명", "PM주기(일)", "마지막 PM", "다음 PM", "남은 일", "상태", "고장 건수", "가동시간 합(분)", "MTBF(시간)", "고장 정지(분)", "MTTR(분)"], calc_from=0)
    MB = "설비보전!$B$2:$B$%d" % LAST
    MC = "설비보전!$C$2:$C$%d" % LAST
    MA = "설비보전!$A$2:$A$%d" % LAST
    for i in range(10):
        r = 4 + i
        s = 4 + i
        ws["A%d" % r] = '=IF(기준정보!A{0}="","",기준정보!A{0})'.format(s)
        ws["B%d" % r] = '=IF(A{0}="","",기준정보!B{1})'.format(r, s)
        ws["C%d" % r] = '=IF(A{0}="","",기준정보!F{1})'.format(r, s)
        ws["D%d" % r] = '=IF(A{0}="","",IF(COUNTIFS({1},A{0},{2},"PM")=0,"",SUMPRODUCT(MAX(({1}=A{0})*({2}="PM")*{3}))))'.format(r, MB, MC, MA)
        ws["E%d" % r] = '=IF(OR(D{0}="",C{0}=""),"",D{0}+C{0})'.format(r)
        ws["F%d" % r] = '=IF(E{0}="","",E{0}-TODAY())'.format(r)
        ws["G%d" % r] = '=IF(A{0}="","",IF(F{0}="","기록 없음",IF(F{0}<0,"지남",IF(F{0}<=7,"임박","정상"))))'.format(r)
        ws["H%d" % r] = '=IF(A{0}="","",COUNTIFS({1},A{0},{2},"고장"))'.format(r, MB, MC)
        ws["I%d" % r] = '=IF(A{0}="","",SUMIF(생산일보!$B$2:$B${1},A{0},생산일보!$L$2:$L${1}))'.format(r, LAST)
        ws["J%d" % r] = '=IF(OR(A{0}="",H{0}=0),"",I{0}/H{0}/60)'.format(r)
        ws["K%d" % r] = '=IF(A{0}="","",SUMIFS(설비보전!$E$2:$E${1},{2},A{0},{3},"고장"))'.format(r, LAST, MB, MC)
        ws["L%d" % r] = '=IF(OR(A{0}="",H{0}=0),"",K{0}/H{0})'.format(r)
    calc_style(ws, "A4:L13")
    calc_style(ws, "D4:E13", "yyyy-mm-dd")
    calc_style(ws, "I4:I13", "#,##0")
    calc_style(ws, "J4:J13", "#,##0.0")
    calc_style(ws, "L4:L13", "#,##0")
    ws.conditional_formatting.add("G4:G13", CellIsRule(operator="equal", formula=['"지남"'], fill=FILL_RED))
    ws.conditional_formatting.add("G4:G13", CellIsRule(operator="equal", formula=['"임박"'], fill=FILL_YELLOW))

    # ---------------- 파레토 ----------------
    ws = wb.create_sheet("파레토")
    widths(ws, [14, 8, 11, 3, 6, 14, 8, 9])
    ws["A1"] = "불량 파레토 — 대시보드 기간 (많은 순 + 누적%)"
    ws["A1"].font = F_BOLD
    ws["A2"] = "누적 80%까지의 유형부터 개선하면 효과가 커요 (80:20 법칙)."
    ws["A2"].font = F_NOTE
    head(ws, 3, 1, ["불량 유형", "수량", "정렬키"], calc_from=0)
    head(ws, 3, 5, ["순위", "유형", "수량", "누적%"], calc_from=0)
    DD = "불량기록!$A$2:$A$%d" % LAST
    for i in range(10):
        r = 4 + i
        ws["A%d" % r] = '=IF(기준정보!O{0}="","",기준정보!O{0})'.format(r)
        ws["B%d" % r] = ('=IF(A{0}="","",SUMIFS(불량기록!$E$2:$E${1},불량기록!$D$2:$D${1},A{0},{2},">="&대시보드!$C$4,{2},"<="&대시보드!$C$5))').format(r, LAST, DD)
        ws["C%d" % r] = '=IF(A{0}="",-1,B{0}+(20-ROW())/1000)'.format(r)
        ws["E%d" % r] = i + 1
        ws["F%d" % r] = '=IF(LARGE($C$4:$C$13,E{0})<0,"",INDEX($A$4:$A$13,MATCH(LARGE($C$4:$C$13,E{0}),$C$4:$C$13,0)))'.format(r)
        ws["G%d" % r] = '=IF(F{0}="","",INDEX($B$4:$B$13,MATCH(F{0},$A$4:$A$13,0)))'.format(r)
        ws["H%d" % r] = '=IF(OR(F{0}="",SUM($B$4:$B$13)=0),"",SUM($G$4:G{0})/SUM($B$4:$B$13))'.format(r)
    calc_style(ws, "A4:H13")
    calc_style(ws, "C4:C13", "0.000")
    calc_style(ws, "H4:H13", "0%")
    bar = BarChart()
    bar.title = "불량 파레토"
    bar.height, bar.width = 8, 16
    bar.add_data(Reference(ws, min_col=7, min_row=3, max_row=9), titles_from_data=True)
    bar.set_categories(Reference(ws, min_col=6, min_row=4, max_row=9))
    bar.series[0].graphicalProperties.solidFill = "2A78D6"
    bar.y_axis.title = "수량"
    line = LineChart()
    line.add_data(Reference(ws, min_col=8, min_row=3, max_row=9), titles_from_data=True)
    line.series[0].graphicalProperties.line.solidFill = "EB6834"
    line.series[0].marker.symbol = "circle"
    line.y_axis.axId = 200
    line.y_axis.number_format = "0%"
    line.y_axis.scaling.min = 0
    line.y_axis.scaling.max = 1
    line.y_axis.crosses = "max"
    line.y_axis.delete = False
    bar += line
    chart_fix(bar)
    bar.title.overlay = False
    bar.y_axis.title.overlay = False
    ws.add_chart(bar, "J3")

    # ---------------- 대시보드 (주간 보고서) ----------------
    ws = wb.create_sheet("대시보드", 1)
    widths(ws, [3, 20, 13, 13, 13, 13, 13, 3])
    ws["B2"] = "생산·품질 주간 보고서"
    ws["B2"].font = F_TITLE
    ws["B4"] = "시작일"
    ws["B5"] = "종료일"
    start = days[-5] if days else dt.date(2026, 11, 30)
    end = days[-1] if days else dt.date(2026, 12, 4)
    ws["C4"] = start
    ws["C5"] = end
    input_style(ws, "C4:C5")
    ws["C4"].number_format = ws["C5"].number_format = "yyyy-mm-dd"
    ws["D4"] = "← 이 두 칸만 바꾸면 기간 요약이 바뀌어요"
    ws["D4"].font = F_NOTE
    for c in ("B4", "B5"):
        ws[c].font = F_BOLD
    PA = "생산일보!$A$2:$A$%d" % LAST
    rng = '{0},">="&$C$4,{0},"<="&$C$5'.format(PA)

    def P(col):
        return "생산일보!$%s$2:$%s$%d" % (col, col, LAST)

    # 생산 요약
    ws["B7"] = "1. 생산"
    ws["B7"].font = F_BOLD
    head(ws, 8, 2, ["지표", "값", "목표", "판정"], calc_from=0)
    kpi = [
        ("계획수량", "=SUMIFS(%s,%s)" % (P("D"), rng), "#,##0", None),
        ("생산수량", "=SUMIFS(%s,%s)" % (P("E"), rng), "#,##0", None),
        ("불량수량", "=SUMIFS(%s,%s)" % (P("F"), rng), "#,##0", None),
        ("달성률", '=IF(C9>0,C10/C9,"")', "0.0%", None),
        ("수율", '=IF(C10>0,(C10-C11)/C10,"")', "0.0%", Y_T),
        ("평균 OEE", '=IFERROR(AVERAGEIFS(%s,%s),"")' % (P("O"), rng), "0.0%", O_T),
        ("비가동 합(분)", "=SUMIFS(%s,%s)" % (P("G"), rng), "#,##0", None),
        ("알림 난 날·설비 수", '=SUMPRODUCT((%s>=$C$4)*(%s<=$C$5)*(LEN(%s)>0))' % (PA, PA, P("P")), "0", None),
    ]
    for i, (name, f, fmt, target) in enumerate(kpi):
        r = 9 + i
        ws["B%d" % r] = name
        ws["C%d" % r] = f
        ws["C%d" % r].number_format = fmt
        if target:
            ws["D%d" % r] = "=" + target
            ws["D%d" % r].number_format = "0%"
            ws["E%d" % r] = '=IF(C{0}="","",IF(ROUND(C{0},6)>=D{0},"달성","미달"))'.format(r)
    calc_style(ws, "B9:B16")
    ws.conditional_formatting.add("E9:E16", CellIsRule(operator="equal", formula=['"미달"'], fill=FILL_RED))
    ws.conditional_formatting.add("E9:E16", CellIsRule(operator="equal", formula=['"달성"'], fill=FILL_GREEN))

    # 설비별
    ws["B18"] = "2. 설비별"
    ws["B18"].font = F_BOLD
    head(ws, 19, 2, ["설비", "생산", "수율", "평균 OEE", "비가동(분)", "고장(건)"], calc_from=0)
    for i in range(6):
        r = 20 + i
        s = 4 + i
        eq = "$B%d" % r
        ws["B%d" % r] = '=IF(기준정보!A{0}="","",기준정보!A{0}&" "&기준정보!B{0})'.format(s)
        code = "기준정보!$A$%d" % s
        ws["C%d" % r] = '=IF(B{0}="","",SUMIFS({1},{2},{3},{4}))'.format(r, P("E"), P("B"), code, rng)
        ws["D%d" % r] = '=IF(OR(B{0}="",C{0}=0),"",1-SUMIFS({1},{2},{3},{4})/C{0})'.format(r, P("F"), P("B"), code, rng)
        ws["E%d" % r] = '=IF(OR(B{0}="",C{0}=0),"",AVERAGEIFS({1},{2},{3},{4}))'.format(r, P("O"), P("B"), code, rng)
        ws["F%d" % r] = '=IF(B{0}="","",SUMIFS({1},{2},{3},{4}))'.format(r, P("G"), P("B"), code, rng)
        ws["G%d" % r] = '=IF(B{0}="","",COUNTIFS({1},{2},{3},"고장",{4},">="&$C$4,{4},"<="&$C$5))'.format(r, MB, code, MC, MA)
    calc_style(ws, "B20:G25")
    calc_style(ws, "C20:C25", "#,##0")
    calc_style(ws, "D20:E25", "0.0%")
    calc_style(ws, "F20:G25", "#,##0")
    ws.conditional_formatting.add("D20:D25", FormulaRule(formula=['AND(ISNUMBER(D20),ROUND(D20,6)<%s)' % Y_T], fill=FILL_RED))
    ws.conditional_formatting.add("E20:E25", FormulaRule(formula=['AND(ISNUMBER(E20),ROUND(E20,6)<%s)' % O_T], fill=FILL_ORANGE))

    # 품질
    ws["B27"] = "3. 품질 (검사)"
    ws["B27"].font = F_BOLD
    head(ws, 28, 2, ["항목", "Cpk", "판정", "기간 로트", "관리 이탈", "규격 이탈"], calc_from=0)
    IA = "검사기록!$A$2:$A$%d" % LAST
    IC = "검사기록!$C$2:$C$%d" % LAST
    IM = "검사기록!$M$2:$M$%d" % LAST
    for i in range(4):
        r = 29 + i
        s = 4 + i
        ws["B%d" % r] = '=IF(공정능력!A{0}="","",공정능력!A{0}&" "&공정능력!B{0})'.format(s)
        ws["C%d" % r] = '=IF(B{0}="","",공정능력!N{1})'.format(r, s)
        ws["D%d" % r] = '=IF(B{0}="","",공정능력!O{1})'.format(r, s)
        it = "공정능력!$A$%d" % s
        dr = '{0},">="&$C$4,{0},"<="&$C$5'.format(IA)
        ws["E%d" % r] = '=IF(B{0}="","",COUNTIFS({1},{2},{3}))'.format(r, IC, it, dr)
        ws["F%d" % r] = '=IF(B{0}="","",COUNTIFS({1},{2},{3},"관리 이탈",{4}))'.format(r, IC, it, IM, dr)
        ws["G%d" % r] = '=IF(B{0}="","",COUNTIFS({1},{2},{3},"규격 이탈",{4}))'.format(r, IC, it, IM, dr)
    calc_style(ws, "B29:G32")
    calc_style(ws, "C29:C32", "0.00")
    ws.conditional_formatting.add("D29:D32", CellIsRule(operator="equal", formula=['"부족"'], fill=FILL_RED))
    ws.conditional_formatting.add("D29:D32", CellIsRule(operator="equal", formula=['"보통"'], fill=FILL_YELLOW))
    ws.conditional_formatting.add("F29:G32", CellIsRule(operator="greaterThan", formula=["0"], fill=FILL_RED))

    # 불량 TOP 3
    ws["B34"] = "4. 불량 TOP 3 (파레토)"
    ws["B34"].font = F_BOLD
    head(ws, 35, 2, ["순위", "유형", "수량", "누적%"], calc_from=0)
    for i in range(3):
        r = 36 + i
        ws["B%d" % r] = i + 1
        ws["C%d" % r] = "=파레토!F%d" % (4 + i)
        ws["D%d" % r] = "=파레토!G%d" % (4 + i)
        ws["E%d" % r] = "=파레토!H%d" % (4 + i)
        ws["E%d" % r].number_format = "0%"
    calc_style(ws, "B36:D38")

    # 보전
    ws["B40"] = "5. 설비 보전 (오늘 기준)"
    ws["B40"].font = F_BOLD
    ws["B41"] = "PM 지남"
    ws["C41"] = '=COUNTIF(보전현황!$G$4:$G$13,"지남")'
    ws["B42"] = "PM 7일 안"
    ws["C42"] = '=COUNTIF(보전현황!$G$4:$G$13,"임박")'
    calc_style(ws, "B41:C42")
    ws.conditional_formatting.add("C41", CellIsRule(operator="greaterThan", formula=["0"], fill=FILL_RED))
    ws.conditional_formatting.add("C42", CellIsRule(operator="greaterThan", formula=["0"], fill=FILL_YELLOW))
    ws["B44"] = "자세한 관리도 규칙(연속 8점 한쪽 등)은 웹 대시보드에서 자동으로 찾아 줘요."
    ws["B44"].font = F_NOTE
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_area = "A1:H45"

    # 시트 순서: 안내, 대시보드, 기준정보, 생산일보, 검사기록, 불량기록, 설비보전, 공정능력, 관리도, 파레토, 보전현황
    order = ["안내", "대시보드", "기준정보", "생산일보", "검사기록", "불량기록", "설비보전", "공정능력", "관리도", "파레토", "보전현황"]
    wb._sheets = [wb[n] for n in order]
    tab_colors = {"안내": "888888", "대시보드": "E34948", "기준정보": "2A78D6", "생산일보": "2A78D6", "검사기록": "2A78D6",
                  "불량기록": "2A78D6", "설비보전": "2A78D6"}
    for ws in wb.worksheets:
        if ws.title in tab_colors:
            ws.sheet_properties.tabColor = tab_colors[ws.title]
        else:
            ws.sheet_properties.tabColor = "1BAF7A"
        for row in ws.iter_rows():
            for c in row:
                if c.font is None or c.font.name != FONT:
                    f = c.font
                    c.font = Font(name=FONT, size=f.size or 10, bold=f.bold, color=f.color)
    wb.active = 1
    wb.save(path)
    return len(prod), len(insp), len(defects), len(maint)


if __name__ == "__main__":
    print("예시:", build(os.path.join(HERE, "trap-qc-sample.xlsx"), True))
    print("빈 템플릿:", build(os.path.join(HERE, "trap-qc-template.xlsx"), False))
