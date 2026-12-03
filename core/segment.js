import {tickTime} from './tempo.js';
import {phraseGroups} from './phrases.js';

// 拍点（tick）定义域：谱面音符 tick≤256、hold≤32，留到 288 可容纳长音尾。
export const SEGMENT_TICK_MIN = 0;
export const SEGMENT_TICK_MAX = 288;

/**
 * 按拍点圈选练习段。起点包含、终点不包含；
 * 时间坐标整体平移到段首（local 0），段内仍沿用编译谱的真实变速映射。
 * 段内起音的音符才计分；起点前压过来的长音只作为 ghosts 可见、不要求按键。
 */
export function selectSegment(chart, startTick, endTick) {
  if (!chart || !Array.isArray(chart.tempo) || !Array.isArray(chart.notes))
    throw Error('谱面无效，无法选段。');
  if (!Number.isInteger(startTick) || !Number.isInteger(endTick))
    throw Error('起点和终点必须是整数拍点。');
  if (startTick < SEGMENT_TICK_MIN || endTick > SEGMENT_TICK_MAX || endTick <= startTick)
    throw Error(`选段需满足 ${SEGMENT_TICK_MIN} ≤ 起点 < 终点 ≤ ${SEGMENT_TICK_MAX}。`);

  const start = tickTime(chart.tempo, startTick);
  const end = tickTime(chart.tempo, endTick);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    throw Error('选段的时间范围无效。');
  const duration = end - start;

  // 起点包含、终点不包含：tick === endTick 的音符属于下一段。
  const onsetNotes = chart.notes.filter(n => n.tick >= startTick && n.tick < endTick);
  if (!onsetNotes.length) throw Error('选段内至少要有一个段内起音的音符。');

  const notes = onsetNotes.map((n, id) => {
    const rawEnd = n.end - start;
    return {
      id,
      sourceId: n.id,
      tick: n.tick,
      lane: n.lane,
      hold: n.hold ?? 0,
      start: n.start - start,
      rawEnd,
      // 段内起音且延续到终点（含恰好到终点）的长音，只要求按到终点：有效尾不超过段终点。
      end: Math.min(rawEnd, duration),
      reachesEnd: rawEnd >= duration - 1e-6,
    };
  });

  // 起点之前起音、且越过段首的长音：仍可看见，但本轮无需接键、不计分。
  const ghosts = chart.notes
    .filter(n => n.tick < startTick && n.end > start)
    .map(n => ({...n, start: n.start - start, end: n.end - start, ghost: true}));

  return {startTick, endTick, start, end, duration, notes, ghosts};
}

/** 供判定引擎使用的段内“谱面”：id 已重排为段内序号。 */
export function segmentChart(segment) {
  return {notes: segment.notes, phrases: phraseGroups(segment.notes), ghosts: segment.ghosts};
}

/** 为导入的谱面建议一个有音符的默认选段（首个起音拍起，向后 16 个拍点）。 */
export function suggestSegment(chart) {
  const first = Math.min(...chart.notes.map(n => n.tick));
  const startTick = Math.max(SEGMENT_TICK_MIN, Math.min(first, SEGMENT_TICK_MAX - 1));
  const endTick = Math.min(SEGMENT_TICK_MAX, startTick + 16);
  return {startTick, endTick};
}
