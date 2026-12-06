// =============================================
// AI 설계 도우미 (Claude) — 대화하면서 도면을 같이 그림
// - 브라우저에서 바로 Anthropic API를 부름 (서버 없음). API 키는 이 기기에만 저장 (cad-api-key)
// - Claude가 쓸 수 있는 도구: 도면 읽기, 그림으로 보기, 도형 추가/수정/삭제/변형, 층, 시뮬레이션, 내보내기
// - AI가 한 번 답하는 동안 바꾼 것은 "되돌리기" 한 번으로 모두 취소됨
// =============================================
(function () {
  const S = CAD.state;
  const KEY_STORE = "cad-api-key";
  const MODEL_STORE = "cad-ai-model";
  const LOG_STORE = "cad-chat-log";
  const SDK_URL = "https://esm.sh/@anthropic-ai/sdk";
  const MAX_TURNS = 30;
  const USAGE_STORE = "cad-ai-usage";
  const RATE_STORE = "cad-krw-rate";
  // 1백만 토큰당 달러 (입력 · 출력 · 재사용 읽기 · 재사용 저장=입력의 1.25배)
  const PRICES = {
    "claude-opus-5-5": [4, 20, 0.2, 5],
    "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
    "claude-fable-5-2": [8, 40, 0.2, 10],
    "claude-opus-5": [5, 25, 0.5, 6.25],
    "claude-opus-4-8": [5, 25, 0.5, 6.25],
    "claude-sonnet-5": [2, 10, 0.2, 2.5],
  };

  let messages = []; // API에 보내는 대화 (이번 접속 동안)
  let busy = false;
  let sdkPromise = null;
  let pendingImage = null; // 사용자가 붙인 사진 (스케치 등)

  const SYSTEM = [
    "당신은 웹 CAD 앱 안에서 사용자와 함께 도면을 설계하는 엔지니어 파트너입니다.",
    "사용자는 코딩·CAD 초보일 수 있으니 한국어로 쉽고 짧게 설명하세요.",
    "",
    "## 도면 규칙",
    "- 단위는 mm. 좌표계는 오른쪽이 +x, 위쪽이 +y (오토캐드와 같음). 각도는 도(°), +x축에서 반시계 방향이 +.",
    "- 도형: line(x1,y1,x2,y2) · rect(x,y=왼쪽 아래 모서리, w,h) · circle(cx,cy,r) · arc(cx,cy,r,a1,a2: a1에서 반시계로 a2까지) ·",
    "  polyline(pts=[[x,y],...], closed) · text(x,y=글자 왼쪽 아래, text, size=글자 높이) · dim(x1,y1,x2,y2 두 점 사이 치수, off=치수선을 띄울 거리, 왼쪽(반시계 방향 법선)이 +) ·",
    "  dimdia(cx,cy,r,ang: 원의 지름 치수 Ø, ang=지시선 각도) · dimrad(cx,cy,r,ang: 호·필렛의 반지름 치수 R).",
    "- 더 있는 도형: ellipse(cx,cy,rx,ry,rot) · spline(pts 지나는 점, closed) · hatch(loops=[바깥 경계, 구멍...], pattern ansi31(45° 단면 빗금)/ansi37/line/solid, hs=간격) ·",
    "  leader(pts=[화살표 끝, 꺾임..., 글자 쪽], text, size) · dimang(cx,cy=꼭짓점, r, a1→a2 반시계 각도 치수) · fcf(x,y 왼쪽 아래, sym 기하공차 기호 이름, tol, dat 데이텀) · rough(x,y=면 위 점, ra 예: Ra 1.6).",
    "- polyline은 bulges로 곡선 구간을 가질 수 있음 (장공·둥근 모서리 외곽). 모서리를 둥글게 하려면 fillet_corners, 맞닿은 선·호를 하나의 닫힌 외곽으로 만들려면 join_entities를 쓰세요. 닫힌 외곽 + height = 입체(STEP에서 곡면은 진짜 원통면).",
    "- 층마다 선 종류(linetype): continuous 실선 · center 중심선(일점쇄선) · hidden 숨은선(파선) · phantom 가상선. 기계 도면은 외형선·중심선·숨은선·치수·글자 층으로 나누고 구멍·원에는 중심선을 그리세요.",
    "- 도면 정보(표제란): set_drawing_info로 이름·도면번호·재질·작성자·비고를 넣을 수 있음.",
    "- 모든 도형에 layer(층 이름)를 줄 수 있음. 외곽선·중심선·치수·글자처럼 층을 나눠 쓰면 좋음.",
    "- 3D: 닫힌 도형(rect, circle, closed polyline)에 height(높이)를 주면 위로 밀어 올린 입체, z는 바닥 높이. 높이 있는 도형 안의 높이 없는 닫힌 도형은 구멍. 열린 선에 height를 주면 벽. (rect의 h는 세로 길이일 뿐 3D 높이가 아님)",
    "- 3D 모델링: 닫힌 도형에 rev(각도)+axis([x1,y1,x2,y2])를 주면 축을 중심으로 돌린 회전체(축·축받이·풀리 등). 입체 도형에 bop(union/subtract/intersect)+bto(대상 id)를 주면 대상 입체에 합치기/빼기/교집합 (구멍·홈 파기).",
    "- 시뮬레이션 속성: v(전압 V, 정전기장), i(전류 A, 자기장), t(고정 온도 °C), p(발열 W, 열전도), wall=false(유체 해석에서 장애물 아님).",
    "- 재질: mat(" + Object.keys(CAD.MATERIALS).map(function (k) { return k + "=" + CAD.MATERIALS[k].name; }).join(", ") + ")을 주면 eps(비유전율)·k(열전도율 W/mK)·mu(비투자율)가 채워짐. 값을 직접 줘도 됨. 전압·온도가 고정되지 않은 도형에만 의미가 있고, 재질 없는 곳은 진공/공기(열은 해석 화면의 바깥 매질, 기본 공기 0.026).",
    "- 2D 자기장: i는 화면 밖으로 나오는 방향이 +. 3D 자기장(dimension='3d'): 높이 없는 닫힌 도형 = 코일 한 바퀴(그린 방향으로 전류, 원은 반시계, z로 높이 지정), 높이 있는 도형에 i = 세로로 긴 도선(+z 방향), mu 있는 도형 = 철심.",
    "- 유체(cfd): 왼쪽(-x)에서 오른쪽으로 바람. 2D는 보이는 도형이 모두 장애물, 3D는 높이 있는 도형만 장애물(ground=true면 바닥에 붙은 물체, 기본 true). 결과는 항력계수 Cd·양력계수 Cl.",
    "",
    "## 일하는 방식",
    "- 기존 도면을 고치기 전에는 get_drawing으로 현재 상태(도형 id 포함)를 확인하세요.",
    "- 도형은 add_entities로 한 번에 여러 개 넣으세요. 치수(dim)와 글자도 실제 도면처럼 넣으면 좋습니다.",
    "- 그린 뒤에는 look으로 그림을 보고 겹침·빠진 부분이 없는지 직접 확인하고 고치세요.",
    "- 요구가 모호하면 합리적인 표준 치수로 먼저 그려 보고, 어떤 가정을 했는지 짧게 알려 주세요.",
    "- 실제 공학 판단(강도, 공차, 안전)이 필요한 부분은 근거와 한계를 함께 말하세요. 이 앱의 시뮬레이션은 모양과 경향을 보는 용도입니다(격자 수가 제한적, 3D 유체 Cd는 ±30% 정도, 열은 대류 경계 없음). 정밀 검토는 VTK로 저장해 전문 해석 도구에서 확인하라고 안내하세요.",
    "- 답은 짧게: 무엇을 그렸는지, 다음에 해 볼 만한 것 한두 가지.",
  ].join("\n");

  const NUM = { type: "number" };
  const ENTITY_SCHEMA = {
    type: "object",
    properties: {
      type: { type: "string", enum: ["line", "rect", "circle", "arc", "polyline", "text", "dim", "dimdia", "dimrad", "ellipse", "spline", "hatch", "leader", "dimang", "fcf", "rough"] },
      rx: NUM, ry: NUM, rot: { type: "number", description: "ellipse 회전 각도(도)" },
      angle: { type: "number", description: "text 회전 각도(도, 반시계)" },
      loops: { type: "array", items: { type: "array", items: { type: "array", items: NUM } }, description: "hatch 경계: 첫째가 바깥, 나머지는 구멍" },
      pattern: { type: "string", enum: ["ansi31", "ansi37", "line", "solid"], description: "hatch 무늬" },
      hs: { type: "number", description: "hatch 빗금 간격(mm)" },
      sym: { type: "string", description: "fcf 기하공차 기호 이름 (직각도·평행도·위치도·진원도·평면도·동심도 등)" },
      tol: { type: "string", description: "fcf 공차 값 (예: 0.05, Ø0.1)" },
      dat: { type: "string", description: "fcf 데이텀 (예: A, A B)" },
      ra: { type: "string", description: "rough 표면 거칠기 (예: Ra 1.6)" },
      rev: { type: "number", description: "회전체 각도(도, 360=한 바퀴). axis와 함께 닫힌 도형에" },
      axis: { type: "array", items: NUM, description: "회전축 두 점 [x1,y1,x2,y2]" },
      bop: { type: "string", enum: ["union", "subtract", "intersect"], description: "이 입체를 bto 입체에 합치기/빼기/겹친 곳만" },
      bto: { type: "integer", description: "불리언 대상 도형 id" },
      x1: NUM, y1: NUM, x2: NUM, y2: NUM, x: NUM, y: NUM, w: NUM, h: { type: "number", description: "rect의 세로 길이 (3D 높이가 아님)" },
      cx: NUM, cy: NUM, r: NUM, a1: NUM, a2: NUM, off: NUM, size: NUM, ang: { type: "number", description: "dimdia/dimrad 지시선 각도(도)" },
      pts: { type: "array", items: { type: "array", items: NUM } },
      bulges: { type: "array", items: NUM, description: "polyline 곡선 구간: bulges[i] = 점 i→i+1 구간의 tan(호 각도/4). 0 직선, +1 반시계 반원, -1 시계 반원, 0.4142 = 반시계 90°" },
      closed: { type: "boolean" },
      text: { type: "string" },
      layer: { type: "string" },
      height: { type: "number", description: "3D 밀어 올리기 높이(mm)" },
      z: { type: "number", description: "3D 바닥 높이(mm)" },
      v: { type: "number", description: "전압(V)" },
      i: { type: "number", description: "전류(A)" },
      t: { type: "number", description: "고정 온도(°C)" },
      p: { type: "number", description: "발열(W). 3D는 도형 부피 전체, 2D는 깊이 1m당 W" },
      mat: { type: "string", enum: Object.keys(CAD.MATERIALS), description: "재질 이름 → ε·k·μ 자동 채움" },
      eps: { type: "number", description: "비유전율 ε (전기장)" },
      k: { type: "number", description: "열전도율 W/mK (열전도)" },
      mu: { type: "number", description: "비투자율 μ (자기장, 철 ≈ 1000~5000)" },
      wall: { type: "boolean" },
    },
    required: ["type"],
  };

  const TOOLS = [
    { name: "get_drawing", description: "현재 도면의 층과 모든 도형(id, 좌표, 속성)과 전체 범위를 JSON으로 받습니다.", input_schema: { type: "object", properties: {} } },
    {
      name: "look",
      description: "도면을 그림(PNG)으로 봅니다. view: '2d'(기본, 전체가 보이게 맞춤), '3d'(3D 화면), 'sim'(마지막 시뮬레이션 결과).",
      input_schema: { type: "object", properties: { view: { type: "string", enum: ["2d", "3d", "sim"] } } },
    },
    {
      name: "add_entities",
      description: "도형 여러 개를 추가합니다. rect의 h는 세로 길이이고, 3D 높이는 height입니다. 추가된 id 목록을 돌려줍니다.",
      input_schema: { type: "object", properties: { entities: { type: "array", items: ENTITY_SCHEMA } }, required: ["entities"] },
    },
    {
      name: "update_entities",
      description: "도형의 값을 바꿉니다. 각 항목에 id와 바꿀 필드만 넣으세요(좌표, layer, height, z, v, i, t, p, mat, eps, k, mu, wall, text 등). 속성을 없애려면 값을 null로.",
      input_schema: {
        type: "object",
        properties: { updates: { type: "array", items: { type: "object", properties: Object.assign({ id: { type: "integer" } }, ENTITY_SCHEMA.properties), required: ["id"] } } },
        required: ["updates"],
      },
    },
    {
      name: "delete_entities",
      description: "id로 도형을 지웁니다.",
      input_schema: { type: "object", properties: { ids: { type: "array", items: { type: "integer" } } }, required: ["ids"] },
    },
    {
      name: "transform_entities",
      description: "도형을 이동(move: dx,dy) · 복사(copy: dx,dy, count=반복 개수) · 회전(rotate: cx,cy,angle) · 크기(scale: cx,cy,factor) · 대칭 복사(mirror: x1,y1,x2,y2 대칭선)합니다.",
      input_schema: {
        type: "object",
        properties: {
          ids: { type: "array", items: { type: "integer" } },
          op: { type: "string", enum: ["move", "copy", "rotate", "scale", "mirror"] },
          dx: NUM, dy: NUM, count: { type: "integer" }, cx: NUM, cy: NUM, angle: NUM, factor: NUM, x1: NUM, y1: NUM, x2: NUM, y2: NUM,
        },
        required: ["ids", "op"],
      },
    },
    {
      name: "fillet_corners",
      description: "사각형·폴리선의 꼭짓점을 반지름 radius로 둥글게(모깎기) 합니다. vertex(0부터)를 주면 그 꼭짓점만, 없으면 가능한 모든 꼭짓점.",
      input_schema: { type: "object", properties: { id: { type: "integer" }, radius: NUM, vertex: { type: "integer" } }, required: ["id", "radius"] },
    },
    {
      name: "join_entities",
      description: "끝이 맞닿은 선·호·열린 폴리선을 하나의 폴리선으로 합칩니다 (고리가 되면 닫힌 폴리선 → 높이를 주면 입체).",
      input_schema: { type: "object", properties: { ids: { type: "array", items: { type: "integer" } } }, required: ["ids"] },
    },
    {
      name: "set_layer",
      description: "층을 만들거나 바꿉니다. color는 #rrggbb, linetype은 선 종류, current=true면 이후 새 도형의 기본 층, hidden=true면 숨김.",
      input_schema: { type: "object", properties: { name: { type: "string" }, color: { type: "string" }, linetype: { type: "string", enum: ["continuous", "center", "hidden", "phantom"] }, current: { type: "boolean" }, hidden: { type: "boolean" } }, required: ["name"] },
    },
    { name: "clear_drawing", description: "도면의 모든 도형을 지웁니다 (층은 남음). 새로 그릴 때만 쓰세요.", input_schema: { type: "object", properties: {} } },
    {
      name: "set_drawing_info",
      description: "도면 정보(PDF 표제란)를 정합니다. 준 항목만 바뀜: name(도면 이름), number(도면번호), material(재질), author(작성자), note(비고).",
      input_schema: { type: "object", properties: { name: { type: "string" }, number: { type: "string" }, material: { type: "string" }, author: { type: "string" }, note: { type: "string" } } },
    },
    {
      name: "run_simulation",
      description: "시뮬레이션을 실행하고 결과 숫자와 그림을 받습니다. kind: electro(정전기장, v 필요) · magnet(자기장, i 필요) · heat(열전도, t 필요) · cfd(유체). dimension='3d'면 네 종류 모두 도형의 높이·z대로 3D 입체 공간에서 계산 (단면: slice_axis z=위에서 | y=앞에서, slice_position 0~1). 3D 전기장은 전극이 하나(+0V)면 정전용량도 알려 줌. 재질(eps·k·mu)과 발열(p)을 반영. resolution=격자 칸 수(기본 12000, 3D 전기·자기·열은 ×10, 3D 유체는 ×8), reynolds(cfd, 기본 100), show(cfd: speed|vort|press), ground(3D cfd 바닥, 기본 true), ambient(heat 주변 온도, 기본 20), background_k(heat 바깥 매질 열전도율 W/mK, 기본 공기 0.026).",
      input_schema: {
        type: "object",
        properties: { kind: { type: "string", enum: ["electro", "magnet", "heat", "cfd"] }, dimension: { type: "string", enum: ["2d", "3d"] }, slice_axis: { type: "string", enum: ["z", "y"] }, slice_position: NUM, resolution: NUM, reynolds: NUM, show: { type: "string", enum: ["speed", "vort", "press"] }, ambient: NUM, ground: { type: "boolean" }, background_k: NUM },
        required: ["kind"],
      },
    },
    {
      name: "show_view",
      description: "사용자 화면을 바꿉니다: '2d' 도면, '3d' 입체, 'sim' 시뮬레이션.",
      input_schema: { type: "object", properties: { view: { type: "string", enum: ["2d", "3d", "sim"] } }, required: ["view"] },
    },
    {
      name: "export_file",
      description: "파일을 만들어 사용자 기기에 내려받게 합니다. pdf(인쇄 도면: paper A4~A1, orientation, mono) · dxf(오토캐드 등 2D CAD, with3d=true면 3D 면 포함) · step(3D 솔리드: SolidWorks·Inventor·Fusion·FreeCAD) · stl(3D 프린터) · obj · svg · json(이 앱 원본) · vtk/csv(마지막 시뮬레이션 결과: ParaView·엑셀). DWG는 지원하지 않으니 DXF를 권하세요.",
      input_schema: {
        type: "object",
        properties: { format: { type: "string", enum: ["pdf", "dxf", "step", "svg", "stl", "obj", "json", "vtk", "csv"] }, with3d: { type: "boolean" }, paper: { type: "string", enum: ["A4", "A3", "A2", "A1"] }, orientation: { type: "string", enum: ["landscape", "portrait"] }, mono: { type: "boolean" } },
        required: ["format"],
      },
    },
  ];

  // AI 입력 → 앱 도형 (base가 있으면 그 위에 덮어씀, null은 그 값 지우기)
  function fromAi(src, base) {
    const e = Object.assign({}, base || {});
    Object.keys(src).forEach(function (k) {
      if (k === "id") return;
      if (src[k] === null) delete e[k];
      else e[k] = src[k];
    });
    // 재질 이름만 주면 그 재질 값(ε·k·μ)을 채움 (직접 준 값이 우선)
    const m = src.mat && CAD.MATERIALS[src.mat];
    if (m) ["eps", "k", "mu"].forEach(function (p) { if (src[p] === undefined) e[p] = m[p]; });
    if (src.mat === null) ["eps", "k", "mu"].forEach(function (p) { if (src[p] === undefined) delete e[p]; });
    return CAD.normalize(e);
  }

  // 앱 도형 → AI에게 보여 줄 모양 (소수점 정리)
  function toAi(e) {
    const o = Object.assign({}, e);
    Object.keys(o).forEach(function (k) { if (typeof o[k] === "number") o[k] = Math.round(o[k] * 1000) / 1000; });
    if (o.pts) o.pts = o.pts.map(function (p) { return [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]; });
    return o;
  }

  function img(dataUrl) {
    return { type: "image", source: { type: "base64", media_type: "image/png", data: dataUrl.split(",")[1] } };
  }

  function idsToEntities(ids) {
    const list = (ids || []).map(CAD.byId).filter(Boolean);
    if (!list.length) throw new Error("해당 id의 도형이 없음: " + JSON.stringify(ids));
    return list;
  }

  // ---------- 도구 실행 ----------
  function runTool(name, input) {
    input = input || {};
    switch (name) {
      case "get_drawing": {
        const ex = CAD.extents();
        return JSON.stringify({
          name: S.doc.name, units: "mm", currentLayer: S.doc.current,
          layers: S.doc.layers, extents: ex && ex.map(function (v) { return Math.round(v * 1000) / 1000; }),
          selection: Array.from(S.selection),
          entities: S.doc.entities.map(toAi),
        });
      }
      case "look": {
        let url;
        if (input.view === "3d") { CAD.showView("3d"); url = CAD.snapshot3d(); }
        else if (input.view === "sim") url = CAD.simJob() ? CAD.simSnapshot() : null;
        else url = CAD.snapshotPng();
        if (!url) return "그림을 만들 수 없어요 (" + (input.view || "2d") + ")";
        return [{ type: "text", text: input.view === "sim" ? "마지막 시뮬레이션 결과" : "도면 그림 (어두운 배경, 격자, 모서리에 좌표 범위 표시)" }, img(url)];
      }
      case "add_entities": {
        if (!Array.isArray(input.entities)) throw new Error("entities 배열이 필요");
        const ids = [], errors = [];
        input.entities.forEach(function (src, k) {
          try {
            if (src.layer && !CAD.layerByName(src.layer)) CAD.addLayer(src.layer);
            ids.push(CAD.add(fromAi(src), true).id);
          } catch (err) { errors.push("#" + k + ": " + err.message); }
        });
        CAD.changed();
        return JSON.stringify({ added: ids, errors: errors });
      }
      case "update_entities": {
        const done = [], errors = [];
        (input.updates || []).forEach(function (u) {
          const e = CAD.byId(u.id);
          if (!e) { errors.push("id " + u.id + " 없음"); return; }
          try {
            if (u.layer && !CAD.layerByName(u.layer)) CAD.addLayer(u.layer);
            const n = fromAi(u, e);
            const id = e.id;
            Object.keys(e).forEach(function (k) { delete e[k]; });
            Object.assign(e, n, { id: id });
            done.push(id);
          } catch (err) { errors.push("id " + u.id + ": " + err.message); }
        });
        CAD.changed();
        return JSON.stringify({ updated: done, errors: errors });
      }
      case "delete_entities":
        CAD.remove(input.ids || []);
        return JSON.stringify({ deleted: input.ids || [] });
      case "fillet_corners": {
        const e = idsToEntities([input.id])[0];
        if (!e || (e.type !== "rect" && e.type !== "polyline")) throw new Error("사각형이나 폴리선 id가 필요해요");
        const r = Number(input.radius);
        if (!(r > 0)) throw new Error("radius는 0보다 커야 함");
        if (input.vertex === undefined || input.vertex === null) {
          const c = CAD.filletAll(e, r);
          CAD.changed();
          return JSON.stringify({ filleted: c, entity: toAi(e) });
        }
        const work = JSON.parse(JSON.stringify(e));
        CAD.toPolyline(work);
        const res = CAD.filletVertex(work, Number(input.vertex), r);
        if (res !== true) throw new Error(res);
        Object.keys(e).forEach(function (k) { if (k !== "id") delete e[k]; });
        Object.assign(e, work, { id: e.id });
        CAD.changed();
        return JSON.stringify({ entity: toAi(e) });
      }
      case "join_entities": {
        const res = CAD.joinEntities(idsToEntities(input.ids));
        if (!res.length) throw new Error("끝이 맞닿은 도형이 2개 이상 있어야 해요");
        const gone = new Set();
        res.forEach(function (r) { r.used.forEach(function (id) { gone.add(id); }); });
        S.doc.entities = S.doc.entities.filter(function (e) { return !gone.has(e.id); });
        const made = res.map(function (r) { const e = CAD.normalize(r.poly); e.layer = r.poly.layer; e.id = S.doc.nextId++; S.doc.entities.push(e); return toAi(e); });
        CAD.changed();
        return JSON.stringify({ created: made, removed: Array.from(gone) });
      }
      case "transform_entities": {
        const list = idsToEntities(input.ids);
        const n = Number;
        let made = [];
        if (input.op === "move") CAD.move(list, n(input.dx) || 0, n(input.dy) || 0);
        else if (input.op === "copy") {
          const count = Math.max(1, Math.min(200, Math.round(n(input.count) || 1)));
          for (let c = 1; c <= count; c++) {
            const copies = list.map(CAD.clone);
            CAD.move(copies, (n(input.dx) || 0) * c, (n(input.dy) || 0) * c);
            copies.forEach(function (e) { S.doc.entities.push(e); made.push(e.id); });
          }
        } else if (input.op === "rotate") CAD.rotate(list, n(input.cx) || 0, n(input.cy) || 0, n(input.angle) || 0);
        else if (input.op === "scale") {
          if (!(n(input.factor) > 0)) throw new Error("factor는 0보다 커야 함");
          CAD.scaleBy(list, n(input.cx) || 0, n(input.cy) || 0, n(input.factor));
        } else if (input.op === "mirror") {
          const copies = list.map(CAD.clone);
          CAD.mirror(copies, n(input.x1) || 0, n(input.y1) || 0, n(input.x2) || 0, n(input.y2) || 1);
          copies.forEach(function (e) { S.doc.entities.push(e); made.push(e.id); });
        } else throw new Error("모르는 op: " + input.op);
        CAD.changed();
        return JSON.stringify({ ok: true, newIds: made });
      }
      case "set_layer": {
        const l = CAD.addLayer(input.name, input.color);
        if (input.linetype && CAD.LINETYPES[input.linetype]) { if (input.linetype === "continuous") delete l.lt; else l.lt = input.linetype; }
        if (input.hidden !== undefined) l.hidden = Boolean(input.hidden);
        if (input.current) S.doc.current = l.name;
        CAD.changed();
        return JSON.stringify(l);
      }
      case "clear_drawing":
        S.doc.entities = [];
        S.selection.clear();
        CAD.changed();
        return "모두 지웠어요";
      case "set_drawing_info":
      case "set_drawing_name": {
        if (input.name) S.doc.name = String(input.name);
        S.doc.meta = S.doc.meta || {};
        ["number", "material", "author", "note"].forEach(function (k) { if (input[k] !== undefined) S.doc.meta[k] = String(input[k]); });
        CAD.changed();
        return JSON.stringify({ name: S.doc.name, meta: S.doc.meta });
      }
      case "run_simulation": {
        CAD.showView("sim");
        CAD.setSimForm && CAD.setSimForm(input);
        const slice = {};
        if (input.slice_axis) slice.axis = input.slice_axis;
        if (input.slice_position !== undefined) slice.t = Number(input.slice_position);
        const text = CAD.simRunToEnd({ kind: input.kind, res: input.resolution, re: input.reynolds, show: input.show, ambient: input.ambient, kbg: input.background_k, ground: input.ground, dimension: input.dimension, slice: slice }, input.dimension === "3d" ? (input.kind === "cfd" ? 12000 : 8000) : 5000);
        document.dispatchEvent(new CustomEvent("sim-progress"));
        return [{ type: "text", text: text }, img(CAD.simSnapshot())];
      }
      case "show_view":
        CAD.showView(input.view);
        return "화면: " + input.view;
      case "export_file": {
        const f = input.format;
        if (f === "pdf") { const r = CAD.exportPdf({ paper: input.paper, orientation: input.orientation, mono: input.mono }); return "PDF를 내려받게 했어요 (축척 " + r.label + ")"; }
        if (f === "step") { const r = CAD.exportStep(); return r.solids ? "STEP 솔리드 " + r.solids + "개를 내려받게 했어요" : "높이 있는 닫힌 도형이 없어 STEP을 만들 수 없어요"; }
        if (f === "vtk" || f === "csv") return CAD.simExport(f) ? f.toUpperCase() + " 결과 파일을 내려받게 했어요" : "먼저 시뮬레이션을 실행해야 해요";
        if (f === "obj") { const r = CAD.makeObj(); if (!r.triangles) return "입체가 없어요"; CAD.download(CAD.safeName() + ".obj", r.text, "model/obj"); return "OBJ를 내려받게 했어요"; }
        if (f === "dxf") CAD.exportDxf({ with3d: Boolean(input.with3d) });
        else if (f === "svg") CAD.exportSvg(input.mono);
        else if (f === "stl") CAD.exportStl();
        else if (f === "json") CAD.exportJson();
        return f.toUpperCase() + " 파일을 내려받게 했어요";
      }
    }
    throw new Error("모르는 도구: " + name);
  }

  // ---------- 대화 ----------
  function loadSdk() {
    if (!sdkPromise) sdkPromise = import(SDK_URL).then(function (m) { return m.default || m.Anthropic; }).catch(function (e) { sdkPromise = null; throw e; });
    return sdkPromise;
  }

  function apiKey() { return localStorage.getItem(KEY_STORE) || ""; }
  function model() { return localStorage.getItem(MODEL_STORE) || "claude-opus-5-5"; }

  function addBubble(role, text, extra) {
    const box = document.getElementById("ai-log");
    const div = document.createElement("div");
    div.className = "ai-msg " + role;
    if (extra && extra.image) {
      const im = document.createElement("img");
      im.src = extra.image;
      div.appendChild(im);
    }
    const p = document.createElement("div");
    p.textContent = text;
    div.appendChild(p);
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
    if (role !== "tool") saveLog();
    return div;
  }

  function saveLog() {
    const box = document.getElementById("ai-log");
    const items = Array.from(box.querySelectorAll(".ai-msg.user, .ai-msg.assistant, .ai-msg.cost")).slice(-40).map(function (d) {
      return { role: d.classList.contains("user") ? "user" : d.classList.contains("cost") ? "tool cost" : "assistant", text: d.lastChild.textContent };
    });
    try { localStorage.setItem(LOG_STORE, JSON.stringify(items)); } catch (e) {}
  }

  const TOOL_LABEL = {
    get_drawing: "도면 읽는 중", look: "그림 확인", add_entities: "도형 추가", update_entities: "도형 수정", delete_entities: "도형 삭제",
    transform_entities: "도형 변형", set_layer: "층 설정", clear_drawing: "도면 비우기", set_drawing_name: "이름 정하기",
    run_simulation: "시뮬레이션", show_view: "화면 전환", export_file: "파일 만들기", set_drawing_info: "도면 정보", fillet_corners: "모깎기", join_entities: "합치기",
  };

  async function send(text) {
    if (busy) return;
    text = String(text || "").trim();
    if (!text && !pendingImage) return;
    if (!apiKey()) { openSettings(true); return; }
    busy = true;
    setBusy(true);
    const content = [];
    if (pendingImage) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: pendingImage.split(",")[1] } });
    content.push({ type: "text", text: text || "이 그림을 보고 도면으로 그려 줘." });
    addBubble("user", text || "(사진)", pendingImage ? { image: pendingImage } : null);
    pendingImage = null;
    updateAttach();
    messages.push({ role: "user", content: content });
    CAD.checkpoint(); // 이번 답변 전체를 되돌리기 한 번으로
    const thinking = addBubble("tool", "생각하는 중…");
    const spent = { usd: 0, input: 0, read: 0, write: 0, output: 0, calls: 0 };
    let Anthropic;
    try {
      Anthropic = await loadSdk();
      const client = new Anthropic({ apiKey: apiKey(), dangerouslyAllowBrowser: true });
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        const response = await client.beta.messages.create({
          model: model(),
          max_tokens: 16000,
          // 재사용(캐싱): 도구 설명+안내문은 고정 지점, 대화는 끝까지 자동으로 표시
          // → 다음 요청에서 이미 보낸 부분은 약 1/20 값으로 읽음 (5분 동안 유지)
          system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
          tools: TOOLS,
          messages: messages,
          cache_control: { type: "ephemeral" },
          output_config: { effort: "medium" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        });
        messages.push({ role: "assistant", content: response.content });
        addUsage(spent, response);
        response.content.forEach(function (b) {
          if (b.type === "text" && b.text.trim()) addBubble("assistant", b.text.trim());
        });
        if (response.stop_reason === "refusal") {
          addBubble("tool", "이 요청은 처리할 수 없다고 응답했어요. 표현을 바꿔 다시 물어봐 주세요.");
          messages.pop();
          break;
        }
        if (response.stop_reason === "max_tokens") { addBubble("tool", "답이 너무 길어 중간에 끊겼어요. '계속'이라고 보내 주세요."); break; }
        if (response.stop_reason === "pause_turn") continue;
        if (response.stop_reason !== "tool_use") break;
        const results = [];
        response.content.forEach(function (b) {
          if (b.type !== "tool_use") return;
          thinking.lastChild.textContent = (TOOL_LABEL[b.name] || b.name) + "…";
          let out, isError = false;
          try { out = runTool(b.name, b.input); }
          catch (err) { out = "오류: " + err.message; isError = true; }
          results.push({ type: "tool_result", tool_use_id: b.id, content: out, is_error: isError || undefined });
          addBubble("tool", "🔧 " + (TOOL_LABEL[b.name] || b.name) + (isError ? " — " + out : ""));
        });
        messages.push({ role: "user", content: results });
        if (turn === MAX_TURNS - 1) addBubble("tool", "작업이 길어져 여기서 멈췄어요. '계속'이라고 보내면 이어서 해요.");
      }
    } catch (err) {
      // 실패한 사용자 메시지는 대화에서 빼서 다시 보낼 수 있게
      while (messages.length && messages[messages.length - 1].role === "user" && messages[messages.length - 1].content.some(function (c) { return c.type === "text"; })) messages.pop();
      fixDangling();
      addBubble("tool", errorText(err, Anthropic));
    } finally {
      thinking.remove();
      if (spent.calls) addBubble("tool cost", recordCost(spent));
      busy = false;
      setBusy(false);
    }
  }

  // ---------- 요금 계산 ----------
  function addUsage(spent, response) {
    const u = response.usage || {};
    const pr = PRICES[response.model] || PRICES[model()] || PRICES["claude-opus-5-5"];
    const input = u.input_tokens || 0, read = u.cache_read_input_tokens || 0, write = u.cache_creation_input_tokens || 0, output = u.output_tokens || 0;
    spent.usd += (input * pr[0] + output * pr[1] + read * pr[2] + write * pr[3]) / 1e6;
    spent.input += input; spent.read += read; spent.write += write; spent.output += output;
    spent.calls++;
  }

  function krwRate() { return Number(localStorage.getItem(RATE_STORE)) || 1400; }
  function won(usd) { return "₩" + Math.round(usd * krwRate()).toLocaleString("ko-KR"); }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function loadUsage() {
    let u;
    try { u = JSON.parse(localStorage.getItem(USAGE_STORE)); } catch (e) {}
    u = u || { day: "", dayUsd: 0, month: "", monthUsd: 0, totalUsd: 0, requests: 0 };
    const t = todayKey();
    if (u.day !== t) { u.day = t; u.dayUsd = 0; }
    if (u.month !== t.slice(0, 7)) { u.month = t.slice(0, 7); u.monthUsd = 0; }
    return u;
  }

  // 이번 요청 요금을 누적하고 보여 줄 한 줄을 만듦
  function recordCost(spent) {
    const u = loadUsage();
    u.dayUsd += spent.usd; u.monthUsd += spent.usd; u.totalUsd += spent.usd; u.requests++;
    try { localStorage.setItem(USAGE_STORE, JSON.stringify(u)); } catch (e) {}
    const allIn = spent.input + spent.read + spent.write;
    const reuse = allIn ? Math.round((spent.read / allIn) * 100) : 0;
    renderUsage();
    return "💰 이번 요청 약 " + won(spent.usd) + " ($" + spent.usd.toFixed(3) + ") · 재사용 " + reuse + "% · 오늘 " + won(u.dayUsd) + " · 이번 달 " + won(u.monthUsd);
  }

  function renderUsage() {
    const el = document.getElementById("ai-usage");
    if (!el) return;
    const u = loadUsage();
    el.textContent = "오늘 " + won(u.dayUsd) + " · 이번 달 " + won(u.monthUsd) + " ($" + u.monthUsd.toFixed(2) + ") · 지금까지 " + won(u.totalUsd) + " (" + u.requests + "번)";
  }

  // 도구 호출만 있고 결과가 없는 상태로 끝나면 대화가 깨지므로 정리
  function fixDangling() {
    const last = messages[messages.length - 1];
    if (last && last.role === "assistant" && last.content.some(function (b) { return b.type === "tool_use"; })) messages.pop();
  }

  function errorText(err, A) {
    if (A && A.AuthenticationError && err instanceof A.AuthenticationError) return "API 키가 맞지 않아요. ⚙에서 키를 다시 넣어 주세요.";
    if (A && A.PermissionDeniedError && err instanceof A.PermissionDeniedError) return "이 키로는 이 모델을 쓸 수 없어요. ⚙에서 모델을 바꿔 보세요.";
    if (A && A.RateLimitError && err instanceof A.RateLimitError) return "요청이 너무 많아요. 잠시 뒤 다시 보내 주세요.";
    if (A && A.APIConnectionError && err instanceof A.APIConnectionError) return "인터넷 연결을 확인해 주세요.";
    if (A && A.APIError && err instanceof A.APIError) return "AI 서버 오류 (" + (err.status || "?") + "): " + (err.message || "");
    if (!A) return "AI 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.";
    return "오류: " + (err && err.message ? err.message : String(err));
  }

  function setBusy(on) {
    const b = document.getElementById("ai-send");
    if (b) { b.disabled = on; b.textContent = on ? "…" : "보내기"; }
  }

  // ---------- 사진 붙이기 (손 스케치 → 도면) ----------
  function attachImage(file) {
    const reader = new FileReader();
    reader.onload = function () {
      const im = new Image();
      im.onload = function () {
        const k = Math.min(1, 1568 / Math.max(im.width, im.height));
        const cv = document.createElement("canvas");
        cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
        pendingImage = cv.toDataURL("image/jpeg", 0.85);
        updateAttach();
      };
      im.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function updateAttach() {
    const el = document.getElementById("ai-attach-preview");
    if (!el) return;
    el.hidden = !pendingImage;
    if (pendingImage) el.querySelector("img").src = pendingImage;
  }

  // ---------- 설정 ----------
  function openSettings(force) {
    const box = document.getElementById("ai-settings");
    box.hidden = force ? false : !box.hidden;
    document.getElementById("ai-key").value = apiKey();
    document.getElementById("ai-model").value = model();
    document.getElementById("ai-rate").value = krwRate();
    renderUsage();
  }

  function init() {
    try {
      const old = JSON.parse(localStorage.getItem(LOG_STORE) || "[]");
      old.forEach(function (m) { addBubble(m.role, m.text); });
      if (old.length) addBubble("tool", "— 지난 대화 기록 (AI는 이전 대화를 기억하지 않지만 도면은 읽을 수 있어요) —");
    } catch (e) {}
    if (!apiKey()) addBubble("assistant", "안녕하세요! 같이 도면을 그려요. 먼저 ⚙ 버튼에서 Anthropic API 키를 넣어 주세요. 예: \"가로 200 세로 120 철판에 모서리에서 15mm 떨어진 지름 10 구멍 4개 그려 줘\"");
    document.getElementById("ai-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      const input = document.getElementById("ai-input");
      const t = input.value;
      input.value = "";
      send(t);
    });
    document.getElementById("ai-input").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); document.getElementById("ai-form").requestSubmit(); }
    });
    document.getElementById("ai-gear").addEventListener("click", function () { openSettings(false); });
    document.getElementById("ai-save-key").addEventListener("click", function () {
      const k = document.getElementById("ai-key").value.trim();
      if (k) localStorage.setItem(KEY_STORE, k); else localStorage.removeItem(KEY_STORE);
      localStorage.setItem(MODEL_STORE, document.getElementById("ai-model").value);
      const rate = Number(document.getElementById("ai-rate").value);
      if (rate > 0) localStorage.setItem(RATE_STORE, String(rate));
      document.getElementById("ai-settings").hidden = true;
      addBubble("tool", k ? "저장했어요. 이제 말을 걸어 보세요." : "키를 지웠어요.");
    });
    document.getElementById("ai-usage-reset").addEventListener("click", function () {
      if (!window.confirm("요금 기록을 0으로 지울까요? (실제 청구에는 영향 없음)")) return;
      localStorage.removeItem(USAGE_STORE);
      renderUsage();
    });
    document.getElementById("ai-new").addEventListener("click", function () {
      messages = [];
      document.getElementById("ai-log").innerHTML = "";
      localStorage.removeItem(LOG_STORE);
      addBubble("tool", "새 대화를 시작해요.");
    });
    document.getElementById("ai-file").addEventListener("change", function (ev) {
      if (ev.target.files[0]) attachImage(ev.target.files[0]);
      ev.target.value = "";
    });
    document.getElementById("ai-attach-clear").addEventListener("click", function () { pendingImage = null; updateAttach(); });
    document.querySelectorAll("[data-ai-suggest]").forEach(function (b) {
      b.addEventListener("click", function () { send(b.textContent); });
    });
  }

  Object.assign(CAD, { initAi: init, aiSend: send, aiRunTool: runTool, aiTools: TOOLS });
})();
