import {readHistory} from './history-file.js';
import {readChart} from './chart-file.js';
import {score} from '../core/score.js';
import {compileChart} from '../core/chart.js';
import {suggestAnchors} from '../core/anchors.js';
import {
  compareMigration,
  openComparisonEvidence,
  createComparisonEvidence,
  createMigratedReplay,
} from '../core/compare.js';
import {createCompareInput} from '../core/compare-demo.js';
import {resultLabels} from '../core/feedback.js';

const $ = id => document.getElementById(id);
const LANE_KEYS = ['D', 'F', 'J', 'K'];
const CONFLICT_LABELS = {
  'transformed-order-inversion': '迁移键序倒挂',
  'duplicate-down-while-held': '同键状态重复击键',
  'orphan-up': '抬键先于击键',
  'judgment-stream-divergence': '判定归并不一致',
  'shared-source-event': '原始事件重复声明',
  'missing-key-up': '缺少抬键证据',
};

const state = {
  oldReplay: null,
  oldRound: null,
  newChart: null,
  anchors: [
    {oldTick: 0, newTick: 0, label: '开头'},
    {oldTick: 8, newTick: 8, label: '第一段'},
  ],
  report: null,
  dirty: false,
};

function h(tag, options = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(options)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'title') node.title = value;
    else if (key === 'disabled') node.disabled = true;
    else if (key === 'value') node.value = value;
    else if (key === 'type') node.setAttribute('type', value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const fmtMs = value => {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded} ms`;
};
const fmtTick = value => value === null || value === undefined ? '—' : (Math.round(value * 1000) / 1000).toString();
const resultText = result => resultLabels[result] ?? result ?? '—';

function badge(text, kind = '') {
  return h('span', {class: `badge ${kind}`.trim(), text});
}
function resultBadge(result) {
  return badge(resultText(result), `result-${result ?? 'none'}`);
}
function setStatus(message, kind = 'info') {
  const node = $('cmp-status');
  node.textContent = message;
  node.className = `compare-status ${kind}`;
}
function updateActionState() {
  $('cmp-run').disabled = !(state.oldReplay && state.newChart);
  const canExport = Boolean(state.report) && !state.dirty;
  $('cmp-export').disabled = !canExport;
  $('cmp-export-replay').disabled = !canExport;
}
function markDirty() {
  state.dirty = true;
  updateActionState();
  setStatus('段落拍点已修改；请重新分析后再下载证据。', 'warn');
}
function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function renderAnchorRows() {
  const container = $('cmp-anchors');
  container.replaceChildren();
  state.anchors.forEach((anchor, index) => {
    const oldInput = h('input', {
      type: 'number', min: '0', step: '1', value: anchor.oldTick ?? '',
      'aria-label': `第 ${index + 1} 对旧回放拍点`,
    });
    const newInput = h('input', {
      type: 'number', min: '0', step: '1', value: anchor.newTick ?? '',
      'aria-label': `第 ${index + 1} 对当前谱拍点`,
    });
    const labelInput = h('input', {
      type: 'text', maxLength: 40, value: anchor.label ?? '',
      placeholder: '段落说明', 'aria-label': `第 ${index + 1} 对拍点说明`,
    });
    oldInput.addEventListener('input', () => {
      anchor.oldTick = Number.isNaN(oldInput.valueAsNumber) ? null : oldInput.valueAsNumber;
      markDirty();
    });
    newInput.addEventListener('input', () => {
      anchor.newTick = Number.isNaN(newInput.valueAsNumber) ? null : newInput.valueAsNumber;
      markDirty();
    });
    labelInput.addEventListener('input', () => { anchor.label = labelInput.value; markDirty(); });
    const remove = h('button', {
      type: 'button', class: 'link-danger', text: '删除',
      disabled: state.anchors.length <= 2,
      onClick: () => {
        state.anchors.splice(index, 1);
        renderAnchorRows();
        markDirty();
      },
    });
    container.append(h('div', {class: 'anchor-row'},
      h('span', {class: 'anchor-index', text: String(index + 1)}),
      oldInput, newInput, labelInput, remove));
  });
}

function card(title, value, lines, kind = '') {
  return h('article', {class: `cmp-card ${kind}`},
    h('h3', {text: title}),
    h('strong', {text: String(value)}),
    ...lines.map(line => h('p', {text: line})),
  );
}

function renderSummary(report) {
  const summary = $('cmp-summary');
  summary.replaceChildren();
  summary.hidden = false;
  const c = report.counts;
  const b = report.scoreBridge;
  const oldScore = report.old.score;
  const preserved = b.preservedScore;
  const stream = b.streamScore;
  const cards = h('div', {class: 'cmp-cards'},
    card('旧谱实际重演', `${oldScore.total} 分`, [
      `精准 ${oldScore.perfect} · 良好 ${oldScore.good} · 擦边 ${oldScore.edge} · 漏拍 ${oldScore.miss}`,
      `旧录误击 ${oldScore.strays} · 最长连段 ${oldScore.best}`,
    ]),
    card('唯一可靠对应', `${c.stableCorrespondences}/${c.optimalCorrespondences} 对`, [
      `最优解共 ${c.optimalCorrespondences} 对；迁移归属唯一的 ${c.stableCorrespondences} 对`,
      `歧义旧音 ${c.ambiguousOldNotes} · 歧义新音 ${c.ambiguousNewNotes}`,
    ], c.stableCorrespondences ? 'ok-card' : 'warn-card'),
    card('新谱保留偏移试判', `${preserved.total} 分`, [
      `准确率 ${Math.round(preserved.accuracy * 100)}%（仅 ${preserved.count} 个可靠对）`,
      `精准 ${preserved.perfect} · 良好 ${preserved.good} · 擦边 ${preserved.edge} · 漏拍 ${preserved.miss}`,
    ]),
    card('迁移事件流常规判定', `${stream.total} 分`, [
      `仅结算可靠新音：精准 ${stream.perfect} · 漏拍 ${stream.miss}`,
      `事件流误击 ${report.streamStrays}；未覆盖新音按策略不计漏击`,
    ], c.conflicts ? 'warn-card' : 'ok-card'),
    card('谱面范围变化', `${c.deletedNotes} 删 / ${c.addedNotes} 增`, [
      `已删旧音 ${c.deletedNotes} · 无旧录新增 ${c.addedNotes}`,
      `锚点外旧音 ${c.outsideOldNotes} · 锚点外新音 ${c.outsideNewNotes}`,
    ]),
    card('待核项', String(c.conflicts), [
      `${c.reviewPairs} 个迁移音对带待核标记`,
      '矛盾键序不会自动共用或改写实键证据',
    ], c.conflicts ? 'danger-card' : 'ok-card'),
  );
  const bridge = h('div', {class: 'score-bridge'},
    h('strong', {text: '分数来源桥接：'}),
    h('span', {class: 'bridge-step', text: `旧谱全量 ${b.oldFullTotal}`}),
    h('span', {class: 'bridge-arrow', text: '→'}),
    h('span', {class: 'bridge-step', text: `可靠旧音 ${b.oldStableTotal}`}),
    h('span', {class: 'bridge-arrow', text: '→'}),
    h('span', {class: 'bridge-step', text: `保留毫秒差试判 ${b.preservedTrialTotal}`}),
    h('span', {class: 'bridge-note', text: `事件流常规试判 ${b.streamTrialScopedTotal}；差异见“判定来源”和待核项。`}),
  );
  summary.append(cards, bridge);
}

function td(...children) { return h('td', {}, ...children); }
function th(text) { return h('th', {text}); }

function renderSegmentTable(report) {
  const section = h('section', {class: 'cmp-section'},
    h('h3', {text: `相邻拍点间的分轨有序对应（${report.anchors.length - 1} 段）`}));
  const table = h('table', {class: 'cmp-table'});
  table.append(h('thead', {}, h('tr', {},
    th('段落'), th('成对拍点 旧→新'), th('键'), th('旧/新音'), th('最优对应'),
    th('唯一迁移'), th('歧义边'), th('最小总误差（格）'))));
  const tbody = h('tbody');
  for (const group of report.segments) {
    const anchor = report.anchors[group.segmentIndex];
    const next = report.anchors[group.segmentIndex + 1];
    const stable = group.viableEdges.filter(edge => edge.mandatory).length;
    const ambiguous = group.viableEdges.filter(edge => !edge.mandatory).length;
    tbody.append(h('tr', {},
      td(h('span', {text: `${group.segmentIndex + 1}. ${group.segmentLabel}`})),
      td(h('code', {text: `${anchor.oldTick} → ${next.oldTick}`}), h('br'), h('code', {text: `${anchor.newTick} → ${next.newTick}`})),
      td(badge(group.laneKey, 'key-badge')),
      td(h('span', {text: `${group.oldCount} / ${group.newCount}`})),
      td(String(group.optimalCount)),
      td(badge(String(stable), stable ? 'result-perfect' : 'muted-badge')),
      td(badge(String(ambiguous), ambiguous ? 'result-edge' : 'muted-badge')),
      td(fmtTick(group.optimalCostTicks)),
    ));
  }
  table.append(tbody);
  section.append(table);
  return section;
}

function changeList(changes) {
  if (!changes.length) return h('span', {class: 'muted', text: '无'});
  return h('ul', {class: 'change-list'},
    ...changes.map(change => h('li', {class: change.kind.startsWith('judgment') ? 'judgment-change' : 'chart-change', text: change.message})));
}

function renderOldJudgment(pair) {
  const judgment = pair.oldJudgment;
  return h('div', {class: 'judgment-cell'},
    resultBadge(judgment?.result),
    h('small', {text: `音头偏移 ${fmtMs(judgment?.offsetMs)}`}),
    pair.oldHold ? h('small', {text: `旧尾差 ${fmtMs(pair.deltas.upMs)} · ${judgment?.tailCompletion ?? '—'}`}) : null,
    h('small', {text: `旧事件 #${judgment?.downEventIndex ?? '—'}${judgment?.upEventIndex !== null && judgment?.upEventIndex !== undefined ? ` / #${judgment.upEventIndex}` : ''}`}),
  );
}

