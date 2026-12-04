import {score} from '../core/score.js';
import {practiceScore} from '../core/practice-score.js';
import {phraseScores} from '../core/phrase-score.js';
export function showResults(panel, round) {
  const practice = round.practice === true || round.judgments.some(j => j?.result === 'unverifiable');
  const s = practice ? practiceScore(round) : score(round);
  panel.querySelector('strong').textContent=s.total.toLocaleString();
  const tail = practice
    ? `精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 无法核验 ${s.unverifiable} · 误击 ${s.strays} · 最长连段 ${s.best}`
    : `精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 误击 ${s.strays} · 最长连段 ${s.best}`;
  panel.querySelector('output').textContent=tail;
  panel.querySelector('small').textContent=phraseScores(round).map(p=>`${p.index+1}段 ${p.nailed}/${p.count}`).join('　');
}
