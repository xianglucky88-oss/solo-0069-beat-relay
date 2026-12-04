import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {applyStrike,newRound} from '../core/round.js';
import {advance} from '../core/advance.js';
import {calibrateTime,normalizeCalibration} from '../core/calibration.js';

export function takeSession(chart, rate, calibrationInput = null) {
  const clock=beginClock(performance.now(),1300,rate);
  const round=newRound(chart), events=[];
  const calibration=calibrationInput ? normalizeCalibration(calibrationInput) : null;
  const rawTime=()=>chartTime(clock,performance.now());
  const judgedTime=(raw=rawTime())=>calibration ? calibrateTime(calibration,raw) : raw;
  return {round,events,finished:false,calibration,
    rawTime,
    time:()=>judgedTime(),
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
    add(type,lane,raw=rawTime(),wallTime=performance.now()){
      if (this.finished || this.paused || !Number.isFinite(raw) || raw < -1000 || raw > chart.end+500 || events.length>=4096) return;
      const effective=Math.max(judgedTime(raw),round.time);
      const stored={time:raw,physicalAt:wallTime,lane,type};
      const judgedEvent={...stored,time:effective};
      applyStrike(round,judgedEvent);
      stored.judgedTime=effective;
      events.push(stored);
    },
    frame(){
      if (this.paused || this.finished) return;
      const raw=rawTime();
      const target=Math.max(round.time,Math.min(judgedTime(raw),chart.end+500));
      advance(round,target);
      this.finished=round.time >= chart.end+500;
    }};
}
