/* Face-Turning Octahedron (FTO) engine.
 * The model is independent from cube-engine.js. It tracks the 72 visible
 * triangular stickers, applies the 8 face turns, and renders an octahedron.
 */

const SQRT3 = Math.sqrt(3);
const TURN_ANGLE = (2 * Math.PI) / 3;
const LAYER_CUTOFF = 0.1;
const GRID_DIVISIONS = 3;
const MATCH_EPSILON = 1e-6;

// CIF-oriented face layout. Opposite pairs: U-D, F-B, L-BR, R-BL.
const FACE_DEFINITIONS = {
  U:  [ 1,  1,  1],
  L:  [ 1, -1,  1],
  R:  [ 1,  1, -1],
  B:  [-1,  1,  1],
  F:  [ 1, -1, -1],
  BR: [-1,  1, -1],
  BL: [-1, -1,  1],
  D:  [-1, -1, -1]
};

// Default FTO colors. Custom colors are supplied by the shared app settings.
export const FTO_FACE_COLORS = Object.freeze({
  U: "#f7f7f2",  // white
  F: "#19a65b",  // green
  R: "#d92f3a",  // red
  L: "#8b4db5",  // purple
  D: "#ffd52a",  // yellow
  B: "#2874d8",  // blue
  BR: "#858585", // gray
  BL: "#ff8a22"  // orange
});

export const FTO_FACE_COLOR_LABELS = Object.freeze({
  U: "白", F: "緑", R: "赤", L: "紫",
  D: "黄", B: "青", BR: "グレー", BL: "橙"
});

const IDENTITY_MATRIX = Object.freeze([
  1, 0, 0,
  0, 1, 0,
  0, 0, 1
]);

const FACE_VECTORS = Object.fromEntries(
  Object.entries(FACE_DEFINITIONS).map(([face, signs]) => [
    face,
    signs.map((value) => value / SQRT3)
  ])
);

// Preserve the default U/F angular relationship when changing which colors
// occupy those positions. This yields the 24 rigid orientations of the FTO.
const DEFAULT_UF_DOT = dot(FACE_VECTORS.U, FACE_VECTORS.F);

function getValidFrontFaces(upFace) {
  if (!Object.hasOwn(FACE_VECTORS, upFace)) {
    throw new Error(`FTOのU面色「${upFace}」は不正です。`);
  }
  return Object.keys(FACE_VECTORS).filter((face) =>
    Math.abs(dot(FACE_VECTORS[upFace], FACE_VECTORS[face]) - DEFAULT_UF_DOT) < 1e-6
  );
}

function getOrientationForFaces(upFace = "U", frontFace = "F") {
  const validFrontFaces = getValidFrontFaces(upFace);
  if (!validFrontFaces.includes(frontFace)) {
    throw new Error(`FTOではU面「${upFace}」とF面「${frontFace}」の組み合わせを使用できません。`);
  }

  const makeFrame = (first, second) => {
    const axis1 = first;
    const axis2 = normalize(add(second, scale(first, -dot(first, second))));
    const axis3 = cross(axis1, axis2);
    return [axis1, axis2, axis3]; // orthonormal basis vectors as columns
  };

  const sourceFrame = makeFrame(FACE_VECTORS[upFace], FACE_VECTORS[frontFace]);
  const targetFrame = makeFrame(FACE_VECTORS.U, FACE_VECTORS.F);
  const matrix = new Array(9).fill(0);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      for (let axis = 0; axis < 3; axis++) {
        matrix[row * 3 + column] += targetFrame[axis][row] * sourceFrame[axis][column];
      }
    }
  }
  return matrix;
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  if (length < 1e-10) throw new Error("FTOの向きを計算できません。");
  return scale(vector, 1 / length);
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(vector, amount) {
  return vector.map((value) => value * amount);
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function rotateAroundAxis(vector, axis, angle) {
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  const crossPart = cross(axis, vector);
  const parallelPart = scale(axis, dot(axis, vector) * (1 - cosine));
  return add(add(scale(vector, cosine), scale(crossPart, sine)), parallelPart);
}

function rotationMatrix(axis, angle) {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [
    t * x * x + c,     t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c,     t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c
  ];
}

function multiplyMatrices(a, b) {
  const result = new Array(9).fill(0);
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      for (let index = 0; index < 3; index++) {
        result[row * 3 + column] += a[row * 3 + index] * b[index * 3 + column];
      }
    }
  }
  return result;
}

