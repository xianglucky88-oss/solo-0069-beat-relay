import {buildPractice, explainRestrictions, practiceChart} from '../core/practice.js';
import {gradeLesson, buildLessonRecord, verifyLessonRecord, ReplayRejected} from '../core/lesson.js';

// 老师侧两轨练习的表单读写与练习/课记录编排。
export function readSettings(chart, form) {
  const lanes = [...form.querySelectorAll('[data-lane-pick]:checked')].map(el => Number(el.value));
  const keepIds = [...form.querySelectorAll('[data-keep]:checked')].map(el => Number(el.value));
  return {
    lanes,
    sameMinMs: Number(form.querySelector('[data-same-min]').value),
    switchMinMs: Number(form.querySelector('[data-switch-min]').value),
    windowMs: Number(form.querySelector('[data-window]').value) * 1000,
    maxHitsPerWindow: Number(form.querySelector('[data-max-hits]').value),
    keepIds,
  };
}

export function renderKeepList(container, chart) {
  container.innerHTML = chart.notes.map((n, id) =>
    `<label><input type="checkbox" data-keep value="${id}">原音 #${id} · 轨${n.lane} · tick${n.tick}${n.hold ? ` · 长${n.hold}` : ''}</label>`
  ).join('');
}

// 生成练习；必保冲突时返回可复现限制，调用方可让老师继续沿用上次练习。
export function composePractice(chart, settings) {
  const restriction = explainRestrictions(chart, settings);
  if (!restriction.feasible) return {ok: false, restriction};
  const plan = buildPractice(chart, settings);
  return {ok: true, plan, practice: practiceChart(chart, plan), restriction};
}

export async function saveLesson(record) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], {type: 'application/json'}));
  const a = document.createElement('a');
  a.href = url; a.download = 'lesson-record.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function openLesson(file) {
  const record = JSON.parse(await file.text());
  try {
    const result = await verifyLessonRecord(record);
    return {ok: true, ...result};
  } catch (error) {
    if (error instanceof ReplayRejected) return {ok: false, reason: error.message};
    throw error;
  }
}

export {gradeLesson, buildLessonRecord};
