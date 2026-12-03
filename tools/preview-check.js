import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {selectSegment,suggestSegment} from '../core/segment.js';
import {createPracticeRun,replaySegmentRound,practiceRecord,reviewPractice,PRACTICE_ROUNDS} from '../core/practice.js';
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
  segment(){
    const seg=selectSegment(chart,5,32);
    assert.equal(seg.notes.length,16);
    assert.equal(seg.ghosts.length,1,'起点前压过来的长音应作为可见幽灵');
    assert.ok(seg.notes.some(n=>n.tick===30&&n.reachesEnd),'tick30 长音延续到终点');
    assert.throws(()=>selectSegment(chart,7,8),/至少要有一个/,'空段拒绝开始');
    assert.throws(()=>selectSegment(chart,32,32),/起点 < 终点/);
    const short=selectSegment(chart,20,32);
    assert.equal(short.notes.length,7);
    assert.ok(!short.notes.some(n=>n.tick>=32),'终点不包含');
    const suggested=suggestSegment(chart);
    assert.ok(suggested.startTick<suggested.endTick);
  },
  practice(){
    const seg=selectSegment(chart,5,32);
    const ideal=idealEvents(seg);
    const perfectRound=replaySegmentRound(seg,ideal);
    assert.equal(perfectRound.summary.perfect,seg.notes.length);
    assert.equal(perfectRound.summary.miss,0);
    assert.equal(perfectRound.summary.accuracy,1);
    // 段内长音延到终点：不松手上到终点即按起音判定结清，其余音符漏拍。
    const endHold=seg.notes.find(n=>n.tick===30);
    const held=replaySegmentRound(seg,[{type:'down',lane:endHold.lane,time:endHold.start}]);
    assert.equal(held.state.judgments[endHold.id].result,'perfect');
    assert.equal(held.summary.miss,seg.notes.length-1);
    // 短音判定窗被本轮终点截断：终点仍漏的短音计未击。
    const fast=compileChart({tempo:[{tick:0,bpm:220}],notes:[{tick:7,lane:0}]});
    const fastSeg=selectSegment(fast,0,8);
    assert.ok(fastSeg.notes[0].start+120>fastSeg.duration);
    assert.equal(replaySegmentRound(fastSeg,[]).summary.miss,1);
    // 一次画面停顿越过两个边界：单次 advanceTo 结清三轮。
    const stall=createPracticeRun(seg,PRACTICE_ROUNDS);
    stall.advanceTo(PRACTICE_ROUNDS*seg.duration+500);
    assert.equal(stall.finished,true);
    assert.deepEqual(stall.entries.map(e=>e.index),[0,1,2]);
    assert.ok(stall.entries.every(e=>e.summary.miss===seg.notes.length));
    // 上一轮按住的物理键状态不进入新一轮；新一轮的新 down 正常判定。
    const keys=createPracticeRun(seg,3);
    const insideHold=seg.notes.find(n=>n.tick===19);
    keys.strike(0,'down',insideHold.start);
    keys.advanceTo(seg.duration);
    assert.ok(keys.round.held.every(v=>v===false));
    const nextNote=seg.notes.find(n=>n.tick===8&&n.lane===0);
    keys.strike(0,'down',seg.duration+nextNote.start);
    assert.equal(keys.currentIndex,1);
    assert.equal(keys.round.judgments[nextNote.id].result,'perfect');
    // 记录打包→重开复算，选段/速度/轮次/每轮判分原样。
    const record=practiceRecord({chart:demo,segment:seg,rate:0.75,entries:[0,1,2].map(i=>{
      const replayed=replaySegmentRound(seg,ideal);
      return {index:i,events:ideal,summary:replayed.summary,breaks:replayed.breaks};
    })});
    const review=reviewPractice(JSON.parse(JSON.stringify(record)));
    assert.equal(review.rate,0.75);
    assert.equal(review.reviews.length,3);
    assert.ok(review.reviews.every(r=>r.ok&&r.summary.perfect===seg.notes.length));
    // 坏记录：轮号不连续 + 按键越过自身终点，仍可审阅并说明坏轮。
    const bad=JSON.parse(JSON.stringify(record));
    bad.rounds=[bad.rounds[0],bad.rounds[2]];
    bad.rounds[1].events.push({time:seg.duration+999,lane:0,type:'down'});
    const badReview=reviewPractice(bad);
    assert.ok(badReview.structureIssues.some(i=>i.code==='gap-index'));
    assert.ok(badReview.reviews[1].issues.some(i=>i.code==='beyond-end'));
    assert.ok(badReview.reviews[1].summary&&badReview.reviews[1].state);
    // 进行中保存的已完成轮次（只有第 1 轮）是合法部分记录。
    const partial=practiceRecord({chart:demo,segment:seg,rate:1,entries:[{index:0,events:ideal,summary:perfectRound.summary,breaks:perfectRound.breaks}]});
    const partialReview=reviewPractice(partial);
    assert.equal(partialReview.reviews.length,1);
    assert.equal(partialReview.structureIssues.length,0);
    // 完整赛段原回放合同继续成立。
    assert.equal(run(all).perfect,demo.notes.length);
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
