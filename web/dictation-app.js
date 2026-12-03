// 四轨节奏听写模式的浏览器交互层：制题参数、试听次数、拍格填答、
// 提交判定、多写/漏写定位、提交记录导入导出与未提交草稿恢复。
// 原打拍模式仍由 web/app.js 驱动，本模块只负责听写面板与模式切换。

import {
  gradeDictation, buildGrid, normalizeConfig,
  createDictationRecord, parseDictationRecord,
  createDictationDraft, parseDictationDraft,
  CELL_PRESETS, UPBEAT_OPTIONS, LISTEN_OPTIONS,
} from '../core/dictation.js';
import {compileChart} from '../core/chart.js';
import {tickAtTime} from '../core/tempo.js';
import {lanes, colors} from '../core/lanes.js';
import {dictationDemo} from '../core/dictation-demo.js';
import {readChart} from './chart-file.js';
import {stopGuide} from './guide-player.js';
import {DictationPlayer} from './dictation-player.js';
import {DictationGrid} from './dictation-grid.js';

const $ = id => document.getElementById(id);
const DRAFT_KEY = 'beat-relay:dictation-draft:v1';
const RECORD_KEY = 'beat-relay:dictation-record:v1';

let dictRaw = null;
let dictChart = null;
let session = null; // {config, answers, listens, phase, result, selectedId, cursor}
let uid = 0;
let auditionActive = false;
const player = new DictationPlayer();
let grid = null;

function stateText(text) { $('dict-audio-state').textContent = text; }

function readControlConfig() {
  const tracks = [...document.querySelectorAll('#dict-tracks input:checked')]
    .map(input => Number(input.value)).sort((a, b) => a - b);
  return normalizeConfig({
    upbeat: Number($('dict-upbeat').value),
    cellTicks: Number($('dict-grid').value),
    tracks,
    maxListen: Number($('dict-maxlisten').value),
  });
}

function syncControls(config) {
  $('dict-upbeat').value = String(config.upbeat);
  $('dict-grid').value = String(config.cellTicks);
  $('dict-maxlisten').value = String(config.maxListen);
  document.querySelectorAll('#dict-tracks input').forEach(input => {
    input.checked = config.tracks.includes(Number(input.value));
  });
}

function lockAuthor(locked) {
  for (const id of ['dict-chart', 'dict-demo', 'dict-upbeat', 'dict-grid', 'dict-maxlisten']) {
    $(id).disabled = locked;
  }
  document.querySelectorAll('#dict-tracks input').forEach(input => { input.disabled = locked; });
}

function updateListenLabel() {
  const max = session ? session.config.maxListen : Number($('dict-maxlisten').value);
  const used = session ? session.listens : 0;
  $('dict-listen-count').textContent = `有效试听 ${used} / ${max} 次`;
}

function updateButtons() {
  $('dict-start').disabled = !dictChart || !!session;
  $('dict-reset').disabled = !session;
  $('dict-submit').disabled = !session || session.phase !== 'edit';
  $('dict-clear').disabled = !session || session.phase !== 'edit' || session.answers.length === 0;
  $('dict-delete-selected').disabled = !session || session.phase !== 'edit' || !session.selectedId;
  $('dict-listen').disabled = !session || session.phase !== 'edit' || session.listens >= session.config.maxListen;
  const review = !!session && session.phase === 'review';
  $('dict-play-source').hidden = !review;
  $('dict-stop-source').hidden = !review;
  $('dict-save-record').hidden = !review;
  $('dict-stop-listen').disabled = !auditionActive;
  updateListenLabel();
}