function transformByMatrix(vector, matrix) {
  const [x, y, z] = vector;
  return [
    matrix[0] * x + matrix[1] * y + matrix[2] * z,
    matrix[3] * x + matrix[4] * y + matrix[5] * z,
    matrix[6] * x + matrix[7] * y + matrix[8] * z
  ];
}

function transformByTranspose(vector, matrix) {
  const [x, y, z] = vector;
  return [
    matrix[0] * x + matrix[3] * y + matrix[6] * z,
    matrix[1] * x + matrix[4] * y + matrix[7] * z,
    matrix[2] * x + matrix[5] * y + matrix[8] * z
  ];
}

function findFaceForNormal(normal) {
  let bestFace = null;
  let bestDot = -Infinity;
  for (const [face, faceNormal] of Object.entries(FACE_VECTORS)) {
    const score = dot(normal, faceNormal);
    if (score > bestDot) {
      bestDot = score;
      bestFace = face;
    }
  }
  if (bestDot < 1 - 1e-5) {
    throw new Error("FTOの持ち替え後の面方向を特定できません。");
  }
  return bestFace;
}

function vectorKey(vector) {
  return vector.map((value) => Math.round(value * 1e6)).join(",");
}

function makeFaceVertices(signs) {
  const [sx, sy, sz] = signs;
  let vertices = [[sx, 0, 0], [0, sy, 0], [0, 0, sz]];
  const normal = signs.map((value) => value / SQRT3);
  if (dot(cross(
    vertices[1].map((v, i) => v - vertices[0][i]),
    vertices[2].map((v, i) => v - vertices[0][i])
  ), normal) < 0) {
    vertices = [vertices[0], vertices[2], vertices[1]];
  }
  return vertices;
}

function barycentricPoint(vertices, i, j) {
  const u = i / GRID_DIVISIONS;
  const v = j / GRID_DIVISIONS;
  return add(vertices[0], add(
    scale(vertices[1].map((value, k) => value - vertices[0][k]), u),
    scale(vertices[2].map((value, k) => value - vertices[0][k]), v)
  ));
}

function buildStickerPositions() {
  const stickers = [];
  for (const [face, signs] of Object.entries(FACE_DEFINITIONS)) {
    const faceVertices = makeFaceVertices(signs);
    const normal = FACE_VECTORS[face];
    const addTriangle = (latticePoints) => {
      const vertices = latticePoints.map(([i, j]) => barycentricPoint(faceVertices, i, j));
      // Lift the colored surface very slightly to avoid z-fighting at seams.
      const lifted = vertices.map((point) => add(point, scale(normal, 0.012)));
      const center = scale(lifted.reduce((sum, point) => add(sum, point), [0, 0, 0]), 1 / 3);
      stickers.push({ face, normal, center, vertices: lifted });
    };

    for (let i = 0; i < GRID_DIVISIONS; i++) {
      for (let j = 0; j < GRID_DIVISIONS - i; j++) {
        addTriangle([[i, j], [i + 1, j], [i, j + 1]]);
        if (i + j <= GRID_DIVISIONS - 2) {
          addTriangle([[i + 1, j], [i + 1, j + 1], [i, j + 1]]);
        }
      }
    }
  }
  return stickers;
}

const STICKER_POSITIONS = buildStickerPositions();
const ALL_STICKER_INDICES = Object.freeze(STICKER_POSITIONS.map((_, index) => index));
const STICKER_INDICES_BY_FACE = Object.freeze(Object.fromEntries(
  Object.keys(FACE_DEFINITIONS).map((face) => [
    face,
    Object.freeze(STICKER_POSITIONS.flatMap((sticker, index) => sticker.face === face ? [index] : []))
  ])
));
const STICKER_INDEX_BY_CENTER = new Map(
  STICKER_POSITIONS.map((sticker, index) => [vectorKey(sticker.center), index])
);

