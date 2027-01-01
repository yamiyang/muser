// Both densities fill the same viewport. Every edit changes the tile colour
// and the progress length. The stride is coprime to both grid sizes.
export const width = 1200,
  height = 720;
export const background = '#0a1630',
  foreground = '#ffffff';
export const colors = [
  '#213869',
  '#24499b',
  '#266ad8',
  '#238cda',
  '#16aebf',
  '#2db294',
  '#c09936',
  '#d36042',
];

export function grid(size) {
  const cols = size === 240 ? 20 : 60,
    rows = size / cols;
  const dx = width / cols,
    dy = height / rows,
    w = dx - 2,
    h = dy - 2,
    barH = size === 240 ? 5 : 3;
  const lengths = colors.map((_, i) => Math.round(((w - 4) * (i + 1)) / colors.length));
  const initial = Array.from({ length: size }, (_, i) => {
    const x = (i % cols) / cols,
      y = Math.floor(i / cols) / rows;
    const f =
      0.47 + 0.23 * Math.cos(10 * x - 4 * y) + 0.18 * Math.sin(11 * y + 4 * x) + 0.12 * Math.sin(i * 2.37);
    return Math.max(0, Math.min(colors.length - 1, Math.floor(f * colors.length)));
  });
  return { size, cols, rows, dx, dy, w, h, barH, lengths, initial };
}

export function command(state, phase, t) {
  const n = phase === 'partial' ? state.length / 10 : state.length;
  const edits = [];
  for (let k = 0; k < n; k++) {
    const i = ((t * n + k) * 73) % state.length;
    state[i] = (state[i] + 1 + (i % 5)) % colors.length;
    edits.push([i, state[i]]);
  }
  return edits;
}
