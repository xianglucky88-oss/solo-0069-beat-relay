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
      (n.chord !== undefined && (!Number.isInteger(n.chord) || n.chord < 0 || n.chord > 255))))
    throw Error('音符轨道、起点或长按时值无效。');
}