function render() {
  if (!grid) return;
  const cfg = session ? session.config : safeControlConfig();
  let view;
  if (dictChart && cfg) {
    const g = buildGrid(dictChart, cfg);
    view = {
      mode: session?.phase === 'review' ? 'review' : 'edit',
      lanes: cfg.tracks,
      grid: g,
      items: session?.answers ?? [],
      selectedId: session?.selectedId ?? null,
      cursor: session?.cursor ?? null,
      result: session?.result ?? null,
      showAnswer: $('dict-show-answer').checked,
      focus: session?.focus ?? null,
    };
    $('dict-grid-meta').textContent =
      `弱起 ${cfg.upbeat} 拍（格位 0–${g.upbeatCells} 连续接入第一完整小节） · 拍格 ${cfg.cellTicks} tick/格 · 共 ${g.cellCount} 格`;
  } else {
    view = {
      mode: 'edit', lanes: [0, 1, 2, 3],
      grid: {cellCount: 32, upbeatCells: 0, barCells: 4, barlines: [4, 8, 12, 16, 20, 24, 28]},
      items: [], selectedId: null, cursor: null, result: null, showAnswer: false, focus: null,
    };
    $('dict-grid-meta').textContent = '载入源谱后在此拍格上填答。';
  }
  grid.setView(view);
  updateButtons();
}

function safeControlConfig() {
  try { return readControlConfig(); } catch { return null; }
}

// ---------- 草稿 / 已提交记录 ----------

function saveDraft() {
  if (!session || session.phase !== 'edit' || !dictRaw) return;
  try {
    const draft = createDictationDraft({
      chart: dictRaw, config: session.config,
      answers: session.answers, listens: session.listens,
    });
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch { /* 存储不可用时不阻断作答 */ }
}

function rememberSubmitted(record) {
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
  try { localStorage.setItem(RECORD_KEY, JSON.stringify(record)); } catch { /* 忽略 */ }
  $('dict-last-record').hidden = false;
}

function downloadJson(obj, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj)], {type: 'application/json'}));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function checkDraft() {
  let rawText;
  try { rawText = localStorage.getItem(DRAFT_KEY); } catch { return; }
  if (!rawText) return;
  try {
    const d = parseDictationDraft(JSON.parse(rawText));
    $('draft-summary').textContent =
      `弱起 ${d.config.upbeat} 拍 · 拍格 ${d.config.cellTicks} tick/格 · 听写轨 ${d.config.tracks.map(l => lanes[l]).join('/')} · 填答 ${d.answers.length} 个 · 已有效试听 ${d.listens}/${d.config.maxListen} 次`;
    $('dict-draft-banner').hidden = false;
    $('draft-restore').onclick = () => restoreDraft(d);
    $('draft-discard').onclick = () => {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
      $('dict-draft-banner').hidden = true;
    };
  } catch {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* 忽略 */ }
  }
}

function restoreDraft(d) {
  player.stop();
  auditionActive = false;
  dictRaw = d.draft.chart;
  dictChart = d.chart;
  syncControls(d.config);
  lockAuthor(true);
  session = {config: d.config, answers: d.answers.map(a => ({...a})), listens: d.listens,
    phase: 'edit', result: null, selectedId: null, cursor: null, focus: null};
  $('dict-draft-banner').hidden = true;
  $('dict-result').innerHTML = '';
  $('dict-show-answer').checked = false;
  render();
  saveDraft();
  stateText('已恢复未提交草稿：只带回你的填答与设置，标准答案未显示。');
}

function openRecord(loaded) {
  const {record, chart, config, answers, listens, result} = loaded;
  player.stop();
  auditionActive = false;
  dictRaw = record.chart;
  dictChart = chart;
  syncControls(config);
  lockAuthor(true);
  session = {config, answers: answers.map(a => ({...a})), listens, phase: 'review',
    result, selectedId: null, cursor: null, focus: null};
  $('dict-draft-banner').hidden = true;
  $('dict-show-answer').checked = true;
  renderResult(result);
  render();
  stateText(`已打开提交记录：所听谱 ${record.chart.notes.length} 个音符，有效试听 ${listens}/${config.maxListen} 次；可播放原声并点击格位在声音与答案间定位。`);
}

// ---------- 结果面板 ----------

const STATUS_LABEL = {
  exact: '完全对应',
  tolerant: '起音相差一格',
  denied: '短答未得长音尾分',
  near: '尾点相差一格',
  off: '尾点偏差',
};

function locateButton(lane, cell, label) {
  return `<button type="button" class="locate-btn" data-locate="1" data-lane="${lane}" data-cell="${cell}">${label}</button>`;
}

