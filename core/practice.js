// 单手持键学生的两轨减负练习：
// 从已打开的四轨谱中取舍原音并改派到两条可及轨，起止拍（实时时点）不变。
// 目标按字典序：1) 保留原音最多 2) 整拍音与跨变速长音尽量多 3) 按原音/可及轨给定顺序。

const MAX_SEARCH_NODES = 8000000;

export function validateSettings(chart, settings) {
  if (!settings || !Array.isArray(settings.lanes) || settings.lanes.length !== 2 ||
      new Set(settings.lanes).size !== 2 ||
      settings.lanes.some(l => !Number.isInteger(l) || l < 0 || l > 3))
    throw Error('需要恰好两条不同的可及轨（0–3）。');
  for (const [key, limit] of [['sameMinMs', 0], ['switchMinMs', 0], ['maxHitsPerWindow', 1]]) {
    if (!Number.isFinite(settings[key]) || settings[key] < limit)
      throw Error(`${key} 取值无效。`);
  }
  if (!Number.isFinite(settings.windowMs) || settings.windowMs <= 0)
    throw Error('统计窗口时长无效。');
  const keep = settings.keepIds ?? [];
  if (!Array.isArray(keep) || keep.some(id => !Number.isInteger(id) || id < 0 || id >= chart.notes.length))
    throw Error('必保原音编号超出谱面范围。');
  return true;
}

// 整拍音：起点落在整拍（以四 tick 为一拍的整拍刻度）上。
export const isDownbeat = note => note.tick % 4 === 0;
// 跨变速长音：持键区间跨越至少一个速度段切换点。
export function spansTempoChange(note, tempo) {
  return note.hold > 0 && tempo.some(seg => seg.tick > note.tick && seg.tick < note.tick + note.hold);
}
export const isSpecial = (note, tempo) => isDownbeat(note) || spansTempoChange(note, tempo);

function canAdd(kept, note, lane, settings) {
  for (const [otherNote, otherLane] of kept) {
    // 持键期间两轨都不能插入另一个击头（半开区间，端点相接允许）。
    if (note.start < otherNote.end && otherNote.start < note.end)
      return {ok: false, reason: 'hold', other: otherNote};
    const gap = Math.abs(note.start - otherNote.start);
    const limit = lane === otherLane ? settings.sameMinMs : settings.switchMinMs;
    if (gap < limit)
      return {ok: false, reason: 'interval', other: otherNote};
  }
  // 任意起点算起一个窗口内的击头数上限（半开窗口 [t-window, t]）。
  const low = note.start - settings.windowMs;
  let inWindow = 0;
  for (const [n] of kept) if (low < n.start && n.start <= note.start) inWindow++;
  if (inWindow + 1 > settings.maxHitsPerWindow)
    return {ok: false, reason: 'density', other: null};
  return {ok: true};
}

// 逐必保音模拟，产出可复现的限制说明（冲突双方都给编号）。
export function explainRestrictions(chart, settings) {
  validateSettings(chart, settings);
  const conflicts = [];
  const kept = [];
  const keepIds = settings.keepIds ?? [];
  for (const id of keepIds) {
    const note = chart.notes[id];
    let placed = false;
    for (const lane of settings.lanes) {
      if (canAdd(kept, note, lane, settings).ok) {
        kept.push([note, lane]);
        placed = true;
        break;
      }
    }
    if (!placed) {
      const checks = settings.lanes.map(lane => canAdd(kept, note, lane, settings));
      const blocker = checks.find(c => !c.ok && c.other);
      conflicts.push({noteId: id, reason: blocker?.reason ?? 'density',
        otherId: blocker?.other?.id ?? null, lanes: [...settings.lanes]});
    }
  }
  // 每个原乐句至少保留一音：仅当老师指定了必保音时，才用必保集合预检该约束。
  const phraseViolations = [];
  if (keepIds.length) {
    const keptIds = new Set(kept.map(([n]) => n.id));
    for (const phrase of chart.phrases) {
      if (!phrase.ids.some(id => keptIds.has(id)))
        phraseViolations.push({phraseIndex: phrase.index, noteIds: [...phrase.ids]});
    }
  }
  return {feasible: conflicts.length === 0 && phraseViolations.length === 0, conflicts, phraseViolations};
}

