import {Rational} from './rational.js';

function integerTick(value, label) {
  if (!Number.isInteger(value) || value < 0 || value > 100000)
    throw Error(`${label}必须是 0–100000 的整数拍点。`);
  return value;
}

function readPairTick(item, side) {
  if (Array.isArray(item)) return item[side === 'old' ? 0 : 1];
  return item?.[`${side}Tick`] ?? item?.[side];
}

export function normalizeAnchors(input) {
  if (!Array.isArray(input) || input.length < 2)
    throw Error('至少需要两对成对的段落拍点。');
  const anchors = input.map((item, index) => {
    if (!item || typeof item !== 'object' && !Array.isArray(item)) throw Error(`第 ${index + 1} 对拍点无效。`);
    const oldTick = integerTick(readPairTick(item, 'old'), `第 ${index + 1} 对旧谱拍点`);
    const newTick = integerTick(readPairTick(item, 'new'), `第 ${index + 1} 对当前谱拍点`);
    return {
      id: item.id ?? `anchor-${index + 1}`,
      label: String(item.label ?? `段落 ${index + 1}`),
      oldTick,
      newTick,
    };
  });
  for (let i = 1; i < anchors.length; i++) {
    if (anchors[i].oldTick <= anchors[i - 1].oldTick)
      throw Error('旧回放的段落拍点必须从头到尾严格成序。');
    if (anchors[i].newTick <= anchors[i - 1].newTick)
      throw Error('当前谱的段落拍点必须从头到尾严格成序。');
  }
  return anchors;
}

export function segmentIndexAt(anchors, side, tick) {
  const key = side === 'old' ? 'oldTick' : 'newTick';
  const first = anchors[0][key];
  const last = anchors[anchors.length - 1][key];
  if (!Number.isFinite(tick) || tick < first || tick > last) return -1;
  for (let i = 0; i < anchors.length - 1; i++) {
    const start = anchors[i][key];
    const end = anchors[i + 1][key];
    if (tick >= start && (tick < end || i === anchors.length - 2)) return i;
  }
  return anchors.length - 2;
}

export function mapTickRational(tick, sourceSide, targetSide, anchors) {
  const segment = segmentIndexAt(anchors, sourceSide, tick);
  if (segment < 0) return null;
  const sourceKey = sourceSide === 'old' ? 'oldTick' : 'newTick';
  const targetKey = targetSide === 'old' ? 'oldTick' : 'newTick';
  const sourceStart = anchors[segment][sourceKey];
  const sourceEnd = anchors[segment + 1][sourceKey];
  const targetStart = anchors[segment][targetKey];
  const targetEnd = anchors[segment + 1][targetKey];
  const denominator = BigInt(sourceEnd - sourceStart);
  const numerator = BigInt(targetStart) * denominator
    + BigInt(tick - sourceStart) * BigInt(targetEnd - targetStart);
  return Rational.of(numerator, denominator);
}

export function mapTick(tick, sourceSide, targetSide, anchors) {
  const mapped = mapTickRational(tick, sourceSide, targetSide, anchors);
  return mapped ? Rational.number(mapped) : null;
}

export function anchorCoverage(anchors, oldChart, newChart) {
  const warnings = [];
  const oldEnd = Math.max(...oldChart.notes.map(n => n.tick + n.hold));
  const newEnd = Math.max(...newChart.notes.map(n => n.tick + n.hold));
  if (anchors[0].oldTick > 0 || anchors[0].newTick > 0)
    warnings.push('首尾拍点未从第 0 拍开始；首拍之前的音符不会进入段落对应。');
  if (anchors[anchors.length - 1].oldTick < oldEnd)
    warnings.push(`旧谱最后一个长音尾在第 ${oldEnd} 拍，晚于最后锚点 ${anchors[anchors.length - 1].oldTick} 拍。`);
  if (anchors[anchors.length - 1].newTick < newEnd)
    warnings.push(`当前谱最后一个长音尾在第 ${newEnd} 拍，晚于最后锚点 ${anchors[anchors.length - 1].newTick} 拍。`);
  return {oldEnd, newEnd, warnings};
}

export function suggestAnchors(oldChart, newChart) {
  const marks = chart => {
    const values = new Set([0]);
    for (const note of chart.notes) values.add(Math.floor(note.tick / 8) * 8);
    values.add(Math.max(...chart.notes.map(n => n.tick + n.hold)));
    return [...values].filter(t => Number.isInteger(t) && t >= 0).sort((a, b) => a - b);
  };
  const oldMarks = marks(oldChart);
  const newMarks = marks(newChart);
  const count = Math.max(oldMarks.length, newMarks.length);
  return Array.from({length: count}, (_, i) => {
    const oldIndex = Math.min(oldMarks.length - 1, Math.round(i * (oldMarks.length - 1) / Math.max(1, count - 1)));
    const newIndex = Math.min(newMarks.length - 1, Math.round(i * (newMarks.length - 1) / Math.max(1, count - 1)));
    return {oldTick: oldMarks[oldIndex], newTick: newMarks[newIndex], label: `建议段落 ${i + 1}`};
  }).filter((pair, i, all) => i === 0 || pair.oldTick > all[i - 1].oldTick && pair.newTick > all[i - 1].newTick);
}
