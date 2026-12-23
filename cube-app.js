import { CubeEngine, easeInOutCubic } from "./cube-engine.js?v=3-help1";
import { FtoEngine, FTO_FACE_COLORS, FTO_FACE_COLOR_LABELS, FtoGeometry, parseFtoMovePrefix } from "./fto-engine.js?v=3-help1";
import { normalizePuzzle, parseCSV } from "./algorithm-catalog.js?v=3-help1";
import { FTO_COMBO_PRESETS } from "./fto-combos.js?v=3-help1";
import { createPracticeSetup } from "./practice-setup.js?v=3-help1";
import { parseCubeMovePrefix } from "./algorithm-notation.js?v=3-help1";

/* Cube Practice - offline 3D cube engine (no external libraries) */
(() => {
  "use strict";

  const STORAGE_KEY = "cube-practice-algorithms-v2";
  const LEGACY_STORAGE_KEY = "cube-practice-algorithms-v1";
  const SETTINGS_STORAGE_KEY = "cube-practice-settings-v1";
  const FTO_SETTINGS_STORAGE_KEY = "fto-practice-settings-v1";
  const PRACTICE_SELECTION_STORAGE_KEY = "cube-practice-selected-algorithms-v1";
  const FLOATING_CUBE_POSITION_STORAGE_KEY = "cube-practice-floating-cube-position-v1";
  // Initial procedure catalog is published beside index.html on GitHub Pages.
  const DEFAULT_CSV_PATH = "./default_algorithms.csv";
  const DEFAULT_CSV_META_KEY = "cube-practice-github-default-csv-v2";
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
  const DEFAULT_FTO_SETTINGS = { upFace: "U", frontFace: "F", faceColors: { ...FTO_FACE_COLORS } };
  // Values used by v3 before the corrected default palette. Replace only
  // unchanged legacy defaults when loading, preserving user-customized colors.
  const LEGACY_FTO_FACE_COLORS_V3 = {
    U: "#f7f7f2", F: "#ff8a22", R: "#8b4db5", L: "#2874d8",
    D: "#ffd52a", B: "#d92f3a", BR: "#19a65b", BL: "#858585"
  };
  let ftoSettings = structuredCloneSafe(DEFAULT_FTO_SETTINGS);
  let cubeSettings = structuredCloneSafe(DEFAULT_CUBE_SETTINGS);
  let FACE_COLORS = {
    "+x": DEFAULT_CUBE_SETTINGS.palette.red,
    "-x": DEFAULT_CUBE_SETTINGS.palette.orange,
    "+y": DEFAULT_CUBE_SETTINGS.palette.white,
    "-y": DEFAULT_CUBE_SETTINGS.palette.yellow,
    "+z": DEFAULT_CUBE_SETTINGS.palette.green,
    "-z": DEFAULT_CUBE_SETTINGS.palette.blue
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
  const floatingCubePiP = $("floatingCubePiP");
  const floatingCubeViewer = $("floatingCubeViewer");
  const floatingCubeCanvas = $("floatingCubeCanvas");
  const floatingCubeContext = floatingCubeCanvas?.getContext("2d");
  const moveList = $("moveList");
  const status = $("status");
  const statusText = $("statusText");
  const successBanner = $("successBanner");
  const manageNotice = $("manageNotice");

  let algorithms = [];
  let deleteAlgorithmSelection = new Set();
  let practiceSelections = { "3x3x3": new Set(), "3x3x3-bld": new Set(), "2x2x2": new Set(), "fto": new Set() };
  let practiceCategoryFilter = null;
  let deleteCategoryFilter = null;
  let currentAlgorithm = null;
  let currentMode = "3x3x3";

  // The cube modes share CubeEngine. FTO uses its own independent geometry and turn engine.
  const puzzleEngines = {
    "3x3x3": CubeEngine,
    "3x3x3-bld": CubeEngine,
    "2x2x2": CubeEngine,
    "fto": FtoEngine
  };

  const COMBO_PRESETS = {
    cube: {
      leftSexy: { name: "左セクシー", sequence: "L' U' L U" },
      leftReverseSexy: { name: "左逆セクシー", sequence: "U' L' U L" },
      rightSexy: { name: "右セクシー", sequence: "R U R' U'" },
      rightReverseSexy: { name: "右逆セクシー", sequence: "U R U' R'" },
      leftSledge: { name: "左スレッジ", sequence: "L F' L' F" },
      leftHedge: { name: "左ヘッジ", sequence: "F' L F L'" },
      rightSledge: { name: "右スレッジ", sequence: "R' F R F'" },
      rightHedge: { name: "右ヘッジ", sequence: "F R' F' R" }
    },
    fto: FTO_COMBO_PRESETS
  };

  function getPuzzleEngine(puzzle = currentMode) {
    const engine = puzzleEngines[puzzle];
    if (!engine) throw new Error(`パズル「${puzzle}」のエンジンが登録されていません。`);
    return engine;
  }
  let inverseSetupMoves = [];
  // FTO OLP adjustments added after the TCP/algorithm scramble.
  // Their inverses are shown before the current algorithm in the helper dialog.
  let postScrambleAuf = "";
  let postScrambleRegrip = "";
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
  let floatingPointerDrag = null;
  let floatingWindowDrag = null;
  let floatingCubePositionCustomized = false;
  let floatingCubeObserver = null;
  let floatingCubeIsVisible = false;
  let floatingCubeDismissed = false;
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

  function loadFtoSettings() {
    ftoSettings = structuredCloneSafe(DEFAULT_FTO_SETTINGS);
    try {
      const raw = localStorage.getItem(FTO_SETTINGS_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (saved?.faceColors && typeof saved.faceColors === "object") {
          for (const face of Object.keys(FTO_FACE_COLORS)) {
            if (isValidHexColor(saved.faceColors[face])) {
              const savedColor = saved.faceColors[face].toLowerCase();
              ftoSettings.faceColors[face] = savedColor === LEGACY_FTO_FACE_COLORS_V3[face]
                ? FTO_FACE_COLORS[face]
                : savedColor;
            }
          }
        }
        if (Object.hasOwn(FTO_FACE_COLORS, saved?.upFace)) ftoSettings.upFace = saved.upFace;
        if (Object.hasOwn(FTO_FACE_COLORS, saved?.frontFace)) ftoSettings.frontFace = saved.frontFace;
      }
    } catch (error) {
      console.warn("FTO設定を読み込めませんでした", error);
    }
    normalizeFtoOrientationSettings();
  }

  function normalizeFtoOrientationSettings() {
    if (!Object.hasOwn(FTO_FACE_COLORS, ftoSettings.upFace)) ftoSettings.upFace = "U";
    const validFrontFaces = FtoGeometry.getValidFrontFaces(ftoSettings.upFace);
    if (!validFrontFaces.includes(ftoSettings.frontFace)) {
      ftoSettings.frontFace = validFrontFaces.includes("F") ? "F" : validFrontFaces[0];
    }
  }

  function saveFtoSettings() {
    try {
      localStorage.setItem(FTO_SETTINGS_STORAGE_KEY, JSON.stringify(ftoSettings));
      const note = $("settingsNotice");
      if (note) note.textContent = "FTOの色設定をこのブラウザに保存しました。";
    } catch (error) {
      const note = $("settingsNotice");
      if (note) note.textContent = "FTOの色設定を保存できませんでした。ブラウザの保存領域を確認してください。";
      console.warn("FTO設定を保存できませんでした", error);
    }
  }

  function renderFtoOrientationSelects() {
    const upSelect = $("ftoUpColorSelect");
    const frontSelect = $("ftoFrontColorSelect");
    if (!upSelect || !frontSelect) return;

    upSelect.replaceChildren();
    for (const face of Object.keys(FTO_FACE_COLORS)) {
      const option = document.createElement("option");
      option.value = face;
      option.textContent = `${FTO_FACE_COLOR_LABELS[face]}（${ftoSettings.faceColors[face].toUpperCase()}）`;
      upSelect.appendChild(option);
    }
    upSelect.value = ftoSettings.upFace;

    frontSelect.replaceChildren();
    for (const face of FtoGeometry.getValidFrontFaces(ftoSettings.upFace)) {
      const option = document.createElement("option");
      option.value = face;
      option.textContent = `${FTO_FACE_COLOR_LABELS[face]}（${ftoSettings.faceColors[face].toUpperCase()}）`;
      frontSelect.appendChild(option);
    }
    frontSelect.value = ftoSettings.frontFace;
  }

  function renderFtoSettings() {
    renderFtoOrientationSelects();
    document.querySelectorAll("[data-fto-palette-color]").forEach((input) => {
      const face = input.dataset.ftoPaletteColor;
      if (Object.hasOwn(ftoSettings.faceColors, face)) input.value = ftoSettings.faceColors[face];
    });
  }

  function applyFtoSettings() {
    saveFtoSettings();
    renderCube();
    updateStatus(stateIsSolved(buildCurrentState()));
  }

  function resetFtoPaletteToDefaults() {
    ftoSettings.faceColors = { ...FTO_FACE_COLORS };
    renderFtoSettings();
    applyFtoSettings();
    const note = $("settingsNotice");
    if (note) note.textContent = "FTOの8色をデフォルト色に戻しました。設定を保存しました。";
  }

  function initializeFtoSettingsControls() {
    renderFtoSettings();
    $("ftoUpColorSelect").addEventListener("change", (event) => {
      ftoSettings.upFace = event.target.value;
      normalizeFtoOrientationSettings();
      applyFtoSettings();
      renderFtoSettings();
    });
    $("ftoFrontColorSelect").addEventListener("change", (event) => {
      ftoSettings.frontFace = event.target.value;
      normalizeFtoOrientationSettings();
      applyFtoSettings();
      renderFtoSettings();
    });
    document.querySelectorAll("[data-fto-palette-color]").forEach((input) => {
      input.addEventListener("input", (event) => {
        const face = event.target.dataset.ftoPaletteColor;
        if (!Object.hasOwn(ftoSettings.faceColors, face) || !isValidHexColor(event.target.value)) return;
        ftoSettings.faceColors[face] = event.target.value.toLowerCase();
        applyFtoSettings();
        renderFtoOrientationSelects();
      });
      input.addEventListener("change", saveFtoSettings);
    });
    $("resetFtoPaletteButton").addEventListener("click", resetFtoPaletteToDefaults);
  }


  function puzzleLabel(puzzle) {
    if (puzzle === "2x2x2") return "2×2×2";
    if (puzzle === "3x3x3-bld") return "3×3×3 BLD";
    if (puzzle === "fto") return "FTO";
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
    const setupMoves = setup ? parseAlgorithm(setup, puzzle) : [];
    const aMoves = parseAlgorithm(operationA, puzzle);
    const bMoves = parseAlgorithm(operationB, puzzle);
    const expanded = [...setupMoves, ...aMoves, ...bMoves, ...invertMoves(aMoves, puzzle), ...invertMoves(bMoves, puzzle), ...invertMoves(setupMoves, puzzle)];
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

  function parseAlgorithm(source, puzzle = currentMode) {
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
                ...invertMoves(left, puzzle)
            ];
            if (separator === ",") {
                commutator.push(...invertMoves(right, puzzle));
            }
            if (setup.length * 2 + commutator.length > 5000) {
                throw new Error("手順が長すぎます。");
            }
            result.push(
                ...setup,
                ...commutator,
                ...invertMoves(setup, puzzle)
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
          result.push(...left, ...right, ...invertMoves(left, puzzle));
          if (separator === ",") result.push(...invertMoves(right, puzzle));
          continue;
        }

        if (puzzle === "fto") {
          const parsedMove = parseFtoMovePrefix(input.slice(index));
          if (!parsedMove) throw new Error(`「${ch}」は対応していない記号です。対象パズルの回転記号を確認してください。`);
          result.push(parsedMove.move);
          index += parsedMove.length;
        } else {
          const parsedMove = parseCubeMovePrefix(input.slice(index));
          if (!parsedMove) throw new Error(`「${ch}」は対応していない記号です。対象パズルの回転記号を確認してください。`);
          result.push(parsedMove.move);
          index += parsedMove.length;
        }
      }
      return result;
    }

    const moves = parseSequence();
    index = skipWhitespace(input, index);
    if (index < input.length) throw new Error(`「${input[index]}」の位置を解釈できません。`);
    if (!moves.length) throw new Error("アルゴリズムが空です。");
    return moves;
  }

  function invertMove(move, puzzle = currentMode) {
    if (puzzle !== "fto" && move.endsWith("2")) return move;
    if (puzzle === "fto" && move === "T2") return "T2";
    return move.endsWith("'") ? move.slice(0, -1) : `${move}'`;
  }

  function invertMoves(moves, puzzle = currentMode) {
    // FTO wide turns and whole-puzzle regrips invert by toggling the prime suffix.
    return [...moves].reverse().map((move) => invertMove(move, puzzle));
  }

  function makeSolvedState(size) {
    if (size === "fto") return FtoEngine.makeSolvedState(ftoSettings.faceColors, ftoSettings);
    return getPuzzleEngine(size).makeSolvedState(size, FACE_COLORS);
  }

  function applyMove(state, move, size) {
    return getPuzzleEngine(size).applyMove(state, move, size);
  }

  function getMovePlan(move, size) {
    if (size === "fto") return FtoEngine.getMovePlan(move, buildCurrentState());
    return getPuzzleEngine(size).getMovePlan(move, size);
  }

  function stateIsSolved(state) {
    if (currentMode === "fto") return FtoEngine.stateIsSolved(state, ftoSettings.faceColors);
    return getPuzzleEngine().stateIsSolved(state, currentMode);
  }

  function buildCurrentState() {
    const state = makeSolvedState(currentMode);
    const baseMoves = solvedBaseActive ? userMoves : [...inverseSetupMoves, ...userMoves];
    for (const move of baseMoves) applyMove(state, move, currentMode);
    return state;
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
      const csvHash = stableHash(csvText);
      if (!force && previousMeta?.loaded && previousMeta.csvHash === csvHash) {
        updateDefaultCsvStatus(`初期CSV：${Number(previousMeta.count || 0).toLocaleString("ja-JP")}件を読み込み済み（変更なし）。最終確認：${previousMeta.loadedAt || "記録なし"}`);
        return { skipped: true, count: previousMeta.count || 0 };
      }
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
          const moves = parseAlgorithm(rawItem.algorithm, puzzle);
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
        csvHash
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
      const csvCounts = ["3x3x3", "3x3x3-bld", "2x2x2", "fto"].map((puzzle) =>
        `${puzzleLabel(puzzle)} ${uniqueDefaults.filter((item) => item.puzzle === puzzle).length}件`
      ).join(" / ");
      updateDefaultCsvStatus(`初期CSV：${uniqueDefaults.length.toLocaleString("ja-JP")}件を登録（${csvCounts}）${duplicateText}${errorText}。読込：${loadedAt}`, errors.length > 0);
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

    for (const mode of ["3x3x3", "3x3x3-bld", "2x2x2", "fto"]) {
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
        "2x2x2": [...practiceSelections["2x2x2"]],
        "fto": [...practiceSelections["fto"]]
      };
      localStorage.setItem(PRACTICE_SELECTION_STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      console.warn("練習手順の選択状態を保存できませんでした", error);
    }
    updatePracticeSelectionSummary();
  }

  function getItemCategory(item) {
    const category = typeof item.category === "string" ? item.category.trim() : "";
    return category || "その他";
  }

  const DELETE_CATEGORY_PUZZLE_ORDER = new Map([
    ["3x3x3", 0],
    ["3x3x3-bld", 1],
    ["2x2x2", 2],
    ["fto", 3]
  ]);

  function getUniqueCategories(items, sortByPuzzle = false) {
    if (!sortByPuzzle) {
      return [...new Set(items.map(getItemCategory))].sort((a, b) => a.localeCompare(b, "ja"));
    }

    // Keep one button per category. If a category is used by multiple puzzles,
    // place it at the position of the first puzzle in the requested order.
    const categoryPuzzleOrder = new Map();
    for (const item of items) {
      const category = getItemCategory(item);
      const puzzleOrder = DELETE_CATEGORY_PUZZLE_ORDER.get(item.puzzle) ?? Number.MAX_SAFE_INTEGER;
      const previousOrder = categoryPuzzleOrder.get(category);
      if (previousOrder === undefined || puzzleOrder < previousOrder) {
        categoryPuzzleOrder.set(category, puzzleOrder);
      }
    }

    return [...categoryPuzzleOrder.entries()]
      .sort(([categoryA, orderA], [categoryB, orderB]) =>
        orderA - orderB || categoryA.localeCompare(categoryB, "ja")
      )
      .map(([category]) => category);
  }

  function renderCategoryFilterButtons(containerId, items, selectedCategory, sortByPuzzle = false) {
    const container = $(containerId);
    if (!container) return;
    container.replaceChildren();

    const categories = getUniqueCategories(items, sortByPuzzle);
    const options = [{ value: "__all__", label: "すべて" }, ...categories.map((category) => ({ value: category, label: category }))];
    for (const option of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn ghost small category-filter-button";
      const active = option.value === "__all__" ? selectedCategory === null : option.value === selectedCategory;
      if (active) button.classList.add("active");
      button.dataset.categoryFilter = option.value;
      button.setAttribute("aria-pressed", String(active));
      button.textContent = option.label;
      container.appendChild(button);
    }
  }

  function getModeAlgorithms() {
    const query = $("algorithmSearch").value.trim().toLocaleLowerCase();
    return algorithms.filter((item) => {
      if (item.puzzle !== currentMode) return false;
      if (practiceCategoryFilter !== null && getItemCategory(item) !== practiceCategoryFilter) return false;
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
    const modeItems = algorithms.filter((item) => item.puzzle === currentMode);
    if (practiceCategoryFilter !== null && !getUniqueCategories(modeItems).includes(practiceCategoryFilter)) {
      practiceCategoryFilter = null;
    }
    renderCategoryFilterButtons("practiceCategoryFilters", modeItems, practiceCategoryFilter);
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
    const selectedVisible = items.filter((item) => selected.has(item.id)).length;
    $("algorithmCount").textContent = `${items.length}件表示 / ${total}件 · ${selected.size}件選択中`;
    $("clearSelectedAlgorithmsButton").disabled = selectedVisible === 0;
    updatePracticeSelectionSummary();
  }

  function updateDataCounts() {
    const target = $("dataCounts");
    if (!target) return;
    target.textContent = `3×3×3：${algorithms.filter((item) => item.puzzle === "3x3x3").length}件 / 3×3×3 BLD：${algorithms.filter((item) => item.puzzle === "3x3x3-bld").length}件 / 2×2×2：${algorithms.filter((item) => item.puzzle === "2x2x2").length}件 / FTO：${algorithms.filter((item) => item.puzzle === "fto").length}件`;
  }

  function getDeleteDialogItems() {
    const query = ($("deleteAlgorithmSearch")?.value || "").trim().toLocaleLowerCase();
    return algorithms.filter((item) => {
      if (deleteCategoryFilter !== null && getItemCategory(item) !== deleteCategoryFilter) return false;
      return !query || [item.name, item.category, item.algorithm, formatAlgorithmForDisplay(item), puzzleLabel(item.puzzle)]
        .some((value) => String(value || "").toLocaleLowerCase().includes(query));
    });
  }

  function renderDeleteAlgorithmList() {
    const list = $("deleteAlgorithmList");
    if (!list) return;
    if (deleteCategoryFilter !== null && !getUniqueCategories(algorithms).includes(deleteCategoryFilter)) {
      deleteCategoryFilter = null;
    }
    renderCategoryFilterButtons("deleteCategoryFilters", algorithms, deleteCategoryFilter, true);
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
    $("clearDeleteAlgorithmsButton").disabled = selectedVisible === 0;
  }

  function selectVisibleDeleteAlgorithms() {
    for (const item of getDeleteDialogItems()) deleteAlgorithmSelection.add(item.id);
    renderDeleteAlgorithmList();
  }

  function clearDeleteAlgorithmSelection() {
    for (const item of getDeleteDialogItems()) {
      deleteAlgorithmSelection.delete(item.id);
    }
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
        postScrambleAuf = "";
        postScrambleRegrip = "";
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
    const selected = practiceSelections[currentMode];
    for (const item of getModeAlgorithms()) {
      selected.delete(item.id);
    }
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
    if (currentMode === "fto") {
      const faces = ["U", "D", "F", "B", "L", "R", "BL", "BR"];
      const oppositeFace = { U: "D", D: "U", F: "B", B: "F", L: "BR", BR: "L", R: "BL", BL: "R" };
      const moves = [];
      let previousFace = "";
      while (moves.length < 20) {
        const available = faces.filter((face) => face !== previousFace && face !== oppositeFace[previousFace]);
        const face = available[Math.floor(Math.random() * available.length)];
        moves.push(face + (Math.random() < 0.5 ? "" : "'"));
        previousFace = face;
      }
      return moves;
    }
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
    postScrambleRegrip = "";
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

  function renderComboButtons() {
    const comboSection = document.querySelector(".combo-section");
    if (!comboSection) return;
    const isFto = currentMode === "fto";
    const preset = isFto ? COMBO_PRESETS.fto : COMBO_PRESETS.cube;

    comboSection.hidden = false;
    comboSection.querySelectorAll(".combo-face-card").forEach((card) => {
      card.hidden = isFto
        ? card.dataset.comboGroup !== "fto-sledge"
        : card.dataset.comboGroup === "fto-sledge";
    });
    comboSection.querySelectorAll("[data-combo-id]").forEach((button) => {
      const definition = preset[button.dataset.comboId];
      button.hidden = !definition;
      if (!definition) return;
      button.dataset.sequence = definition.sequence;
      const name = button.querySelector(".combo-name");
      const algorithm = button.querySelector(".combo-alg");
      if (name) name.textContent = definition.name;
      if (algorithm) algorithm.textContent = definition.sequence;
    });
  }

  function setModeUI() {
    document.body.classList.toggle("fto-mode", currentMode === "fto");
    $("mode333").classList.toggle("active", currentMode === "3x3x3");
    $("mode333bld").classList.toggle("active", currentMode === "3x3x3-bld");
    $("mode222").classList.toggle("active", currentMode === "2x2x2");
    $("modeFto").classList.toggle("active", currentMode === "fto");
    $("puzzleEyebrow").textContent = currentMode === "fto" ? "3D PUZZLE · FTO" : `3D CUBE · ${puzzleLabel(currentMode)}`;
    $("newPuzzle").value = currentMode;
    $("faceGrid").hidden = currentMode === "fto";
    $("ftoFaceGrid").hidden = currentMode !== "fto";
    $("extraTurns").hidden = currentMode === "fto";
    renderComboButtons();
    $("controlsLegend").textContent = currentMode === "fto" ? "回転記号はCIF表記" : "";
    $("cubeOrientationSettingsBlock").hidden = currentMode === "fto";
    $("cubePaletteSettingsBlock").hidden = currentMode === "fto";
    $("ftoOrientationSettingsBlock").hidden = currentMode !== "fto";
    $("ftoPaletteSettingsBlock").hidden = currentMode !== "fto";
    $("ftoRegripSection").hidden = currentMode !== "fto";
    $("ftoWideSection").hidden = currentMode !== "fto";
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
    // FTO can be freely practiced without selecting a saved algorithm. Show
    // its solved notification whenever the actual puzzle state is complete.
    const showCompletion = completed && (Boolean(currentAlgorithm) || currentMode === "fto");
    status.classList.toggle("done", showCompletion);
    statusText.textContent = showCompletion ? "完成！" : (!currentAlgorithm ? "手順未選択" : ((userMoves.length || activeAnimation || moveQueue.length) ? "練習中" : "練習開始"));
    successBanner.classList.toggle("show", showCompletion);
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


  function renderCube() {
    const engine = getPuzzleEngine();
    const state = buildCurrentState();
    engine.render(state, {
      cubeCanvas,
      cubeContext,
      viewer,
      cameraX,
      cameraY,
      activeAnimation,
      currentMode
    });

    // Render the same live puzzle state into the compact phone view only while
    // that view is visible. Both canvases share the same camera orientation.
    if (floatingCubeIsVisible && floatingCubeContext && floatingCubePiP && !floatingCubePiP.hidden) {
      engine.render(state, {
        cubeCanvas: floatingCubeCanvas,
        cubeContext: floatingCubeContext,
        viewer: floatingCubeViewer,
        cameraX,
        cameraY,
        activeAnimation,
        currentMode,
        // Enlarge only the model in the floating canvas; the main viewer uses
        // the engine default (1.0) and retains its existing model size.
        renderScale: 1.2
      });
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
    postScrambleRegrip = "";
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
      const parsed = parseAlgorithm(selected.algorithm, currentMode);
      // Validate each move against the selected puzzle before storing it.
      const testState = makeSolvedState(currentMode);
      for (const move of parsed) applyMove(testState, move, currentMode);
      const coreScramble = invertMoves(parsed);
      const isFtoOlp = currentMode === "fto" && String(selected.category || "").trim().toUpperCase() === "OLP";
      let tcpInverseSequences = [];
      if (isFtoOlp) {
        const tcpItems = algorithms.filter((item) =>
          item.puzzle === "fto" && String(item.category || "").trim().toUpperCase() === "TCP"
        );
        tcpInverseSequences = tcpItems.flatMap((item) => {
          try {
            const tcpMoves = parseAlgorithm(item.algorithm, "fto");
            const tcpTestState = makeSolvedState("fto");
            for (const move of tcpMoves) applyMove(tcpTestState, move, "fto");
            return [invertMoves(tcpMoves, "fto")];
          } catch (error) {
            console.warn(`TCP手順「${item.name}」を抽選対象から除外しました。`, error);
            return [];
          }
        });
      }
      const practiceSetup = createPracticeSetup(selected.puzzle, coreScramble, Math.random, {
        category: selected.category,
        tcpInverseSequences
      });
      inverseSetupMoves = practiceSetup.inverseSetupMoves;
      postScrambleAuf = practiceSetup.postScrambleAuf || "";
      postScrambleRegrip = practiceSetup.postScrambleRegrip || "";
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
      postScrambleAuf = "";
      postScrambleRegrip = "";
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
      postScrambleAuf = "";
      postScrambleRegrip = "";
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
      ...plan,
      angle: plan.angle ?? plan.quarterTurns * Math.PI / 2,
      progress: 0,
      startedAt: performance.now(),
      duration: plan.duration ?? (plan.quarterTurns === 2 ? HALF_TURN_DURATION_MS : TURN_DURATION_MS)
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

  function getCommutatorDefinitionForRegistration(puzzle = currentMode) {
    if (!$("commutatorMode").checked) return null;
    const setup = normalizeAlgorithmSource($("newSetup").value);
    const operationA = normalizeAlgorithmSource($("newOperationA").value);
    const operationB = normalizeAlgorithmSource($("newOperationB").value);
    if (!operationA || !operationB) {
      throw new Error("操作Aと操作Bを入力してください。セットアップは空欄でも登録できます。");
    }
    // Validate now so invalid source is rejected before saving metadata.
    if (setup) parseAlgorithm(setup, puzzle);
    parseAlgorithm(operationA, puzzle);
    parseAlgorithm(operationB, puzzle);
    return { setup, operationA, operationB };
  }

  function expandCommutatorDefinition(commutator, puzzle = currentMode) {
    const setup = commutator.setup ? parseAlgorithm(commutator.setup, puzzle) : [];
    const operationA = parseAlgorithm(commutator.operationA, puzzle);
    const operationB = parseAlgorithm(commutator.operationB, puzzle);
    return [...setup, ...operationA, ...operationB, ...invertMoves(operationA, puzzle), ...invertMoves(operationB, puzzle), ...invertMoves(setup, puzzle)];
  }

  function getMovesForAlgorithmRegistration(commutator = null, puzzle = currentMode) {
    if (!$("commutatorMode").checked) return parseAlgorithm($("newAlgorithm").value.trim(), puzzle);
    return expandCommutatorDefinition(commutator || getCommutatorDefinitionForRegistration(puzzle), puzzle);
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
      const commutator = getCommutatorDefinitionForRegistration(puzzle);
      const moves = getMovesForAlgorithmRegistration(commutator, puzzle);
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


  function isDuplicate(candidate, existingItems) {
    return existingItems.some((item) => item.puzzle === candidate.puzzle && item.name === candidate.name &&
      (item.category || "その他") === candidate.category && item.algorithm === candidate.algorithm);
  }

  async function importAlgorithms(file) {
    try {
      const text = await file.text();
      let rows;
      const extension = file.name.split(".").pop().toLowerCase();
      if (extension === "csv") rows = parseCSV(text, { fallbackPuzzle: currentMode });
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
          const moves = parseAlgorithm(rawItem.algorithm, puzzle);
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
      setNotice(`${imported.length}件を追加、重複 ${duplicates}件をスキップ${errorSummary}。合計：3×3×3 ${algorithms.filter((a) => a.puzzle === "3x3x3").length}件 / 3×3×3 BLD ${algorithms.filter((a) => a.puzzle === "3x3x3-bld").length}件 / 2×2×2 ${algorithms.filter((a) => a.puzzle === "2x2x2").length}件 / FTO ${algorithms.filter((a) => a.puzzle === "fto").length}件`, errors.length > 0);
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

  function setFloatingCubePosition(left, top, save = false) {
    if (!floatingCubePiP) return;
    const rect = floatingCubePiP.getBoundingClientRect();
    const maxLeft = Math.max(0, window.innerWidth - rect.width);
    const maxTop = Math.max(0, window.innerHeight - rect.height);
    const x = Math.min(maxLeft, Math.max(0, Number(left) || 0));
    const y = Math.min(maxTop, Math.max(0, Number(top) || 0));

    floatingCubePositionCustomized = true;
    floatingCubePiP.style.left = `${x}px`;
    floatingCubePiP.style.top = `${y}px`;
    floatingCubePiP.style.right = "auto";
    floatingCubePiP.style.bottom = "auto";

    if (save) {
      try {
        localStorage.setItem(FLOATING_CUBE_POSITION_STORAGE_KEY, JSON.stringify({ left: x, top: y }));
      } catch (error) {
        console.warn("小型キューブの表示位置を保存できませんでした:", error);
      }
    }
  }

  function restoreFloatingCubePosition() {
    if (!floatingCubePiP) return;
    try {
      const saved = JSON.parse(localStorage.getItem(FLOATING_CUBE_POSITION_STORAGE_KEY) || "null");
      if (saved && Number.isFinite(saved.left) && Number.isFinite(saved.top)) {
        setFloatingCubePosition(saved.left, saved.top);
      }
    } catch (error) {
      console.warn("小型キューブの表示位置を読み込めませんでした:", error);
    }
  }

  function clampFloatingCubePositionToViewport() {
    if (!floatingCubePiP || floatingCubePiP.hidden || !floatingCubePositionCustomized) return;
    const rect = floatingCubePiP.getBoundingClientRect();
    setFloatingCubePosition(rect.left, rect.top, true);
  }

  function setFloatingCubeVisibility(visible) {
    if (!floatingCubePiP) return;
    const shouldShow = Boolean(visible && window.matchMedia("(max-width: 640px)").matches && !floatingCubeDismissed);
    const changed = shouldShow !== floatingCubeIsVisible;
    floatingCubeIsVisible = shouldShow;
    floatingCubePiP.hidden = !shouldShow;
    if (changed && shouldShow) {
      // The default CSS position is bottom-left. A user-saved position takes
      // precedence and is clamped to the current viewport when restored.
      restoreFloatingCubePosition();
      renderCube();
    }
  }

  function updateFloatingCubeVisibilityFromBounds() {
    if (!viewer) return;
    const rect = viewer.getBoundingClientRect();
    const visibleWidth = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
    const visibleHeight = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
    const visibleRatio = (visibleWidth * visibleHeight) / Math.max(1, rect.width * rect.height);
    const shouldShow = floatingCubeIsVisible ? visibleRatio < 0.65 : visibleRatio <= 0.60;
    handleFloatingCubeIntersection(!shouldShow);
  }

  function handleFloatingCubeIntersection(mainViewerVisible) {
    if (!window.matchMedia("(max-width: 640px)").matches) {
      floatingCubeDismissed = false;
      setFloatingCubeVisibility(false);
      return;
    }
    if (mainViewerVisible) {
      // Reset the manual close choice after returning to the main cube viewer.
      floatingCubeDismissed = false;
      setFloatingCubeVisibility(false);
    } else if (!floatingCubeDismissed) {
      setFloatingCubeVisibility(true);
    }
  }

  function initializeFloatingCubePiP() {
    if (!floatingCubePiP || !floatingCubeViewer || !floatingCubeCanvas || !floatingCubeContext) return;

    const floatingCubeHead = floatingCubePiP.querySelector(".floating-cube-head");

    $("closeFloatingCubeButton")?.addEventListener("click", () => {
      floatingCubeDismissed = true;
      setFloatingCubeVisibility(false);
    });

    // Drag the title bar to move the compact window. The cube area itself
    // remains dedicated to camera rotation, so the two gestures do not conflict.
    if (floatingCubeHead) {
      floatingCubeHead.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || event.target.closest("button")) return;
        const rect = floatingCubePiP.getBoundingClientRect();
        floatingWindowDrag = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          left: rect.left,
          top: rect.top
        };
        event.preventDefault();
        floatingCubeHead.setPointerCapture(event.pointerId);
        floatingCubeHead.classList.add("dragging");
      });

      floatingCubeHead.addEventListener("pointermove", (event) => {
        if (!floatingWindowDrag || floatingWindowDrag.pointerId !== event.pointerId) return;
        const dx = event.clientX - floatingWindowDrag.startX;
        const dy = event.clientY - floatingWindowDrag.startY;
        setFloatingCubePosition(floatingWindowDrag.left + dx, floatingWindowDrag.top + dy);
        event.preventDefault();
      });

      const stopWindowDrag = (event) => {
        if (!floatingWindowDrag || (event && floatingWindowDrag.pointerId !== event.pointerId)) return;
        const rect = floatingCubePiP.getBoundingClientRect();
        setFloatingCubePosition(rect.left, rect.top, true);
        floatingWindowDrag = null;
        floatingCubeHead.classList.remove("dragging");
      };
      floatingCubeHead.addEventListener("pointerup", stopWindowDrag);
      floatingCubeHead.addEventListener("pointercancel", stopWindowDrag);
      floatingCubeHead.addEventListener("lostpointercapture", stopWindowDrag);
    }

    // Dragging the compact view changes the shared camera angle, just like the
    // main viewer. It does not change the puzzle's sticker or turn state.
    floatingCubeViewer.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      floatingPointerDrag = { x: event.clientX, y: event.clientY, cameraX, cameraY };
      floatingCubeViewer.setPointerCapture(event.pointerId);
      floatingCubeViewer.classList.add("dragging");
    });
    floatingCubeViewer.addEventListener("pointermove", (event) => {
      if (!floatingPointerDrag) return;
      const dx = event.clientX - floatingPointerDrag.x;
      const dy = event.clientY - floatingPointerDrag.y;
      cameraY = floatingPointerDrag.cameraY + dx * 0.65;
      cameraX = floatingPointerDrag.cameraX + dy * 0.55;
      renderCube();
    });
    const stopFloatingDrag = () => {
      floatingPointerDrag = null;
      floatingCubeViewer.classList.remove("dragging");
    };
    floatingCubeViewer.addEventListener("pointerup", stopFloatingDrag);
    floatingCubeViewer.addEventListener("pointercancel", stopFloatingDrag);
    floatingCubeViewer.addEventListener("lostpointercapture", stopFloatingDrag);

    if ("IntersectionObserver" in window) {
      floatingCubeObserver = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (entry) {
          const visibleRatio = entry.isIntersecting ? entry.intersectionRatio : 0;
          const shouldShow = floatingCubeIsVisible ? visibleRatio < 0.65 : visibleRatio <= 0.60;
          handleFloatingCubeIntersection(!shouldShow);
        }
      }, { threshold: [0, 0.60, 0.65] });
      floatingCubeObserver.observe(viewer);
    } else {
      // Compatibility fallback for browsers without IntersectionObserver.
      window.addEventListener("scroll", updateFloatingCubeVisibilityFromBounds, { passive: true });
      window.addEventListener("resize", updateFloatingCubeVisibilityFromBounds);
      updateFloatingCubeVisibilityFromBounds();
    }

    const phoneMediaQuery = window.matchMedia("(max-width: 640px)");
    const handleScreenSizeChange = () => updateFloatingCubeVisibilityFromBounds();
    window.addEventListener("resize", clampFloatingCubePositionToViewport);
    if (typeof phoneMediaQuery.addEventListener === "function") {
      phoneMediaQuery.addEventListener("change", handleScreenSizeChange);
    } else if (typeof phoneMediaQuery.addListener === "function") {
      phoneMediaQuery.addListener(handleScreenSizeChange);
    }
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
      navigator.serviceWorker.register("./service-worker.js", {
        // Always check the worker script against the network, not the HTTP cache.
        updateViaCache: "none"
      })
        .then(async (registration) => {
          // Ask the browser to check for a newer Service Worker on each app launch.
          // A failed check while offline must not prevent the existing worker from being used.
          try {
            await registration.update();
          } catch (error) {
            console.warn("Service Worker update check failed:", error);
          }
          return navigator.serviceWorker.ready;
        })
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
      loadFtoSettings();
      algorithms = readSavedAlgorithms();
      initializeCubeSettingsControls();
      initializeFtoSettingsControls();
      updateCommutatorFormState();
      initializeCameraControls();
      initializeFloatingCubePiP();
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
  const appHelpDialog = $("appHelpDialog");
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
    const inversePostScrambleRegrip = postScrambleRegrip ? invertMove(postScrambleRegrip) : "";
    const inversePostScrambleAuf = postScrambleAuf ? invertMove(postScrambleAuf) : "";
    const prefix = [inversePostScrambleRegrip, inversePostScrambleAuf]
      .filter(Boolean)
      .map((move) => `(${move})`)
      .join(" ");
    $("currentAlgorithmDialogText").textContent = `${prefix ? `${prefix} ` : ""}${$("algorithmText").textContent}`;
    openDialog(currentAlgorithmDialog);
  });
  bindDialogClose(currentAlgorithmDialog, ["closeCurrentAlgorithmDialogButton"]);

  $("openSettingsButton").addEventListener("click", () => {
    renderCubeSettings();
    renderFtoSettings();
    openDialog(settingsDialog);
  });
  bindDialogClose(settingsDialog, ["closeSettingsButton"]);

  $("openAppHelpButton").addEventListener("click", () => openDialog(appHelpDialog));
  bindDialogClose(appHelpDialog, ["closeAppHelpButton"]);

  $("openAddAlgorithmButton").addEventListener("click", () => {
    $("newPuzzle").value = currentMode;
    $("addNotice").textContent = "";
    openDialog(addAlgorithmDialog);
  });
  bindDialogClose(addAlgorithmDialog, ["closeAddAlgorithmDialogButton"]);

  $("openDeleteAlgorithmsButton").addEventListener("click", () => {
    deleteAlgorithmSelection.clear();
    deleteCategoryFilter = null;
    $("deleteAlgorithmSearch").value = "";
    $("deleteAlgorithmsNotice").textContent = "";
    $("deleteAlgorithmsNotice").classList.remove("error");
    renderDeleteAlgorithmList();
    openDialog(deleteAlgorithmsDialog);
  });
  bindDialogClose(deleteAlgorithmsDialog, ["closeDeleteAlgorithmsDialogButton", "closeDeleteAlgorithmsDialogFooterButton"]);
  $("deleteAlgorithmSearch").addEventListener("input", renderDeleteAlgorithmList);
  $("deleteCategoryFilters").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-category-filter]");
    if (!button) return;
    deleteCategoryFilter = button.dataset.categoryFilter === "__all__" ? null : button.dataset.categoryFilter;
    renderDeleteAlgorithmList();
  });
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
    practiceCategoryFilter = null;
    $("algorithmSearch").value = "";
    $("practiceSelectionNotice").textContent = "";
    $("practiceSelectionNotice").classList.remove("error");
    renderPracticeChecklist();
    openDialog(practiceSelectionDialog);
  });
  bindDialogClose(practiceSelectionDialog, ["closePracticeSelectionDialogButton", "closePracticeSelectionDialogFooterButton"]);
  $("algorithmSearch").addEventListener("input", renderPracticeChecklist);
  $("practiceCategoryFilters").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-category-filter]");
    if (!button) return;
    practiceCategoryFilter = button.dataset.categoryFilter === "__all__" ? null : button.dataset.categoryFilter;
    renderPracticeChecklist();
  });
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
  $("modeFto").addEventListener("click", () => switchMode("fto"));
  $("commutatorMode").addEventListener("change", updateCommutatorFormState);
  $("undoButton").addEventListener("click", undoMove);
  $("viewResetButton").addEventListener("click", resetCameraView);
  $("controlsPanel").addEventListener("click", (event) => {
    const sequenceButton = event.target.closest("button[data-sequence]");
    if (sequenceButton) {
      try {
        // Queue each move in order so every turn uses the same animation and
        // state-validation path as an individual face-turn button.
        const sequence = parseAlgorithm(sequenceButton.dataset.sequence, currentMode);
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
