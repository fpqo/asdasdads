const GLYPHS: Record<string, string[]> = {
  V: ["1...1", "1...1", "1...1", ".1.1.", "..1.."],
  M: ["1...1", "11.11", "1.1.1", "1...1", "1...1"],
  R: ["111.", "1..1", "111.", "1.1.", "1..1"]
};

function markCells() {
  const cells: { x: number, y: number }[] = [];
  let left = 0;
  for (const ch of "VMRM") {
    const g = GLYPHS[ch];
    g.forEach((row, y) => [...row].forEach((c, x) => { if (c === "1") cells.push({ x: left + x, y }); }));
    left += g[0].length + 1;
  }
  return { cells, w: left - 1, h: 5 };
}

export const MARK = markCells();
