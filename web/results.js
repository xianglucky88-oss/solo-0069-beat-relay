import {score} from '../core/score.js';
import {phraseScores} from '../core/phrase-score.js';
export function showResults(panel, round) {
  const s = score(round);
  panel.querySelector('strong').textContent = s.total.toLocaleString();
  panel.querySelector('output').textContent =
    `精准 ${s.perfect} · 良好 ${s.good} · 擦边 ${s.edge} · 漏拍 ${s.miss} · 误击 ${s.strays} · 断段 ${s.breaks} · 最长连段 ${s.best}`;
  const players = s.players
    ? s.players.map((p, i) => `操作人${i + 1}：${p.total}（精${p.perfect}/良${p.good}/擦${p.edge}/漏${p.miss}）`).join('　')
    : '';
  panel.querySelector('.players').textContent = players;
  panel.querySelector('small').textContent = phraseScores(round).map(p => `${p.index + 1}段 ${p.nailed}/${p.count}`).join('　');
}