function renderTrial(pair) {
  return h('div', {class: 'judgment-cell'},
    h('div', {class: 'trial-line'}, h('small', {text: '偏移对应 '}), resultBadge(pair.preservedTrial?.result)),
    h('small', {text: `新音头偏移 ${fmtMs(pair.preservedTrial?.offsetMs)}`}),
    h('div', {class: 'trial-line'}, h('small', {text: '事件流 '}), resultBadge(pair.streamJudgment?.result)),
    pair.review ? h('small', {class: 'review-text', text: '结果仅供人工复核'}) : null,
  );
}

function renderDeltas(pair) {
  const down = pair.events.find(event => event.role === 'head');
  const up = pair.events.find(event => event.type === 'up');
  return h('div', {class: 'delta-cell'},
    h('div', {}, h('code', {class: 'delta', text: `↓ Δ头 ${fmtSigned(pair.deltas.headMs)}`})),
    down ? h('small', {text: `#${down.sourceEventIndex} → ${Math.round(down.time * 100) / 100} ms`}) : h('small', {text: '无原击键'}),
    up ? h('div', {}, h('code', {class: 'delta', text: `${up.role === 'long-tail' ? '↑ Δ尾' : '↑ Δ头'} ${fmtSigned(pair.deltas.upMs)}`}),
      h('small', {text: `#${up.sourceEventIndex} → ${Math.round(up.time * 100) / 100} ms`})) : h('small', {text: '无原抬键'}),
  );
}
function fmtSigned(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? '+' : ''}${rounded}`;
}

function renderPairs(report) {
  const section = h('section', {class: 'cmp-section'},
    h('h3', {text: `可靠对应音符与迁移实键（${report.pairs.length} 对）`}),
    h('p', {class: 'hint', text: '只迁移所有最优解中归属相同的音对。毫秒差按原始击键对旧音头、原始抬键对旧长音尾保留；短音抬键按其相对旧音头的差搬移。'}));
  const wrap = h('div', {class: 'table-scroll'});
  const table = h('table', {class: 'cmp-table pair-table'});
  table.append(h('thead', {}, h('tr', {},
    th('音对'), th('键/段'), th('来自谱面的变化'), th('旧谱实际判定'), th('新谱试判'), th('保留的毫秒差'), th('迁移状态'))));
  const tbody = h('tbody');

  for (const pair of report.pairs) {
    const identity = h('div', {},
      h('div', {class: 'pair-id', text: pair.id}),
      h('small', {text: `旧音符 #${pair.oldId} → 当前 #${pair.newId}`}),
      h('small', {text: `旧 ${pair.oldTick} 拍${pair.oldHold ? ` + ${pair.oldHold}` : ''}；新 ${pair.newTick} 拍${pair.newHold ? ` + ${pair.newHold}` : ''}`}));
    const keyCell = h('div', {}, badge(LANE_KEYS[pair.lane], 'key-badge'), h('small', {text: `第 ${pair.segmentIndex + 1} 段`}));
    const chartCell = h('div', {},
      h('div', {class: 'metric-line', text: `头相对误差 ${pair.alignment.headErrorTicks} 格 · 尾误差 ${pair.alignment.tailErrorTicks === null ? '短音无尾' : `${fmtTick(pair.alignment.tailErrorTicks)} 格`}`}),
      changeList(pair.chartChanges));
    const statusCell = h('div', {},
      h('div', {class: `status-pill ${pair.review ? 'review' : 'ok'}`, text: pair.review ? '待核' : '可迁移'}));
    if (pair.review) statusCell.append(h('ul', {class: 'reason-list'}, ...pair.reviewReasons.map(reason => h('li', {text: reason}))));
    else statusCell.append(h('small', {class: 'muted', text: '归属唯一'}));

    const row = h('tr', {class: pair.review ? 'row-review' : 'row-stable'},
      td(identity), td(keyCell), td(chartCell),
      td(renderOldJudgment(pair)), td(renderTrial(pair)), td(renderDeltas(pair)), td(statusCell));
    tbody.append(row);
  }
  table.append(tbody);
  wrap.append(table);
  section.append(wrap);
  return section;
}

