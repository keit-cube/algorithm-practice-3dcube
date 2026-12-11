import { TwistyPlayer } from "https://cdn.cubing.net/v0/js/cubing/twisty";
import { Alg } from "https://cdn.cubing.net/v0/js/cubing/alg";
import { cube2x2x2, cube3x3x3 } from "https://cdn.cubing.net/v0/js/cubing/puzzles";

/* Cube Practice - official cubing.js based practice app */
(() => {
  "use strict";

  const STORAGE_KEY = "cube-practice-algorithms-v2";
  const LEGACY_STORAGE_KEY = "cube-practice-algorithms-v1";
  const DEFAULT_ALGORITHMS = [
    { id: "sample-333-basic", puzzle: "3x3x3", name: "基本：右手4手", category: "基本", algorithm: "R U R' U'" },
    { id: "sample-333-sune", puzzle: "3x3x3", name: "Sune", category: "OLL", algorithm: "R U R' U R U2 R'" },
    { id: "sample-333-oll-cross", puzzle: "3x3x3", name: "OLL：クロス", category: "OLL", algorithm: "F R U R' U' F'" },
    { id: "sample-222-basic", puzzle: "2x2x2", name: "基本：右手4手", category: "基本", algorithm: "R U R' U'" },
    { id: "sample-222-sune", puzzle: "2x2x2", name: "Sune", category: "OLL相当", algorithm: "R U R' U R U2 R'" },
    { id: "sample-222-twist", puzzle: "2x2x2", name: "2×2練習手順", category: "基本", algorithm: "R U2 R' U' R U' R'" }
  ];

  const $ = (id) => document.getElementById(id);
  const select = $("algorithmSelect");
  const viewer = $("viewer");
  const moveList = $("moveList");
  const status = $("status");
  const statusText = $("statusText");
  const successBanner = $("successBanner");
  const manageNotice = $("manageNotice");

  let algorithms = [];
  let currentAlgorithm = null;
  let currentMode = "3x3x3";
  let inverseSetupAlg = "";
  let currentKPuzzle = null;
  let userMoves = [];
  let twistyPlayer = null;

  function newId() {
    return globalThis.crypto?.randomUUID?.() || `custom-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function normalizePuzzle(value, fallback = "3x3x3") {
    const normalized = String(value ?? "").trim().toLowerCase().replaceAll("×", "x").replaceAll(" ", "");
    if (["2x2", "2x2x2", "222", "2"].includes(normalized)) return "2x2x2";
    if (["3x3", "3x3x3", "333", "3", ""].includes(normalized)) return normalized ? "3x3x3" : fallback;
    throw new Error(`対象モード「${value}」は認識できません。3x3x3 または 2x2x2 を指定してください。`);
  }

  function parseAlgorithm(source) {
    const input = String(source ?? "")
      .replace(/[’′＇]/g, "'")
      .replace(/Ｕ/g, "U").replace(/Ｄ/g, "D").replace(/Ｒ/g, "R")
      .replace(/Ｌ/g, "L").replace(/Ｆ/g, "F").replace(/Ｂ/g, "B")
      .replace(/\/\/[^\n]*/g, "")
      .replace(/^\s*#.*$/gm, "")
      .trim();
    if (!input) throw new Error("アルゴリズムが空です。");
    return Alg.fromString(input);
  }

  const kpuzzlePromises = new Map();
  async function getKPuzzle(mode) {
    if (!kpuzzlePromises.has(mode)) {
      const loader = mode === "2x2x2" ? cube2x2x2 : cube3x3x3;
      kpuzzlePromises.set(mode, loader.kpuzzle());
    }
    return kpuzzlePromises.get(mode);
  }

  function validateAlgorithm(algorithm, kpuzzle) {
    // Converts through cubing.js so notation support and legality match the renderer.
    kpuzzle.algToTransformation(algorithm);
  }

  function currentStateIsSolved() {
    if (!currentKPuzzle) return false;
    return currentKPuzzle
      .algToTransformation(currentAlgForPlayer())
      .isIdentityTransformation();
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
      return parsed.map((item, index) => ({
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

  function setNotice(message, isError = false) {
    manageNotice.textContent = message;
    manageNotice.classList.toggle("error", isError);
  }

  function getModeAlgorithms() {
    const query = $("algorithmSearch").value.trim().toLocaleLowerCase();
    return algorithms.filter((item) => {
      if (item.puzzle !== currentMode) return false;
      if (!query) return true;
      return [item.name, item.category, item.algorithm].some((value) => String(value || "").toLocaleLowerCase().includes(query));
    });
  }

  function renderAlgorithmOptions(preferredId) {
    const modeItems = getModeAlgorithms();
    const selectedId = preferredId || currentAlgorithm?.id;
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
    $("algorithmCount").textContent = `${modeItems.length}件 / 登録総数 ${algorithms.filter((item) => item.puzzle === currentMode).length}件`;
    return select.value;
  }

  function setModeUI() {
    $("mode333").classList.toggle("active", currentMode === "3x3x3");
    $("mode222").classList.toggle("active", currentMode === "2x2x2");
    $("puzzleEyebrow").textContent = `3D puzzle · ${currentMode === "3x3x3" ? "3×3×3" : "2×2×2"}`;
    $("newPuzzle").value = currentMode;
  }

  function updateStatus(isSolved) {
    status.classList.toggle("done", isSolved && Boolean(currentAlgorithm));
    statusText.textContent = !currentAlgorithm ? "手順未選択" : (isSolved ? "完成！" : (userMoves.length ? "練習中" : "練習開始"));
    successBanner.classList.toggle("show", isSolved && Boolean(currentAlgorithm));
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
      chip.textContent = move.replace(/'/g, "′");
      moveList.appendChild(chip);
    }
  }

  function currentAlgForPlayer() {
    return [inverseSetupAlg, ...userMoves].filter(Boolean).join(" ");
  }

  function createTwistyPlayer() {
    const player = new TwistyPlayer({
      puzzle: currentMode,
      alg: currentAlgForPlayer(),
      background: "none",
      controlPanel: "none",
      hintFacelets: "none"
    });
    player.style.width = "100%";
    player.style.height = "100%";
    player.style.display = "block";
    viewer.replaceChildren(player);
    twistyPlayer = player;
    // Show the final state of the algorithm, not its initial timeline frame.
    player.timestamp = "end";
  }

  function updateTwistyPlayer() {
    if (!twistyPlayer || !twistyPlayer.isConnected) {
      createTwistyPlayer();
      return;
    }
    twistyPlayer.pause();
    twistyPlayer.alg = currentAlgForPlayer();
    twistyPlayer.timestamp = "end";
  }

  function updateAfterMove() {
    updateTwistyPlayer();
    renderHistory();
    updateStatus(currentStateIsSolved());
  }

  async function startSelectedAlgorithm() {
    const selected = algorithms.find((item) => item.id === select.value && item.puzzle === currentMode);
    currentAlgorithm = selected || null;
    userMoves = [];
    inverseSetupAlg = "";
    try {
      currentKPuzzle = await getKPuzzle(currentMode);
      if (!selected) {
        $("algorithmName").textContent = "手順がありません";
        $("algorithmText").textContent = "手順をインポートまたは登録してください。";
        createTwistyPlayer();
        renderHistory();
        updateStatus(false);
        return;
      }

      const parsed = parseAlgorithm(selected.algorithm);
      validateAlgorithm(parsed, currentKPuzzle);
      inverseSetupAlg = parsed.invert().toString();
      // Validate the inverse setup with the same official puzzle model.
      currentKPuzzle.algToTransformation(inverseSetupAlg);
      $("algorithmName").textContent = `${selected.name} · ${selected.category || "その他"}`;
      $("algorithmText").textContent = selected.algorithm;
      createTwistyPlayer();
      renderHistory();
      updateStatus(false);
      setModeUI();
    } catch (error) {
      currentAlgorithm = null;
      inverseSetupAlg = "";
      createTwistyPlayer();
      setNotice(`手順を読み込めません：${error.message}`, true);
      updateStatus(false);
    }
  }

  async function switchMode(mode) {
    currentMode = normalizePuzzle(mode);
    currentKPuzzle = null;
    $("algorithmSearch").value = "";
    setModeUI();
    renderAlgorithmOptions();
    await startSelectedAlgorithm();
  }

  function doMove(move) {
    if (!currentAlgorithm || !currentKPuzzle) return;
    try {
      const nextAlg = [currentAlgForPlayer(), move].filter(Boolean).join(" ");
      currentKPuzzle.algToTransformation(nextAlg);
      userMoves.push(move);
      updateAfterMove();
    } catch (error) {
      console.error(error);
      setNotice(`回転を適用できません：${error.message}`, true);
    }
  }

  function resetPractice() {
    userMoves = [];
    updateTwistyPlayer();
    renderHistory();
    updateStatus(currentStateIsSolved());
  }

  function undoMove() {
    if (!userMoves.length) return;
    userMoves.pop();
    updateAfterMove();
  }

  async function addAlgorithm() {
    const name = $("newName").value.trim();
    const category = $("newCategory").value.trim() || "その他";
    const algorithm = $("newAlgorithm").value.trim();
    const puzzle = normalizePuzzle($("newPuzzle").value);
    if (!name || !algorithm) {
      setNotice("手順名とアルゴリズムを入力してください。", true);
      return;
    }
    try {
      const parsed = parseAlgorithm(algorithm);
      const kpuzzle = await getKPuzzle(puzzle);
      validateAlgorithm(parsed, kpuzzle);
      const normalized = parsed.toString();
      const item = { id: `custom-${newId()}`, puzzle, name, category, algorithm: normalized };
      algorithms.push(item);
      saveCustomAlgorithms();
      if (puzzle === currentMode) {
        renderAlgorithmOptions(item.id);
        await startSelectedAlgorithm();
      }
      $("newName").value = "";
      $("newCategory").value = "";
      $("newAlgorithm").value = "";
      setNotice(`${puzzle === "3x3x3" ? "3×3×3" : "2×2×2"}の手順を登録しました。現在のモードの登録数：${algorithms.filter((a) => a.puzzle === puzzle).length}件`);
    } catch (error) {
      setNotice(`登録できません：${error.message}`, true);
    }
  }

  function exportAlgorithms() {
    const customAndSamples = algorithms.map(({ id, ...item }) => item);
    const blob = new Blob([JSON.stringify(customAndSamples, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "cube-practice-algorithms.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice(`${algorithms.length}件の手順を書き出しました。`);
  }

  function parseCSV(text) {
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
    if (nonEmptyRows.length < 2) throw new Error("CSVにヘッダーとデータ行を用意してください。");
    const normalizeHeader = (header) => String(header).trim().toLowerCase().replace(/[\s_\-]/g, "");
    const headers = nonEmptyRows[0].map(normalizeHeader);
    const findColumn = (...names) => headers.findIndex((h) => names.includes(h));
    const nameCol = findColumn("name", "手順名", "名称");
    const categoryCol = findColumn("category", "分類", "カテゴリ");
    const algCol = findColumn("algorithm", "alg", "手順", "アルゴリズム");
    const puzzleCol = findColumn("puzzle", "mode", "サイズ", "対象モード");
    if (nameCol < 0 || algCol < 0) throw new Error("CSVのヘッダーに name と algorithm が必要です。");
    return nonEmptyRows.slice(1).map((r) => ({
      name: r[nameCol] ?? "",
      category: categoryCol >= 0 ? (r[categoryCol] ?? "") : "その他",
      algorithm: r[algCol] ?? "",
      puzzle: puzzleCol >= 0 && String(r[puzzleCol] ?? "").trim() ? r[puzzleCol] : currentMode
    }));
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
          const parsed = parseAlgorithm(rawItem.algorithm);
          const kpuzzle = await getKPuzzle(puzzle);
          validateAlgorithm(parsed, kpuzzle);
          const normalized = {
            id: `custom-${newId()}`,
            puzzle,
            name: rawItem.name.trim() || `Imported ${index + 1}`,
            category: typeof rawItem.category === "string" && rawItem.category.trim() ? rawItem.category.trim() : "その他",
            algorithm: parsed.toString()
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
      if (imported.some((item) => item.puzzle === currentMode)) await startSelectedAlgorithm();
      const errorSummary = errors.length ? `、エラー ${errors.length}件（${errors.slice(0, 2).join(" / ")}）` : "";
      setNotice(`${imported.length}件を追加、重複 ${duplicates}件をスキップ${errorSummary}。合計：3×3×3 ${algorithms.filter((a) => a.puzzle === "3x3x3").length}件 / 2×2×2 ${algorithms.filter((a) => a.puzzle === "2x2x2").length}件`, errors.length > 0);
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

  function registerOfflineSupport() {
    const label = $("offlineStatus");
    const updateNetworkLabel = () => {
      if (!navigator.onLine) label.textContent = "オフラインモード";
      else if (navigator.serviceWorker?.controller) label.textContent = "オンライン（オフラインキャッシュ対応）";
      else label.textContent = "オンライン（オフライン準備中）";
    };
    updateNetworkLabel();
    window.addEventListener("online", updateNetworkLabel);
    window.addEventListener("offline", updateNetworkLabel);
    navigator.serviceWorker?.addEventListener("controllerchange", updateNetworkLabel);
    if (location.protocol === "file:") label.textContent = "file://では起動できません。GitHub Pagesから開いてください。";
  }

  async function initialize() {
    try {
      algorithms = [...DEFAULT_ALGORITHMS, ...readSavedAlgorithms()];
      currentMode = "3x3x3";
      setModeUI();
      renderAlgorithmOptions();
      registerOfflineSupport();
      await startSelectedAlgorithm();
      if (currentAlgorithm) statusText.textContent = "練習開始";
    } catch (error) {
      console.error(error);
      viewer.textContent = `初期化エラー：${error.message}`;
      setNotice(`初期化エラー：${error.message}`, true);
      statusText.textContent = "読み込みエラー";
    }
  }

  $("mode333").addEventListener("click", () => { void switchMode("3x3x3"); });
  $("mode222").addEventListener("click", () => { void switchMode("2x2x2"); });
  $("algorithmSearch").addEventListener("input", () => {
    const selectedId = renderAlgorithmOptions();
    if (selectedId && selectedId !== currentAlgorithm?.id) void startSelectedAlgorithm();
    else if (!selectedId) void startSelectedAlgorithm();
  });
  select.addEventListener("change", () => { void startSelectedAlgorithm(); });
  $("resetButton").addEventListener("click", resetPractice);
  $("resetButtonBottom").addEventListener("click", resetPractice);
  $("undoButton").addEventListener("click", undoMove);
  $("faceGrid").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-move]");
    if (button) doMove(button.dataset.move);
  });
  $("addAlgorithmButton").addEventListener("click", () => { void addAlgorithm(); });
  $("exportButton").addEventListener("click", exportAlgorithms);
  $("csvTemplateButton").addEventListener("click", downloadCsvTemplate);
  $("importFile").addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    if (file) importAlgorithms(file);
  });

  void initialize();
})();
