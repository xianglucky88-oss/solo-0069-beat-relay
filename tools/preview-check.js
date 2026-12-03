import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {buildPractice, explainRestrictions, practiceChart, isSpecial, spansTempoChange} from '../core/practice.js';
import {gradeLesson, buildLessonRecord, verifyLessonRecord, digest, ReplayRejected} from '../core/lesson.js';
const chart=compileChart(demo);
const all=idealEvents(chart), duration=chart.end;
const run=events=>score(replay({version:1,chart:demo,events}));

// 验收谱 A：同句里有改轨命中的跨变速长音、没按中的短音、因间隔被删的更早原音。
const chartARaw={tempo:[{tick:0,bpm:120},{tick:8,bpm:180}],
  notes:[{tick:2,lane:3},{tick:1,lane:2,hold:8},{tick:12,lane:0},{tick:15,lane:1}]};
const settingsA={lanes:[1,0],sameMinMs:200,switchMinMs:200,windowMs:60000,maxHitsPerWindow:20,keepIds:[]};
// 验收谱 B：间隔全部合规，仅由任意起点 60 秒窗口的击头上限决定取舍。
const chartBRaw={tempo:[{tick:0,bpm:60}],
  notes:[{tick:0,lane:0},{tick:1,lane:1},{tick:2,lane:0},{tick:4,lane:1},{tick:5,lane:3},{tick:6,lane:0}]};
const settingsB={lanes:[1,0],sameMinMs:200,switchMinMs:200,windowMs:60000,maxHitsPerWindow:4,keepIds:[]};
async function rehash(rec){const {digest:drop,...body}=rec;return {...rec,digest:await digest(body)};}