function renderConflicts(report) {
  const section = h('section', {class: 'cmp-section conflict-section'},
    h('h3', {text: `实键顺序与共享检查（${report.conflicts.length}）`}),
    h('p', {class: 'hint', text: `已记录 ${report.keyOwnership?.length ?? 0} 条原始实键归属；每个原始击键/抬键只允许归属一个迁移音对，矛盾序列全部保留并标待核。`}));
  if (!report.conflicts.length) {
    section.append(h('p', {class: 'ok-text', text: '未发现迁移键序倒挂、重复占用或一个原始事件声明给两个音的问题。'}));
    return section;
  }
  const list = h('div', {class: 'conflict-list'});
  for (const conflict of report.conflicts) {
    const detail = {...conflict};
    list.append(h('article', {class: `conflict-card ${conflict.severity === 'blocking' ? 'blocking' : ''}`},
      h('h4', {}, badge(CONFLICT_LABELS[conflict.type] ?? conflict.type, 'result-edge'),
        h('span', {class: 'conflict-pair', text: conflict.pairId ? `音对 ${conflict.pairId}` : `轨道 ${conflict.lane !== undefined ? LANE_KEYS[conflict.lane] : ''}`})),
      h('p', {text: conflict.message}),
      h('details', {}, h('summary', {text: '查看原证据'}), h('pre', {class: 'conflict-json', text: JSON.stringify(detail, null, 2)})),
    ));
  }
  section.append(list);
  return section;
}

