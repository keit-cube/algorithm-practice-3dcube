/* Cube Practice - offline 3D cube engine (no external libraries) */
(() => {
  "use strict";

  const STORAGE_KEY = "cube-practice-algorithms-v2";
  const LEGACY_STORAGE_KEY = "cube-practice-algorithms-v1";
  const SETTINGS_STORAGE_KEY = "cube-practice-settings-v1";
  const PRACTICE_SELECTION_STORAGE_KEY = "cube-practice-selected-algorithms-v1";
  // Initial procedure catalog is published beside index.html on GitHub Pages.
  const DEFAULT_CSV_PATH = "./default_algorithms.csv";
  const DEFAULT_CSV_META_KEY = "cube-practice-github-default-csv-v1";
  // Palette slots retain their familiar names, but every displayed color can be customized.
  // Opposite pairs remain fixed: white/yellow, red/orange, green/blue.
  const COLOR_DEFINITIONS = {
    white:  { label: "白系", vector: [0, 1, 0], defaultHex: "#f7f7f2" },
    yellow: { label: "黄系", vector: [0, -1, 0], defaultHex: "#ffd52a" },
    red:    { label: "赤系", vector: [1, 0, 0], defaultHex: "#d92f3a" },
    orange: { label: "橙系", vector: [-1, 0, 0], defaultHex: "#ff8a22" },
    green:  { label: "緑系", vector: [0, 0, 1], defaultHex: "#19a65b" },
    blue:   { label: "青系", vector: [0, 0, -1], defaultHex: "#2874d8" }
  };
  const COLOR_IDS = Object.keys(COLOR_DEFINITIONS);
  const OPPOSITE_COLOR = { white: "yellow", yellow: "white", red: "orange", orange: "red", green: "blue", blue: "green" };
  const DEFAULT_CUBE_SETTINGS = {
    upColor: "white",
    frontColor: "green",
    palette: Object.fromEntries(Object.entries(COLOR_DEFINITIONS).map(([id, item]) => [id, item.defaultHex]))
  };
  let cubeSettings = structuredCloneSafe(DEFAULT_CUBE_SETTINGS);
  let FACE_COLORS = {
    "+x": DEFAULT_CUBE_SETTINGS.palette.red,
    "-x": DEFAULT_CUBE_SETTINGS.palette.orange,
    "+y": DEFAULT_CUBE_SETTINGS.palette.white,
    "-y": DEFAULT_CUBE_SETTINGS.palette.yellow,
    "+z": DEFAULT_CUBE_SETTINGS.palette.green,
    "-z": DEFAULT_CUBE_SETTINGS.palette.blue
  };
  const DIRECTIONS = {
    "+x": [1, 0, 0], "-x": [-1, 0, 0],
    "+y": [0, 1, 0], "-y": [0, -1, 0],
    "+z": [0, 0, 1], "-z": [0, 0, -1]
  };
  const FACE_ORDER = ["+z", "-z", "+x", "-x", "+y", "-y"];
  const FACE_CLASSES = {
    "+z": "front", "-z": "back", "+x": "right", "-x": "left", "+y": "up", "-y": "down"
  };
  const $ = (id) => document.getElementById(id);
  const select = $("algorithmSelect");
  const viewer = $("viewer");
  const cubeCanvas = $("cubeCanvas");
  const cubeContext = cubeCanvas?.getContext("2d");
  const moveList = $("moveList");
  const status = $("status");
  const statusText = $("statusText");
  const successBanner = $("successBanner");
  const manageNotice = $("manageNotice");

  let algorithms = [];
  let deleteAlgorithmSelection = new Set();
  let practiceSelections = { "3x3x3": new Set(), "3x3x3-bld": new Set(), "2x2x2": new Set() };
  let currentAlgorithm = null;
  let currentMode = "3x3x3";
  let inverseSetupMoves = [];
  // U-face adjustment added after the algorithm scramble (used for display only).
  let postScrambleAuf = "";
  let userMoves = [];
  // When the user explicitly restores a completed cube, start subsequent moves
  // from the solved state while keeping the selected algorithm available.
  let solvedBaseActive = false;
  // Positive cameraX tilts the view down onto the U face. The former negative
  // angle showed the underside instead, making the top look black.
  const DEFAULT_CAMERA_X = 28;
  const DEFAULT_CAMERA_Y = -35;
  let cameraX = DEFAULT_CAMERA_X;
  let cameraY = DEFAULT_CAMERA_Y;
  let resizeObserver = null;
  let pointerDrag = null;
  let activeAnimation = null;
  let moveQueue = [];
  let animationFrameId = 0;
  const TURN_DURATION_MS = 260;
  const HALF_TURN_DURATION_MS = 360;

  function newId() {
    return globalThis.crypto?.randomUUID?.() || `custom-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function structuredCloneSafe(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isValidHexColor(value) {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
  }

  function loadCubeSettings() {
    cubeSettings = structuredCloneSafe(DEFAULT_CUBE_SETTINGS);
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          if (COLOR_IDS.includes(saved.upColor)) cubeSettings.upColor = saved.upColor;
          if (COLOR_IDS.includes(saved.frontColor)) cubeSettings.frontColor = saved.frontColor;
          if (saved.palette && typeof saved.palette === "object") {
            for (const id of COLOR_IDS) {
              if (isValidHexColor(saved.palette[id])) cubeSettings.palette[id] = saved.palette[id];
            }
          }
        }
      }
    } catch (error) {
      console.warn("キューブ設定を読み込めませんでした", error);
    }
    normalizeCubeOrientationSettings();
    updateFaceColorsFromSettings();
  }

  function normalizeCubeOrientationSettings() {
    if (!COLOR_IDS.includes(cubeSettings.upColor)) cubeSettings.upColor = "white";
    if (!COLOR_IDS.includes(cubeSettings.frontColor) ||
        cubeSettings.frontColor === cubeSettings.upColor ||
        cubeSettings.frontColor === OPPOSITE_COLOR[cubeSettings.upColor]) {
      cubeSettings.frontColor = COLOR_IDS.find((id) => id !== cubeSettings.upColor && id !== OPPOSITE_COLOR[cubeSettings.upColor] && id === "green") ||
        COLOR_IDS.find((id) => id !== cubeSettings.upColor && id !== OPPOSITE_COLOR[cubeSettings.upColor]);
    }
  }

  function vectorCross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }

  function vectorDot(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function directionKeyFromVector(vector) {
    const rounded = vector.map((component) => Math.round(component));
    if (rounded[0] === 1) return "+x";
    if (rounded[0] === -1) return "-x";
    if (rounded[1] === 1) return "+y";
    if (rounded[1] === -1) return "-y";
    if (rounded[2] === 1) return "+z";
    if (rounded[2] === -1) return "-z";
    throw new Error("色の向きを計算できませんでした。");
  }

  // Rotate the standard color scheme as a rigid cube so the chosen colors occupy U and F.
  function updateFaceColorsFromSettings() {
    const upVector = COLOR_DEFINITIONS[cubeSettings.upColor].vector;
    const frontVector = COLOR_DEFINITIONS[cubeSettings.frontColor].vector;
    const rightVector = vectorCross(upVector, frontVector);
    const nextFaceColors = {};
    for (const [colorId, definition] of Object.entries(COLOR_DEFINITIONS)) {
      const source = definition.vector;
      const target = [vectorDot(source, rightVector), vectorDot(source, upVector), vectorDot(source, frontVector)];
      nextFaceColors[directionKeyFromVector(target)] = cubeSettings.palette[colorId];
    }
    FACE_COLORS = nextFaceColors;
  }

  function saveCubeSettings() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(cubeSettings));
      const note = $("settingsNotice");
      if (note) note.textContent = "設定をこのブラウザに保存しました。";
    } catch (error) {
      const note = $("settingsNotice");
      if (note) note.textContent = "設定を保存できませんでした。ブラウザの保存領域を確認してください。";
      console.warn("キューブ設定を保存できませんでした", error);
    }
  }

  function updateOrientationSelects() {
    const upSelect = $("upColorSelect");
    const frontSelect = $("frontColorSelect");
    if (!upSelect || !frontSelect) return;
    const selectedUp = cubeSettings.upColor;
    const selectedFront = cubeSettings.frontColor;
    const excludedForUp = new Set([selectedFront, OPPOSITE_COLOR[selectedFront]]);
    upSelect.replaceChildren();
    for (const id of COLOR_IDS) {
      if (excludedForUp.has(id)) continue;
      const option = document.createElement("option");
      option.value = id;
      option.textContent = `${COLOR_DEFINITIONS[id].label}（${cubeSettings.palette[id].toUpperCase()}）`;
      upSelect.appendChild(option);
    }
    upSelect.value = selectedUp;

    const excluded = new Set([selectedUp, OPPOSITE_COLOR[selectedUp]]);
    frontSelect.replaceChildren();
    for (const id of COLOR_IDS) {
      if (excluded.has(id)) continue;
      const option = document.createElement("option");
      option.value = id;
      option.textContent = `${COLOR_DEFINITIONS[id].label}（${cubeSettings.palette[id].toUpperCase()}）`;
      frontSelect.appendChild(option);
    }
    frontSelect.value = selectedFront;
  }

  function renderCubeSettings() {
    updateOrientationSelects();
    document.querySelectorAll("[data-palette-color]").forEach((input) => {
      const id = input.dataset.paletteColor;
      if (COLOR_IDS.includes(id)) input.value = cubeSettings.palette[id];
    });
  }

  function applyCubeSettings() {
    normalizeCubeOrientationSettings();
    updateFaceColorsFromSettings();
    updateOrientationSelects();
    saveCubeSettings();
    renderCube();
    updateStatus(stateIsSolved(buildCurrentState()));
  }

  function resetPaletteToDefaults() {
    for (const id of COLOR_IDS) cubeSettings.palette[id] = COLOR_DEFINITIONS[id].defaultHex;
    renderCubeSettings();
    applyCubeSettings();
    const note = $("settingsNotice");
    if (note) note.textContent = "6色をデフォルト色に戻しました。設定を保存しました。";
  }

  function initializeCubeSettingsControls() {
    renderCubeSettings();
    $("upColorSelect").addEventListener("change", (event) => {
      cubeSettings.upColor = event.target.value;
      normalizeCubeOrientationSettings();
      applyCubeSettings();
    });
    $("frontColorSelect").addEventListener("change", (event) => {
      cubeSettings.frontColor = event.target.value;
      normalizeCubeOrientationSettings();
      applyCubeSettings();
    });
    document.querySelectorAll("[data-palette-color]").forEach((input) => {
      input.addEventListener("input", (event) => {
        const id = event.target.dataset.paletteColor;
        if (!COLOR_IDS.includes(id) || !isValidHexColor(event.target.value)) return;
        cubeSettings.palette[id] = event.target.value.toLowerCase();
        applyCubeSettings();
      });
      input.addEventListener("change", () => saveCubeSettings());
    });
    $("resetPaletteButton").addEventListener("click", resetPaletteToDefaults);
  }

  function normalizePuzzle(value, fallback = "3x3x3") {
    const normalized = String(value ?? "").trim().toLowerCase()
      .replaceAll("×", "x").replace(/[\s_\-]/g, "");
    if (["2x2", "2x2x2", "222", "2"].includes(normalized)) return "2x2x2";
    if (["3x3x3bld", "3x3bld", "333bld", "3bld", "bld"].includes(normalized)) return "3x3x3-bld";
    if (["3x3", "3x3x3", "333", "3", ""].includes(normalized)) return normalized ? "3x3x3" : fallback;
    throw new Error(`対象モード「${value}」は認識できません。3x3x3、3x3x3 BLD、または2x2x2を指定してください。`);
  }

  function puzzleLabel(puzzle) {
    if (puzzle === "2x2x2") return "2×2×2";
    if (puzzle === "3x3x3-bld") return "3×3×3 BLD";
    return "3×3×3";
  }

  function normalizeAlgorithmSource(source) {
    return String(source ?? "").trim().replace(/\s+/g, " ");
  }

  function formatAlgorithmForDisplay(item) {
    const commutator = item?.commutator;
    if (commutator && typeof commutator === "object" &&
        typeof commutator.operationA === "string" && typeof commutator.operationB === "string") {
      const setup = normalizeAlgorithmSource(commutator.setup);
      const operationA = normalizeAlgorithmSource(commutator.operationA);
      const operationB = normalizeAlgorithmSource(commutator.operationB);
      if (operationA && operationB) {
        return `${setup ? `${setup}: ` : ""}[${operationA}, ${operationB}]`;
      }
    }
    return String(item?.algorithm ?? "");
  }

  function normalizeCommutatorMetadata(rawCommutator, normalizedMoves, puzzle) {
    if (rawCommutator == null) return null;
    if (!rawCommutator || typeof rawCommutator !== "object" || Array.isArray(rawCommutator)) {
      throw new Error("コミュテーター情報の形式が正しくありません。");
    }
    const setup = normalizeAlgorithmSource(rawCommutator.setup);
    const operationA = normalizeAlgorithmSource(rawCommutator.operationA);
    const operationB = normalizeAlgorithmSource(rawCommutator.operationB);
    if (!operationA || !operationB) throw new Error("コミュテーター情報の操作A・操作Bが不足しています。");
    const setupMoves = setup ? parseAlgorithm(setup) : [];
    const aMoves = parseAlgorithm(operationA);
    const bMoves = parseAlgorithm(operationB);
    const expanded = [...setupMoves, ...aMoves, ...bMoves, ...invertMoves(aMoves), ...invertMoves(bMoves), ...invertMoves(setupMoves)];
    const expandedState = makeSolvedState(puzzle);
    for (const move of expanded) applyMove(expandedState, move, puzzle);
    if (expanded.join(" ") !== normalizedMoves.join(" ")) {
      throw new Error("コミュテーター情報と展開済み手順が一致しません。");
    }
    return { setup, operationA, operationB };
  }

  function skipWhitespace(input, index) {
    while (index < input.length && /\s/.test(input[index])) index++;
    return index;
  }

  function parseAlgorithm(source) {
    const input = String(source ?? "")
      .replace(/[’′＇]/g, "'")
      .replace(/Ｕ/g, "U").replace(/Ｄ/g, "D").replace(/Ｒ/g, "R")
      .replace(/Ｌ/g, "L").replace(/Ｆ/g, "F").replace(/Ｂ/g, "B")
      .replace(/\/\/[^\n]*/g, "")
      .replace(/^\s*#.*$/gm, "");
    let index = 0;

    function parseSequence(stops = []) {
      const result = [];
      while (true) {
        index = skipWhitespace(input, index);
        if (index >= input.length || stops.includes(input[index])) break;
        const ch = input[index];

        if (ch === "(") {
          index++;
          const group = parseSequence([")"]);
          if (input[index] !== ")") throw new Error("括弧 ) が不足しています。");
          index++;
          index = skipWhitespace(input, index);
          const repeatMatch = input.slice(index).match(/^([2-9])/);
          const repeat = repeatMatch ? Number(repeatMatch[1]) : 1;
          if (repeatMatch) index++;
          if (!group.length) throw new Error("空の括弧は使用できません。");
          if (result.length + group.length * repeat > 5000) throw new Error("手順が長すぎます。");
          for (let n = 0; n < repeat; n++) result.push(...group);
          continue;
        }

        if (ch === ":") {
            const setup = result.splice(0);
            if (!setup.length) {
                throw new Error("セットアップがありません。");
            }
            index++;
            index = skipWhitespace(input, index);
            if (input[index] !== "[") {
                throw new Error("セットアップの後には [A, B] の形式を指定してください。");
            }
            index++;
            const left = parseSequence([",", ":", "]"]);
            const separator = input[index];
            if (separator !== "," && separator !== ":") {
                throw new Error("[A, B] または [A: B] の形式が正しくありません。");
            }
            index++;
            const right = parseSequence(["]"]);
            if (input[index] !== "]") {
                throw new Error("括弧 ] が不足しています。");
            }
            index++;
            if (!left.length || !right.length) {
                throw new Error("交換子・共役子の中身が空です。");
            }
            const commutator = [
                ...left,
                ...right,
                ...invertMoves(left)
            ];
            if (separator === ",") {
                commutator.push(...invertMoves(right));
            }
            if (setup.length * 2 + commutator.length > 5000) {
                throw new Error("手順が長すぎます。");
            }
            result.push(
                ...setup,
                ...commutator,
                ...invertMoves(setup)
            );
            continue;
        }

        if (ch === "[") {
          index++;
          const left = parseSequence([",", ":", "]"]);
          const separator = input[index];
          if (separator !== "," && separator !== ":") throw new Error("[A, B] または [A: B] の形式が正しくありません。");
          index++;
          const right = parseSequence(["]"]);
          if (input[index] !== "]") throw new Error("括弧 ] が不足しています。");
          index++;
          if (!left.length || !right.length) throw new Error("交換子・共役子の中身が空です。");
          result.push(...left, ...right, ...invertMoves(left));
          if (separator === ",") result.push(...invertMoves(right));
          continue;
        }

        const match = input.slice(index).match(/^([URFDLB](?:w)?|[urfdlb]|[MESxyz])(2'?|')?/);
        if (!match) throw new Error(`「${ch}」は対応していない記号です。U/D/R/L/F/B、Uw/Fw/Rw/Lw/Dw/Bw、M/E/S、x/y/zを確認してください。`);
        const token = match[0].replace(/2'$/, "2");
        result.push(token);
        index += match[0].length;
      }
      return result;
    }

    const moves = parseSequence();
    index = skipWhitespace(input, index);
    if (index < input.length) throw new Error(`「${input[index]}」の位置を解釈できません。`);
    if (!moves.length) throw new Error("アルゴリズムが空です。");
    return moves;
  }

  function invertMove(move) {
    if (move.endsWith("2")) return move;
    return move.endsWith("'") ? move.slice(0, -1) : `${move}'`;
  }

  function invertMoves(moves) {
    // Every wide turn is represented by the corresponding outer-face and
    // middle-slice layers. Therefore its inverse is the same wide token with
    // the opposite suffix, including Dw' = D' + E'.
    return [...moves].reverse().map(invertMove);
  }

  function getMoveSpec(base, size) {
    const isWide = base.endsWith("w") || /^[urfdlb]$/.test(base);
    if (isWide && size === "2x2x2") {
      throw new Error("二層回転（Uw/Fw/Rw/Lw/Dw/Bw）は3×3×3系モードのみ対応しています。");
    }
    const face = base.endsWith("w") ? base[0].toUpperCase() : (isWide ? base.toUpperCase() : base);
    const coords = size === "2x2x2" ? [-1, 1] : [-1, 0, 1];
    const allLayers = [...coords];
    // Singmaster directions: a plain move is clockwise when looking
    // directly at that face from outside the cube. With +x=right,
    // +y=up and +z=front, U and D use the opposite signs from the old build.
    const faceSpecs = {
      U: { axis: "y", layers: [1], quarter: -1 },
      D: { axis: "y", layers: [-1], quarter: 1 },
      R: { axis: "x", layers: [1], quarter: -1 },
      L: { axis: "x", layers: [-1], quarter: 1 },
      F: { axis: "z", layers: [1], quarter: -1 },
      B: { axis: "z", layers: [-1], quarter: 1 }
    };
    let spec;
    if (faceSpecs[base]) {
      spec = { ...faceSpecs[base], layers: [...faceSpecs[base].layers] };
    } else if (isWide && faceSpecs[face]) {
      const baseSpec = faceSpecs[face];
      const sign = baseSpec.layers[0];
      spec = { ...baseSpec, layers: size === "2x2x2" ? allLayers : [sign, 0] };
    } else if (base === "M") {
      if (size === "2x2x2") throw new Error("M回転は3×3×3系モードのみ対応しています。");
      // MES convention: M turns in the same direction as L.
      spec = { axis: "x", layers: [0], quarter: 1 };
    } else if (base === "E") {
      if (size === "2x2x2") throw new Error("E回転は3×3×3系モードのみ対応しています。");
      // E turns in the same direction as D.
      spec = { axis: "y", layers: [0], quarter: 1 };
    } else if (base === "S") {
      if (size === "2x2x2") throw new Error("S回転は3×3×3系モードのみ対応しています。");
      // S turns in the same direction as F.
      spec = { axis: "z", layers: [0], quarter: -1 };
    } else if (base === "x") spec = { axis: "x", layers: allLayers, quarter: -1 }; // like R
    else if (base === "y") spec = { axis: "y", layers: allLayers, quarter: -1 }; // like U
    else if (base === "z") spec = { axis: "z", layers: allLayers, quarter: -1 }; // like F
    else throw new Error(`回転 ${base} は対応していません。`);
    return spec;
  }

  // Resolve a notation token into the layers and directions used by both
  // state calculation and animation. Wide turns rotate the outer layer and
  // the adjacent middle layer together.
  function getMovePlan(move, size) {
    const suffix = move.endsWith("2") ? "2" : (move.endsWith("'") ? "prime" : "normal");
    const base = move.replace(/(2|')$/, "");

    const spec = getMoveSpec(base, size);
    const direction = spec.quarter * (suffix === "prime" ? -1 : 1);
    const layerDirections = {};
    for (const layer of spec.layers) layerDirections[String(layer)] = direction;
    return {
      axis: spec.axis,
      layerDirections,
      quarterTurns: suffix === "2" ? 2 : 1
    };
  }

  function rotateVector(vector, axis, direction) {
    const [x, y, z] = vector;
    if (axis === "x") return direction > 0 ? [x, -z, y] : [x, z, -y];
    if (axis === "y") return direction > 0 ? [z, y, -x] : [-z, y, x];
    return direction > 0 ? [-y, x, z] : [y, -x, z];
  }

  // Continuous equivalent of rotateVector(), used only while a face turn animates.
  // Positive angles follow the same right-handed axis convention as rotateVector().
  function rotateVectorContinuous(vector, axis, angle) {
    const [x, y, z] = vector;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    if (axis === "x") return [x, y * c - z * s, y * s + z * c];
    if (axis === "y") return [x * c + z * s, y, -x * s + z * c];
    return [x * c - y * s, x * s + y * c, z];
  }

  function easeInOutCubic(value) {
    return value < 0.5
      ? 4 * value * value * value
      : 1 - Math.pow(-2 * value + 2, 3) / 2;
  }

  function vectorKey(vector) {
    const [x, y, z] = vector;
    if (x === 1) return "+x";
    if (x === -1) return "-x";
    if (y === 1) return "+y";
    if (y === -1) return "-y";
    if (z === 1) return "+z";
    return "-z";
  }

  function applyMove(state, move, size) {
    const plan = getMovePlan(move, size);
    for (const cubie of state) {
      const direction = plan.layerDirections[String(cubie[plan.axis])];
      if (!direction) continue;
      for (let step = 0; step < plan.quarterTurns; step++) {
        const rotated = rotateVector([cubie.x, cubie.y, cubie.z], plan.axis, direction);
        [cubie.x, cubie.y, cubie.z] = rotated;
        const nextStickers = {};
        for (const [normal, color] of Object.entries(cubie.stickers)) {
          nextStickers[vectorKey(rotateVector(DIRECTIONS[normal], plan.axis, direction))] = color;
        }
        cubie.stickers = nextStickers;
      }
    }
  }

  function makeSolvedState(size) {
    const coords = size === "2x2x2" ? [-1, 1] : [-1, 0, 1];
    const state = [];
    for (const x of coords) for (const y of coords) for (const z of coords) {
      const stickers = {};
      if (x === 1) stickers["+x"] = FACE_COLORS["+x"];
      if (x === -1) stickers["-x"] = FACE_COLORS["-x"];
      if (y === 1) stickers["+y"] = FACE_COLORS["+y"];
      if (y === -1) stickers["-y"] = FACE_COLORS["-y"];
      if (z === 1) stickers["+z"] = FACE_COLORS["+z"];
      if (z === -1) stickers["-z"] = FACE_COLORS["-z"];
      state.push({ id: `${x},${y},${z}`, home: [x, y, z], x, y, z, stickers });
    }
    return state;
  }

  function buildCurrentState() {
    const state = makeSolvedState(currentMode);
    const baseMoves = solvedBaseActive ? userMoves : [...inverseSetupMoves, ...userMoves];
    for (const move of baseMoves) applyMove(state, move, currentMode);
    return state;
  }

  function stateIsSolved(state) {
    const size = currentMode === "2x2x2" ? 2 : 3;
    const faces = [
      ["x", 1, "+x"], ["x", -1, "-x"],
      ["y", 1, "+y"], ["y", -1, "-y"],
      ["z", 1, "+z"], ["z", -1, "-z"]
    ];
    for (const [axis, side, normal] of faces) {
      const faceColors = state
        .filter((cubie) => cubie[axis] === side)
        .map((cubie) => cubie.stickers[normal]);
      if (faceColors.length !== size * size || faceColors.some((color) => !color || color !== faceColors[0])) return false;
    }
    return true;
  }

  function newIdForSaved() {
    return newId();
  }

  function readSavedAlgorithms() {
    try {
      let raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      // Older versions shipped preloaded sample algorithms with sample-* IDs.
      // Ignore those entries so every procedure is now explicitly imported from CSV/JSON or added by the user.
      const userItems = parsed.filter((item) => item && !String(item.id || "").startsWith("sample-"));
      return userItems.map((item, index) => ({
        ...item,
        id: item.id || `migrated-${index}-${newIdForSaved()}`,
        puzzle: normalizePuzzle(item.puzzle ?? item.mode, "3x3x3")
      }));
    } catch (error) {
      console.warn("保存済み手順を読み込めませんでした", error);
      return [];
    }
  }

  function saveCustomAlgorithms() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(algorithms.filter((item) => !String(item.id).startsWith("sample-"))));
    } catch (error) {
      throw new Error("ブラウザへの保存に失敗しました。不要な手順を減らすかJSONを書き出してバックアップしてください。");
    }
  }


  function stableHash(value) {
    let hash = 2166136261;
    const text = String(value);
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function algorithmDedupKey(item) {
    return [item.puzzle, item.name, item.category || "その他", item.algorithm]
      .map((value) => String(value ?? "").trim())
      .join("\u0000");
  }

  function updateDefaultCsvStatus(message, isError = false) {
    const target = $("defaultCsvStatus");
    if (!target) return;
    target.textContent = message;
    target.classList.toggle("error", isError);
  }

  async function loadDefaultCatalogFromGithub(force = false) {
    let previousMeta = null;
    try {
      previousMeta = JSON.parse(localStorage.getItem(DEFAULT_CSV_META_KEY) || "null");
    } catch (_) {
      previousMeta = null;
    }

    if (!force && previousMeta?.loaded) {
      updateDefaultCsvStatus(`初期CSV：${Number(previousMeta.count || 0).toLocaleString("ja-JP")}件を読み込み済み。最終読込：${previousMeta.loadedAt || "記録なし"}`);
      return { skipped: true, count: previousMeta.count || 0 };
    }

    const reloadButton = $("reloadDefaultCsvButton");
    if (reloadButton) {
      reloadButton.disabled = true;
      reloadButton.textContent = "初期CSVを読み込み中…";
    }
    updateDefaultCsvStatus("GitHub上の default_algorithms.csv を読み込んでいます…");

    try {
      const url = new URL(DEFAULT_CSV_PATH, document.baseURI);
      const response = await fetch(url.href, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}：${DEFAULT_CSV_PATH} を取得できません。`);
      const csvText = await response.text();
      const rows = parseCSV(csvText, { allowHeaderOnly: true, fallbackPuzzle: "3x3x3" });
      const importedDefaults = [];
      const seenKeys = new Set();
      const errors = [];
      let duplicatesInCsv = 0;

      for (const [index, rawItem] of rows.entries()) {
        try {
          if (!rawItem || typeof rawItem.name !== "string" || !rawItem.name.trim()) {
            throw new Error("name（手順名）が空です。");
          }
          if (typeof rawItem.algorithm !== "string" || !rawItem.algorithm.trim()) {
            throw new Error("algorithm（手順）が空です。");
          }
          const puzzle = normalizePuzzle(rawItem.puzzle ?? rawItem.mode, "3x3x3");
          const moves = parseAlgorithm(rawItem.algorithm);
          if (!moves.length) throw new Error("手順が空です。");
          const testState = makeSolvedState(puzzle);
          for (const move of moves) applyMove(testState, move, puzzle);
          const name = rawItem.name.trim();
          const category = typeof rawItem.category === "string" && rawItem.category.trim() ? rawItem.category.trim() : "その他";
          const normalized = {
            id: `github-csv-${stableHash([puzzle, name, category, moves.join(" ")].join("\u0000"))}`,
            puzzle,
            name,
            category,
            algorithm: moves.join(" "),
            source: "github-default-csv"
          };
          const key = algorithmDedupKey(normalized);
          if (seenKeys.has(key)) { duplicatesInCsv++; continue; }
          seenKeys.add(key);
          importedDefaults.push(normalized);
        } catch (error) {
          errors.push(`${index + 2}行目：${error.message}`);
        }
      }

      // Replace the old GitHub catalog while keeping procedures added by the user.
      const userItems = algorithms.filter((item) => item.source !== "github-default-csv");
      const userKeys = new Set(userItems.map(algorithmDedupKey));
      let duplicatesWithUser = 0;
      const uniqueDefaults = importedDefaults.filter((item) => {
        if (userKeys.has(algorithmDedupKey(item))) { duplicatesWithUser++; return false; }
        return true;
      });
      algorithms = [...userItems, ...uniqueDefaults];
      saveCustomAlgorithms();

      const loadedAt = new Date().toLocaleString("ja-JP");
      const meta = {
        loaded: true,
        count: uniqueDefaults.length,
        sourceRows: rows.length,
        duplicates: duplicatesInCsv + duplicatesWithUser,
        errors: errors.length,
        loadedAt,
        csvHash: stableHash(csvText)
      };
      localStorage.setItem(DEFAULT_CSV_META_KEY, JSON.stringify(meta));

      const previousId = currentAlgorithm?.id;
      const selectedId = renderAlgorithmOptions(previousId);
      if (currentAlgorithm && !algorithms.some((item) => item.id === previousId)) currentAlgorithm = null;
      if (!currentAlgorithm && selectedId) startSelectedAlgorithm();
      renderPracticeChecklist();
      renderDeleteAlgorithmList();
      updatePracticeSelectionSummary();
      updateDataCounts();

      const errorText = errors.length ? `、不正 ${errors.length}件（${errors.slice(0, 2).join(" / ")}）` : "";
      const duplicateText = meta.duplicates ? `、重複 ${meta.duplicates}件を除外` : "";
      updateDefaultCsvStatus(`初期CSV：${uniqueDefaults.length.toLocaleString("ja-JP")}件を登録${duplicateText}${errorText}。読込：${loadedAt}`, errors.length > 0);
      if (force) setNotice(`GitHubの初期CSVから${uniqueDefaults.length.toLocaleString("ja-JP")}件を登録しました。${duplicateText}${errorText}`, errors.length > 0);
      return { count: uniqueDefaults.length, errors: errors.length, duplicates: meta.duplicates };
    } catch (error) {
      const message = `GitHub初期CSVを読み込めません：${error.message}。リポジトリ直下に default_algorithms.csv があるか確認してください。`;
      updateDefaultCsvStatus(message, true);
      setNotice(message, true);
      return { error };
    } finally {
      if (reloadButton) {
        reloadButton.disabled = false;
        reloadButton.textContent = "初期CSVを再読み込み";
      }
    }
  }

  function setNotice(message, isError = false) {
    for (const target of [manageNotice, $("addNotice")].filter(Boolean)) {
      target.textContent = message;
      target.classList.toggle("error", isError);
    }
    updateDataCounts();
  }

  function loadPracticeSelections() {
    let saved = null;
    try {
      const raw = localStorage.getItem(PRACTICE_SELECTION_STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) saved = null;
    } catch (error) {
      console.warn("練習手順の選択状態を読み込めませんでした", error);
    }

    for (const mode of ["3x3x3", "3x3x3-bld", "2x2x2"]) {
      const validIds = new Set(algorithms.filter((item) => item.puzzle === mode).map((item) => item.id));
      // No built-in procedures are selected by default. Only restore explicit saved selections.
      const source = saved && Array.isArray(saved[mode]) ? saved[mode] : [];
      practiceSelections[mode] = new Set(source.filter((id) => validIds.has(id)));
    }
    savePracticeSelections();
  }

  function savePracticeSelections() {
    try {
      const data = {
        "3x3x3": [...practiceSelections["3x3x3"]],
        "3x3x3-bld": [...practiceSelections["3x3x3-bld"]],
        "2x2x2": [...practiceSelections["2x2x2"]]
      };
      localStorage.setItem(PRACTICE_SELECTION_STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.warn("練習手順の選択状態を保存できませんでした", error);
    }
    updatePracticeSelectionSummary();
  }

  function getModeAlgorithms() {
    const query = $("algorithmSearch").value.trim().toLocaleLowerCase();
    return algorithms.filter((item) => {
      if (item.puzzle !== currentMode) return false;
      if (!query) return true;
      return [item.name, item.category, item.algorithm, formatAlgorithmForDisplay(item)].some((value) => String(value || "").toLocaleLowerCase().includes(query));
    });
  }

  function updatePracticeSelectionSummary() {
    const selected = practiceSelections[currentMode] || new Set();
    const currentName = currentAlgorithm?.name || "未選択";
    const summary = $("selectedPracticeSummary");
    if (summary) summary.textContent = `${selected.size}件選択中 · 現在：${currentName}`;
    const hasSelection = selected.size > 0;
    for (const button of [$("nextAlgorithmButton"), $("nextAlgorithmDialogButton")]) {
      if (button) button.disabled = !hasSelection;
    }
  }

  function renderPracticeChecklist() {
    const list = $("practiceChecklist");
    if (!list) return;
    const items = getModeAlgorithms();
    const selected = practiceSelections[currentMode];
    list.replaceChildren();

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "practice-empty";
      empty.textContent = algorithms.some((item) => item.puzzle === currentMode)
        ? "検索条件に一致する手順がありません。"
        : "このモードには手順がありません。手順を追加するか、データを読み込んでください。";
      list.appendChild(empty);
    }

    for (const item of items) {
      const label = document.createElement("label");
      label.className = "practice-item";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.has(item.id);
      checkbox.dataset.algorithmId = item.id;
      checkbox.setAttribute("aria-label", `${item.name}を練習対象にする`);

      const content = document.createElement("span");
      const name = document.createElement("span");
      name.className = "practice-item-name";
      name.textContent = item.name;
      const meta = document.createElement("span");
      meta.className = "practice-item-meta";
      meta.textContent = `${item.category || "その他"} · ${puzzleLabel(item.puzzle)}`;
      const alg = document.createElement("span");
      alg.className = "practice-item-alg";
      alg.textContent = formatAlgorithmForDisplay(item);
      content.append(name, meta, alg);
      label.append(checkbox, content);
      list.appendChild(label);
    }

    const total = algorithms.filter((item) => item.puzzle === currentMode).length;
    $("algorithmCount").textContent = `${items.length}件表示 / ${total}件 · ${selected.size}件選択中`;
    updatePracticeSelectionSummary();
  }

  function updateDataCounts() {
    const target = $("dataCounts");
    if (!target) return;
    target.textContent = `3×3×3：${algorithms.filter((item) => item.puzzle === "3x3x3").length}件 / 3×3×3 BLD：${algorithms.filter((item) => item.puzzle === "3x3x3-bld").length}件 / 2×2×2：${algorithms.filter((item) => item.puzzle === "2x2x2").length}件`;
  }

  function getDeleteDialogItems() {
    const query = ($("deleteAlgorithmSearch")?.value || "").trim().toLocaleLowerCase();
    return algorithms.filter((item) => !query ||
      [item.name, item.category, item.algorithm, formatAlgorithmForDisplay(item), puzzleLabel(item.puzzle)]
        .some((value) => String(value || "").toLocaleLowerCase().includes(query)));
  }

  function renderDeleteAlgorithmList() {
    const list = $("deleteAlgorithmList");
    if (!list) return;
    const items = getDeleteDialogItems();
    list.replaceChildren();

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "delete-empty";
      empty.textContent = algorithms.length ? "検索条件に一致する手順がありません。" : "登録されている手順はありません。";
      list.appendChild(empty);
    }

    for (const item of items) {
      const label = document.createElement("label");
      label.className = "delete-algorithm-item";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = deleteAlgorithmSelection.has(item.id);
      checkbox.dataset.deleteAlgorithmId = item.id;
      checkbox.setAttribute("aria-label", `${item.name}を削除対象にする`);

      const content = document.createElement("span");
      const name = document.createElement("span");
      name.className = "delete-algorithm-name";
      name.textContent = item.name;
      const meta = document.createElement("span");
      meta.className = "delete-algorithm-meta";
      meta.textContent = `${puzzleLabel(item.puzzle)} · ${item.category || "その他"}`;
      const algorithm = document.createElement("span");
      algorithm.className = "delete-algorithm-code";
      algorithm.textContent = formatAlgorithmForDisplay(item);
      content.append(name, meta, algorithm);
      label.append(checkbox, content);
      list.appendChild(label);
    }

    const selectedVisible = items.filter((item) => deleteAlgorithmSelection.has(item.id)).length;
    $("deleteAlgorithmCount").textContent = `${items.length}件表示 / 登録 ${algorithms.length}件 · ${deleteAlgorithmSelection.size}件選択中`;
    $("deleteSelectedAlgorithmsButton").disabled = deleteAlgorithmSelection.size === 0;
    $("selectVisibleDeleteAlgorithmsButton").disabled = items.length === 0 || selectedVisible === items.length;
    $("clearDeleteAlgorithmsButton").disabled = deleteAlgorithmSelection.size === 0;
  }

  function selectVisibleDeleteAlgorithms() {
    for (const item of getDeleteDialogItems()) deleteAlgorithmSelection.add(item.id);
    renderDeleteAlgorithmList();
  }

  function clearDeleteAlgorithmSelection() {
    deleteAlgorithmSelection.clear();
    renderDeleteAlgorithmList();
  }

  function deleteSelectedAlgorithms() {
    const ids = new Set(deleteAlgorithmSelection);
    const targets = algorithms.filter((item) => ids.has(item.id));
    if (!targets.length) {
      $("deleteAlgorithmsNotice").textContent = "削除する手順を選択してください。";
      $("deleteAlgorithmsNotice").classList.add("error");
      return;
    }

    const preview = targets.slice(0, 4).map((item) => item.name).join("、");
    const suffix = targets.length > 4 ? `、ほか${targets.length - 4}件` : "";
    if (!window.confirm(`選択した${targets.length}件の手順を削除します。\n${preview}${suffix}\n\n削除した手順はこのブラウザから再登録しない限り復元できません。続けますか？`)) return;

    const previousAlgorithms = algorithms;
    const previousSelections = Object.fromEntries(Object.entries(practiceSelections).map(([mode, set]) => [mode, new Set(set)]));
    const deletedCurrent = Boolean(currentAlgorithm && ids.has(currentAlgorithm.id));

    try {
      algorithms = algorithms.filter((item) => !ids.has(item.id));
      for (const selected of Object.values(practiceSelections)) {
        for (const id of ids) selected.delete(id);
      }
      saveCustomAlgorithms();
      savePracticeSelections();

      if (deletedCurrent) {
        cancelMoveAnimations();
        currentAlgorithm = null;
        inverseSetupMoves = [];
        userMoves = [];
        solvedBaseActive = false;
        const nextId = renderAlgorithmOptions();
        if (nextId) startSelectedAlgorithm();
        else {
          $("algorithmName").textContent = "手順がありません";
          $("algorithmText").textContent = "手順を追加または読み込んでください。";
          renderCube();
          renderHistory();
          updateStatus(false);
        }
      } else {
        renderAlgorithmOptions(currentAlgorithm?.id);
      }

      deleteAlgorithmSelection.clear();
      renderDeleteAlgorithmList();
      renderPracticeChecklist();
      updatePracticeSelectionSummary();
      updateDataCounts();
      $("deleteAlgorithmsNotice").classList.remove("error");
      $("deleteAlgorithmsNotice").textContent = `${targets.length}件の手順を削除しました。`;
      $("manageNotice").textContent = `${targets.length}件の手順を削除しました。`;
      $("manageNotice").classList.remove("error");
    } catch (error) {
      algorithms = previousAlgorithms;
      practiceSelections = previousSelections;
      try {
        saveCustomAlgorithms();
          savePracticeSelections();
      } catch (restoreError) {
        console.error("削除処理のロールバックに失敗しました", restoreError);
      }
      renderDeleteAlgorithmList();
      $("deleteAlgorithmsNotice").textContent = `削除を保存できませんでした：${error.message}`;
      $("deleteAlgorithmsNotice").classList.add("error");
    }
  }

  function chooseVisibleAlgorithms() {
    for (const item of getModeAlgorithms()) practiceSelections[currentMode].add(item.id);
    savePracticeSelections();
    renderPracticeChecklist();
  }

  function clearModeAlgorithmSelection() {
    practiceSelections[currentMode].clear();
    savePracticeSelections();
    renderPracticeChecklist();
  }

  function nextRandomAlgorithm() {
    const selectedIds = practiceSelections[currentMode];
    let candidates = algorithms.filter((item) => item.puzzle === currentMode && selectedIds.has(item.id));
    if (!candidates.length) {
      const notice = $("practiceSelectionNotice");
      if (notice) {
        notice.textContent = "練習する手順にチェックを入れてください。";
        notice.classList.add("error");
      }
      return false;
    }
    if (candidates.length > 1 && currentAlgorithm && currentAlgorithm.puzzle === currentMode) {
      const alternatives = candidates.filter((item) => item.id !== currentAlgorithm.id);
      if (alternatives.length) candidates = alternatives;
    }
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    select.value = chosen.id;
    startSelectedAlgorithm();
    const notice = $("practiceSelectionNotice");
    if (notice) {
      notice.textContent = `次の手順：${chosen.name}`;
      notice.classList.remove("error");
    }
    updatePracticeSelectionSummary();
    return true;
  }

  function generateScramble() {
    const length = currentMode === "2x2x2" ? 11 : 20;
    const faces = ["U", "D", "R", "L", "F", "B"];
    const axisForFace = { U: "y", D: "y", R: "x", L: "x", F: "z", B: "z" };
    const suffixes = ["", "'", "2"];
    const moves = [];
    let previousAxis = "";
    while (moves.length < length) {
      const available = faces.filter((face) => axisForFace[face] !== previousAxis);
      const face = available[Math.floor(Math.random() * available.length)];
      const suffix = suffixes[Math.floor(Math.random() * suffixes.length)];
      moves.push(face + suffix);
      previousAxis = axisForFace[face];
    }
    return moves;
  }

  function startRandomScramble() {
    cancelMoveAnimations();
    postScrambleAuf = "";
    const scrambleMoves = generateScramble();
    currentAlgorithm = {
      id: `scramble-${Date.now()}`,
      puzzle: currentMode,
      name: "ランダムスクランブル",
      category: "スクランブル",
      algorithm: scrambleMoves.join(" ")
    };
    inverseSetupMoves = [...scrambleMoves];
    userMoves = [];
    solvedBaseActive = false;
    $("algorithmName").textContent = currentAlgorithm.name;
    $("algorithmText").textContent = formatAlgorithmForDisplay(currentAlgorithm);
    renderCube();
    renderHistory();
    updateStatus(stateIsSolved(buildCurrentState()));
    updatePracticeSelectionSummary();
  }

  function renderAlgorithmOptions(preferredId) {
    const modeItems = algorithms.filter((item) => item.puzzle === currentMode);
    const selectedIds = practiceSelections[currentMode] || new Set();
    const firstCheckedId = modeItems.find((item) => selectedIds.has(item.id))?.id;
    const selectedId = preferredId || (currentAlgorithm?.puzzle === currentMode ? currentAlgorithm.id : null) || firstCheckedId;
    select.replaceChildren();
    let previousCategory = null;
    let group = null;
    for (const item of modeItems) {
      const category = item.category || "その他";
      if (category !== previousCategory) {
        group = document.createElement("optgroup");
        group.label = category;
        select.appendChild(group);
        previousCategory = category;
      }
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name;
      group.appendChild(option);
    }
    const preferredExists = selectedId && modeItems.some((item) => item.id === selectedId);
    if (preferredExists) select.value = selectedId;
    else if (modeItems.length) select.value = modeItems[0].id;
    $("algorithmCount").textContent = `${modeItems.length}件 / 登録総数 ${modeItems.length}件`;
    return select.value;
  }

  function setModeUI() {
    $("mode333").classList.toggle("active", currentMode === "3x3x3");
    $("mode333bld").classList.toggle("active", currentMode === "3x3x3-bld");
    $("mode222").classList.toggle("active", currentMode === "2x2x2");
    $("puzzleEyebrow").textContent = `3D CUBE · ${puzzleLabel(currentMode)}`;
    $("newPuzzle").value = currentMode;
    document.querySelectorAll('[data-slice-move="true"]').forEach((button) => {
      button.disabled = currentMode === "2x2x2";
      button.title = button.disabled ? "M/E/S回転は3×3×3系モードのみ対応しています" : "";
    });
    document.querySelectorAll('[data-wide-move="true"]').forEach((button) => {
      button.disabled = currentMode === "2x2x2";
      button.title = button.disabled ? "二層回転は3×3×3系モードのみ対応しています" : "";
    });
  }

  function updateStatus(isSolved) {
    const completed = isSolved && moveQueue.length === 0 && !activeAnimation;
    status.classList.toggle("done", completed && Boolean(currentAlgorithm));
    statusText.textContent = !currentAlgorithm ? "手順未選択" : (completed ? "完成！" : ((userMoves.length || activeAnimation || moveQueue.length) ? "練習中" : "練習開始"));
    successBanner.classList.toggle("show", completed && Boolean(currentAlgorithm));
  }

  function renderHistory() {
    $("moveCount").textContent = String(userMoves.length);
    moveList.replaceChildren();
    if (userMoves.length === 0) {
      const empty = document.createElement("span");
      empty.className = "empty-moves";
      empty.textContent = "まだ操作していません";
      moveList.appendChild(empty);
      return;
    }
    for (const move of userMoves) {
      const chip = document.createElement("span");
      chip.className = "move-chip";
      chip.textContent = move.replace(/'/g, "'");
      moveList.appendChild(chip);
    }
    // Keep the newest move visible while older moves remain scrollable above.
    moveList.scrollTop = moveList.scrollHeight;
  }

  const FACE_GEOMETRY = {
    "+x": { normal: [1, 0, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [h,a,b] },
    "-x": { normal: [-1, 0, 0], corners: [[-1,-1],[-1,1],[1,1],[1,-1]], point: (a,b,h) => [-h,a,b] },
    "+y": { normal: [0, 1, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [b,h,a] },
    "-y": { normal: [0, -1, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [a,-h,b] },
    "+z": { normal: [0, 0, 1], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [a,b,h] },
    "-z": { normal: [0, 0, -1], corners: [[-1,-1],[-1,1],[1,1],[1,-1]], point: (a,b,h) => [a,b,-h] }
  };

  function rotateForCamera(vector) {
    const [x, y, z] = vector;
    const ry = cameraY * Math.PI / 180;
    const rx = cameraX * Math.PI / 180;
    const cosY = Math.cos(ry), sinY = Math.sin(ry);
    const x1 = cosY * x + sinY * z;
    const z1 = -sinY * x + cosY * z;
    const cosX = Math.cos(rx), sinX = Math.sin(rx);
    const y2 = cosX * y - sinX * z1;
    const z2 = sinX * y + cosX * z1;
    return [x1, y2, z2];
  }

  function polygonPath(context, points) {
    context.beginPath();
    context.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) context.lineTo(points[i][0], points[i][1]);
    context.closePath();
  }

  function shadeSticker(hex, factor) {
    const value = hex.replace("#", "");
    const r = parseInt(value.slice(0, 2), 16);
    const g = parseInt(value.slice(2, 4), 16);
    const b = parseInt(value.slice(4, 6), 16);
    const adjust = (component) => Math.max(0, Math.min(255, Math.round(component * factor)));
    return `rgb(${adjust(r)}, ${adjust(g)}, ${adjust(b)})`;
  }

  function renderCube() {
    if (!cubeCanvas || !cubeContext) return;
    const state = buildCurrentState();
    const cssWidth = Math.max(1, cubeCanvas.clientWidth || viewer.clientWidth || 360);
    const cssHeight = Math.max(1, cubeCanvas.clientHeight || viewer.clientHeight || 390);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelWidth = Math.round(cssWidth * dpr);
    const pixelHeight = Math.round(cssHeight * dpr);
    if (cubeCanvas.width !== pixelWidth || cubeCanvas.height !== pixelHeight) {
      cubeCanvas.width = pixelWidth;
      cubeCanvas.height = pixelHeight;
    }

    const ctx = cubeContext;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    // Paint the viewer background onto the canvas so rendering is consistent
    // even when the canvas is composited independently by the browser.
    const background = ctx.createRadialGradient(cssWidth * 0.5, cssHeight * 0.42, 8, cssWidth * 0.5, cssHeight * 0.48, Math.max(cssWidth, cssHeight) * 0.72);
    background.addColorStop(0, "#263a55");
    background.addColorStop(0.7, "#172438");
    background.addColorStop(1, "#101827");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Draw a subtle grounding shadow behind the outer stickers.
    const shadow = ctx.createRadialGradient(cssWidth * 0.5, cssHeight * 0.70, 4, cssWidth * 0.5, cssHeight * 0.70, cssWidth * 0.34);
    shadow.addColorStop(0, "rgba(0,0,0,.34)");
    shadow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(cssWidth * 0.5, cssHeight * 0.66, cssWidth * 0.30, cssHeight * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    const n = currentMode === "2x2x2" ? 2 : 3;
    const centerSpacing = n === 2 ? 0.75 : 1.03;
    const half = n === 2 ? 0.72 : 0.485;
    const faceInset = n === 2 ? 0.035 : 0.026;
    const tileHalf = half - faceInset;
    const cameraDistance = 7.5;
    const focalLength = Math.min(cssWidth, cssHeight) * 0.95;
    const facesToDraw = [];

    const project = (worldPoint) => {
      const [x, y, z] = rotateForCamera(worldPoint);
      const depth = cameraDistance - z;
      const scale = focalLength / depth;
      return [cssWidth * 0.5 + x * scale, cssHeight * 0.52 - y * scale, z];
    };

    const animation = activeAnimation;
    const animationAngle = animation ? animation.angle * animation.progress : 0;

    for (const cubie of state) {
      const layerDirection = animation ? (animation.layerDirections[String(cubie[animation.axis])] || 0) : 0;
      const isTurning = Boolean(animation && layerDirection);
      const cubieAnimationAngle = animationAngle * layerDirection;
      const center = [cubie.x * centerSpacing, cubie.y * centerSpacing, cubie.z * centerSpacing];
      for (const [normalKey, color] of Object.entries(cubie.stickers)) {
        const geometry = FACE_GEOMETRY[normalKey];
        if (!geometry || !color) continue;
        const worldNormal = isTurning
          ? rotateVectorContinuous(geometry.normal, animation.axis, cubieAnimationAngle)
          : geometry.normal;
        const cameraNormal = rotateForCamera(worldNormal);
        // Only draw outward-facing stickers. Hidden/internal faces are never drawn.
        if (cameraNormal[2] <= 0.015) continue;
        const worldPoints = geometry.corners.map(([a, b]) => {
          const local = geometry.point(a * tileHalf, b * tileHalf, half);
          const worldPoint = [center[0] + local[0], center[1] + local[1], center[2] + local[2]];
          return isTurning
            ? rotateVectorContinuous(worldPoint, animation.axis, cubieAnimationAngle)
            : worldPoint;
        });
        const projected = worldPoints.map(project);
        const averageDepth = projected.reduce((sum, point) => sum + point[2], 0) / projected.length;
        const brightness = 0.82 + 0.18 * Math.min(1, Math.max(0, cameraNormal[2]));
        facesToDraw.push({ points: projected, depth: averageDepth, color, fill: shadeSticker(color, brightness) });
      }
    }

    // Painter's order: far faces first, near faces last.
    facesToDraw.sort((a, b) => a.depth - b.depth);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const face of facesToDraw) {
      polygonPath(ctx, face.points);
      ctx.fillStyle = face.fill;
      ctx.fill();
      // Dark outlines create the cubie gaps without exposing colored inner faces.
      ctx.strokeStyle = "#101722";
      ctx.lineWidth = Math.max(2.5, Math.min(5, cssWidth * 0.009));
      ctx.stroke();

      // A small inset highlight gives the stickers a clean, slightly beveled edge.
      const centerX = face.points.reduce((sum, p) => sum + p[0], 0) / 4;
      const centerY = face.points.reduce((sum, p) => sum + p[1], 0) / 4;
      const insetPoints = face.points.map(([x, y]) => [centerX + (x - centerX) * 0.965, centerY + (y - centerY) * 0.965]);
      polygonPath(ctx, insetPoints);
      ctx.strokeStyle = "rgba(255,255,255,.12)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function updateAfterMove() {
    renderCube();
    renderHistory();
    updateStatus(stateIsSolved(buildCurrentState()));
  }

  function startSelectedAlgorithm() {
    cancelMoveAnimations();
    const selected = algorithms.find((item) => item.id === select.value && item.puzzle === currentMode);
    currentAlgorithm = selected || null;
    userMoves = [];
    inverseSetupMoves = [];
    postScrambleAuf = "";
    solvedBaseActive = false;
    if (!selected) {
      $("algorithmName").textContent = "手順がありません";
      $("algorithmText").textContent = "手順をインポートまたは登録してください。";
      renderCube();
      renderHistory();
      updateStatus(false);
      return;
    }
    try {
      const parsed = parseAlgorithm(selected.algorithm);
      // Validate each move against the selected puzzle before storing it.
      const testState = makeSolvedState(currentMode);
      for (const move of parsed) applyMove(testState, move, currentMode);
      const coreScramble = invertMoves(parsed);
      if (selected.puzzle === "3x3x3-bld") {
        // BLD practice keeps the exact setup sequence; no random U adjustment.
        inverseSetupMoves = coreScramble;
      } else {
        // Independently add none / U / U' / U2 at both ends, each at 25%.
        // Keep only the AUF added after the scramble for the current-algorithm display.
        const randomAuf = () => ["", "U", "U'", "U2"][Math.floor(Math.random() * 4)];
        const preScrambleAuf = randomAuf();
        postScrambleAuf = randomAuf();
        inverseSetupMoves = [preScrambleAuf, ...coreScramble, postScrambleAuf].filter(Boolean);
      }
      // Build once now to catch any unsupported inverse move as well.
      buildCurrentState();
      $("algorithmName").textContent = `${selected.name} · ${selected.category || "その他"}`;
      $("algorithmText").textContent = formatAlgorithmForDisplay(selected);
      renderCube();
      renderHistory();
      updateStatus(false);
      setModeUI();
    } catch (error) {
      currentAlgorithm = null;
      inverseSetupMoves = [];
      renderCube();
      setNotice(`手順を読み込めません：${error.message}`, true);
    }
  }

  function switchMode(mode) {
    cancelMoveAnimations();
    currentMode = normalizePuzzle(mode);
    $("algorithmSearch").value = "";
    setModeUI();
    const selectedId = renderAlgorithmOptions();
    if (selectedId) startSelectedAlgorithm();
    else {
      currentAlgorithm = null;
      inverseSetupMoves = [];
      userMoves = [];
      solvedBaseActive = false;
      renderCube();
      renderHistory();
      updateStatus(false);
    }
    renderPracticeChecklist();
    updatePracticeSelectionSummary();
    updateDataCounts();
  }

  function cancelMoveAnimations() {
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    animationFrameId = 0;
    activeAnimation = null;
    moveQueue = [];
  }

  function startNextMoveAnimation() {
    if (activeAnimation || moveQueue.length === 0) return;
    const move = moveQueue.shift();
    const plan = getMovePlan(move, currentMode);

    activeAnimation = {
      move,
      axis: plan.axis,
      layerDirections: { ...plan.layerDirections },
      angle: plan.quarterTurns * Math.PI / 2,
      progress: 0,
      startedAt: performance.now(),
      duration: plan.quarterTurns === 2 ? HALF_TURN_DURATION_MS : TURN_DURATION_MS
    };
    statusText.textContent = "回転中";
    animationFrameId = requestAnimationFrame(animateMoveFrame);
  }

  function animateMoveFrame(timestamp) {
    if (!activeAnimation) {
      animationFrameId = 0;
      return;
    }
    const rawProgress = Math.min(1, (timestamp - activeAnimation.startedAt) / activeAnimation.duration);
    activeAnimation.progress = easeInOutCubic(rawProgress);
    renderCube();

    if (rawProgress < 1) {
      animationFrameId = requestAnimationFrame(animateMoveFrame);
      return;
    }

    const completedMove = activeAnimation.move;
    activeAnimation = null;
    animationFrameId = 0;
    userMoves.push(completedMove);
    updateAfterMove();
    startNextMoveAnimation();
  }

  function doMove(move) {
    // Manual turns are always available, including before any procedure is selected.
    // With no active procedure, buildCurrentState() starts from the solved cube.
    try {
      // Validate the requested move and all queued turns before adding it.
      const testState = buildCurrentState();
      if (activeAnimation) applyMove(testState, activeAnimation.move, currentMode);
      for (const queuedMove of moveQueue) applyMove(testState, queuedMove, currentMode);
      applyMove(testState, move, currentMode);
      moveQueue.push(move);
      startNextMoveAnimation();
    } catch (error) {
      console.error(error);
      setNotice(`回転を適用できません：${error.message}`, true);
    }
  }

  function resetPractice() {
    cancelMoveAnimations();
    solvedBaseActive = false;
    userMoves = [];
    renderCube();
    renderHistory();
    updateStatus(stateIsSolved(buildCurrentState()));
  }

  function restoreSolvedState() {
    cancelMoveAnimations();
    solvedBaseActive = true;
    userMoves = [];
    renderCube();
    renderHistory();
    updateStatus(stateIsSolved(buildCurrentState()));
  }

  function undoMove() {
    // If a turn is in progress, cancel it and any waiting turns first.
    cancelMoveAnimations();
    if (!userMoves.length) {
      renderCube();
      updateStatus(stateIsSolved(buildCurrentState()));
      return;
    }
    userMoves.pop();
    updateAfterMove();
  }

  function getCommutatorDefinitionForRegistration() {
    if (!$("commutatorMode").checked) return null;
    const setup = normalizeAlgorithmSource($("newSetup").value);
    const operationA = normalizeAlgorithmSource($("newOperationA").value);
    const operationB = normalizeAlgorithmSource($("newOperationB").value);
    if (!operationA || !operationB) {
      throw new Error("操作Aと操作Bを入力してください。セットアップは空欄でも登録できます。");
    }
    // Validate now so invalid source is rejected before saving metadata.
    if (setup) parseAlgorithm(setup);
    parseAlgorithm(operationA);
    parseAlgorithm(operationB);
    return { setup, operationA, operationB };
  }

  function expandCommutatorDefinition(commutator) {
    const setup = commutator.setup ? parseAlgorithm(commutator.setup) : [];
    const operationA = parseAlgorithm(commutator.operationA);
    const operationB = parseAlgorithm(commutator.operationB);
    return [...setup, ...operationA, ...operationB, ...invertMoves(operationA), ...invertMoves(operationB), ...invertMoves(setup)];
  }

  function getMovesForAlgorithmRegistration(commutator = null) {
    if (!$("commutatorMode").checked) return parseAlgorithm($("newAlgorithm").value.trim());
    return expandCommutatorDefinition(commutator || getCommutatorDefinitionForRegistration());
  }

  function updateCommutatorFormState() {
    const enabled = $("commutatorMode").checked;
    $("newAlgorithm").disabled = enabled;
    for (const id of ["newSetup", "newOperationA", "newOperationB"]) $(id).disabled = !enabled;
    $("commutatorFields").classList.toggle("commutator-fields-disabled", !enabled);
  }

  function addAlgorithm() {
    const name = $("newName").value.trim();
    const category = $("newCategory").value.trim() || "その他";
    const puzzle = normalizePuzzle($("newPuzzle").value);
    if (!name) {
      setNotice("手順名を入力してください。", true);
      return;
    }
    try {
      const commutator = getCommutatorDefinitionForRegistration();
      const moves = getMovesForAlgorithmRegistration(commutator);
      const testState = makeSolvedState(puzzle);
      for (const move of moves) applyMove(testState, move, puzzle);
      const normalized = moves.join(" ");
      const item = {
        id: `custom-${newId()}`, puzzle, name, category, algorithm: normalized,
        ...(commutator ? { commutator } : {})
      };
      algorithms.push(item);
      saveCustomAlgorithms();
      practiceSelections[puzzle].add(item.id);
      savePracticeSelections();
      if (puzzle === currentMode) {
        renderAlgorithmOptions(item.id);
        startSelectedAlgorithm();
        renderPracticeChecklist();
      }
      updateDataCounts();
      $("newName").value = "";
      $("newCategory").value = "";
      $("newAlgorithm").value = "";
      $("newSetup").value = "";
      $("newOperationA").value = "";
      $("newOperationB").value = "";
      $("commutatorMode").checked = false;
      updateCommutatorFormState();
      setNotice(`${puzzleLabel(puzzle)}の手順を登録しました。現在のモードの登録数：${algorithms.filter((a) => a.puzzle === puzzle).length}件`);
    } catch (error) {
      setNotice(`登録できません：${error.message}`, true);
    }
  }

  function exportAlgorithms() {
    const exportedAlgorithms = algorithms.map(({ id, ...item }) => item);
    const blob = new Blob([JSON.stringify(exportedAlgorithms, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cube-practice-algorithms.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(`${algorithms.length}件の手順を書き出しました。`);
  }

  function escapeCsvField(value) {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function exportAlgorithmsCsv() {
    // The expanded algorithm is kept in the algorithm column. Optional
    // commutator columns preserve the original setup/A/B entry when present.
    const rows = [["name", "category", "algorithm", "puzzle", "setup", "operationA", "operationB"]];
    for (const item of algorithms) {
      rows.push([
        item.name,
        item.category || "その他",
        item.algorithm,
        item.puzzle,
        item.commutator?.setup || "",
        item.commutator?.operationA || "",
        item.commutator?.operationB || ""
      ]);
    }
    const csv = rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cube-practice-algorithms.csv";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice(`${algorithms.length}件の手順をCSVで書き出しました。`);
  }

  function parseCSV(text, options = {}) {
    const allowHeaderOnly = Boolean(options.allowHeaderOnly);
    const fallbackPuzzle = options.fallbackPuzzle || currentMode;
    const rows = [];
    let row = [];
    let field = "";
    let quoted = false;
    const input = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      if (quoted) {
        if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"' && field.length === 0) quoted = true;
      else if (char === ",") { row.push(field); field = ""; }
      else if (char === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
      else field += char;
    }
    if (quoted) throw new Error("CSVの引用符が閉じられていません。");
    if (field.length || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
    const nonEmptyRows = rows.filter((r) => r.some((cell) => String(cell).trim() !== ""));
    if (nonEmptyRows.length < (allowHeaderOnly ? 1 : 2)) throw new Error("CSVにヘッダー" + (allowHeaderOnly ? "を" : "とデータ行を") + "用意してください。");
    const normalizeHeader = (header) => String(header).trim().toLowerCase().replace(/[\s_\-]/g, "");
    const headers = nonEmptyRows[0].map(normalizeHeader);
    const findColumn = (...names) => headers.findIndex((h) => names.includes(h));
    const nameCol = findColumn("name", "手順名", "名称");
    const categoryCol = findColumn("category", "分類", "カテゴリ");
    const algCol = findColumn("algorithm", "alg", "手順", "アルゴリズム");
    const puzzleCol = findColumn("puzzle", "mode", "サイズ", "対象モード");
    const setupCol = findColumn("setup", "セットアップ");
    const operationACol = findColumn("operationa", "操作a");
    const operationBCol = findColumn("operationb", "操作b");
    if (nameCol < 0 || algCol < 0) throw new Error("CSVのヘッダーに name と algorithm が必要です。");
    if (nonEmptyRows.length === 1 && allowHeaderOnly) return [];
    return nonEmptyRows.slice(1).map((r) => {
      const operationA = operationACol >= 0 ? String(r[operationACol] ?? "").trim() : "";
      const operationB = operationBCol >= 0 ? String(r[operationBCol] ?? "").trim() : "";
      const setup = setupCol >= 0 ? String(r[setupCol] ?? "").trim() : "";
      return {
        name: r[nameCol] ?? "",
        category: categoryCol >= 0 ? (r[categoryCol] ?? "") : "その他",
        algorithm: r[algCol] ?? "",
        puzzle: puzzleCol >= 0 && String(r[puzzleCol] ?? "").trim() ? r[puzzleCol] : fallbackPuzzle,
        ...(operationA && operationB ? { commutator: { setup, operationA, operationB } } : {})
      };
    });
  }

  function isDuplicate(candidate, existingItems) {
    return existingItems.some((item) => item.puzzle === candidate.puzzle && item.name === candidate.name &&
      (item.category || "その他") === candidate.category && item.algorithm === candidate.algorithm);
  }

  async function importAlgorithms(file) {
    try {
      const text = await file.text();
      let rows;
      const extension = file.name.split(".").pop().toLowerCase();
      if (extension === "csv") rows = parseCSV(text);
      else {
        const parsed = JSON.parse(text);
        rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.algorithms) ? parsed.algorithms : null);
        if (!rows) throw new Error("JSONの最上位は配列、または algorithms 配列を持つオブジェクトにしてください。");
      }

      const imported = [];
      const errors = [];
      let duplicates = 0;
      for (const [index, rawItem] of rows.entries()) {
        try {
          if (!rawItem || typeof rawItem.name !== "string" || typeof rawItem.algorithm !== "string") {
            throw new Error("name / algorithm が不正です。");
          }
          const fallbackPuzzle = extension === "csv" ? currentMode : "3x3x3";
          const puzzle = normalizePuzzle(rawItem.puzzle ?? rawItem.mode, fallbackPuzzle);
          const moves = parseAlgorithm(rawItem.algorithm);
          const testState = makeSolvedState(puzzle);
          for (const move of moves) applyMove(testState, move, puzzle);
          const commutator = normalizeCommutatorMetadata(rawItem.commutator, moves, puzzle);
          const normalized = {
            id: `custom-${newId()}`,
            puzzle,
            name: rawItem.name.trim() || `Imported ${index + 1}`,
            category: typeof rawItem.category === "string" && rawItem.category.trim() ? rawItem.category.trim() : "その他",
            algorithm: moves.join(" "),
            ...(commutator ? { commutator } : {})
          };
          if (isDuplicate(normalized, algorithms) || isDuplicate(normalized, imported)) { duplicates++; continue; }
          imported.push(normalized);
        } catch (error) {
          errors.push(`${index + 1}行目: ${error.message}`);
        }
      }

      if (!imported.length && errors.length) {
        setNotice(`追加できる手順がありません。重複 ${duplicates}件、エラー ${errors.length}件。${errors.slice(0, 3).join(" / ")}`, true);
        return;
      }
      algorithms = [...algorithms, ...imported];
      saveCustomAlgorithms();
      renderAlgorithmOptions(imported.find((item) => item.puzzle === currentMode)?.id || currentAlgorithm?.id);
      if (imported.some((item) => item.puzzle === currentMode) && !currentAlgorithm) startSelectedAlgorithm();
      renderPracticeChecklist();
      updateDataCounts();
      const errorSummary = errors.length ? `、エラー ${errors.length}件（${errors.slice(0, 2).join(" / ")}）` : "";
      setNotice(`${imported.length}件を追加、重複 ${duplicates}件をスキップ${errorSummary}。合計：3×3×3 ${algorithms.filter((a) => a.puzzle === "3x3x3").length}件 / 3×3×3 BLD ${algorithms.filter((a) => a.puzzle === "3x3x3-bld").length}件 / 2×2×2 ${algorithms.filter((a) => a.puzzle === "2x2x2").length}件`, errors.length > 0);
    } catch (error) {
      setNotice(`読み込みできません：${error.message}`, true);
    } finally {
      $("importFile").value = "";
    }
  }

  function downloadCsvTemplate() {
    const csv = [
      "name,category,algorithm,puzzle",
      '"OLL Sune",OLL,"R U R\' U R U2 R\'",3x3x3',
      '"BLD Basic",BLD,"U\' R\' E R U R E\' R",3x3x3 BLD',
      '"2x2 Sune",OLL,"R U R\' U R U2 R\'",2x2x2'
    ].join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cube-practice-import-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("CSV見本をダウンロードしました。");
  }

  function setCamera() {
    renderCube();
  }

  function resetCameraView() {
    pointerDrag = null;
    viewer.classList.remove("dragging");
    // Reset only the viewing angle. All face, slice and x/y/z cube moves
    // remain in the puzzle state, so the current cube orientation is preserved.
    cameraX = DEFAULT_CAMERA_X;
    cameraY = DEFAULT_CAMERA_Y;
    setCamera();
  }

  function initializeCameraControls() {
    viewer.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      pointerDrag = { x: event.clientX, y: event.clientY, cameraX, cameraY };
      viewer.setPointerCapture(event.pointerId);
      viewer.classList.add("dragging");
    });
    viewer.addEventListener("pointermove", (event) => {
      if (!pointerDrag) return;
      const dx = event.clientX - pointerDrag.x;
      const dy = event.clientY - pointerDrag.y;
      cameraY = pointerDrag.cameraY + dx * 0.65;
      // Vertical drag direction is inverted from the previous version.
      // There is no pitch clamp: the view can rotate through full 360° cycles.
      cameraX = pointerDrag.cameraX + dy * 0.55;
      setCamera();
    });
    const stop = () => { pointerDrag = null; viewer.classList.remove("dragging"); };
    viewer.addEventListener("pointerup", stop);
    viewer.addEventListener("pointercancel", stop);
    if ("ResizeObserver" in window) {
      resizeObserver = new ResizeObserver(() => renderCube());
      resizeObserver.observe(viewer);
    } else {
      window.addEventListener("resize", renderCube);
    }
    setCamera();
  }

  function registerOfflineSupport() {
    const label = $("offlineStatus");
    const updateNetworkLabel = () => {
      if (!navigator.onLine) label.textContent = "オフライン";
      else label.textContent = "オンライン";
    };
    updateNetworkLabel();
    window.addEventListener("online", updateNetworkLabel);
    window.addEventListener("offline", updateNetworkLabel);

    if ("serviceWorker" in navigator && location.protocol.startsWith("https")) {
      navigator.serviceWorker.register("./service-worker.js")
        .then(() => navigator.serviceWorker.ready)
        .then(() => {
          label.textContent = navigator.onLine ? "オフライン利用準備OK" : "オフライン動作中";
        })
        .catch((error) => {
          console.warn("Service Worker registration failed:", error);
          label.textContent = navigator.onLine ? "オンライン" : "オフライン（キャッシュ未設定）";
        });
    } else if (location.protocol === "file:") {
      label.textContent = "ローカル実行";
    }
  }

  async function initialize() {
    try {
      if (!cubeCanvas || !cubeContext) throw new Error("Canvas 2Dを初期化できません。このブラウザでCanvasが利用可能か確認してください。");
      loadCubeSettings();
      algorithms = readSavedAlgorithms();
      initializeCubeSettingsControls();
      updateCommutatorFormState();
      initializeCameraControls();
      const extraTurns = $("extraTurns");
      if (extraTurns) extraTurns.open = true;
      currentMode = "3x3x3";
      setModeUI();
      $("algorithmName").textContent = "初期手順を読み込み中";
      $("algorithmText").textContent = "GitHub上の default_algorithms.csv を確認しています。";
      await loadDefaultCatalogFromGithub(false);
      loadPracticeSelections();
      const preferredId = algorithms.find((item) => item.puzzle === currentMode && practiceSelections[currentMode].has(item.id))?.id;
      renderAlgorithmOptions(preferredId);
      startSelectedAlgorithm();
      renderPracticeChecklist();
      updatePracticeSelectionSummary();
      updateDataCounts();
      $("statusText").textContent = "練習開始";
      registerOfflineSupport();
    } catch (error) {
      console.error(error);
      viewer.textContent = `初期化エラー：${error.message}`;
      setNotice(`初期化エラー：${error.message}`, true);
      statusText.textContent = "読み込みエラー";
    }
  }

  const settingsDialog = $("cubeSettingsDialog");
  const addAlgorithmDialog = $("addAlgorithmDialog");
  const dataManagerDialog = $("dataManagerDialog");
  const deleteAlgorithmsDialog = $("deleteAlgorithmsDialog");
  const practiceSelectionDialog = $("practiceSelectionDialog");
  const currentAlgorithmDialog = $("currentAlgorithmDialog");

  function openDialog(dialog) {
    if (dialog && !dialog.open) dialog.showModal();
  }

  function bindDialogClose(dialog, buttonIds) {
    for (const id of buttonIds) $(id).addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  $("showCurrentAlgorithmButton").addEventListener("click", () => {
    $("currentAlgorithmDialogName").textContent = $("algorithmName").textContent;
    const inversePostScrambleAuf = postScrambleAuf ? invertMove(postScrambleAuf) : "";
    const prefix = inversePostScrambleAuf ? `(${inversePostScrambleAuf}) ` : "";
    $("currentAlgorithmDialogText").textContent = `${prefix}${$("algorithmText").textContent}`;
    openDialog(currentAlgorithmDialog);
  });
  bindDialogClose(currentAlgorithmDialog, ["closeCurrentAlgorithmDialogButton"]);

  $("openSettingsButton").addEventListener("click", () => {
    renderCubeSettings();
    openDialog(settingsDialog);
  });
  bindDialogClose(settingsDialog, ["closeSettingsButton"]);

  $("openAddAlgorithmButton").addEventListener("click", () => {
    $("newPuzzle").value = currentMode;
    $("addNotice").textContent = "";
    openDialog(addAlgorithmDialog);
  });
  bindDialogClose(addAlgorithmDialog, ["closeAddAlgorithmDialogButton"]);

  $("openDeleteAlgorithmsButton").addEventListener("click", () => {
    deleteAlgorithmSelection.clear();
    $("deleteAlgorithmSearch").value = "";
    $("deleteAlgorithmsNotice").textContent = "";
    $("deleteAlgorithmsNotice").classList.remove("error");
    renderDeleteAlgorithmList();
    openDialog(deleteAlgorithmsDialog);
  });
  bindDialogClose(deleteAlgorithmsDialog, ["closeDeleteAlgorithmsDialogButton", "closeDeleteAlgorithmsDialogFooterButton"]);
  $("deleteAlgorithmSearch").addEventListener("input", renderDeleteAlgorithmList);
  $("deleteAlgorithmList").addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[type='checkbox'][data-delete-algorithm-id]");
    if (!checkbox) return;
    if (checkbox.checked) deleteAlgorithmSelection.add(checkbox.dataset.deleteAlgorithmId);
    else deleteAlgorithmSelection.delete(checkbox.dataset.deleteAlgorithmId);
    renderDeleteAlgorithmList();
  });
  $("selectVisibleDeleteAlgorithmsButton").addEventListener("click", selectVisibleDeleteAlgorithms);
  $("clearDeleteAlgorithmsButton").addEventListener("click", clearDeleteAlgorithmSelection);
  $("deleteSelectedAlgorithmsButton").addEventListener("click", deleteSelectedAlgorithms);

  $("openDataManagerButton").addEventListener("click", () => {
    updateDataCounts();
    openDialog(dataManagerDialog);
  });
  bindDialogClose(dataManagerDialog, ["closeDataManagerDialogButton"]);
  $("reloadDefaultCsvButton").addEventListener("click", () => loadDefaultCatalogFromGithub(true));

  $("openPracticeSelectionButton").addEventListener("click", () => {
    $("algorithmSearch").value = "";
    $("practiceSelectionNotice").textContent = "";
    $("practiceSelectionNotice").classList.remove("error");
    renderPracticeChecklist();
    openDialog(practiceSelectionDialog);
  });
  bindDialogClose(practiceSelectionDialog, ["closePracticeSelectionDialogButton", "closePracticeSelectionDialogFooterButton"]);
  $("algorithmSearch").addEventListener("input", renderPracticeChecklist);
  $("practiceChecklist").addEventListener("change", (event) => {
    const checkbox = event.target.closest("input[type='checkbox'][data-algorithm-id]");
    if (!checkbox) return;
    if (checkbox.checked) practiceSelections[currentMode].add(checkbox.dataset.algorithmId);
    else practiceSelections[currentMode].delete(checkbox.dataset.algorithmId);
    savePracticeSelections();
    renderPracticeChecklist();
  });
  $("selectVisibleAlgorithmsButton").addEventListener("click", chooseVisibleAlgorithms);
  $("clearSelectedAlgorithmsButton").addEventListener("click", clearModeAlgorithmSelection);
  $("nextAlgorithmButton").addEventListener("click", nextRandomAlgorithm);
  $("nextAlgorithmDialogButton").addEventListener("click", () => {
    if (nextRandomAlgorithm()) practiceSelectionDialog.close();
  });
  $("scrambleButton").addEventListener("click", startRandomScramble);
  $("repeatButton").addEventListener("click", resetPractice);

  $("solvedStateButton").addEventListener("click", restoreSolvedState);
  $("mode333").addEventListener("click", () => switchMode("3x3x3"));
  $("mode333bld").addEventListener("click", () => switchMode("3x3x3-bld"));
  $("mode222").addEventListener("click", () => switchMode("2x2x2"));
  $("commutatorMode").addEventListener("change", updateCommutatorFormState);
  $("undoButton").addEventListener("click", undoMove);
  $("viewResetButton").addEventListener("click", resetCameraView);
  $("controlsPanel").addEventListener("click", (event) => {
    const sequenceButton = event.target.closest("button[data-sequence]");
    if (sequenceButton) {
      try {
        // Queue each move in order so every turn uses the same animation and
        // state-validation path as an individual face-turn button.
        const sequence = parseAlgorithm(sequenceButton.dataset.sequence);
        for (const move of sequence) doMove(move);
      } catch (error) {
        console.error(error);
        setNotice(`連続回転を実行できません：${error.message}`, true);
      }
      return;
    }
    const button = event.target.closest("button[data-move]");
    if (button) doMove(button.dataset.move);
  });
  $("addAlgorithmButton").addEventListener("click", addAlgorithm);
  $("exportButton").addEventListener("click", exportAlgorithms);
  $("exportCsvButton").addEventListener("click", exportAlgorithmsCsv);
  $("csvTemplateButton").addEventListener("click", downloadCsvTemplate);
  $("importFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importAlgorithms(file);
  });

  initialize();
})();
