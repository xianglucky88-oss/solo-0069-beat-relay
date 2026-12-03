// 课记录：学生按练习谱正常打（普通回放判定不变），老师按原谱乐句分别看到
// 已演奏命中分布、学生实际漏击的原音、因减负未出题的原音。
// 掌握率以原谱音符计；未出题不给掌握分也不计漏击；改派长音只按派生轨判分。
import {replay} from './replay.js';
import {buildPractice, practiceChart, explainRestrictions} from './practice.js';

const HIT_RESULTS = ['perfect', 'good', 'edge'];

// 稳定序列化与摘要：记录跨机器重放时用于发现任何字节级篡改。
export function stableJson(value) {
  return JSON.stringify(value, (key, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val))
      return Object.fromEntries(Object.entries(val).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    return val;
  });
}
export async function digest(value) {
  const text = stableJson(value);
  if (globalThis.crypto?.subtle) {
    const data = new TextEncoder().encode(text);
    const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Node 18 无全局 Web Crypto 时的确定性回退（FNV-1a 64 位，双素数）。
  let h1 = 0xcbf29ce4, h2 = 0x84222325;
  for (const code of text) {
    const c = code.charCodeAt(0);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x9e3779b1);
  }
  return `fnv-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

// 用普通回放引擎判练习事件（练习谱与普通谱同构，旧算法一行未改）。
// 练习谱音符 id 是连续下标，原音编号在 sourceId；引擎 judgments 按下标存储，
// 这里把下标判定映射回原音 id，绝不能把练习下标误当原音编号。
export function practiceRound(pChart, events) {
  const round = replay({version: 1, chart: practiceRaw(pChart), events});
  const bySource = {};
  pChart.notes.forEach((note, index) => {
    bySource[note.sourceId] = round.judgments[index] ? {...round.judgments[index]} : null;
  });
  return {...round, judgmentsById: bySource};
}
function practiceRaw(pChart) {
  return {
    tempo: pChart.tempo.map(({tick, bpm}) => ({tick, bpm})),
    notes: pChart.notes.map(n => ({tick: n.tick, lane: n.lane, hold: n.hold})),
  };
}

export function gradeLesson(chart, plan, events) {
  const pChart = practiceChart(chart, plan);
  const round = practiceRound(pChart, events);
  const askedIds = new Set(plan.kept.map(k => k.noteId));
  const droppedById = new Map(plan.dropped.map(d => [d.noteId, d]));
  const reroutedById = new Map(plan.kept.filter(k => k.rerouted).map(k => [k.noteId, k]));

  const phrases = chart.phrases.map(phrase => {
    const hits = [];
    const missed = [];
    const notAsked = [];
    for (const id of phrase.ids) {
      if (!askedIds.has(id)) {
        notAsked.push({noteId: id, reasons: droppedById.get(id)?.allReasons ?? ['selection'],
          special: droppedById.get(id)?.special ?? false});
        continue;
      }
      const result = round.judgmentsById[id]?.result ?? null;
      if (HIT_RESULTS.includes(result)) hits.push({noteId: id, result, rerouted: reroutedById.has(id)});
      else missed.push({noteId: id, result, rerouted: reroutedById.has(id)});
    }
    const originalCount = phrase.ids.length;
    return {
      phraseIndex: phrase.index,
      originalCount,
      askedCount: hits.length + missed.length,
      hitDistribution: {
        perfect: hits.filter(h => h.result === 'perfect').length,
        good: hits.filter(h => h.result === 'good').length,
        edge: hits.filter(h => h.result === 'edge').length,
      },
      hits,
      missedOriginal: missed,
      notAsked,
      // 掌握率以原谱音符为分母；未出题不计分也不算漏。
      mastery: hits.length / originalCount,
    };
  });

  return {
    phrases,
    strays: round.strays,
    overallMastery: phrases.reduce((a, p) => a + p.hits.length, 0) / chart.notes.length,
    judgments: round.judgmentsById,
  };
}

// 自包含课记录：原谱、减负设置、练习方案、事件、判分全部内嵌，
// 换机器、默认谱已更新也能独立重放。
export async function buildLessonRecord(chartRaw, chart, plan, events, meta = {}) {
  const report = gradeLesson(chart, plan, events);
  const body = {
    kind: 'lesson-record',
    recordVersion: 2,
    createdAt: new Date().toISOString(),
    chartRaw,
    settings: plan.settings,
    plan: {kept: plan.kept, dropped: plan.dropped, objectives: plan.objectives},
    events: events.map(e => ({...e})),
    report,
    meta,
  };
  return {...body, digest: await digest(body)};
}

export class ReplayRejected extends Error {}

// 独立重放并复核这一稿在当时原谱与减负设置下声称的删改是否成立。
export async function verifyLessonRecord(record) {
  if (!record || record.kind !== 'lesson-record' || record.recordVersion !== 2)
    throw new ReplayRejected('课记录格式或版本不支持。');
  const {digest: claimed, ...body} = record;
  const actual = await digest(body);
  if (claimed !== actual)
    throw new ReplayRejected('课记录摘要不一致：内容在下载后被改动，拒绝重放。');

  // 1) 用内嵌原谱重新编译并重算减负方案，必须与记录声称的删改逐音一致。
  let chart;
  try {
    const {compileChart} = await import('./chart.js');
    chart = compileChart(record.chartRaw);
  } catch (error) {
    throw new ReplayRejected(`内嵌原谱无法编译：${error.message}`);
  }
  const restriction = explainRestrictions(chart, record.settings);
  if (!restriction.feasible)
    throw new ReplayRejected(`记录的减负设置存在必保冲突：${stableJson(restriction.conflicts)}`);
  let rebuilt;
  try {
    rebuilt = buildPractice(chart, record.settings);
  } catch (error) {
    throw new ReplayRejected(`无法按记录设置重建练习：${error.message}`);
  }
  const sameSet = (a, b) => a.length === b.length &&
    a.every((x, i) => stableJson(x) === stableJson(b[i]));
  if (!sameSet(rebuilt.kept, record.plan.kept) || !sameSet(rebuilt.dropped, record.plan.dropped))
    throw new ReplayRejected('重建练习与记录声称的删改不一致，拒绝重放。');

  // 2) 冒记防护（先于判分对比）：记录声称的每个命中必须落在练习里真实存在的
  //    派生音上；回放若把命中冒记为同句另一个已删原音，必须拒绝这份课记录。
  const asked = new Set(rebuilt.kept.map(k => k.noteId));
  const deleted = new Set(rebuilt.dropped.map(d => d.noteId));
  const checkBindings = phrases => {
    for (const phrase of phrases) {
      for (const hit of phrase.hits) {
        if (deleted.has(hit.noteId))
          throw new ReplayRejected(`命中被冒记为同句已删原音 #${hit.noteId}（乐句 ${phrase.phraseIndex + 1}），拒绝课记录。`);
        if (!asked.has(hit.noteId))
          throw new ReplayRejected(`命中绑定到非出题原音 #${hit.noteId}，拒绝课记录。`);
      }
      for (const item of phrase.notAsked)
        if (asked.has(item.noteId))
          throw new ReplayRejected(`出题音被误标为未出题 #${item.noteId}，拒绝课记录。`);
      // 同一原音在一句里至多一条命中，重复冒记同样拒绝。
      const hitIds = phrase.hits.map(h => h.noteId);
      if (new Set(hitIds).size !== hitIds.length)
        throw new ReplayRejected(`乐句 ${phrase.phraseIndex + 1} 出现重复命中绑定，拒绝课记录。`);
    }
  };
  checkBindings(record.report.phrases);

  // 3) 用内嵌事件重放并重新判分（事件本身被改坏时同样拒绝整份记录）。
  let report;
  try {
    report = gradeLesson(chart, rebuilt, record.events);
  } catch (error) {
    if (error instanceof ReplayRejected) throw error;
    throw new ReplayRejected(`内嵌事件无法重放：${error.message}`);
  }
  checkBindings(report.phrases);
  if (stableJson(report.phrases) !== stableJson(record.report.phrases) ||
      report.overallMastery !== record.report.overallMastery)
    throw new ReplayRejected('重放判分与记录判分不一致，拒绝重放。');
  return {verified: true, chart, plan: rebuilt, report, restriction};
}