function renderAmbiguities(report) {
  const total = report.counts.ambiguousOldNotes + report.counts.ambiguousNewNotes;
  const section = h('section', {class: 'cmp-section'},
    h('h3', {text: `多解歧义：只迁移归属相同的音符（${total} 个音符不迁移）`}));
  if (!total) {
    section.append(h('p', {class: 'ok-text', text: '所有最优对应边都出现在全部最优解中，没有需要排除的歧义归属。'}));
    return section;
  }
  const renderSide = (items, notes, title) => h('div', {class: 'amb-column'},
    h('h4', {text: title}),
    ...items.map(item => {
      const note = notes.find(candidate => candidate.id === item.noteId);
      return h('article', {class: 'amb-card'},
        h('h5', {text: note ? `${note.laneKey} 键 · 音符 #${note.id} · 第 ${note.tick} 拍${note.hold ? ` · 长按 ${note.hold} 拍` : ''}` : `音符 #${item.noteId}`}),
        h('ul', {class: 'change-list'}, ...item.candidates.map(candidate => h('li', {
          text: `可能对应 ${candidate.laneKey} 键 #${candidate.counterpartId}（第 ${candidate.counterpartTick} 拍）：头误差 ${candidate.headErrorTicks} 格，尾误差 ${candidate.tailError === null ? '短音' : `${fmtTick(candidate.tailError)} 格`}，总拍位误差 ${fmtTick(candidate.costTicks)}`,
        }))),
        h('p', {class: 'review-text', text: '该归属在最优解间不唯一，已排除迁移并标为歧义。'}));
    }));
  section.append(h('div', {class: 'amb-grid'},
    renderSide(report.ambiguities.old, report.oldNotes, '旧回放中的歧义音'),
    renderSide(report.ambiguities.new, report.newNotes, '当前谱中的歧义音')));
  return section;
}

