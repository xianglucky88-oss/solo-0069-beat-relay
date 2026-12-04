export function validateChart(chart) {
  if (!chart || !Array.isArray(chart.tempo) || !Array.isArray(chart.notes))
    throw Error('谱面需要速度段和音符。');
  if (!chart.tempo.length || chart.tempo.length > 16 || chart.tempo[0]?.tick !== 0 ||
      chart.tempo.some((p, i) => !p || !Number.isInteger(p.tick) || p.tick < 0 || p.tick > 256 ||
      (i && p.tick <= chart.tempo[i - 1].tick) || !Number.isFinite(p.bpm) || p.bpm < 45 || p.bpm > 220))
    throw Error('速度段需从第零拍开始并按时间递增。');
  if (!chart.notes.length || chart.notes.length > 256 || chart.notes.some(n => !n ||
      !Number.isInteger(n.tick) || n.tick < 0 || n.tick > 256 || !Number.isInteger(n.lane) ||
      n.lane < 0 || n.lane > 3 || !Number.isInteger(n.hold ?? 0) || (n.hold ?? 0) < 0 || (n.hold ?? 0) > 32 ||
      (n.owner !== undefined && n.owner !== 0 && n.owner !== 1)))
    throw Error('音符轨道、起点或长按时值无效。');
  if (chart.capacity !== undefined &&
      (!Array.isArray(chart.capacity) || chart.capacity.length !== 2 ||
      chart.capacity.some(value => !Number.isInteger(value) || value < 1 || value > 4)))
    throw Error('每人同时承担的长音上限需为 1–4 的两个整数。');
  if (chart.relays !== undefined &&
      (!Array.isArray(chart.relays) || chart.relays.some(r => !r ||
      !Number.isInteger(r.tick) || r.tick < 0 || r.tick > 256 ||
      !Number.isInteger(r.lane) || r.lane < 0 || r.lane > 3 ||
      (r.from !== undefined && r.from !== 0 && r.from !== 1) ||
      (r.to !== undefined && r.to !== 1 && r.to !== 0))))
    throw Error('换手拍点的轨道或归属无效。');
}
