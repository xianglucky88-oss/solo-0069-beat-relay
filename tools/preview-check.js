import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {dictationDemo} from '../core/dictation-demo.js';
import {gradeDictation,buildGrid,answerKey,matchLanePairing,
  createDictationRecord,parseDictationRecord,createDictationDraft,parseDictationDraft,
  normalizeConfig} from '../core/dictation.js';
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
  dictation(){
    const dChart=compileChart(dictationDemo.chart);
    const cfg=normalizeConfig(dictationDemo.config);
    assert.deepEqual(cfg.tracks,[0,1,2]);
    assert.throws(()=>normalizeConfig({upbeat:99}));
    assert.throws(()=>normalizeConfig({tracks:[]}));
    assert.throws(()=>normalizeConfig({maxListen:4}));
    // 弱起格位与第一完整小节前后接续：弱起 1 拍=4 tick，八分格每格 2 tick -> 2 格；
    // 每小节 16 tick=8 格，小节线格位连续递增。
    const grid=buildGrid(dChart,cfg);
    assert.equal(grid.upbeatCells,2);
    assert.equal(grid.barCells,8);
    assert.deepEqual(grid.barlines,[2,10,18,26,34]);
    assert.equal(grid.cellTick(2),4);
    // 答案只取参与轨；跨变速长音的起止格由各自起止 tick 吸附，互不连累。
    const keys=answerKey(dChart,cfg,grid);
    assert.equal(keys.length,dictationDemo.chart.notes.filter(n=>cfg.tracks.includes(n.lane)).length);
    assert.equal(keys.some(k=>k.lane===3),false);
    const cross=keys.find(k=>k.tick===40&&k.lane===0);
    assert.ok(cross&&cross.long&&cross.s===20&&cross.e===25);
    // 试听合同：guideNotes 与谱面音符一一对应同序，覆盖全部四轨；
    // 不考的 K 轨长音（含 tick0 的弱起长音）保留原速与原长时值，留白即无声。
    const heard=guideNotes(dChart);
    assert.equal(heard.length,dChart.notes.length);
    dChart.notes.forEach((n,i)=>{
      assert.equal(heard[i].onset,n.start);
      assert.ok(Math.abs(heard[i].duration-(n.hold?n.end-n.start:78))<1e-6);
    });
    const kLong=dChart.notes.filter(n=>n.lane===3&&n.hold>0);
    assert.equal(kLong.length,6);
    assert.ok(kLong.every(n=>n.end-n.start>100));
    const kPickup=dChart.notes.find(n=>n.lane===3&&n.tick===0);
    const kPickupGuide=heard[dChart.notes.indexOf(kPickup)];
    assert.equal(kPickupGuide.duration,450);
    // 满分填答：一一对应、全部精确、长音尾分满分。
    const perfect=keys.map(k=>({lane:k.lane,s:k.s,e:k.e,kind:k.long?'long':'short'}));
    const full=gradeDictation({chart:dChart,config:cfg,answers:perfect});
    assert.equal(full.counts.keys,47);
    assert.equal(full.counts.pairs,47);
    assert.equal(full.counts.missing,0);
    assert.equal(full.counts.extras,0);
    assert.equal(full.counts.exact,47);
    assert.equal(full.counts.tailFull,12);
    assert.equal(full.score.total,100);
    // 空答：全部漏写且可定位到轨与格。
    const empty=gradeDictation({chart:dChart,config:cfg,answers:[]});
    assert.equal(empty.counts.missing,47);
    assert.ok(empty.missing.every(m=>Number.isInteger(m.lane)&&Number.isInteger(m.s)));
    // 三阶段配对：最大基数 + 一格容差 + 误差最小 + 顺序优先（直接构造单轨情形）。
    const K=(i,s,e=s,long=e>s)=>({id:`k${i}`,noteId:i,lane:0,s,e,long});
    const A=(j,s,e=s)=>({id:`a${j}`,seq:j,lane:0,s,e,long:e>s,kind:e>s?'long':'short'});
    const tol=matchLanePairing([K(0,0),K(1,1),K(2,2)],[A(0,0),A(1,1)]);
    assert.equal(tol.pairs.length,2);
    const tieKey=matchLanePairing([K(0,4),K(1,6)],[A(0,5)]);
    assert.equal(tieKey.pairs[0].key.id,'k0');
    const tieInput=matchLanePairing([K(0,5)],[A(0,6),A(1,4)]);
    assert.equal(tieInput.pairs[0].answer.id,'a0');
    const endCost=matchLanePairing([K(0,0,8,true),K(1,1,1)],[A(0,1,1),A(1,0,8)]);
    assert.deepEqual(endCost.pairs.map(p=>[p.key.id,p.answer.id]),[['k0','a1'],['k1','a0']]);
    // 一次完整提交中的漏写/多写定位与一格容差。
    const mutated=perfect.map(a=>({...a}));
    mutated.shift();                       // 删掉 L0@0 的答案 -> 该答案漏写
    mutated[0].s+=1; mutated[0].e+=1;      // 一个短音起格偏移一格 -> 仍配对
    mutated.push({lane:3,s:0,e:4,kind:'long'}); // 不考轨上的多写
    mutated.push({lane:0,s:99,e:99,kind:'short'}); // 远离任何答案的多写
    const graded=gradeDictation({chart:dChart,config:cfg,answers:mutated});
    assert.equal(graded.counts.pairs,46);
    assert.equal(graded.counts.missing,1);
    assert.equal(graded.counts.extras,2);
    assert.deepEqual(graded.missing.map(m=>[m.lane,m.s]),[[0,0]]);
    assert.deepEqual(graded.extras.map(e=>[e.lane,e.s]),[[0,99],[3,0]]);
    assert.equal(graded.counts.startTolerant,1);
    // 短答对长音：起音可配对，但不得长音尾分。
    const longKey=keys.find(k=>k.long&&k.lane===0);
    const shortOnLong=keys.map(k=>k.id===longKey.id?{lane:0,s:k.s,e:k.s,kind:'short'}
      :{lane:k.lane,s:k.s,e:k.e,kind:k.long?'long':'short'});
    const denied=gradeDictation({chart:dChart,config:cfg,answers:shortOnLong});
    const dp=denied.pairs.find(p=>p.key.id===longKey.id);
    assert.equal(dp.startError,0);
    assert.equal(dp.tailState,'denied');
    assert.equal(dp.tailCredit,0);
    assert.equal(denied.counts.tailDenied,1);
    // 跨轨不能得分：四轨都考时，把 K 轨答案放到 D 轨，K 全漏、D 出现多写。
    const cfg4={...cfg,tracks:[0,1,2,3]};
    const keys4=answerKey(dChart,cfg4);
    const wrongLane=keys4.filter(k=>k.lane===3)
      .map(k=>({lane:0,s:k.s,e:k.e,kind:k.long?'long':'short'}));
    const crossLane=gradeDictation({chart:dChart,config:cfg4,answers:wrongLane});
    assert.equal(crossLane.counts.keys,53);
    assert.equal(crossLane.missing.filter(m=>m.lane===3).length,6);
    assert.ok(crossLane.extras.some(e=>e.lane===0));
    assert.equal(crossLane.pairs.some(p=>p.key.lane===3),false);
    // 已提交记录带出所听谱、有效试听次数、填答与弱起位置，重开可复算。
    const record=createDictationRecord({chart:dictationDemo.chart,config:cfg,answers:perfect,listens:3});
    assert.equal(record.kind,'beat-relay-dictation-record');
    assert.equal(record.listens,3);
    assert.equal(record.config.upbeat,1);
    assert.equal(record.chart.notes.length,53);
    const reopened=parseDictationRecord(JSON.parse(JSON.stringify(record)));
    assert.equal(reopened.result.score.total,100);
    assert.equal(reopened.listens,3);
    assert.throws(()=>parseDictationRecord({kind:'nope',version:1}));
    // 未提交草稿可恢复填答，但合同层面不含任何判定答案。
    const draft=createDictationDraft({chart:dictationDemo.chart,config:cfg,answers:perfect.slice(0,3),listens:1});
    const restored=parseDictationDraft(JSON.parse(JSON.stringify(draft)));
    assert.equal(restored.answers.length,3);
    assert.equal(restored.listens,1);
    assert.throws(()=>parseDictationDraft({...draft,result:{}}));
    assert.throws(()=>parseDictationDraft({...draft,pairs:[]}));
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