function renderScope(report) {
  const section = h('section', {class: 'cmp-section'},
    h('h3', {text: '谱面删除、新增与锚点范围'}));
  const deletedRows = report.deletedNotes.map(note => h('tr', {},
    td(`#${note.id}`), td(badge(note.laneKey, 'key-badge')), td(`${note.tick} 拍${note.hold ? ` + ${note.hold}` : ''}`),
    td(resultBadge(note.judgment?.result)), td(note.judgment?.offsetMs === null || note.judgment?.offsetMs === undefined ? '—' : fmtMs(note.judgment.offsetMs))));
  const addedRows = report.addedNotes.map(note => h('tr', {},
    td(`#${note.id}`), td(badge(note.laneKey, 'key-badge')), td(`${note.tick} 拍${note.hold ? ` + ${note.hold}` : ''}`),
    td(badge('无旧录', 'muted-badge')), td('不计为新谱真实漏击')));
  const table = (title, headers, rows, empty) => h('div', {class: 'scope-column'},
    h('h4', {text: title}),
    rows.length ? h('div', {class: 'table-scroll'}, h('table', {class: 'cmp-table compact'}, h('thead', {}, h('tr', {}, ...headers.map(th))), h('tbody', {}, ...rows)))
      : h('p', {class: 'muted', text: empty}));
  section.append(h('div', {class: 'scope-grid'},
    table(`已删/未对应旧音（${report.deletedNotes.length}）`, ['旧音', '键', '拍位', '旧实演', '旧偏移'], deletedRows, '无'),
    table(`无旧录新增当前音（${report.addedNotes.length}）`, ['新音', '键', '拍位', '来源', '试判口径'], addedRows, '无')));
  if (report.coverageWarnings.length) {
    section.append(h('ul', {class: 'warning-list'}, ...report.coverageWarnings.map(message => h('li', {text: message}))));
  }
  section.append(h('p', {class: 'hint', text: '旧谱乱按保留在旧成绩的误击统计中且不搬移；已删音只影响旧成绩；新增音和歧义音不进入对照试判的漏击分母。'}));
  return section;
}

