/** Normalize puzzle labels used by the default catalog and user CSV files. */
export function normalizePuzzle(value, fallback = "3x3x3") {
  const normalized = String(value ?? "").trim().toLowerCase()
    .replaceAll("×", "x").replace(/[\s_\-]/g, "");
  if (["2x2", "2x2x2", "222", "2"].includes(normalized)) return "2x2x2";
  if (["3x3x3bld", "3x3bld", "333bld", "3bld", "bld"].includes(normalized)) return "3x3x3-bld";
  if (["fto", "faceturningoctahedron"].includes(normalized)) return "fto";
  if (["3x3", "3x3x3", "333", "3", ""].includes(normalized)) return normalized ? "3x3x3" : fallback;
  throw new Error(`対象モード「${value}」は認識できません。3x3x3、3x3x3 BLD、2x2x2、またはFTOを指定してください。`);
}

/** Parse the application's CSV format, retaining the puzzle column for filtering. */
export function parseCSV(text, options = {}) {
  const allowHeaderOnly = Boolean(options.allowHeaderOnly);
  const fallbackPuzzle = options.fallbackPuzzle || "3x3x3";
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const input = String(text ?? "").replace(/^\uFEFF/, "");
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
  const nonEmptyRows = rows.filter((items) => items.some((cell) => String(cell).trim() !== ""));
  if (nonEmptyRows.length < (allowHeaderOnly ? 1 : 2)) {
    throw new Error("CSVにヘッダー" + (allowHeaderOnly ? "を" : "とデータ行を") + "用意してください。");
  }
  const normalizeHeader = (header) => String(header).trim().toLowerCase().replace(/[\s_\-]/g, "");
  const headers = nonEmptyRows[0].map(normalizeHeader);
  const findColumn = (...names) => headers.findIndex((header) => names.includes(header));
  const nameCol = findColumn("name", "手順名", "名称");
  const categoryCol = findColumn("category", "分類", "カテゴリ");
  const algCol = findColumn("algorithm", "alg", "手順", "アルゴリズム");
  const puzzleCol = findColumn("puzzle", "mode", "サイズ", "対象モード");
  const setupCol = findColumn("setup", "セットアップ");
  const operationACol = findColumn("operationa", "操作a");
  const operationBCol = findColumn("operationb", "操作b");
  if (nameCol < 0 || algCol < 0) throw new Error("CSVのヘッダーに name と algorithm が必要です。");
  if (nonEmptyRows.length === 1 && allowHeaderOnly) return [];
  return nonEmptyRows.slice(1).map((items) => {
    const operationA = operationACol >= 0 ? String(items[operationACol] ?? "").trim() : "";
    const operationB = operationBCol >= 0 ? String(items[operationBCol] ?? "").trim() : "";
    const setup = setupCol >= 0 ? String(items[setupCol] ?? "").trim() : "";
    return {
      name: items[nameCol] ?? "",
      category: categoryCol >= 0 ? (items[categoryCol] ?? "") : "その他",
      algorithm: items[algCol] ?? "",
      puzzle: puzzleCol >= 0 && String(items[puzzleCol] ?? "").trim() ? items[puzzleCol] : fallbackPuzzle,
      ...(operationA && operationB ? { commutator: { setup, operationA, operationB } } : {})
    };
  });
}
