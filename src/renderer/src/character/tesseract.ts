// The 4-cube the effects rig draws (./firstmatePainter) and Glasswing's fold gathers into
// (./glasswingTricks): vertex `i` takes its four signs from the bits of `i`.

export function tesseract(): { v: number[][]; e: [number, number][] } {
  const v: number[][] = [];
  for (let i = 0; i < 16; i++)
    v.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1, i & 8 ? 1 : -1]);
  const e: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    for (let j = i + 1; j < 16; j++) {
      let d = 0;
      for (let k = 0; k < 4; k++) if (v[i]?.[k] !== v[j]?.[k]) d++;
      if (d === 1) e.push([i, j]);
    }
  }
  return { v, e };
}