function renderAttribution(report) {
  const pairs = report.pairs;
  const tickChanged = pairs.filter(pair => pair.newTick !== pair.oldTick).length;
  const timeChanged = pairs.filter(pair => Math.abs(pair.newStartMs - pair.oldStartMs) > 1e-9).length;
  const holdChanged = pairs.filter(pair => pair.newHold !== pair.oldHold).length;
  const tailChanged = pairs.filter(pair => pair.alignment.tailErrorTicks > 1e-9).length;
  const preservedChanged = pairs.filter(pair => pair.judgmentChanges.some(change => change.kind === 'preserved-result'));
  const streamChanged = pairs.filter(pair => pair.judgmentChanges.some(change => change.kind === 'stream-result'));

  const chartItems = [
    h('li', {text: `绝对拍位变化的可靠对：${tickChanged}；实时起点随速度/拍位变化：${timeChanged}`}),
    h('li', {text: `短/长类型保持一致，但长音时值拍数变化：${holdChanged}`}),
    h('li', {text: `尾按跨段比例映射后存在非零误差：${tailChanged}（硬约束要求跨段尾误差 ≤1 格）`}),
    h('li', {text: `删除旧音 ${report.counts.deletedNotes}；新增当前音 ${report.counts.addedNotes}；歧义音 ${report.counts.ambiguousOldNotes + report.counts.ambiguousNewNotes} 个未迁移`}),
  ];
  const judgmentItems = [];
  if (preservedChanged.length) {
    for (const pair of preservedChanged) {
      const change = pair.judgmentChanges.find(item => item.kind === 'preserved-result');
      judgmentItems.push(h('li', {class: 'judgment-change', text: `${pair.id}：${change.message}`}));
    }
  } else {
    judgmentItems.push(h('li', {class: 'ok-text', text: '保留音头/长音尾带符号毫秒差后，可靠对按同一判定规则得到的结果与旧录一致。'}));
  }
  if (streamChanged.length) {
    for (const pair of streamChanged) {
      judgmentItems.push(h('li', {class: 'judgment-change', text: `${pair.id} 的迁移事件流常规判定与旧结果不同；通常由键序矛盾或时间窗归并造成，已标待核。`}));
    }
  } else {
    judgmentItems.push(h('li', {text: '迁移事件流常规判定未出现额外归并变化。'}));
  }
  judgmentItems.push(h('li', {text: `待核冲突 ${report.counts.conflicts} 项；顺序/共享问题不会通过复用事件或共用键来消除。`}));

  return h('section', {class: 'cmp-section attribution-section'},
    h('h3', {text: '变化来源：谱面还是判定'}),
    h('div', {class: 'attribution-grid'},
      h('article', {class: 'attribution-card chart-source'},
        h('h4', {text: '来自谱面/段落对齐'}),
        h('ul', {class: 'change-list'}, ...chartItems)),
      h('article', {class: 'attribution-card judgment-source'},
        h('h4', {text: '来自判定/实键归并'}),
        h('ul', {class: 'change-list'}, ...judgmentItems))),
    h('p', {class: 'hint', text: '下载“对照证据”会保存原始旧回放、当前谱、锚点和本次报告；在本页选择该 JSON 即可重新计算并按原证据重开。“迁移回放”可交给上方既有回放流程复算完整事件流。'}));
}

function renderReport(report) {
  renderSummary(report);
  const output = $('cmp-output');
  output.replaceChildren();
  if (report.coverageWarnings.length) {
    output.append(h('div', {class: 'compare-warnings'}, ...report.coverageWarnings.map(message => h('p', {text: `⚠ ${message}`}))));
  }
  output.append(
    renderSegmentTable(report),
    renderAttribution(report),
    renderConflicts(report),
    renderPairs(report),
    renderAmbiguities(report),
    renderScope(report),
  );
}

async function handleOldFile(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  try {
    setStatus('正在按原谱复算旧回放…');
    const loaded = await readHistory(file);
    state.oldReplay = loaded.history;
    state.oldRound = loaded.round;
    $('cmp-old-name').textContent = `${file.name} · 旧成绩 ${score(loaded.round).total} 分`;
    state.dirty = true;
    updateActionState();
    setStatus('旧回放已原样重演。请核对成对段落拍点，然后分析。', 'success');
  } catch (error) {
    $('cmp-old-name').textContent = '载入失败';
    setStatus(error.message || '旧回放载入失败。', 'error');
  } finally {
    input.value = '';
  }
}

async function handleNewFile(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  try {
    const loaded = await readChart(file);
    state.newChart = loaded.raw;
    $('cmp-new-name').textContent = `${file.name} · ${loaded.chart.notes.length} 个音符`;
    state.dirty = true;
    updateActionState();
    setStatus('当前谱已校验。请核对成对段落拍点，然后分析。', 'success');
  } catch (error) {
    $('cmp-new-name').textContent = '载入失败';
    setStatus(error.message || '当前谱载入失败。', 'error');
  } finally {
    input.value = '';
  }
}

async function handleEvidenceFile(event) {
  const input = event.currentTarget;
  const file = input.files?.[0];
  if (!file) return;
  try {
    if (file.size > 4_000_000) throw Error('对照证据需在 4 MB 以内。');
    const bundle = JSON.parse(await file.text());
    const {report} = openComparisonEvidence(bundle);
    state.oldReplay = bundle.oldReplay;
    state.newChart = bundle.newChart;
    state.anchors = report.anchors.map(anchor => ({...anchor}));
    state.report = report;
    state.dirty = false;
    $('cmp-evidence-name').textContent = file.name;
    $('cmp-old-name').textContent = `证据旧回放 · ${report.old.score.total} 分`;
    $('cmp-new-name').textContent = `证据当前谱 · ${report.counts.newNotes} 个音符`;
    renderAnchorRows();
    renderReport(report);
    updateActionState();
    setStatus('已按下载的原始证据重新计算并打开对照。', 'success');
  } catch (error) {
    setStatus(error.message || '对照证据打开失败。', 'error');
  } finally {
    input.value = '';
  }
}

