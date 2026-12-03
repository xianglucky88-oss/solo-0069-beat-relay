import {colors, lanes} from '../core/lanes.js';

const judgmentColors = {
  perfect: '#58ead0',
  good: '#8fb7ff',
  edge: '#f8cf72',
  miss: '#ff9ba9',
  holding: '#aaa2ff',
};

function paintLanes(ctx, canvas, round) {
  const {width, height} = canvas;
  const slot = width / 4;
  const gate = height - 58;
  ctx.fillStyle = '#121522';
  ctx.fillRect(0, 0, width, height);
  for (let lane = 0; lane < 4; lane++) {
    ctx.fillStyle = round.held?.[lane] ? '#293854' : '#1c2234';
    ctx.fillRect(lane * slot + 2, 0, slot - 4, height);
    ctx.fillStyle = colors[lane];
    ctx.fillRect(lane * slot + 8, gate, slot - 16, 4);
    ctx.font = '20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(lanes[lane], slot * (lane + 0.5), height - 20);
  }
  return {slot, gate};
}

function paintNote(ctx, n, time, slot, gate, alpha = 1) {
  const y = gate - (n.start - time) * 0.27;
  const tail = gate - (n.end - time) * 0.27;
  if (y < -20 || tail > ctx.canvas.height) return false;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors[n.lane];
  ctx.fillRect(n.lane * slot + 18, tail - 5, slot - 36, Math.max(12, y - tail + 12));
  ctx.globalAlpha = 1;
  return true;
}

export function drawTrack(canvas, round, time) {
  const ctx = canvas.getContext('2d');
  const {slot, gate} = paintLanes(ctx, canvas, round);
  for (const n of round.chart.notes) {
    const judged = round.judgments[n.id]?.result;
    if (['perfect', 'good', 'edge', 'miss'].includes(judged)) continue;
    paintNote(ctx, n, time, slot, gate);
  }
  // 起点前压过来的长音：可见、暗淡，本轮无需接键。
  for (const n of round.chart.ghosts ?? []) paintNote(ctx, n, time, slot, gate, 0.28);
}

/**
 * 复盘总览：固定在段首时间轴，把每颗段内音符按复算判定着色标记，
 * 跨起点长音仍以暗色画出。
 */
export function drawReviewTrack(canvas, segment, state) {
  const ctx = canvas.getContext('2d');
  const {slot, gate} = paintLanes(ctx, canvas, {held: [false, false, false, false]});
  // 复盘总览把整段压进可视高度，保证每颗音符的判定标记都看得到。
  const scale = Math.min(0.27, (gate - 26) / Math.max(segment.duration, 1));
  const xy = (t) => gate - t * scale;
  for (const n of segment.ghosts) {
    const y = xy(n.start), tail = xy(n.end);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = colors[n.lane];
    ctx.fillRect(n.lane * slot + 18, tail - 5, slot - 36, Math.max(12, y - tail + 12));
    ctx.globalAlpha = 1;
  }
  for (const n of segment.notes) {
    const y = xy(n.start);
    const tail = xy(n.end);
    ctx.fillStyle = colors[n.lane];
    ctx.globalAlpha = 0.55;
    ctx.fillRect(n.lane * slot + 18, tail - 5, slot - 36, Math.max(12, y - tail + 12));
    ctx.globalAlpha = 1;
    const result = state?.judgments?.[n.id]?.result;
    ctx.beginPath();
    ctx.arc(slot * (n.lane + 0.5), y, 7, 0, Math.PI * 2);
    ctx.fillStyle = judgmentColors[result] ?? '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#0d0f19';
    ctx.stroke();
  }
  ctx.fillStyle = '#9aa6c8';
  ctx.font = '12px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`选段 tick ${segment.startTick}–${segment.endTick}（起点含 / 终点不含）`, 10, 18);
}
