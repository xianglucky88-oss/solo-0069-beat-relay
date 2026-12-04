import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {runCalibrationCheck} from './calibration-check.js';
const chart=compileChart(demo);
const all=idealEvents(chart), duration=chart.end;
const run=events=>score(replay({version:1,chart:demo,events}));
const scenarios={
  chart(){assert(demo.tempo.length===3 && duration>5000);assert.throws(()=>compileChart({...demo,notes:[demo.notes[0],demo.notes[0]]}));},
  play(){const s=run(all);assert.equal(s.perfect,demo.notes.length);assert.equal(s.miss,0);},
  hold(){const note=chart.notes.find(n=>n.hold);const release=all.find(e=>e.type==='up'&&e.lane===note.lane&&e.time===note.end);const changed=all.map(e=>e===release?{...e,time:note.start+5}:e).sort((a,b)=>a.time-b.time);assert.equal(run(changed).miss,1);},
  guide(){assert.equal(guideNotes(chart).length,chart.notes.length);assert(guideNotes(chart).some(n=>n.duration>200));},
  pause(){const clock=beginClock(100,1300,.5);pauseClock(clock,2700);assert.equal(chartTime(clock,3000),0);resumeClock(clock,3500);assert.equal(chartTime(clock,3700),100);},
  replay(){assert.deepEqual(run(all),run(JSON.parse(JSON.stringify(all))));assert.throws(()=>run([all[3],all[0]]));assert.equal(run([]).miss,chart.notes.length);},
  calibration(){runCalibrationCheck();},
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