function runAnalysis() {
  try {
    if (!state.oldReplay || !state.newChart) throw Error('请先载入旧回放和当前谱。');
    const report = compareMigration({
      oldReplay: state.oldReplay,
      newChart: state.newChart,
      anchors: state.anchors,
    });
    state.report = report;
    state.anchors = report.anchors.map(anchor => ({...anchor}));
    state.dirty = false;
    renderAnchorRows();
    renderReport(report);
    updateActionState();
    const ambiguous = report.counts.ambiguousOldNotes + report.counts.ambiguousNewNotes;
    setStatus(`分析完成：${report.counts.stableCorrespondences} 对唯一可靠迁移，${ambiguous} 个歧义音符已标出，${report.counts.conflicts} 项待核提示。`,
      report.counts.conflicts ? 'warn' : 'success');
    $('cmp-output').scrollIntoView({behavior: 'smooth', block: 'start'});
  } catch (error) {
    state.report = null;
    const summary = $('cmp-summary');
    summary.replaceChildren();
    summary.hidden = true;
    $('cmp-output').replaceChildren();
    updateActionState();
    setStatus(error.message || '对照分析失败。', 'error');
  }
}

function loadDemo() {
  const input = createCompareInput();
  state.oldReplay = input.oldReplay;
  state.newChart = input.newChart;
  state.anchors = input.anchors.map(anchor => ({...anchor}));
  $('cmp-old-name').textContent = '内置示例旧回放 · 8 个旧音';
  $('cmp-new-name').textContent = '内置示例当前谱 · 9 个新音';
  $('cmp-evidence-name').textContent = '示例可直接分析';
  renderAnchorRows();
  runAnalysis();
}

export function initCompare() {
  $('cmp-old').addEventListener('change', handleOldFile);
  $('cmp-new').addEventListener('change', handleNewFile);
  $('cmp-evidence').addEventListener('change', handleEvidenceFile);
  $('cmp-run').addEventListener('click', runAnalysis);
  $('cmp-demo').addEventListener('click', loadDemo);
  $('cmp-add-anchor').addEventListener('click', () => {
    const last = state.anchors[state.anchors.length - 1] ?? {oldTick: 0, newTick: 0};
    state.anchors.push({
      oldTick: (Number.isFinite(last.oldTick) ? last.oldTick : 0) + 8,
      newTick: (Number.isFinite(last.newTick) ? last.newTick : 0) + 8,
      label: `段落 ${state.anchors.length + 1}`,
    });
    renderAnchorRows();
    markDirty();
  });
  $('cmp-suggest').addEventListener('click', () => {
    try {
      if (!state.oldReplay || !state.newChart) throw Error('请先载入旧回放和当前谱，再生成建议锚点。');
      const oldChart = compileChart(state.oldReplay.chart);
      const newChart = compileChart(state.newChart);
      state.anchors = suggestAnchors(oldChart, newChart);
      renderAnchorRows();
      markDirty();
      setStatus(`已按 8 拍段落生成 ${state.anchors.length} 对建议拍点，请按实际段落调整。`, 'info');
    } catch (error) {
      setStatus(error.message, 'error');
    }
  });
  $('cmp-export').addEventListener('click', () => {
    if (!state.report) return;
    const evidence = createComparisonEvidence({
      oldReplay: state.oldReplay,
      newChart: state.newChart,
      anchors: state.anchors,
    }, state.report);
    downloadJson(evidence, `beat-relay-comparison-evidence-${timestamp()}.json`);
    setStatus('对照证据已下载；在“对照证据重开”中选择该文件即可按原证据重开。', 'success');
  });
  $('cmp-export-replay').addEventListener('click', () => {
    if (!state.report) return;
    const migrated = createMigratedReplay(state.report, state.newChart);
    downloadJson(migrated, `beat-relay-migrated-replay-${timestamp()}.json`);
    setStatus('迁移回放已下载；它只含可靠对的原始击键/抬键，可在上方“载入回放”中复算。', 'success');
  });
  renderAnchorRows();
  updateActionState();
}
