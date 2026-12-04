import {colors, lanes} from '../core/lanes.js';
export function drawTrack(canvas, round, time) {
  const ctx = canvas.getContext('2d');
  const {width, height} = canvas;
  const slot = width / 4, gate = height - 58;
  const duo = round.players > 1;
  ctx.fillStyle = '#121522';
  ctx.fillRect(0, 0, width, height);
  for (let lane = 0; lane < 4; lane++) {
    const lit = duo
      ? round.relay.held.some(bank => bank[lane] && bank[lane].up === null)
      : round.held[lane];
    ctx.fillStyle = lit ? '#293854' : '#1c2234';
    ctx.fillRect(lane * slot + 2, 0, slot - 4, height);
    ctx.fillStyle = colors[lane];
    ctx.fillRect(lane * slot + 8, gate, slot - 16, 4);
    ctx.font = '20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(lanes[lane], slot * (lane + .5), height - 20);
  }
  for (const n of round.chart.notes) {
    const y = gate - (n.start - time) * 0.27;
    const tail = gate - (n.end - time) * 0.27;
    const settled = round.judgments[n.id];
    const finished = settled && settled.result !== 'holding';
    if (y < -20 || tail > height || finished) continue;
    ctx.fillStyle = colors[n.lane];
    ctx.fillRect(n.lane * slot + 18, tail - 5, slot - 36, Math.max(12, y - tail + 12));
    // 起始归属标记：操作人 1 的音符描一条浅色边。
    if (duo && n.owner === 1) {
      ctx.strokeStyle = '#ff9ba9';
      ctx.lineWidth = 2;
      ctx.strokeRect(n.lane * slot + 18, tail - 5, slot - 36, Math.max(12, y - tail + 12));
    }
  }
}