export function buildPractice(chart, settings, nodeBudget = MAX_SEARCH_NODES) {
  validateSettings(chart, settings);
  // 按时间顺序处理（同刻按原音给定顺序），保证间隔与乐句的后缀局部性。
  const ordered = [...chart.notes].sort((a, b) => a.start - b.start || a.id - b.id);
  const N = ordered.length;
  const keepSet = new Set(settings.keepIds ?? []);
  const specialById = new Set(chart.notes.filter(n => isSpecial(n, chart.tempo)).map(n => n.id));
  const phraseOf = ordered.map(n => Math.floor(n.tick / 8));
  const cap = settings.maxHitsPerWindow;

  // 每个状态用紧凑记录表示（字段为小整数）：
  //   a0,a1,h: 两轨最近击头、最晚存活持键的下标(-1)；w[]: 窗内存活击头下标（按下标递增）；
  //   c: 当前乐句已留音；kept/special: 目标计数。精确去重用资源指纹。
  // 指纹用数字前缀 + 队列短字符串：前缀字段少、数字比较快；队列长度被密度上界封顶。
  const fingerprint = s => `${s.a0},${s.a1},${s.h},${s.c}|${s.w.join('.')}`;
  // 回溯表：每层一个 Int32Array 对（父层序号、本音选择 li，-1 为丢弃）。
  const backParent = new Array(N);
  const backLi = new Array(N);
  let layer = [{a0: -1, a1: -1, h: -1, w: [], c: 0, kept: 0, special: 0}];
  let nodes = 0, capped = false;
  const holdEnd = s => s.h === -1 ? -Infinity : ordered[s.h].end;

  for (let i = 0; i < N; i++) {
    const note = ordered[i];
    const pi = phraseOf[i];
    const prevPi = i === 0 ? -1 : phraseOf[i - 1];
    const lastOfPhrase = i === N - 1 || phraseOf[i + 1] !== pi;
    const low = note.start - settings.windowMs;
    const exact = new Map();
    const consider = (parentIdx, li, st) => {
      if (++nodes > nodeBudget) { capped = true; return; }
      const key = fingerprint(st);
      const prev = exact.get(key);
      if (!prev || st.kept > prev.st.kept ||
          (st.kept === prev.st.kept && st.special > prev.st.special))
        exact.set(key, {st, parentIdx, li});
    };

    for (let p = 0; p < layer.length; p++) {
      if (capped) break;
      const base = layer[p];
      let c0 = base.c;
      if (pi !== prevPi) {
        if (prevPi !== -1 && !base.c) continue; // 上一乐句一音未留，分支不可行。
        c0 = 0;
      }
      let h = base.h;
      if (h !== -1 && ordered[h].end <= note.start) h = -1;
      const w = base.w.filter(k => ordered[k].start > low && ordered[k].start <= note.start);
      const mustKeep = keepSet.has(note.id);
      const canDrop = !mustKeep && !(lastOfPhrase && !c0);
      const holdBlocked = h !== -1 && note.start < ordered[h].end && ordered[h].start < note.end;

      // 先枚举“留”（可及轨按给定顺序），再枚举“丢”，使并列字典序偏好自然成立。
      if (!holdBlocked) {
        for (let li = 0; li < settings.lanes.length; li++) {
          const myIdx = li === 0 ? base.a0 : base.a1;
          const otherIdx = li === 0 ? base.a1 : base.a0;
          const sameGap = myIdx === -1 ? Infinity : note.start - ordered[myIdx].start;
          const switchGap = otherIdx === -1 ? Infinity : note.start - ordered[otherIdx].start;
          if (sameGap < settings.sameMinMs || switchGap < settings.switchMinMs) continue;
          if (w.length + 1 > cap) continue;
          const st = {a0: li === 0 ? i : base.a0, a1: li === 1 ? i : base.a1,
            h: note.hold > 0 ? i : h, w: [...w, i], c: 1,
            kept: base.kept + 1, special: base.special + (specialById.has(note.id) ? 1 : 0)};
          consider(p, li, st);
        }
      }
      if (canDrop)
        consider(p, -1, {a0: base.a0, a1: base.a1, h, w, c: c0, kept: base.kept, special: base.special});
    }
    if (capped) break;

    // 严格跨队列支配（对任意滑窗安全），用排序 + 线性帕累托扫描实现 O(M log M)。
    // 窗口队列按下标递增，故字典序排序后，排在前面的状态其窗内击头逐元素不更晚（窗口支配）；
    // 再在同乐句组内维护 (最近击头 a0/a1、持键释放 h) 的帕累托前沿并比较目标即可。
    const windowCmp = (a, b) => {
      if (a.w.length !== b.w.length) return a.w.length - b.w.length;
      for (let k = 0; k < a.w.length; k++) if (a.w[k] !== b.w[k]) return a.w[k] - b.w[k];
      return 0;
    };
    const groups = new Map();
    for (const entry of exact.values()) {
      if (!groups.has(entry.st.c)) groups.set(entry.st.c, []);
      groups.get(entry.st.c).push(entry);
    }
    const nextLayer = [];
    const parents = [], lis = [];
    for (const group of groups.values()) {
      group.sort((ea, eb) => {
        const a = ea.st, b = eb.st;
        return windowCmp(a, b) || a.a0 - b.a0 || a.a1 - b.a1 ||
          holdEnd(a) - holdEnd(b) || b.kept - a.kept || b.special - a.special;
      });
      const front = []; // 已确认非支配的状态 entry
      for (const entry of group) {
        const s = entry.st;
        const dominated = front.some(f =>
          f.st.a0 <= s.a0 && f.st.a1 <= s.a1 && holdEnd(f.st) <= holdEnd(s) &&
          (f.st.kept > s.kept || (f.st.kept === s.kept && f.st.special >= s.special)));
        if (dominated) continue;
        front.push(entry);
        parents.push(entry.parentIdx); lis.push(entry.li); nextLayer.push(s);
      }
    }
    backParent[i] = Int32Array.from(parents);
    backLi[i] = Int32Array.from(lis);
    layer = nextLayer;
    if (!layer.length) break;
  }

  if (capped) throw Error('搜索预算耗尽，无法证明最优；请收窄谱面或放宽限制后重试。');
  const feasibleIdx = layer.map((s, idx) => ({s, idx})).filter(x => x.s.c);
  if (!feasibleIdx.length) throw Error('当前限制下没有可行练习（必保音或每乐句一音冲突）。');

  // 沿后向指针重建某末层状态的逐音选择（li：-1 丢弃，否则为可及轨序号）。
  const rebuild = endIdx => {
    const decision = new Int8Array(N).fill(-1);
    let curIdx = endIdx;
    for (let i = N - 1; i >= 0; i--) {
      decision[i] = backLi[i][curIdx];
      curIdx = backParent[i][curIdx];
    }
    return decision;
  };
  // 完整字典序：保留数 → 特殊音数 → 逐原音保留位（按给定顺序）→ 改派轨（按可及轨给定顺序）。
  let chosen = feasibleIdx[0], decision = rebuild(chosen.idx);
  for (const cand of feasibleIdx.slice(1)) {
    if (cand.s.kept !== chosen.s.kept) {
      if (cand.s.kept > chosen.s.kept) { chosen = cand; decision = rebuild(cand.idx); }
      continue;
    }
    if (cand.s.special !== chosen.s.special) {
      if (cand.s.special > chosen.s.special) { chosen = cand; decision = rebuild(cand.idx); }
      continue;
    }
    const other = rebuild(cand.idx);
    let replace = false;
    for (let k = 0; k < N; k++) {
      const bx = decision[k] >= 0 ? 1 : 0, by = other[k] >= 0 ? 1 : 0;
      if (bx !== by) { replace = by > bx; break; }
      if (bx && decision[k] !== other[k]) { replace = other[k] < decision[k]; break; }
    }
    if (replace) { chosen = cand; decision = other; }
  }

  // 映射回原音 id。
  const assignment = new Map();
  decision.forEach((li, i) => { if (li >= 0) assignment.set(ordered[i].id, settings.lanes[li]); });
  const special = specialById;
  const droppedIds = chart.notes.filter(n => !assignment.has(n.id)).map(n => n.id);
  const drops = droppedIds.map(id => dropReason(chart, settings, assignment, id, special));
  const finalKept = decision.reduce((a, li) => a + (li >= 0 ? 1 : 0), 0);
  const finalSpecial = decision.reduce((a, li, i) =>
    a + (li >= 0 && specialById.has(ordered[i].id) ? 1 : 0), 0);
  return {
    settings: {...settings, keepIds: [...keepSet]},
    kept: chart.notes.filter(n => assignment.has(n.id))
      .map(n => ({noteId: n.id, lane: assignment.get(n.id), originalLane: n.lane,
        rerouted: assignment.get(n.id) !== n.lane, special: special.has(n.id)})),
    dropped: drops,
    objectives: {kept: finalKept, specialKept: finalSpecial, total: chart.notes.length},
  };
}

