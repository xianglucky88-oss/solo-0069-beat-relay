import {latestJudgment,resultLabels} from '../core/feedback.js';
export function showStatus(panel, session) {
  const r=session.round;
  panel.textContent=session.finished ? '回合结束' : session.paused ? '暂停中' :
    r.time<0 ? `预备 ${Math.ceil(-r.time/1000)}` : `连段 ${r.combo}`;
  for(const [lane,button] of [...document.querySelectorAll('[data-lane]')].entries()) {
    const note=latestJudgment(r,lane);
    button.querySelector('span').textContent=note ? resultLabels[r.judgments[note.id].result] : '';
  }
}
