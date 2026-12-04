import {colors, lanes} from '../core/lanes.js';
export function drawTrack(canvas, round, time) {
  const ctx=canvas.getContext('2d');
  const {width,height}=canvas;
  const slot=width/4, gate=height-58;
  ctx.fillStyle='#121522'; ctx.fillRect(0,0,width,height);
  for (let lane=0;lane<4;lane++) {
    ctx.fillStyle=round.held[lane] ? '#293854' : '#1c2234';
    ctx.fillRect(lane*slot+2,0,slot-4,height);
    ctx.fillStyle=colors[lane]; ctx.fillRect(lane*slot+8,gate,slot-16,4);
    ctx.font='20px monospace'; ctx.textAlign='center'; ctx.fillText(lanes[lane],slot*(lane+.5),height-20);
  }
  for (const n of round.chart.notes) {
    const y=gate-(n.start-time)*0.27;
    const tail=gate-(n.end-time)*0.27;
    if (y<-20 || tail>height || ['perfect','good','edge','miss','unverifiable'].includes(round.judgments[n.id]?.result)) continue;
    ctx.fillStyle=colors[n.lane]; ctx.fillRect(n.lane*slot+18,tail-5,slot-36, Math.max(12,y-tail+12));
  }
}
