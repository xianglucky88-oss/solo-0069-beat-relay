import {latestJudgment,resultLabels} from '../core/feedback.js';
export function showStatus(panel, session) {
  const r=session.round;
  if (session.kind === 'practice') {
    const roundNo = session.run.currentIndex + 1;
    panel.textContent = session.finished
      ? '三轮练习完成，可查看每轮准确率与断段记录。'
      : session.paused
        ? `暂停中 · 继续当前第 ${roundNo} 轮`
        : r.time < 0
          ? `选段练习倒数 ${Math.max(1, Math.ceil(-r.time / 1000))}`
          : `第 ${roundNo}/${session.run.roundCount} 轮 · 连段 ${r.combo}`;
  } else {
    panel.textContent=session.finished ? '回合结束' : session.paused ? '暂停中' :
      r.time<0 ? `预备 ${Math.ceil(-r.time/1000)}` : `连段 ${r.combo}`;
  }
  for(const [lane,button] of [...document.querySelectorAll('[data-lane]')].entries()) {
    const note=latestJudgment(r,lane);
    button.querySelector('span').textContent=note ? resultLabels[r.judgments[note.id].result] : '';
  }
}
