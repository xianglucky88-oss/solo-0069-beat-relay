import {latestJudgment, resultLabels} from '../core/feedback.js';
export function showStatus(panel, session) {
  const r = session.round;
  panel.textContent = session.finished ? '回合结束' : session.paused ? '暂停中' :
    r.time < 0 ? `预备 ${Math.ceil(-r.time / 1000)}` : `连段 ${r.combo}`;
  for (const button of document.querySelectorAll('[data-lane]')) {
    const lane = Number(button.dataset.lane);
    const note = latestJudgment(r, lane);
    const entry = note ? r.judgments[note.id] : null;
    button.querySelector('span').textContent = entry ? resultLabels[entry.result] : '';
  }
}