function renderResult(result) {
  const c = result.counts;
  const meta = result.config;
  const missingRows = result.missing.map(m =>
    locateButton(m.lane, m.s,
      `<span class="badge badge-miss">漏写</span> ${lanes[m.lane]} 轨 · 起格 ${m.s} · 止格 ${m.e}${m.long ? ' · 长音' : ' · 短音'}`)).join('');
  const extraRows = result.extras.map(a =>
    locateButton(a.lane, a.s,
      `<span class="badge badge-extra">多写</span> ${lanes[a.lane]} 轨 · 格 ${a.s}${a.e > a.s ? `–${a.e}` : ''} · ${a.kind === 'long' ? '长音' : '短键'}`)).join('');
  const pairRows = result.pairs.map(p => {
    let label = STATUS_LABEL.exact;
    let cls = 'pair-exact';
    if (p.tailState === 'denied') { label = STATUS_LABEL.denied; cls = 'pair-warn'; }
    else if (p.startError === 1) { label = STATUS_LABEL.tolerant; cls = 'pair-warn'; }
    else if (p.tailState === 'near') { label = STATUS_LABEL.near; cls = 'pair-warn'; }
    else if (p.tailState === 'off' || p.endError > 0) { label = STATUS_LABEL.off; cls = 'pair-warn'; }
    return `<li>${locateButton(p.key.lane, p.key.s,
      `<span class="badge ${cls}">${label}</span> ${lanes[p.key.lane]} 轨 · 起差 ${p.startError} 格 · 止差 ${p.endError} 格`)}`;
  }).join('');
  $('dict-result').innerHTML = `
    <div class="score-line"><strong>${result.score.total}</strong><span>听写综合分（满分 100）</span></div>
    <p class="result-counts">配对 <b>${c.pairs}/${c.keys}</b> · 精准 <b>${c.exact}</b> · 起音差一格 <b>${c.startTolerant}</b> ·
      多写 <b class="text-extra">${c.extras}</b> · 漏写 <b class="text-miss">${c.missing}</b></p>
    <p class="result-meta">弱起 ${meta.upbeat} 拍（${result.grid.upbeatCells} 格） · 拍格 ${result.grid.cellTicks} tick/格 ·
      长音尾：满分 ${c.tailFull} / 差一格 ${c.tailNear} / 短答被拒 ${c.tailDenied}</p>
    <p class="result-meta">起音得分 ${result.score.onsetEarned}/${result.score.onsetMax}；长音尾得分 ${result.score.tailEarned}/${result.score.tailMax}；
      召回 ${Math.round(result.score.recall * 100)}% · 精确 ${Math.round(result.score.precision * 100)}%</p>
    <div class="locate-columns">
      <div><h4>漏写（${c.missing}，点击定位）</h4><ul class="locate-list">${missingRows || '<li class="muted">无</li>'}</ul></div>
      <div><h4>多写（${c.extras}，点击定位）</h4><ul class="locate-list">${extraRows || '<li class="muted">无</li>'}</ul></div>
    </div>
    <details open><summary>配对明细（${c.pairs}）</summary><ul class="locate-list pair-list">${pairRows || '<li class="muted">无</li>'}</ul></details>`;
}

// ---------- 原声定位播放 ----------

function playSourceAt(tick) {
  if (!session || !dictChart) return;
  player.stop();
  $('dict-stop-source').disabled = false;
  player.play(dictChart, {
    fromTick: Math.max(0, tick), countIn: false,
    onTick: ms => {
      if (!session) return;
      const cell = tickAtTime(dictChart.tempo, ms) / session.config.cellTicks;
      grid.setPlayCell(cell);
    },
    onEnd: () => { grid.setPlayCell(null); $('dict-stop-source').disabled = true; },
  }).catch(error => stateText(error.message));
}

function locateAndPlay(lane, cell) {
  $('dict-show-answer').checked = true;
  render();
  grid.setFocus({lane, cell});
  playSourceAt(cell * session.config.cellTicks);
}

// ---------- 会话动作 ----------

