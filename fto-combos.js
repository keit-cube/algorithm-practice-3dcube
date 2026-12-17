/** FTO-specific continuous-turn presets. The cube presets remain in cube-app.js. */
export const FTO_COMBO_PRESETS = Object.freeze({
  ftoSledge: Object.freeze({ name: "スレッジ", sequence: "R' L R L'" }),
  ftoReverseSledge: Object.freeze({ name: "逆スレッジ", sequence: "L R' L' R" }),
  ftoHedge: Object.freeze({ name: "ヘッジ", sequence: "R B' R' B" }),
  ftoReverseHedge: Object.freeze({ name: "逆ヘッジ", sequence: "B' R B R'" })
});
