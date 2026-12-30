const gray = ['#30312f', '#373835', '#41423f', '#494a46'];
const ember = ['#bd471b', '#de4c15', '#f45b1d', '#fe702f', '#ff8641', '#ff9e58'];

// The three live renderers use the same content function and version array.
export function raceTile(index: number, version: number, cols = 20, rows = 12) {
  // Keep the logo in proportion without changing the backing size of a tile.
  const row = Math.floor((Math.floor(index / cols) * 12) / rows);
  const x = Math.floor(((index % cols) * 20) / cols) + Math.floor(row / 3);
  const mark = row >= 2 && row < 10 && x >= 6 && x < 17 && x % 4 !== 1;
  const wave = 0.5 + 0.5 * Math.sin((version + (index % cols) * 3 + row) * 0.09);
  const backgroundColor = mark
    ? ember[Math.round(wave * 5)]
    : version === 0
    ? gray[(index * 7 + row * 3) % 2]
    : gray[Math.round(wave * 3)];
  return {
    backgroundColor,
    color: mark ? '#ffffff' : version ? '#d5d7ce' : '#999c93',
    value: String((index + version) % 100).padStart(2, '0'),
  };
}