function startSession() {
  if (!dictChart) { stateText('请先载入源谱或点击「载入示例听写题」。'); return; }
  let config;
  try { config = readControlConfig(); } catch (error) { stateText(error.message); return; }
  player.stop();
  auditionActive = false;
  session = {config, answers: [], listens: 0, phase: 'edit', result: null,
    selectedId: null, cursor: null, focus: null};
  $('dict-result').innerHTML = '';
  $('dict-show-answer').checked = false;
  lockAuthor(true);
  render();
  saveDraft();
  stateText(`听写开始：可试听至多 ${config.maxListen} 次；试听只有入拍提示与各轨声音，之后在拍格上放短键或拉结束点。`);
}

function resetAuthor() {
  player.stop();
  auditionActive = false;
  session = null;
  $('dict-result').innerHTML = '';
  $('dict-show-answer').checked = false;
  lockAuthor(false);
  render();
  stateText('已返回制题：可更换源谱、弱起拍数、拍格、听写轨或试听上限。');
}

async function listenOnce() {
  if (!session || session.phase !== 'edit') return;
  if (session.listens >= session.config.maxListen) { stateText('试听次数已用完。'); return; }
  session.listens += 1;
  updateListenLabel();
  $('dict-listen').disabled = session.listens >= session.config.maxListen;
  saveDraft();
  auditionActive = true;
  $('dict-stop-listen').disabled = false;
  stateText('试听中：入拍提示后是完整源谱（含留白与不考声部的原速长音），画面不显示音符位置。');
  try {
    await player.play(dictChart, {
      fromTick: 0, countIn: true, onTick: () => {},
      onEnd: () => {
        auditionActive = false;
        $('dict-stop-listen').disabled = true;
        if (session?.phase === 'edit') stateText('试听结束，请在同一拍格上填答；允许空拍。');
      },
    });
  } catch (error) {
    auditionActive = false;
    $('dict-stop-listen').disabled = true;
    stateText(error.message);
  }
}

function commitItem(item) {
  if (!session || session.phase !== 'edit') return;
  if (session.answers.some(a => a.lane === item.lane && a.id !== item.id &&
      Math.max(a.s, item.s) <= Math.min(a.e, item.e))) {
    stateText('同一轨的填答不能重叠，请换一个格位或先删除旧音符。');
    return;
  }
  item.id = `ans-${++uid}-${Math.random().toString(36).slice(2, 7)}`;
  item.seq = session.answers.length;
  session.answers.push(item);
  session.selectedId = item.id;
  afterAnswersChanged();
}

function resizeEnd(id, endCell) {
  if (!session || session.phase !== 'edit') return;
  const answer = session.answers.find(a => a.id === id);
  if (!answer) return;
  const end = Math.max(answer.s, endCell);
  if (session.answers.some(a => a.id !== id && a.lane === answer.lane &&
      Math.max(a.s, answer.s) <= Math.min(a.e, end))) {
    stateText('拉长后的结束点会与同轨填答重叠。');
    return;
  }
  answer.e = end;
  answer.long = end > answer.s;
  answer.kind = end > answer.s ? 'long' : 'short';
  afterAnswersChanged();
}

function deleteItem(id) {
  if (!session || session.phase !== 'edit') return;
  session.answers = session.answers.filter(a => a.id !== id);
  if (session.selectedId === id) session.selectedId = null;
  afterAnswersChanged();
}

function clearAnswers() {
  if (!session || session.phase !== 'edit') return;
  session.answers = [];
  session.selectedId = null;
  afterAnswersChanged();
  stateText('已清空全部填答。');
}

function afterAnswersChanged() {
  saveDraft();
  render();
}

function submitAnswers() {
  if (!session || session.phase !== 'edit') return;
  let result;
  try {
    result = gradeDictation({chart: dictChart, config: session.config, answers: session.answers});
  } catch (error) { stateText(error.message); return; }
  session.result = result;
  session.phase = 'review';
  session.selectedId = null;
  player.stop();
  auditionActive = false;
  $('dict-stop-listen').disabled = true;
  $('dict-show-answer').checked = true;
  renderResult(result);
  render();
  const record = createDictationRecord({
    chart: dictRaw, config: session.config,
    answers: session.answers, listens: session.listens, result,
  });
  rememberSubmitted(record);
  stateText(`提交完成：配对 ${result.counts.pairs}/${result.counts.keys}，多写 ${result.counts.extras}，漏写 ${result.counts.missing}；可点列表定位、播放原声对照或保存记录。`);
}

