import {resultLabels} from '../core/feedback.js';
import {drawReviewTrack} from './track.js';
import {lanes} from '../core/lanes.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function accuracyText(summary) {
  return `${(summary.accuracy * 100).toFixed(1)}%`;
}

function beatText(tick) {
  return Number.isInteger(tick) ? `第 ${(tick / 4).toFixed(2)} 拍（tick ${tick}）` : `tick ${tick}`;
}

/** 选段输入下方的实时说明。 */
export function renderSegmentInfo(root, segment, rate, error = null) {
  root.replaceChildren();
  if (error) {
    root.append(el('span', 'seg-error', error.message ?? String(error)));
    return;
  }
  const seconds = (segment.duration / 1000 / rate).toFixed(2);
  const carry = segment.ghosts.length;
  root.append(el('span', 'seg-ok',
    `tick ${segment.startTick}–${segment.endTick}（${(segment.startTick / 4).toFixed(2)}–${(segment.endTick / 4).toFixed(2)} 拍）· ` +
    `段内起音 ${segment.notes.length} 个 · 本轮时长约 ${seconds} 秒（${rate}×）` +
    (carry ? ` · 跨起点长音 ${carry} 个（仅可见，无需接键）` : '')));
}

function breakItem(item) {
  const li = el('li', `break-item break-${item.kind}`);
  if (item.kind === 'stray') {
    li.textContent = `${lanes[item.lane]} 轨误击 @ ${(item.time / 1000).toFixed(2)}s，连段中断`;
  } else {
    li.textContent = `${lanes[item.lane]} 轨漏拍 · ${beatText(item.tick)} · @ ${(item.time / 1000).toFixed(2)}s，连段中断`;
  }
  return li;
}

function roundCard(entry) {
  const card = el('article', 'pr-card');
  const head = el('header', 'pr-card-head');
  head.append(el('strong', 'pr-round-name', `第 ${entry.index + 1} 轮`));
  head.append(el('span', 'pr-acc', accuracyText(entry.summary)));
  card.append(head);
  const s = entry.summary;
  card.append(el('div', 'pr-counts',
    `精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 误击 ${s.strays} · 最长连段 ${s.best}`));
  const breaks = entry.breaks ?? [];
  const details = el('details', 'pr-breaks');
  details.append(el('summary', null, breaks.length ? `断段记录（${breaks.length}）` : '断段记录（无）'));
  if (breaks.length) {
    const ul = el('ul', 'break-list');
    for (const item of breaks) ul.append(breakItem(item));
    details.append(ul);
  }
  card.append(details);
  return card;
}

/** 三轮进度：已完成轮次出完整卡片；进行中的轮次给占位卡。 */
export function renderPracticeProgress(root, run) {
  root.replaceChildren();
  const wrap = el('div', 'pr-cards');
  for (const entry of run.entries) wrap.append(roundCard(entry));
  if (!run.finished) {
    const current = el('article', 'pr-card pr-current');
    const head = el('header', 'pr-card-head');
    head.append(el('strong', 'pr-round-name', `第 ${run.currentIndex + 1} 轮（进行中）`));
    current.append(head);
    current.append(el('div', 'pr-counts', '判分随演奏实时更新在右侧结果面板'));
    wrap.append(current);
  } else {
    const banner = el('div', 'pr-done', '三轮练习已完成，可保存练习记录。');
    root.append(banner);
  }
  root.append(wrap);
}

function issueList(issues) {
  const box = el('div', 'review-issues');
  for (const issue of issues) box.append(el('p', 'review-issue', `⚠ ${issue.message}`));
  return box;
}

function reviewRoundDetail(review, segment, canvas) {
  const detail = el('div', 'review-detail');
  if (!review.replay || !review.summary) {
    detail.append(issueList(review.issues));
    detail.append(el('p', null, '该轮无法复算，但记录已保留在上方轮次列表中。'));
    return detail;
  }
  const s = review.summary;
  const head = el('div', 'review-round-head');
  head.append(el('strong', null, `第 ${review.index + 1} 轮`));
  head.append(el('span', 'pr-acc', accuracyText(s)));
  detail.append(head);
  detail.append(el('div', 'pr-counts',
    `精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 误击 ${s.strays} · 最长连段 ${s.best}`));
  if (review.issues.length) detail.append(issueList(review.issues));

  const breaks = review.breaks ?? [];
  const bdetails = el('details', 'pr-breaks');
  bdetails.append(el('summary', null, breaks.length ? `断段记录（${breaks.length}）` : '断段记录（无）'));
  if (breaks.length) {
    const ul = el('ul', 'break-list');
    for (const item of breaks) ul.append(breakItem(item));
    bdetails.append(ul);
  }
  detail.append(bdetails);

  const tableWrap = el('div', 'review-table-wrap');
  const table = el('table', 'review-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const name of ['拍点', '轨道', '类型', '判定', '偏移 ms']) hr.append(el('th', null, name));
  thead.append(hr);
  table.append(thead);
  const tbody = el('tbody');
  for (const note of review.replay.state ? review.replay.state.chart.notes : []) {
    const judgment = review.state.judgments[note.id];
    const tr = el('tr', judgment?.result === 'miss' ? 'row-miss' : null);
    tr.append(el('td', null, String(note.tick)));
    tr.append(el('td', null, lanes[note.lane]));
    tr.append(el('td', null, note.hold ? `长音 ${note.hold}` : '短音'));
    tr.append(el('td', `judgment-${judgment?.result ?? 'none'}`,
      resultLabels[judgment?.result] ?? '未判'));
    tr.append(el('td', null, judgment?.offset == null ? '—' : String(Math.round(judgment.offset))));
    tbody.append(tr);
  }
  table.append(tbody);
  tableWrap.append(table);
  detail.append(tableWrap);

  if (canvas) drawReviewTrack(canvas, segment, review.state);
  return detail;
}

/** 渲染一份已打开的练习记录复盘；canvas 显示所选轮的判定总览。 */
export function renderPracticeReview(root, review, canvas) {
  root.replaceChildren();
  const header = el('div', 'review-header');
  header.append(el('strong', null, '练习记录复盘'));
  header.append(el('div', 'review-meta',
    `选段 tick ${review.segment.startTick}–${review.segment.endTick} · 速度 ${review.rate}× · ` +
    `记录 ${review.reviews.length} 轮 / 设定 ${review.roundCount} 轮`));
  root.append(header);

  if (review.structureIssues.length) root.append(issueList(review.structureIssues));

  const tabs = el('div', 'review-tabs');
  const details = el('div', 'review-details');
  review.reviews.forEach((item) => {
    const tab = el('button', 'review-tab' + (item.ok ? '' : ' tab-bad'), `第 ${item.index + 1} 轮${item.ok ? '' : ' · 坏轮'}`);
    tab.type = 'button';
    tab.addEventListener('click', () => {
      for (const t of tabs.children) t.classList.remove('active');
      tab.classList.add('active');
      details.replaceChildren(reviewRoundDetail(item, review.segment, canvas));
    });
    tabs.append(tab);
  });
  if (tabs.firstChild) tabs.firstChild.classList.add('active');
  root.append(tabs);
  const first = review.reviews[0];
  details.append(reviewRoundDetail(first, review.segment, canvas));
  root.append(details);
}
