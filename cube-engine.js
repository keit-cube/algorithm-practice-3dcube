/* Cube Practice - standalone cube puzzle engine.
 * Owns cube state, notation-to-layer mapping, turns, solved checks and rendering.
 * UI, algorithm catalog and practice workflow remain in cube-app.js.
 */
const DIRECTIONS = {
"+x": [1, 0, 0], "-x": [-1, 0, 0],
"+y": [0, 1, 0], "-y": [0, -1, 0],
"+z": [0, 0, 1], "-z": [0, 0, -1]
};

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

export function getMovePlan(move, size) {
  // Accept both U2 and U2'. A half turn is its own inverse, so the
  // optional prime after 2 does not change the resulting rotation.
  const isHalfTurn = /2'?$/.test(move);
  const suffix = isHalfTurn ? "2" : (move.endsWith("'") ? "prime" : "normal");
  const base = move.replace(/(2'?|')$/, "");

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

export function easeInOutCubic(value) {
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

export function applyMove(state, move, size) {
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

export function makeSolvedState(size, FACE_COLORS) {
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

export function stateIsSolved(state, currentMode) {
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

const FACE_GEOMETRY = {
  "+x": { normal: [1, 0, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [h,a,b] },
  "-x": { normal: [-1, 0, 0], corners: [[-1,-1],[-1,1],[1,1],[1,-1]], point: (a,b,h) => [-h,a,b] },
  "+y": { normal: [0, 1, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [b,h,a] },
  "-y": { normal: [0, -1, 0], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [a,-h,b] },
  "+z": { normal: [0, 0, 1], corners: [[-1,-1],[1,-1],[1,1],[-1,1]], point: (a,b,h) => [a,b,h] },
  "-z": { normal: [0, 0, -1], corners: [[-1,-1],[-1,1],[1,1],[1,-1]], point: (a,b,h) => [a,b,-h] }
};

function rotateForCamera(vector, cameraX, cameraY) {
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

export function renderCubeModel(cubeState, {
  cubeCanvas, cubeContext, viewer, cameraX, cameraY, activeAnimation, currentMode,
  renderScale = 1
}) {
  if (!cubeCanvas || !cubeContext) return;
  const state = cubeState;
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

  const modelRenderScale = Number.isFinite(renderScale) && renderScale > 0 ? renderScale : 1;
  const project = (worldPoint) => {
    const [x, y, z] = rotateForCamera(worldPoint, cameraX, cameraY);
    const depth = cameraDistance - z;
    const scale = focalLength / depth;
    return [
      cssWidth * 0.5 + x * scale * modelRenderScale,
      cssHeight * 0.52 - y * scale * modelRenderScale,
      z
    ];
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
      const cameraNormal = rotateForCamera(worldNormal, cameraX, cameraY);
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


// Stable engine interface consumed by the shared practice application.
export const CubeEngine = Object.freeze({
  makeSolvedState,
  applyMove,
  getMovePlan,
  stateIsSolved,
  render: renderCubeModel
});