function saveRecordFile() {
  if (!session?.result) return;
  const record = createDictationRecord({
    chart: dictRaw, config: session.config,
    answers: session.answers, listens: session.listens, result: session.result,
  });
  rememberSubmitted(record);
  downloadJson(record, 'dictation-record.json');
  stateText('听写记录已保存：包含所听谱、有效试听次数、填答与弱起位置，可随时导入复盘。');
}

async function importRecord(file) {
  if (!file) return;
  if (file.size > 512000) { stateText('请选择 512 KB 以内的听写记录。'); return; }
  try {
    const data = JSON.parse(await file.text());
    openRecord(parseDictationRecord(data));
  } catch (error) { stateText(error.message); }
}

function openLastRecord() {
  let text;
  try { text = localStorage.getItem(RECORD_KEY); } catch { return; }
  if (!text) return;
  try { openRecord(parseDictationRecord(JSON.parse(text))); }
  catch (error) { stateText(error.message); }
}

// ---------- 模式切换与键盘 ----------

function setMode(mode) {
  document.body.dataset.mode = mode;
  $('relay-panel').hidden = mode !== 'relay';
  $('dictation-panel').hidden = mode !== 'dict';
  $('mode-relay').setAttribute('aria-pressed', String(mode === 'relay'));
  $('mode-dict').setAttribute('aria-pressed', String(mode === 'dict'));
  if (mode === 'dict') {
    stopGuide();
    render();
  } else {
    player.stop();
    auditionActive = false;
    $('dict-stop-listen').disabled = true;
    grid?.setPlayCell(null);
  }
}

function bindKeyboard() {
  window.addEventListener('keydown', event => {
    if (document.body.dataset.mode !== 'dict' || !session) return;
    const target = event.target;
    if (target && target.matches?.('input,select,textarea')) return;
    if (session.phase === 'review') return;
    const code = event.code;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code)) {
      event.preventDefault();
      const g = buildGrid(dictChart, session.config);
      const current = session.cursor ?? {lane: session.config.tracks[0], cell: 0};
      let {lane, cell} = current;
      const index = session.config.tracks.indexOf(lane);
      if (code === 'ArrowLeft') cell = Math.max(0, cell - 1);
      if (code === 'ArrowRight') cell = Math.min(g.cellCount - 1, cell + 1);
      if (code === 'ArrowUp') lane = session.config.tracks[Math.max(0, index - 1)];
      if (code === 'ArrowDown') lane = session.config.tracks[Math.min(session.config.tracks.length - 1, index + 1)];
      session.cursor = {lane, cell};
      render();
      return;
    }
    const keyLane = lanes.indexOf(code.replace(/^Key/, ''));
    if (keyLane >= 0 && /^Key[DFJK]$/.test(code)) {
      if (!session.config.tracks.includes(keyLane)) { stateText(`${lanes[keyLane]} 轨未参与本次听写。`); return; }
      event.preventDefault();
      const cell = (session.cursor ?? {cell: 0}).cell;
      const existing = session.answers.find(a => a.lane === keyLane && cell >= a.s && cell <= a.e);
      session.cursor = {lane: keyLane, cell};
      if (existing) deleteItem(existing.id);
      else commitItem({lane: keyLane, s: cell, e: cell, kind: 'short'});
      return;
    }
    if (code === 'Delete' || code === 'Backspace') {
      if (session.selectedId) { event.preventDefault(); deleteItem(session.selectedId); }
    } else if (code === 'Escape') {
      session.selectedId = null;
      render();
    }
  });
}

// ---------- 初始化 ----------

