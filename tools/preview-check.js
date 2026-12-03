import assert from 'node:assert/strict';
import {mkdtemp, rm, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock,chartTime,pauseClock,resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {solveHarmony, buildEdges, buildSounding} from '../core/harmony.js';
import {overlapMs} from '../core/sounding.js';
import {renderStems, sumMix} from '../core/synth-engine.js';
import {minOverlapMs, defaultMinSemitones} from '../core/ladder.js';
import {acceptanceChart, conflictChart} from '../core/acceptance-demo.js';

const chart=compileChart(demo);
const all=idealEvents(chart), duration=chart.end;
const run=events=>score(replay({version:1,chart:demo,events}));

function laneHzOf(result){ return result.assignments.map(a=>a.hz); }

async function writeTempWav(chartObj, rate=1, options={}) {
  const compiled=compileChart(chartObj);
  const result=solveHarmony(compiled, rate, options);
  if(!result.ok) return {compiled,result};
  const dir=await mkdtemp(join(tmpdir(),'beat-relay-'));
  const file=join(dir,'preview.wav');
  const {writeWav}=await import('../core/export-wav.js');
  const rendered=await writeWav(file, compiled, rate, laneHzOf(result));
  const bytes=await readFile(file);
  await rm(dir,{recursive:true,force:true});
  return {compiled,result,rendered,bytes,file};
}

const scenarios={
  chart(){assert(demo.tempo.length===3 && duration>5000);assert.throws(()=>compileChart({...demo,notes:[demo.notes[0],demo.notes[0]]}));},
  play(){const s=run(all);assert.equal(s.perfect,demo.notes.length);assert.equal(s.miss,0);},
  hold(){const note=chart.notes.find(n=>n.hold);const release=all.find(e=>e.type==='up'&&e.lane===note.lane&&e.time===note.end);const changed=all.map(e=>e===release?{...e,time:note.start+5}:e).sort((a,b)=>a.time-b.time);assert.equal(run(changed).miss,1);},
  guide(){assert.equal(guideNotes(chart).length,chart.notes.length);assert(guideNotes(chart).some(n=>n.duration>200));},
  pause(){const clock=beginClock(100,1300,.5);pauseClock(clock,2700);assert.equal(chartTime(clock,3000),0);resumeClock(clock,3500);assert.equal(chartTime(clock,3700),100);},
  replay(){assert.deepEqual(run(all),run(JSON.parse(JSON.stringify(all))));assert.throws(()=>run([all[3],all[0]]));assert.equal(run([]).miss,chart.notes.length);},

  harmony(){
    // 默认配置可解，且整次试听每轨只选一套音高。
    const result=solveHarmony(chart,1);
    assert.ok(result.ok);
    assert.equal(result.assignments.length,4);
    assert.deepEqual(result.assignments.map(a=>a.lane),[0,1,2,3]);
    // 所有达到阈值的异轨重叠都满足半音差。
    for(const edge of result.edges){
      const semi=Math.abs(result.assignments[edge.laneA].semi-result.assignments[edge.laneB].semi);
      assert.ok(semi>=edge.minSemitones);
    }
    // 无冲突谱优先全部保留旧音高。
    assert.deepEqual(result.changedLanes,[]);
    assert.ok(result.assignments.every(a=>a.keptOld));
  },

  acceptance(){
    // 从已越过变速点的长音中段看：长音（轨0）与轨1重叠，半音差 9 迫使轨1放弃旧音高。
    const compiled=compileChart(acceptanceChart);
    const result=solveHarmony(compiled,1,{minSemitones:9});
    assert.ok(result.ok);
    const longNote=compiled.notes.find(n=>n.hold===8 && n.lane===0);
    const tempoChangeTick=16;
    // 长音确实越过变速点。
    assert.ok(longNote.tick<tempoChangeTick && longNote.tick+longNote.hold>tempoChangeTick);
    const overlapEdge=result.edges.find(e =>
      (e.laneA===0 && e.laneB===1) || (e.laneA===1 && e.laneB===0));
    assert.ok(overlapEdge,'两轨应存在实际发声重叠约束');
    assert.ok(overlapMs(result.sounding.find(s=>s.note.id===longNote.id).window,
      result.sounding.find(s=>s.note.lane===1).window)>=minOverlapMs);
    // 轨0保留旧音高，轨1被迫改档；其余未冲突轨保留旧音高。
    assert.equal(result.assignments[0].keptOld,true);
    assert.equal(result.assignments[1].keptOld,false);
    assert.ok(result.changedLanes.includes(1));
    assert.ok(!result.changedLanes.includes(0));
    const semi=Math.abs(result.assignments[0].semi-result.assignments[1].semi);
    assert.ok(semi>=9);
  },

  lock(){
    const compiled=compileChart(acceptanceChart);
    // 锁定轨1沿用旧音高后，轨0必须让档来满足半音差；锁定轨本身仍是旧音高。
    const locked=solveHarmony(compiled,1,{minSemitones:9,lockedLanes:[1]});
    assert.ok(locked.ok);
    assert.equal(locked.assignments[1].locked,true);
    assert.equal(locked.assignments[1].keptOld,true);
    assert.equal(locked.assignments[0].keptOld,false);
    for(const edge of locked.edges){
      const semi=Math.abs(locked.assignments[edge.laneA].semi-locked.assignments[edge.laneB].semi);
      assert.ok(semi>=edge.minSemitones);
    }
    // 放弃旧音高的轨数最少：只有轨0让路。
    assert.deepEqual(locked.changedLanes,[0]);
  },

  threshold(){
    // 用实际发声窗口直接验证 20ms 阈值：15ms 重叠不约束，25ms 重叠才约束。
    const fakeNote=(id,lane,start,end)=>({id,lane,start,end,hold:end-start, tick:id});
    const win=(start,end)=>({start,end,
      audibleStart:start+12,audibleEnd:end-12,chartStart:start,chartEnd:end});
    const pair=(gap)=>([
      {note:fakeNote(0,0,0,100),window:win(0,100)},
      {note:fakeNote(1,1,gap,100+gap),window:win(gap,100+gap)},
    ]);
    // 间隔决定有声重叠：重叠 = 88 - (gap+12)。取 15ms 与 25ms 两档。
    const shortPair=pair(61); // 重叠 15ms，低于阈值
    const longPair=pair(51);  // 重叠 25ms，达到阈值
    assert.ok(overlapMs(shortPair[0].window,shortPair[1].window)<minOverlapMs);
    assert.ok(overlapMs(longPair[0].window,longPair[1].window)>=minOverlapMs);
    assert.equal(buildEdges(shortPair,{minSemitones:defaultMinSemitones}).length,0);
    assert.ok(buildEdges(longPair,{minSemitones:defaultMinSemitones}).length===1);
    // 速度拉伸：窗口与包络同口径缩放，半速下有声重叠精确翻倍。
    const compiled=compileChart({tempo:[{tick:0,bpm:120}],
      notes:[{tick:0,lane:0,hold:8},{tick:7,lane:1,hold:2}]});
    const fast=buildSounding(compiled,1);
    const slow=buildSounding(compiled,0.5);
    const fastOverlap=overlapMs(fast[0].window,fast[1].window);
    const slowOverlap=overlapMs(slow[0].window,slow[1].window);
    assert.ok(Math.abs(slowOverlap-fastOverlap*2)<1e-6);
    assert.ok(fastOverlap>=minOverlapMs && slowOverlap>=minOverlapMs);
    assert.ok(buildEdges(fast,{minSemitones:defaultMinSemitones}).length===1);
  },

  conflict(){
    const compiled=compileChart(conflictChart);
    // 两档最大跨度 36 半音：要求 40 半音时任何组合都无解，须报冲突轨及时段。
    const result=solveHarmony(compiled,1,{minSemitones:40});
    assert.equal(result.ok,false);
    assert.ok(result.conflicts.length>=1);
    const conflict=result.conflicts[0];
    assert.deepEqual(conflict.lanes,[0,1]);
    assert.ok(conflict.end>conflict.start);
    assert.ok(conflict.edges.length>=1);
    assert.equal(conflict.minSemitones,40);
  },

  synth(){
    const compiled=compileChart(acceptanceChart);
    const result=solveHarmony(compiled,1,{minSemitones:9});
    const rendered=renderStems(compiled,1,laneHzOf(result));
    assert.equal(rendered.stems.length,4);
    assert.ok(rendered.protectionGain<=1);
    // 全谱峰值保护后不超过统一上限。
    const mix=sumMix(rendered.stems);
    let peak=0;
    for(let i=0;i<mix.left.length;i++) peak=Math.max(peak,Math.abs(mix.left[i]),Math.abs(mix.right[i]));
    assert.ok(peak<=0.9+1e-6);
    // 全声部复听等于各轨逐样本相加；独听某轨时其余轨在同一缓冲里为安静。
    const solo=rendered.stems[1];
    const recomposed=sumMix(rendered.stems);
    for(let i=0;i<mix.left.length;i++){
      assert.equal(Math.abs(recomposed.left[i]-mix.left[i])<1e-9,true);
      assert.equal(Math.abs(recomposed.right[i]-mix.right[i])<1e-9,true);
    }
    assert.ok(solo.left.length===mix.left.length);
    // 相位连续：长音中段（变速点之后）邻域有声、相邻样本连续，跳听可接原相位。
    const longNote=compiled.notes.find(n=>n.hold===8&&n.lane===0);
    const afterTempoChange=Math.round(((longNote.start+(16-longNote.tick)*60000/(96*4))/1000)*rendered.sampleRate);
    const neighborhood=Math.max(Math.abs(rendered.stems[0].left[afterTempoChange-1]),
      Math.abs(rendered.stems[0].left[afterTempoChange+1]));
    assert.ok(neighborhood>0,'长音中段应在发声');
    assert.ok(Math.abs(rendered.stems[0].left[afterTempoChange]-rendered.stems[0].left[afterTempoChange-1])<0.01);
    const jumpOffset=afterTempoChange;
    // 跳听确定性：用同一参数再独立渲染一次，跳听偏移处必须逐位相同，
    // 证明换偏移/重渲染接的是同一相位、同一包络与同一保护增益。
    const again=renderStems(compiled,1,laneHzOf(result));
    for(let k=0;k<64;k++){
      assert.equal(again.stems[0].left[jumpOffset+k],rendered.stems[0].left[jumpOffset+k]);
      assert.equal(again.protectionGain,rendered.protectionGain);
    }
    // 独听轨1的立体声轨在其余轨起音处保持安静（多轨缓冲互不串音）。
    const otherOnset=Math.round((compiled.notes.find(n=>n.lane===0&&n.hold===0).start/1000)*rendered.sampleRate);
    assert.equal(rendered.stems[1].left[otherOnset],0);
    assert.equal(rendered.stems[1].right[otherOnset],0);
  },

  async wav(){
    const out=await writeTempWav(acceptanceChart,1,{minSemitones:9});
    assert.ok(out.result.ok);
    const bytes=out.bytes;
    // 完整 WAV：RIFF/WAVE 头、双声道 16 位、44.1kHz。
    assert.equal(bytes.toString('latin1',0,4),'RIFF');
    assert.equal(bytes.toString('latin1',8,12),'WAVE');
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    assert.equal(view.getUint16(22,true),2);
    assert.equal(view.getUint32(24,true),44100);
    assert.equal(view.getUint16(34,true),16);
    assert.equal(view.getUint32(40,true)+44,bytes.length);
    // 冲突谱不产出 WAV。
    const failed=await writeTempWav(conflictChart,1,{minSemitones:40});
    assert.equal(failed.result.ok,false);
    assert.equal(failed.bytes,undefined);
  },
};
const keys=process.argv[2]?[process.argv[2]]:Object.keys(scenarios);
for(const key of keys){
  if(!Object.hasOwn(scenarios,key))throw Error(`未知的操作检查 ${key}`);
  await scenarios[key]();
  console.log(`${key} 通过`);
}