function buildLayerPermutation(face, cutoff, expectedCount, layerName) {
  const axis = FACE_VECTORS[face];
  const clockwiseAngle = -TURN_ANGLE;
  const affected = [];
  const permutation = new Map();

  STICKER_POSITIONS.forEach((sticker, index) => {
    if (dot(sticker.center, axis) <= cutoff) return;
    const rotatedCenter = rotateAroundAxis(sticker.center, axis, clockwiseAngle);
    const targetIndex = STICKER_INDEX_BY_CENTER.get(vectorKey(rotatedCenter));
    if (targetIndex === undefined) {
      throw new Error(`FTO ${face}${layerName}回転の移動先を特定できません（sticker ${index}）。`);
    }
    affected.push(index);
    permutation.set(index, targetIndex);
  });

  if (affected.length !== expectedCount || new Set(permutation.values()).size !== expectedCount) {
    throw new Error(`FTO ${face}${layerName}回転の層構成が不正です（${affected.length} stickers）。`);
  }
  return Object.freeze({ axis, affected: Object.freeze(affected), permutation });
}

function buildFacePermutation(face) {
  return buildLayerPermutation(face, LAYER_CUTOFF, 27, "面");
}

// A wide turn combines the outer face layer (27 stickers) and the adjacent
// middle slice (18 stickers), for 45 stickers total. The opposite face layer
// remains stationary.
function buildWidePermutation(face) {
  return buildLayerPermutation(face, -LAYER_CUTOFF, 45, "二層");
}

const FACE_MOVE_PLANS = Object.freeze(Object.fromEntries(
  Object.keys(FACE_DEFINITIONS).map((face) => [face, buildFacePermutation(face)])
));
const WIDE_MOVE_PLANS = Object.freeze(Object.fromEntries(
  Object.keys(FACE_DEFINITIONS).map((face) => [face, buildWidePermutation(face)])
));

const FTO_MOVE_TOKEN_PATTERN = /^(T|BL(?:w|v)?|BR(?:w|v)?|[URFDLB](?:w|v)?|br|bl|[udfbrl])(2'?|')?$/;

// FTO's triangular face turns have order 3: a double turn (240 degrees)
// is equivalent to one prime turn (120 degrees in the opposite direction).
// T is a quarter-turn around a vertex, so T2 is a distinct 180-degree turn.
function normalizeFtoMoveToken(token) {
  const match = String(token).match(FTO_MOVE_TOKEN_PATTERN);
  if (!match) return null;

  let moveName = match[1];
  const suffix = match[2] || "";
  if (/^(?:br|bl|[udfbrl])$/.test(moveName)) {
    moveName = `${moveName.toUpperCase()}w`;
  }
  if (moveName === "T") {
    if (suffix.startsWith("2")) return "T2";
    return suffix === "'" ? "T'" : "T";
  }
  // FTO face/wide/regrip turns have order 3: X2 is equivalent to X',
  // while X2' is the inverse of X2 and therefore equivalent to X.
  if (suffix === "2'") return moveName;
  if (suffix === "2") return `${moveName}'`;
  return `${moveName}${suffix}`;
}

export function parseFtoMovePrefix(source) {
  const match = String(source).match(/^(T|BL(?:w|v)?|BR(?:w|v)?|[URFDLB](?:w|v)?|br|bl|[udfbrl])(2'?|')?/);
  if (!match) return null;
  return {
    move: normalizeFtoMoveToken(match[0]),
    length: match[0].length
  };
}