export function initDictation() {
  // 填充实参控件。
  for (const value of UPBEAT_OPTIONS) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = value === 0 ? '无弱起' : `${value} 拍弱起`;
    $('dict-upbeat').append(option);
  }
  $('dict-upbeat').value = '0';
  for (const preset of CELL_PRESETS) {
    const option = document.createElement('option');
    option.value = String(preset.cellTicks);
    option.textContent = preset.label;
    $('dict-grid').append(option);
  }
  $('dict-grid').value = '2';
  for (const value of LISTEN_OPTIONS) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = `最多 ${value} 次试听`;
    $('dict-maxlisten').append(option);
  }
  $('dict-maxlisten').value = '3';

  const trackField = $('dict-tracks');
  for (let lane = 0; lane < 4; lane++) {
    const label = document.createElement('label');
    label.className = 'track-pick';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = String(lane);
    checkbox.checked = true;
    const dot = document.createElement('span');
    dot.className = 'track-dot';
    dot.style.background = colors[lane];
    const name = document.createElement('span');
    name.textContent = `${lanes[lane]} 轨`;
    label.append(checkbox, dot, name);
    trackField.append(label);
  }
  trackField.addEventListener('change', event => {
    const checked = [...trackField.querySelectorAll('input:checked')];
    if (!checked.length) { event.target.checked = true; stateText('至少选择一个参与听写的轨。'); }
    if (!session) render();
  });
  for (const id of ['dict-upbeat', 'dict-grid', 'dict-maxlisten']) {
    $(id).addEventListener('change', () => { if (!session) render(); });
  }

  grid = new DictationGrid($('dict-canvas'), $('dict-grid-scroll'), {
    onCommit: commitItem,
    onResizeEnd: resizeEnd,
    onSelect: id => { if (session?.phase === 'edit') { session.selectedId = id; render(); } },
    onDelete: deleteItem,
    onLocate: ({lane, cell}) => { if (session?.phase === 'review') locateAndPlay(lane, cell); },
  });

  $('mode-relay').addEventListener('click', () => setMode('relay'));
  $('mode-dict').addEventListener('click', () => setMode('dict'));
  $('dict-start').addEventListener('click', startSession);
  $('dict-reset').addEventListener('click', resetAuthor);
  $('dict-listen').addEventListener('click', listenOnce);
  $('dict-stop-listen').addEventListener('click', () => {
    auditionActive = false;
    player.stop();
    $('dict-stop-listen').disabled = true;
    stateText('已停止试听（本次仍计为一次有效试听）。');
  });
  $('dict-clear').addEventListener('click', clearAnswers);
  $('dict-delete-selected').addEventListener('click', () => {
    if (session?.selectedId) deleteItem(session.selectedId);
  });
  $('dict-submit').addEventListener('click', submitAnswers);
  $('dict-save-record').addEventListener('click', saveRecordFile);
  $('dict-play-source').addEventListener('click', () => playSourceAt(0));
  $('dict-stop-source').addEventListener('click', () => {
    player.stop();
    grid.setPlayCell(null);
    $('dict-stop-source').disabled = true;
  });
  $('dict-show-answer').addEventListener('change', render);

  $('dict-demo').addEventListener('click', () => {
    try {
      dictRaw = dictationDemo.chart;
      dictChart = compileChart(dictationDemo.chart);
      syncControls(dictationDemo.config);
      session = null;
      lockAuthor(false);
      render();
      stateText('已载入内置示例听写题（1 拍弱起 · 八分拍格 · D/F/J 三轨 · 上限 3 次）。可调整参数后点「开始听写」；K 轨伴奏在试听中照常出现。');
    } catch (error) { stateText(error.message); }
  });

  $('dict-chart').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const input = await readChart(file);
      dictRaw = input.raw;
      dictChart = input.chart;
      session = null;
      lockAuthor(false);
      $('dict-draft-banner').hidden = true;
      render();
      stateText(`已载入源谱：${dictRaw.notes.length} 个音符、${dictRaw.tempo.length} 段速度。请指定弱起、拍格与听写轨后开始。`);
    } catch (error) { stateText(error.message); }
    event.target.value = '';
  });

  $('dict-record').addEventListener('change', async event => {
    await importRecord(event.target.files[0]);
    event.target.value = '';
  });
  $('dict-last-record').addEventListener('click', openLastRecord);

  $('dict-result').addEventListener('click', event => {
    const button = event.target.closest?.('[data-locate]');
    if (!button || !session || session.phase !== 'review') return;
    locateAndPlay(Number(button.dataset.lane), Number(button.dataset.cell));
  });

  bindKeyboard();
  document.body.dataset.mode = 'relay';
  checkDraft();
  try { $('dict-last-record').hidden = !localStorage.getItem(RECORD_KEY); } catch { $('dict-last-record').hidden = true; }
  render();
}