const scenarios={
  chart(){assert(demo.tempo.length===3 && duration>5000);assert.throws(()=>compileChart({...demo,notes:[demo.notes[0],demo.notes[0]]}));},
  play(){const s=run(all);assert.equal(s.perfect,demo.notes.length);assert.equal(s.miss,0);},
  hold(){const note=chart.notes.find(n=>n.hold);const release=all.find(e=>e.type==='up'&&e.lane===note.lane&&e.time===note.end);const changed=all.map(e=>e===release?{...e,time:note.start+5}:e).sort((a,b)=>a.time-b.time);assert.equal(run(changed).miss,1);},
  guide(){assert.equal(guideNotes(chart).length,chart.notes.length);assert(guideNotes(chart).some(n=>n.duration>200));},
  pause(){const clock=beginClock(100,1300,.5);pauseClock(clock,2700);assert.equal(chartTime(clock,3000),0);resumeClock(clock,3500);assert.equal(chartTime(clock,3700),100);},
  replay(){assert.deepEqual(run(all),run(JSON.parse(JSON.stringify(all))));assert.throws(()=>run([all[3],all[0]]));assert.equal(run([]).miss,chart.notes.length);},

  // 减负取舍：保留最多原音；整拍音/跨变速长音优先；并列按原音与可及轨给定顺序。
  practice(){
    const a=compileChart(chartARaw);
    assert.equal(spansTempoChange(a.notes[1],a.tempo),true);
    assert.equal(isSpecial(a.notes[0],a.tempo),false);
    const plan=buildPractice(a,settingsA);
    // 更早原音 n0 因长音持键封锁被删，长音（特殊音）保留并改派到可及轨。
    assert.deepEqual(plan.dropped.map(d=>d.noteId),[0]);
    assert.equal(plan.dropped[0].primaryReason,'hold');
    assert.equal(plan.dropped[0].otherId,1);
    const long=plan.kept.find(k=>k.noteId===1);
    assert.equal(long.rerouted,true);
    assert.ok(settingsA.lanes.includes(long.lane));
    // 起止拍不动：练习谱时点与原谱逐音一致。
    const pc=practiceChart(a,plan);
    for(const n of pc.notes){const src=a.notes[n.sourceId];assert.equal(n.start,src.start);assert.equal(n.end,src.end);assert.equal(n.tick,src.tick);}
    // 同轨/换轨最小间隔与持键封锁在练习谱上全部成立。
    for(let i=0;i<pc.notes.length;i++)for(let j=i+1;j<pc.notes.length;j++){
      const x=pc.notes[i],y=pc.notes[j];
      assert(!(x.start<y.end&&y.start<x.end),'持键期间两轨不得插入击头');
      const gap=Math.abs(x.start-y.start);
      assert(gap>=(x.lane===y.lane?settingsA.sameMinMs:settingsA.switchMinMs),'间隔限制');
    }
    // 60 秒窗口密度：谱 B 只保留上限数，且按原音给定顺序保前四个。
    const b=compileChart(chartBRaw);
    const planB=buildPractice(b,settingsB);
    assert.equal(planB.objectives.kept,settingsB.maxHitsPerWindow);
    assert.deepEqual(planB.kept.map(k=>k.noteId),[0,1,2,3]);
    assert.ok(planB.dropped.every(d=>d.allReasons.includes('density')));
  },

  // 必保条件冲突：给出可复现的限制（冲突双方编号与原因）。
  restrictions(){
    const a=compileChart(chartARaw);
    const info=explainRestrictions(a,{...settingsA,keepIds:[0,1]});
    assert.equal(info.feasible,false);
    assert.deepEqual(info.conflicts.map(c=>[c.noteId,c.otherId,c.reason]),[[1,0,'hold']]);
    assert.throws(()=>buildPractice(a,{...settingsA,keepIds:[0,1]}));
    // 无冲突的必保集合可以正常成稿。
    assert.equal(explainRestrictions(a,{...settingsA,keepIds:[1,2]}).feasible,true);
  },

  // 大谱可扩展且方案逐条满足硬约束，含跨 60 秒边界的滑窗密度。
  scale(){
    const big=[];
    for(let i=0;i<200;i++){const note={tick:i%256,lane:i%4};if(i%7===0)note.hold=1;big.push(note);}
    const compiled=compileChart({tempo:[{tick:0,bpm:120},{tick:128,bpm:96},{tick:200,bpm:160}],notes:big});
    const settings={lanes:[1,0],sameMinMs:120,switchMinMs:90,windowMs:60000,maxHitsPerWindow:40,keepIds:[]};
    const plan=buildPractice(compiled,settings);
    const kept=plan.kept.map(k=>({note:compiled.notes[k.noteId],lane:k.lane}));
    assert.equal(plan.objectives.kept,kept.length);
    for(let x=0;x<kept.length;x++)for(let y=x+1;y<kept.length;y++){
      const a=kept[x],b=kept[y];
      assert(!(a.note.start<b.note.end&&b.note.start<a.note.end),'持键封锁');
      const gap=Math.abs(a.note.start-b.note.start);
      assert(gap>=(a.lane===b.lane?settings.sameMinMs:settings.switchMinMs),'同/换轨间隔');
    }
    // 任意起点 60 秒滑窗都不得超过密度上限。
    for(const kn of kept){
      const c=kept.filter(o=>kn.note.start-settings.windowMs<o.note.start&&o.note.start<=kn.note.start).length;
      assert(c<=settings.maxHitsPerWindow,'60 秒滑窗密度');
    }
    for(const phrase of compiled.phrases)
      assert(phrase.ids.some(id=>plan.kept.some(k=>k.noteId===id)),'每乐句至少一音');
  },

  // 课记录：按原谱乐句分别报告命中分布、实际漏击、未出题；掌握率以原谱音符计。
  async lesson(){
    const a=compileChart(chartARaw);
    const plan=buildPractice(a,settingsA);
    const pc=practiceChart(a,plan);
    const n1=pc.notes.find(n=>n.sourceId===1),n2=pc.notes.find(n=>n.sourceId===2);
    // n1 改轨长音在派生轨命中；原轨 L2 的同刻击只算误击；n2 命中；n3 漏击。
    const events=[
      {type:'down',lane:1,time:n1.start},{type:'down',lane:2,time:n1.start},
      {type:'up',lane:2,time:n1.start+40},{type:'up',lane:1,time:n1.end},
      {type:'down',lane:1,time:n2.start},{type:'up',lane:1,time:n2.start+18},
    ].sort((x,y)=>x.time-y.time);
    const report=gradeLesson(a,plan,events);
    const p0=report.phrases[0],p1=report.phrases[1];
    assert.equal(p0.originalCount,2);
    assert.deepEqual(p0.hits.map(h=>h.noteId),[1]);
    assert.equal(p0.hits[0].rerouted,true);
    assert.deepEqual(p0.notAsked.map(x=>x.noteId),[0]);
    assert.equal(p0.mastery,0.5);
    assert.deepEqual(p1.missedOriginal.map(x=>x.noteId),[3]);
    assert.equal(p1.mastery,0.5);
    // 未出题不给掌握分也不计漏击；改派长音只按派生轨判分（L2 同刻击是误击）。
    assert.equal(report.overallMastery,0.5);
    assert.equal(report.strays,1);
  },

  // 下载记录自包含，可换机器独立重放并复核删改；冒记已删原音必须拒绝。
  async lessonReplay(){
    const a=compileChart(chartARaw);
    const plan=buildPractice(a,settingsA);
    const pc=practiceChart(a,plan);
    const n1=pc.notes.find(n=>n.sourceId===1),n2=pc.notes.find(n=>n.sourceId===2);
    const events=[
      {type:'down',lane:1,time:n1.start},{type:'up',lane:1,time:n1.end},
      {type:'down',lane:1,time:n2.start},{type:'up',lane:1,time:n2.start+18},
    ].sort((x,y)=>x.time-y.time);
    const record=await buildLessonRecord(chartARaw,a,plan,events,{teacher:'王老师'});
    // JSON 往返后仍可独立复核（不依赖任何外部默认谱）。
    const onOtherMachine=JSON.parse(JSON.stringify(record));
    const verified=await verifyLessonRecord(onOtherMachine);
    assert.equal(verified.verified,true);
    assert.equal(verified.report.overallMastery,0.5);
    // 冒记：把一个命中冒记为同句已删原音 n0，重算摘要后仍须以冒记理由拒绝。
    const spoof=structuredClone(record);
    spoof.report.phrases[0].hits.push({noteId:0,result:'perfect',rerouted:false});
    await assert.rejects(verifyLessonRecord(await rehash(spoof)),
      e=>e instanceof ReplayRejected&&e.message.includes('已删原音 #0'));
    // 删改声称被改：重建结果与记录不一致，拒绝。
    const planTamper=structuredClone(record);planTamper.plan.kept[0].lane=0;
    await assert.rejects(verifyLessonRecord(await rehash(planTamper)),
      e=>e instanceof ReplayRejected&&e.message.includes('删改不一致'));
    // 判分被改、事件被改、裸摘要失效分别拒绝。
    const gradeTamper=structuredClone(record);gradeTamper.report.overallMastery=0.99;
    await assert.rejects(verifyLessonRecord(await rehash(gradeTamper)),ReplayRejected);
    const eventTamper=structuredClone(record);eventTamper.events.push({type:'down',lane:0,time:9999});
    await assert.rejects(verifyLessonRecord(await rehash(eventTamper)),ReplayRejected);
    const bare=structuredClone(record);bare.digest='deadbeef';
    await assert.rejects(verifyLessonRecord(bare),e=>e.message.includes('摘要不一致'));
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  await scenarios[key]();
  console.log(`${key} 通过`);
}