function parseMove(move) {
  const token = normalizeFtoMoveToken(move);
  if (!token) {
    throw new Error(`FTOの回転「${move}」には対応していません。面回転 U/D/F/B/L/R/BL/BR、二層回転 Uw/Dw/Fw/Bw/Lw/Rw/BLw/BRw、面軸の持ち替え Uv/Dv/Fv/Bv/Lv/Rv/BLv/BRv、頂点軸の持ち替え T と各記法の2・逆回転（'）を指定してください。`);
  }

  if (token === "T2") return { vertexRegrip: true, halfTurn: true, prime: false };
  if (token === "T" || token === "T'") {
    return { vertexRegrip: true, halfTurn: false, prime: token.endsWith("'") };
  }

  const match = token.match(/^(BL|BR|[URFDLB])(w|v)?(\')?$/);
  return {
    face: match[1],
    wide: match[2] === "w",
    regrip: match[2] === "v",
    prime: Boolean(match[3])
  };
}

export function getMovePlan(move, state = null) {
  const parsed = parseMove(move);
  const orientation = state?.orientation || IDENTITY_MATRIX;
  const angle = parsed.prime ? TURN_ANGLE : -TURN_ANGLE;

  if (parsed.vertexRegrip) {
    // The CIF front vertex is on +X. T is defined so L moves to U;
    // that is a -90-degree rotation around the current front-vertex axis.
    const worldAxis = [1, 0, 0];
    const bodyAxis = transformByTranspose(worldAxis, orientation);
    return {
      axisVector: bodyAxis,
      affectedStickerIndices: ALL_STICKER_INDICES,
      wholePuzzle: true,
      regrip: true,
      vertexRegrip: true,
      worldAxis,
      angle: parsed.halfTurn ? -Math.PI : (parsed.prime ? Math.PI / 2 : -Math.PI / 2),
      quarterTurns: parsed.halfTurn ? 2 : 1,
      duration: parsed.halfTurn ? 440 : 320
    };
  }

  const worldAxis = FACE_VECTORS[parsed.face];
  const bodyAxis = transformByTranspose(worldAxis, orientation);
  const bodyFace = findFaceForNormal(bodyAxis);
  const base = parsed.wide ? WIDE_MOVE_PLANS[bodyFace] : FACE_MOVE_PLANS[bodyFace];
  if (parsed.regrip) {
    return {
      axisVector: base.axis,
      affectedStickerIndices: ALL_STICKER_INDICES,
      wholePuzzle: true,
      regrip: true,
      worldAxis,
      angle,
      quarterTurns: 1,
      duration: 360
    };
  }

  const permutation = parsed.prime
    ? new Map([...base.permutation].map(([source, target]) => [target, source]))
    : base.permutation;
  return {
    axisVector: base.axis,
    affectedStickerIndices: base.affected,
    permutation,
    wide: parsed.wide,
    angle,
    quarterTurns: 1,
    duration: parsed.wide ? 340 : 300
  };
}

export function makeSolvedState(faceColors = FTO_FACE_COLORS, orientationSettings = {}) {
  const upFace = orientationSettings.upFace || "U";
  const frontFace = orientationSettings.frontFace || "F";
  return {
    stickers: STICKER_POSITIONS.map((sticker) => faceColors[sticker.face]),
    // Regrips rotate the whole puzzle without changing any sticker positions.
    // The selected color identities are placed at the canonical U/F viewing frame.
    orientation: getOrientationForFaces(upFace, frontFace)
  };
}

export function applyMove(state, move) {
  if (!state || !Array.isArray(state.stickers) || state.stickers.length !== STICKER_POSITIONS.length ||
      !Array.isArray(state.orientation) || state.orientation.length !== 9) {
    throw new Error("FTOの状態データが不正です。");
  }
  const plan = getMovePlan(move, state);
  if (plan.wholePuzzle) {
    // Orientation maps body coordinates to the solver's reference frame.
    // A regrip rotates the whole octahedron about that reference-frame axis.
    state.orientation = multiplyMatrices(
      rotationMatrix(plan.worldAxis, plan.angle),
      state.orientation
    );
    return;
  }
  const before = state.stickers.slice();
  for (const [source, target] of plan.permutation) {
    state.stickers[target] = before[source];
  }
}

export function stateIsSolved(state, faceColors = FTO_FACE_COLORS) {
  if (!state || !Array.isArray(state.stickers) || state.stickers.length !== STICKER_POSITIONS.length) return false;

  // FTO is solved when every face is monochromatic. Do not require a specific
  // color to stay on its original geometric face: triangular pieces can be
  // permuted while the puzzle is still solved. Preserve the configured color
  // multiset so a missing/duplicated color cannot be mistaken for completion.
  const expectedColorCounts = new Map();
  for (const face of Object.keys(FACE_DEFINITIONS)) {
    const color = faceColors?.[face];
    if (typeof color !== "string") return false;
    expectedColorCounts.set(color, (expectedColorCounts.get(color) || 0) + 1);
  }

  const actualColorCounts = new Map();
  for (const indices of Object.values(STICKER_INDICES_BY_FACE)) {
    if (indices.length !== 9) return false;
    const faceColor = state.stickers[indices[0]];
    if (typeof faceColor !== "string" || !indices.every((index) => state.stickers[index] === faceColor)) return false;
    actualColorCounts.set(faceColor, (actualColorCounts.get(faceColor) || 0) + 1);
  }

  if (actualColorCounts.size !== expectedColorCounts.size) return false;
  for (const [color, count] of expectedColorCounts) {
    if (actualColorCounts.get(color) !== count) return false;
  }

  // A solved FTO remains solved regardless of its grip orientation.
  return true;
}

function rotateForCamera(vector, cameraX, cameraY) {
  const [x, y, z] = vector;
  const ry = cameraY * Math.PI / 180;
  const rx = cameraX * Math.PI / 180;
  const cosY = Math.cos(ry), sinY = Math.sin(ry);
  const x1 = cosY * x + sinY * z;
  const z1 = -sinY * x + cosY * z;
  const cosX = Math.cos(rx), sinX = Math.sin(rx);
  return [x1, cosX * y - sinX * z1, sinX * y + cosX * z1];
}

function rotateForFtoCamera(vector, cameraX, cameraY) {
  const [x, y, z] = rotateForCamera(vector, cameraX, cameraY);
  // Roll the corner view so CIF is displayed in the familiar cross layout:
  // U at the top, F at the bottom, L on the left and R on the right.
  const diagonal = Math.SQRT1_2;
  return [(x + y) * diagonal, (-x + y) * diagonal, z];
}

function shadeColor(hex, factor) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16));
  const adjusted = channels.map((channel) => Math.max(0, Math.min(255, Math.round(channel * factor))));
  return `rgb(${adjusted[0]}, ${adjusted[1]}, ${adjusted[2]})`;
}

