/** Parse one Cube/Singmaster move token from the start of a notation string.
 * A trailing prime after a half-turn (2') is redundant for cube moves and is
 * canonicalized to 2. The returned length always includes the full source token.
 */
export function parseCubeMovePrefix(source) {
  const match = String(source).match(/^([URFDLB](?:w)?|[urfdlb]|[MESxyz])(2'?|')?/);
  if (!match) return null;
  const token = match[0];
  return {
    move: token.endsWith("2'") ? token.slice(0, -1) : token,
    length: token.length
  };
}
