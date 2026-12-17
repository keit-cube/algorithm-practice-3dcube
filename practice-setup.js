// Build the setup sequence used when entering algorithm-practice mode.
// The initial FTO regrip is applied before the scramble; OLP adjustments are appended after it.
// Default TCP algorithm is `B' R B R'`. Since practice setup reverse-plays
// the TCP procedure from solved state, store its inverse here: `R B' R' B`.
const DEFAULT_FTO_TCP_INVERSE_MOVES = Object.freeze(["R", "B'", "R'", "B"]);

function chooseRandom(options, random) {
  const index = Math.min(options.length - 1, Math.floor(random() * options.length));
  return options[index];
}

export function createPracticeSetup(puzzle, coreScramble, random = Math.random, options = {}) {
  const baseMoves = [...coreScramble];

  // BLD intentionally starts from the exact inverse algorithm with no random regrip or AUF.
  if (puzzle === "3x3x3-bld") {
    return {
      inverseSetupMoves: baseMoves,
      postScrambleAuf: "",
      postScrambleRegrip: ""
    };
  }

  if (puzzle === "fto") {
    // FTO: one-third each for no regrip, Uv, and Uv'.
    const preScrambleRegrip = chooseRandom(["", "Uv", "Uv'"], random);
    const isOlp = String(options.category ?? "").trim().toUpperCase() === "OLP";
    let tcpInverseMoves = [];

    if (isOlp) {
      const tcpSequences = options.tcpInverseSequences;
      if (Array.isArray(tcpSequences) && tcpSequences.length > 0) {
        // Select one registered TCP setup uniformly, then reverse-play it before the OLP inverse.
        tcpInverseMoves = [...chooseRandom(tcpSequences, random)];
      } else {
        // Keep OLP practice available even when the CSV has no usable TCP row.
        // This is the inverse of the default TCP algorithm `B' R B R'`.
        tcpInverseMoves = [...DEFAULT_FTO_TCP_INVERSE_MOVES];
      }
    }

    // For OLP, independently add one U-face turn and one Uv regrip after
    // the TCP/OLP setup has been applied to the solved state. Each choice
    // has equal probability: clockwise, counter-clockwise, or no operation.
    const postScrambleAuf = isOlp ? chooseRandom(["", "U", "U'"], random) : "";
    const postScrambleRegrip = isOlp ? chooseRandom(["", "Uv", "Uv'"], random) : "";

    return {
      inverseSetupMoves: [
        preScrambleRegrip,
        ...tcpInverseMoves,
        ...baseMoves,
        postScrambleAuf,
        postScrambleRegrip
      ].filter(Boolean),
      postScrambleAuf,
      postScrambleRegrip
    };
  }

  // 3x3x3 / 2x2x2: one-quarter each for no regrip, y, y', and y2.
  // This regrip is chosen before the existing pre-scramble U-face adjustment.
  const preScrambleRegrip = chooseRandom(["", "y", "y'", "y2"], random);

  // Preserve the existing independent 25% AUF choices at both ends.
  const randomAuf = () => chooseRandom(["", "U", "U'", "U2"], random);
  const preScrambleAuf = randomAuf();
  const postScrambleAuf = randomAuf();

  return {
    inverseSetupMoves: [preScrambleRegrip, preScrambleAuf, ...baseMoves, postScrambleAuf].filter(Boolean),
    postScrambleAuf,
    postScrambleRegrip: ""
  };
}