function renderFtoModel(state, {
  cubeCanvas, cubeContext, viewer, cameraX = 28, cameraY = -35, activeAnimation,
  renderScale = 1
}) {
  if (!cubeCanvas || !cubeContext) return;
  const stickerColors = state?.stickers;
  const gripOrientation = state?.orientation || IDENTITY_MATRIX;
  if (!Array.isArray(stickerColors) || stickerColors.length !== STICKER_POSITIONS.length) return;
  const cssWidth = Math.max(1, cubeCanvas.clientWidth || viewer?.clientWidth || 360);
  const cssHeight = Math.max(1, cubeCanvas.clientHeight || viewer?.clientHeight || 390);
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
  const background = ctx.createRadialGradient(
    cssWidth * 0.5, cssHeight * 0.42, 8,
    cssWidth * 0.5, cssHeight * 0.48, Math.max(cssWidth, cssHeight) * 0.72
  );
  background.addColorStop(0, "#263a55");
  background.addColorStop(0.7, "#172438");
  background.addColorStop(1, "#101827");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const shadow = ctx.createRadialGradient(
    cssWidth * 0.5, cssHeight * 0.72, 4,
    cssWidth * 0.5, cssHeight * 0.72, cssWidth * 0.34
  );
  shadow.addColorStop(0, "rgba(0,0,0,.34)");
  shadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(cssWidth * 0.5, cssHeight * 0.69, cssWidth * 0.29, cssHeight * 0.10, 0, 0, Math.PI * 2);
  ctx.fill();

  const ftoCameraX = cameraX - 28;
  const ftoCameraY = cameraY - 55; // CIF: the +X corner is toward the viewer.
  const animation = activeAnimation?.axisVector && activeAnimation?.affectedStickerIndices
    ? activeAnimation
    : null;
  const turning = animation && !animation.wholePuzzle ? new Set(animation.affectedStickerIndices) : null;
  const animationAngle = animation ? animation.angle * (animation.progress || 0) : 0;
  const transformAnimatedPoint = (point, index) => {
    let moved = point;
    if (animation?.wholePuzzle) moved = rotateAroundAxis(moved, animation.axisVector, animationAngle);
    else if (turning?.has(index)) moved = rotateAroundAxis(moved, animation.axisVector, animationAngle);
    return transformByMatrix(moved, gripOrientation);
  };
  const transformAnimatedNormal = (normal, index) => {
    let moved = normal;
    if (animation?.wholePuzzle) moved = rotateAroundAxis(moved, animation.axisVector, animationAngle);
    else if (turning?.has(index)) moved = rotateAroundAxis(moved, animation.axisVector, animationAngle);
    return transformByMatrix(moved, gripOrientation);
  };
  const distance = 4.2;
  const focalLength = Math.min(cssWidth, cssHeight) * 1.12;
  const centerX = cssWidth * 0.5;
  const centerY = cssHeight * 0.49;
  const stickerFaces = [];

  // Enlarge only the FTO model inside the existing canvas. The viewer and
  // canvas dimensions remain unchanged; 1.6 reduces the v18 model scale slightly while keeping the viewer and canvas dimensions unchanged.
  const FTO_MODEL_SCALE = 1.6;
  const modelRenderScale = Number.isFinite(renderScale) && renderScale > 0 ? renderScale : 1;
  const project = (point) => {
    const cameraPoint = rotateForFtoCamera(point, ftoCameraX, ftoCameraY);
    const depth = distance - cameraPoint[2];
    const factor = focalLength / Math.max(0.5, depth);
    return [
      centerX + cameraPoint[0] * factor * FTO_MODEL_SCALE * modelRenderScale,
      centerY - cameraPoint[1] * factor * FTO_MODEL_SCALE * modelRenderScale,
      cameraPoint[2]
    ];
  };

  STICKER_POSITIONS.forEach((sticker, index) => {
    const cameraNormal = rotateForFtoCamera(
      transformAnimatedNormal(sticker.normal, index),
      ftoCameraX,
      ftoCameraY
    );
    if (cameraNormal[2] <= 0.005) return;

    const points = sticker.vertices.map((vertex) => project(transformAnimatedPoint(vertex, index)));
    const depth = points.reduce((total, point) => total + point[2], 0) / 3;
    const brightness = 0.78 + 0.22 * Math.min(1, Math.max(0, cameraNormal[2]));
    stickerFaces.push({ points, depth, fill: shadeColor(stickerColors[index], brightness) });
  });

  stickerFaces.sort((a, b) => a.depth - b.depth);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const face of stickerFaces) {
    const centerX = face.points.reduce((sum, point) => sum + point[0], 0) / 3;
    const centerY = face.points.reduce((sum, point) => sum + point[1], 0) / 3;
    const inset = face.points.map(([x, y]) => [centerX + (x - centerX) * 0.94, centerY + (y - centerY) * 0.94]);
    ctx.beginPath();
    ctx.moveTo(inset[0][0], inset[0][1]);
    ctx.lineTo(inset[1][0], inset[1][1]);
    ctx.lineTo(inset[2][0], inset[2][1]);
    ctx.closePath();
    ctx.fillStyle = face.fill;
    ctx.fill();
    ctx.strokeStyle = "#101722";
    ctx.lineWidth = Math.max(1.8, Math.min(4, cssWidth * 0.008));
    ctx.stroke();
  }
}

