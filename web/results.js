import {score} from '../core/score.js';
import {phraseScores} from '../core/phrase-score.js';
export function showResults(panel, round) {
  const s=score(round);
  panel.querySelector('strong').textContent=s.total.toLocaleString();
  panel.querySelector('output').textContent=`精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 误击 ${s.strays} · 最长连段 ${s.best}`;
  panel.querySelector('small').textContent=phraseScores(round).map(p=>`${p.index+1}段 ${p.nailed}/${p.count}`).join('　');
}
