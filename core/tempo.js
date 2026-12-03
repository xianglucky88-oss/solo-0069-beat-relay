export function compileTempo(segments) {
  let elapsed = 0;
  return segments.map((segment, index) => {
    if (index > 0) {
      const previous = segments[index - 1];
      elapsed += (segment.tick - previous.tick) * 60000 / (previous.bpm * 4);
    }
    return {...segment, elapsed};
  });
}
export function tickTime(tempo, tick) {
  const segment = tempo.findLast(point => point.tick <= tick);
  return segment.elapsed + (tick - segment.tick) * 60000 / (segment.bpm * 4);
}
// tickTime 的逆映射：把局内毫秒还原为连续 tick（用于听写复盘的播放头定位）。
export function tickAtTime(tempo, ms) {
  let segment = tempo[0];
  for (const point of tempo) if (point.elapsed <= ms) segment = point;
  return segment.tick + (ms - segment.elapsed) * segment.bpm * 4 / 60000;
}