export const FtoEngine = Object.freeze({
  makeSolvedState,
  applyMove,
  getMovePlan,
  stateIsSolved,
  render: renderFtoModel
});

export const FtoGeometry = Object.freeze({
  stickerCount: STICKER_POSITIONS.length,
  faceCount: Object.keys(FACE_DEFINITIONS).length,
  axisCount: 4,
  stickersPerFace: 9,
  pieceCounts: Object.freeze({ corners: 6, edges: 12, centers: 24 }),
  oppositeFacePairs: Object.freeze([["U", "D"], ["F", "B"], ["L", "BR"], ["R", "BL"]]),
  getFaceNames: () => Object.keys(FACE_DEFINITIONS),
  getStickerIndicesForFace: (face) => {
    if (!Object.hasOwn(STICKER_INDICES_BY_FACE, face)) throw new Error(`FTOの面「${face}」は不正です。`);
    return [...STICKER_INDICES_BY_FACE[face]];
  },
  getFaceNormal: (face) => {
    if (!Object.hasOwn(FACE_VECTORS, face)) throw new Error(`FTOの面「${face}」は不正です。`);
    return [...FACE_VECTORS[face]];
  },
  getValidFrontFaces,
  getOrientationForFaces,
  getRegripNames: () => [
    ...Object.keys(FACE_DEFINITIONS).flatMap((face) => [`${face}v`, `${face}v'`]),
    "T", "T'", "T2"
  ],
  getWideMoveNames: () => Object.keys(FACE_DEFINITIONS).flatMap((face) => [`${face}w`, `${face}w'`])
});
