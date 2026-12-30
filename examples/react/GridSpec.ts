// Keep isolated first-paint measurements and the live arena on identical geometry.
export type Size = 240 | 2400;
function gridSpec(cols: number, rows: number) {
  const width = cols * 30,
    height = rows * 26;
  const rowStyle = { width, height: 26, flexDirection: 'row' as const };
  const domStyle = { ...rowStyle, display: 'flex' };
  const boardStyle = { aspectRatio: width + ' / ' + height };
  return { cols, rows, width, height, rowStyle, domStyle, boardStyle };
}
export const grids = { 240: gridSpec(20, 12), 2400: gridSpec(60, 40) };
export const labelStyle = {
  width: 28,
  height: 24,
  marginRight: 2,
  borderRadius: 3,
  fontSize: 12,
  fontFamily: 'monospace',
  textAlign: 'center' as const,
};
