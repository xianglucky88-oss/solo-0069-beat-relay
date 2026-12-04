// 练习设备的输入失联区间。谱时与其他轨不暂停，仅影响被报告的轨。
// 区间用闭区间 [from, to]：from 为失去可信边沿的时刻，to 为恢复报告时刻。
export function validateBlackouts(blackouts) {
  if (blackouts == null) return [];
  if (!Array.isArray(blackouts)) throw Error('失联区间需为数组。');
  const clean = blackouts.map(b => {
    if (!b || !Number.isInteger(b.lane) || b.lane < 0 || b.lane > 3)
      throw Error('失联区间的轨道无效。');
    if (!Number.isFinite(b.from) || !Number.isFinite(b.to) || b.to < b.from)
      throw Error('失联区间的起止时间无效。');
    return {lane: b.lane, from: b.from, to: b.to};
  });
  // 同轨区间不得重叠，便于按时间扫描。
  const byLane = new Map();
  for (const b of clean) {
    const list = byLane.get(b.lane) ?? [];
    list.push(b);
    byLane.set(b.lane, list);
  }
  for (const list of byLane.values()) {
    list.sort((a, b) => a.from - b.from);
    for (let i = 1; i < list.length; i++) {
      if (list[i].from <= list[i - 1].to) throw Error('同轨失联区间不得重叠。');
    }
  }
  return clean;
}

// 某轨某时刻是否处于失联闭区间内（区间边界上的边沿同样不可采信）。
export function isBlackedOut(blackouts, lane, time) {
  return blackouts.some(b => b.lane === lane && time >= b.from && time <= b.to);
}

// 恢复报告：设备恢复时仍按住哪些键。这些键不能算头部或补按，只是状态快照。
// 形如 [{time, lane, held:[...]}]，每条对应一次失联恢复。
export function validateRecovery(entries) {
  if (entries == null) return [];
  if (!Array.isArray(entries)) throw Error('恢复报告需为数组。');
  const result = [];
  for (const entry of entries) {
    if (!entry || !Number.isInteger(entry.lane) || entry.lane < 0 || entry.lane > 3 ||
      !Number.isFinite(entry.time))
      throw Error('恢复报告的轨道或时刻无效。');
    const held = [];
    for (const lane of entry.held ?? []) {
      if (!Number.isInteger(lane) || lane < 0 || lane > 3) throw Error('恢复报告的按住键无效。');
      if (!held.includes(lane)) held.push(lane);
    }
    result.push({time: entry.time, lane: entry.lane, held});
  }
  return result.sort((a, b) => a.time - b.time);
}

// 整个命中窗 [start-lateWindow, start+lateWindow] 都落在该轨某段失联内。
export function windowFullyBlackedOut(blackouts, note) {
  return blackouts.some(b => b.lane === note.lane &&
    b.from <= note.start - 120 && b.to >= note.start + 120);
}
