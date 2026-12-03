import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {newRound} from '../core/round.js';
import {score} from '../core/score.js';
import {takeSession} from './session.js';
import {takePracticeSession} from './practice-session.js';
import {selectSegment, suggestSegment} from '../core/segment.js';
import {practiceRecord} from '../core/practice.js';
import {drawTrack} from './track.js';
import {showResults} from './results.js';
import {bindKeys} from './keys.js';
import {playGuide,stopGuide} from './guide-player.js';
import {readHistory,saveHistory} from './history-file.js';
import {readPracticeFile,downloadJson} from './practice-file.js';
import {showStatus} from './status.js';
import {readChart} from './chart-file.js';
import {renderSegmentInfo,renderPracticeProgress,renderPracticeReview} from './practice-ui.js';

const $=id=>document.getElementById(id);
let raw=demo, chart=compileChart(raw);
let controller;          // 当前游玩会话：整局 takeSession 或选段 takePracticeSession
let history;             // 已载入/刚完成的整局回放（version 1）
let practiceRenderedCount = -1;
let load=0;
const rate=()=>Number($('speed').value);

function idle(round=newRound(chart)){ drawTrack($('track'),round,0); showResults($('results'),round); }
function setHistory(value){ history=value; $('save').disabled=!value; }
function stopController(){ controller=undefined; $('pause').disabled=true; $('pause').textContent='暂停'; $('countdown').hidden=true; }
function clearPracticePanels(){
  $('practice-rounds').replaceChildren();
  $('practice-review').replaceChildren();
  $('practice-current').textContent='';
  $('practice-save').disabled=true;
  practiceRenderedCount=-1;
}
function openPracticeReview(review){
  stopController();
  stopGuide();
  setHistory(null);
  clearPracticePanels();
  renderPracticeReview($('practice-review'), review, $('track'));
  $('state').textContent='已打开练习记录复盘，可切换每轮查看判分与断段。';
}

function readSegmentInputs(){
  return selectSegment(chart, Number($('seg-start').value), Number($('seg-end').value));
}
function refreshSegmentPicker(){
  const info=$('segment-info');
  try {
    const segment=readSegmentInputs();
    renderSegmentInfo(info, segment, rate());
    $('practice-start').disabled=false;
    if(!controller) drawTrack($('track'), {chart:{notes:segment.notes, ghosts:segment.ghosts}, held:[false,false,false,false], judgments:[]}, 0);
    return segment;
  } catch(error) {
    renderSegmentInfo(info, null, rate(), error);
    $('practice-start').disabled=true;
    return null;
  }
}

$('start').onclick=()=>{
  ++load; stopGuide(); setHistory(null); clearPracticePanels();
  controller=takeSession(chart,rate());
  $('pause').disabled=false; $('pause').textContent='暂停';
};
$('practice-start').onclick=()=>{
  const segment=refreshSegmentPicker();
  if(!segment) return;
  ++load; stopGuide(); setHistory(null);
  $('practice-review').replaceChildren();
  controller=takePracticeSession(chart,segment,rate());
  practiceRenderedCount=0;
  renderPracticeProgress($('practice-rounds'), controller.run);
  $('practice-save').disabled=true;
  $('pause').disabled=false; $('pause').textContent='暂停';
};
$('guide').onclick=()=>{
  if(controller && !controller.finished){ $('state').textContent='本回合结束后可以试听。'; return; }
  playGuide(chart,rate()).catch(e=>$('state').textContent=e.message);
};
$('pause').onclick=()=>{
  if(!controller || controller.finished) return;
  controller.togglePause();
  $('pause').textContent=controller.paused?'继续':'暂停';
};
$('save').onclick=()=>saveHistory(history);
$('practice-save').onclick=()=>{
  if(controller?.kind!=='practice' || !controller.run.entries.length) return;
  const record=practiceRecord({chart:raw, segment:controller.segment, rate:controller.rate, entries:controller.run.entries});
  downloadJson(record,'beat-relay-practice.json');
};
$('seg-start').addEventListener('input', refreshSegmentPicker);
$('seg-end').addEventListener('input', refreshSegmentPicker);
$('speed').addEventListener('change', ()=>{
  if(controller?.kind==='practice') renderSegmentInfo($('segment-info'), controller.segment, controller.rate);
  else refreshSegmentPicker();
});
$('chart').onchange=async e=>{
  const id=++load;
  try {
    const input=await readChart(e.target.files[0]);
    if(id!==load)return;
    stopController(); stopGuide(); setHistory(null); clearPracticePanels();
    raw=input.raw; chart=input.chart;
    const suggested=suggestSegment(chart);
    $('seg-start').value=suggested.startTick; $('seg-end').value=suggested.endTick;
    idle(); refreshSegmentPicker();
    $('state').textContent='已载入谱面';
  } catch(error){if(id===load)$('state').textContent=error.message;}
  e.target.value='';
};
$('replay').onchange=async e=>{
  const id=++load;
  try {
    const input=await readHistory(e.target.files[0]);
    if(id!==load)return;
    stopGuide();
    if(input.practice){ openPracticeReview(input.practice); }
    else {
      stopController(); setHistory(input.history); clearPracticePanels();
      idle(input.round); $('state').textContent='已复算回放';
    }
  } catch(error){if(id===load)$('state').textContent=error.message;}
  e.target.value='';
};
$('practice-file').onchange=async e=>{
  const id=++load;
  try {
    const review=await readPracticeFile(e.target.files[0]);
    if(id!==load)return;
    openPracticeReview(review);
  } catch(error){if(id===load)$('state').textContent=error.message;}
  e.target.value='';
};
bindKeys((type,lane)=>controller?.add(type,lane));
window.addEventListener('blur',()=>{if(controller && !controller.paused && !controller.finished) $('pause').click();});

function updateCountdown(session){
  const box=$('countdown');
  const t=session.round.time;
  if(!session.finished && t<0 && Number.isFinite(t)){
    box.hidden=false;
    box.textContent=String(Math.max(1,Math.min(3,Math.ceil(-t/1000))));
  } else {
    box.hidden=true;
    box.textContent='';
  }
}
function frame(){
  if(controller && !controller.finished){
    controller.frame();
    drawTrack($('track'),controller.round,controller.round.time);
    showResults($('results'),controller.round);
    showStatus($('state'),controller);
    if(controller.kind==='practice'){
      updateCountdown(controller);
      const run=controller.run;
      const live=score(controller.round);
      $('practice-current').textContent = controller.paused ? '已暂停，继续当前轮'
        : controller.round.time<0 ? '倒数结束后开始第 1 轮'
        : `第 ${run.currentIndex+1}/${run.roundCount} 轮实时准确率 ${(live.accuracy*100).toFixed(1)}% · 连段 ${controller.round.combo}`;
      const count=run.entries.length;
      if(count!==practiceRenderedCount){
        practiceRenderedCount=count;
        renderPracticeProgress($('practice-rounds'),run);
        $('practice-save').disabled=count===0;
      }
      if(controller.finished){
        $('pause').disabled=true;
        $('countdown').hidden=true;
        $('practice-current').textContent='';
      }
    } else if(controller.finished){
      setHistory({version:1,chart:raw,events:controller.events});
      $('pause').disabled=true;
    }
  }
  requestAnimationFrame(frame);
}
idle();
refreshSegmentPicker();
requestAnimationFrame(frame);