// 复算每个被删原音的可复现限制原因（按固定优先级取首要原因，另附全部原因）。
export function dropReason(chart, settings, assignment, noteId, specialSet = null) {
  const note = chart.notes[noteId];
  const special = specialSet ?? new Set(chart.notes.filter(n => isSpecial(n, chart.tempo)).map(n => n.id));
  const kept = chart.notes.filter(n => assignment.has(n.id)).map(n => [n, assignment.get(n.id)]);
  const reasons = [];
  let otherId = null;
  for (const [other, keptLane] of kept) {
    if (note.start < other.end && other.start < note.end) {
      reasons.push('hold'); otherId = other.id; break;
    }
    const gap = Math.abs(note.start - other.start);
    // 被删音无论改派哪条可及轨都会与该保留音冲突时才算间隔原因。
    const blockedOnBoth = settings.lanes.every(lane =>
      gap < (lane === keptLane ? settings.sameMinMs : settings.switchMinMs));
    if (blockedOnBoth) {
      reasons.push('interval');
      if (otherId === null) otherId = other.id;
    }
  }
  const windowCount = kept.filter(([n]) =>
    note.start - settings.windowMs < n.start && n.start <= note.start).length;
  if (windowCount >= settings.maxHitsPerWindow) reasons.push('density');
  if (!reasons.length) reasons.push('selection');
  return {noteId, primaryReason: reasons[0], allReasons: [...new Set(reasons)], otherId,
    special: special.has(note.id)};
}

// 练习谱：保留音的起止实时时点与原谱完全一致，仅改派轨道。
// 音符 id 用连续下标以匹配回放引擎按数组存储的判定；原音编号保存在 sourceId。
// 乐句按练习谱自身的连续音符重新分组（原谱乐句口径的掌握率在课记录层单独计算）。
export function practiceChart(chart, plan) {
  const byId = new Map(chart.notes.map(n => [n.id, n]));
  const notes = plan.kept.map((item, index) => {
    const src = byId.get(item.noteId);
    return {tick: src.tick, lane: item.lane, hold: src.hold, id: index,
      start: src.start, end: src.end, sourceId: src.id};
  });
  const groups = new Map();
  for (const note of notes) {
    const index = Math.floor(note.tick / 8);
    if (!groups.has(index)) groups.set(index, []);
    groups.get(index).push(note.id);
  }
  const phrases = [...groups].map(([index, ids]) => ({index, ids}));
  return {...chart, notes, phrases, sourceChart: chart, practice: true};
}
