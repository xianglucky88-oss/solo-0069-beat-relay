import {solveHarmony} from '../core/harmony.js';
import {createPreview} from './preview-engine.js';
import {downloadWav} from '../core/wav.js';
import {pitchLadders, noteName, defaultMinSemitones} from '../core/ladder.js';
import {lanes} from '../core/lanes.js';

const $ = id => document.getElementById(id);

export function initPreview(getChart, getRate) {
  const minSemiSelect = $('min-semi');
  const lockSelect = $('lock-lane');
  const ladderView = $('ladder-view');
  const conflictView = $('conflict-view');
  const transport = document.querySelector('.transport');
  const seek = $('pv-seek');
  const timeLabel = $('pv-time');
  const gainLabel = $('pv-gain');
  const soloRow = $('solo-row');

  for (let semi = 1; semi <= 12; semi++) {
    const option = document.createElement('option');
    option.value = String(semi);
    option.textContent = `${semi} 半音`;
    if (semi === defaultMinSemitones) option.selected = true;
    minSemiSelect.append(option);
  }
  lanes.forEach((laneName, lane) => {
    const option = document.createElement('option');
    option.value = String(lane);
    option.textContent = `轨 ${lane}（${laneName}）`;
    lockSelect.append(option);

    const solo = document.createElement('button');
    solo.dataset.solo = String(lane);
    solo.textContent = `独听轨 ${lane}`;
    soloRow.append(solo);
  });

  let preview = null;
  let raf = 0;

  function renderLadder(result) {
    ladderView.innerHTML = '';
    result.assignments.forEach(assignment => {
      const row = document.createElement('div');
      row.className = 'ladder-row';
      const title = document.createElement('strong');
      title.textContent = `轨 ${assignment.lane}（${lanes[assignment.lane]}）`;
      row.append(title);
      const list = document.createElement('ol');
      pitchLadders[assignment.lane].forEach((candidate, index) => {
        const item = document.createElement('li');
        item.textContent = `${noteName(candidate.semi)} ${candidate.hz.toFixed(1)}Hz`;
        if (index === assignment.pick) item.classList.add('chosen');
        if (index === 0 && index !== assignment.pick) item.classList.add('old');
        list.append(item);
      });
      const tag = document.createElement('span');
      tag.className = 'pitch-tag';
      if (assignment.locked) tag.textContent = '锁定·旧音高';
      else tag.textContent = assignment.keptOld ? '保留旧音高' : `改用第 ${assignment.pick + 1} 档`;
      row.append(list, tag);
      ladderView.append(row);
    });
  }

  function renderConflicts(result) {
    ladderView.innerHTML = '';
    conflictView.hidden = false;
    conflictView.textContent = result.conflicts.map(conflict =>
      `轨 ${conflict.lanes.join('、')}：渲染 ${conflict.start.toFixed(0)}–${conflict.end.toFixed(0)}ms` +
      `（谱面 ${conflict.chartStart.toFixed(0)}–${conflict.chartEnd.toFixed(0)}ms）` +
      `无法满足 ${conflict.minSemitones} 半音差。`).join('；');
  }

  function teardown() {
    cancelAnimationFrame(raf);
    preview?.dispose();
    preview = null;
    transport.hidden = true;
    conflictView.hidden = true;
    soloRow.querySelectorAll('button').forEach(button => button.classList.remove('active'));
    soloRow.querySelector('[data-solo=""]').classList.add('active');
  }

  function tick() {
    if (!preview) return;
    const ratio = preview.durationMs ? preview.time / preview.durationMs : 0;
    seek.value = String(Math.round(ratio * 1000));
    timeLabel.textContent = `${(preview.time / 1000).toFixed(2)}s / ${(preview.durationMs / 1000).toFixed(2)}s`;
    $('pv-pause').disabled = !preview.playing;
    $('pv-play').disabled = preview.playing;
    raf = requestAnimationFrame(tick);
  }

  $('build-preview').onclick = () => {
    const chart = getChart();
    const rate = getRate();
    const minSemitones = Number(minSemiSelect.value);
    const lockedLanes = lockSelect.value === '' ? [] : [Number(lockSelect.value)];
    const result = solveHarmony(chart, rate, {minSemitones, lockedLanes});
    teardown();
    if (!result.ok) {
      renderConflicts(result);
      return;
    }
    conflictView.hidden = true;
    renderLadder(result);
    preview = createPreview(chart, result.assignments.map(a => a.hz), rate);
    transport.hidden = false;
    gainLabel.textContent = `峰值保护增益 ${preview.protectionGain.toFixed(3)}`;
    preview.onChange(() => {
      if (!preview.playing) {
        seek.value = String(Math.round((preview.time / preview.durationMs) * 1000));
        timeLabel.textContent = `${(preview.time / 1000).toFixed(2)}s / ${(preview.durationMs / 1000).toFixed(2)}s`;
      }
    });
    tick();
  };

  $('pv-play').onclick = () => preview?.play();
  $('pv-pause').onclick = () => preview?.pause();
  seek.oninput = () => preview?.seek((Number(seek.value) / 1000) * preview.durationMs);
  $('pv-export').onclick = () => {
    if (preview) downloadWav(preview.mix, 'four-track-preview.wav', preview.sampleRate);
  };
  soloRow.addEventListener('click', event => {
    const button = event.target.closest('button[data-solo]');
    if (!button || !preview) return;
    soloRow.querySelectorAll('button').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    // 换独听轨从当前谱时换声：未选轨在其原本起音处保持安静，取消独听不重置谱时。
    preview.setSolo(button.dataset.solo === '' ? null : Number(button.dataset.solo));
  });

  return {teardown};
}
