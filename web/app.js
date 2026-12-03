import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {newRound} from '../core/round.js';
import {takeSession} from './session.js';
import {drawTrack} from './track.js';
import {showResults} from './results.js';
import {bindKeys} from './keys.js';
import {playGuide,stopGuide} from './guide-player.js';
import {readHistory,saveHistory} from './history-file.js';
import {showStatus} from './status.js';
import {readChart} from './chart-file.js';
import {readSettings,renderKeepList,composePractice,saveLesson,openLesson,buildLessonRecord,gradeLesson} from './practice.js';
import {practiceChart} from '../core/practice.js';
const $=id=>document.getElementById(id);
let raw=demo, chart=compileChart(raw), session, history, load=0;
// 练习态：activeChart 为当前要打的谱（普通谱或两轨练习谱），lastPlan 供冲突时沿用。
let activeChart=chart, practicePlan=null, practiceRaw=null, lastPlan=null, lessonEvents=null;
const rate=()=>Number($('speed').value);
function idle(round=newRound(activeChart)){ drawTrack($('track'),round,0); showResults($('results'),round); }
function setHistory(value){ history=value; $('save').disabled=!value; }
function endSession(){ session=undefined; $('pause').disabled=true; $('pause').textContent='暂停'; }
renderKeepList($('practice').querySelector('[data-keep-list]'), chart);
$('start').onclick=()=>{ ++load; stopGuide(); setHistory(null); session=takeSession(activeChart,rate()); $('pause').disabled=false; $('pause').textContent='暂停'; };
$('guide').onclick=()=>{ if(session && !session.finished){ $('state').textContent='本回合结束后可以试听。'; return; } playGuide(activeChart,rate()).catch(e=>$('state').textContent=e.message); };
$('pause').onclick=()=>{ if(!session || session.finished) return; session.togglePause(); $('pause').textContent=session.paused?'继续':'暂停'; };
$('save').onclick=()=>saveHistory(history);
$('chart').onchange=async e=>{
  const id=++load;
  try { const input=await readChart(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); raw=input.raw; chart=input.chart; activeChart=chart; practicePlan=null; lessonEvents=null;
    renderKeepList($('practice').querySelector('[data-keep-list]'), chart);
    $('save-lesson').disabled=true; $('use-last').disabled=!lastPlan;
    setHistory(null); idle(); $('state').textContent='已载入谱面'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};
$('replay').onchange=async e=>{
  const id=++load;
  try { const input=await readHistory(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); setHistory(input.history); idle(input.round); $('state').textContent='已复算回放'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};

// 老师生成两轨练习；必保冲突时展示可复现限制，仍可沿用上次练习。
$('make-practice').onclick=()=>{
  const form=$('practice');
  let settings;
  try { settings=readSettings(chart, form); } catch(error){ $('practice-state').textContent=error.message; return; }
  if(settings.lanes.length!==2){ $('practice-state').textContent='请恰好勾选两条可及轨。'; return; }
  const outcome=composePractice(chart, settings);
  if(!outcome.ok){
    const c=outcome.restriction.conflicts.map(x=>`原音#${x.noteId} 与 #${x.otherId} 冲突（${x.reason}）`).join('；');
    const v=outcome.restriction.phraseViolations.map(x=>`乐句${x.phraseIndex+1} 必保音覆盖不到`).join('；');
    $('practice-state').textContent=`必保条件冲突：${[c,v].filter(Boolean).join('；')}。可点“沿用上次练习”。`;
    $('use-last').disabled=!lastPlan;
    return;
  }
  lastPlan=outcome.plan; practicePlan=outcome.plan; practiceRaw=raw; lessonEvents=null;
  activeChart=outcome.practice; endSession(); setHistory(null); idle();
  $('use-last').disabled=false; $('save-lesson').disabled=true;
  const kept=outcome.plan.objectives.kept, special=outcome.plan.objectives.specialKept;
  const drops=outcome.plan.dropped.map(d=>`#${d.noteId}(${d.primaryReason})`).join('、');
  $('practice-state').textContent=`练习已生成：保留 ${kept} 音（整拍/变速长音 ${special}），删除 ${drops || '无'}。`;
};
$('use-last').onclick=()=>{
  if(!lastPlan) return;
  practicePlan=lastPlan; practiceRaw=raw; lessonEvents=null;
  activeChart=practiceChart(chart,lastPlan); endSession(); idle();
  $('practice-state').textContent='已沿用上一次可行练习。';
};
$('lesson-file').onchange=async e=>{
  const file=e.target.files[0]; if(!file) return;
  try {
    const outcome=await openLesson(file);
    if(!outcome.ok){ $('practice-state').textContent=`课记录被拒绝：${outcome.reason}`; return; }
    const lines=outcome.report.phrases.map(p=>
      `乐句${p.phraseIndex+1}：命中 ${p.hits.length}/${p.originalCount}（掌握率 ${(p.mastery*100).toFixed(0)}%），漏击 ${p.missedOriginal.map(x=>'#'+x.noteId).join('、')||'无'}，未出题 ${p.notAsked.map(x=>'#'+x.noteId).join('、')||'无'}`);
    $('practice-state').textContent=`复核通过。${lines.join('　')}`;
  } catch(error){ $('practice-state').textContent=error.message; }
};
bindKeys((type,lane)=>session?.add(type,lane));
window.addEventListener('blur',()=>{if(session && !session.paused && !session.finished) $('pause').click();});
idle();
function frame(){
  if(session && !session.finished){
    session.frame(); drawTrack($('track'),session.round,session.round.time);
    showResults($('results'),session.round); showStatus($('state'),session);
    if(session.finished){
      $('pause').disabled=true;
      if(practicePlan){
        // 练习回合：按原谱乐句出课记录；普通回放/旧算法不用于练习谱。
        lessonEvents=session.events;
        const report=gradeLesson(chart,practicePlan,lessonEvents);
        $('save').disabled=true;
        $('save-lesson').disabled=false;
        $('practice-state').textContent=report.phrases.map(p=>
          `乐句${p.phraseIndex+1} 掌握率 ${(p.mastery*100).toFixed(0)}%（命中 ${p.hits.length}/${p.originalCount}）`).join('　');
      } else {
        setHistory({version:1,chart:raw,events:session.events});
      }
    }
  }
  requestAnimationFrame(frame);
}
$('save-lesson').onclick=async()=>{
  if(!practicePlan||!lessonEvents) return;
  const record=await buildLessonRecord(practiceRaw,chart,practicePlan,lessonEvents,{createdByApp:true});
  await saveLesson(record);
};
requestAnimationFrame(frame);
