import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {applyStrike,newRound} from '../core/round.js';
import {advance} from '../core/advance.js';
export function takeSession(chart, rate) {
  const clock=beginClock(performance.now(),1300,rate);
  const round=newRound(chart), events=[];
  return {round,events,finished:false,
    time:()=>chartTime(clock,performance.now()),
    get paused(){return clock.paused !== null;},
    togglePause(){
      if (clock.paused !== null) resumeClock(clock,performance.now());
      else {
        const wall=performance.now();
        const time=chartTime(clock,wall);
        round.held.forEach((held,lane)=>{if (held) this.add('up',lane,time);});
        pauseClock(clock,wall);
      }
    },
    add(type,lane,time=this.time()){
      if (this.finished || this.paused || time < -1000 || time > chart.end+500 || events.length>=4096) return;
      const event={time:Math.max(time,round.time),lane,type};
      events.push(event);
      applyStrike(round,event,events.length-1);
      return;
    },
    frame(){
      if (this.paused || this.finished) return;
      advance(round,Math.max(round.time,Math.min(this.time(),chart.end+500)));
      this.finished=round.time >= chart.end+500;
    }};
}
