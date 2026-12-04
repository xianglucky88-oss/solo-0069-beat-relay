import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {newRound} from '../core/round.js';
import {takeSession} from './session.js';
import {takePracticeSession} from './practice-session.js';
import {drawTrack} from './track.js';
import {showResults} from './results.js';
import {bindKeys} from './keys.js';
import {playGuide,stopGuide} from './guide-player.js';
import {readHistory,saveHistory} from './history-file.js';
import {showStatus} from './status.js';
import {readChart} from './chart-file.js';
const $=id=>document.getElementById(id);
let raw=demo, chart=compileChart(raw), session, history, load=0;
const rate=()=>Number($('speed').value);
const rescueMode=()=>$('mode').value==='rescue';
function idle(round=newRound(chart)){ drawTrack($('track'),round,0); showResults($('results'),round); }
function setHistory(value){ history=value; $('save').disabled=!value; }
function endSession(){ session=undefined; $('pause').disabled=true; $('pause').textContent='暂停'; refreshDeviceButtons(); }
function refreshDeviceButtons(){
  for(const btn of document.querySelectorAll('[data-device-lane]')) {
    const lane=Number(btn.dataset.deviceLane);
    const active=session && !session.finished && session.blackedOut && session.blackedOut(lane);
    btn.textContent=`${['D','F','J','K'][lane]} 轨 ${active?'恢复':'失联'}`;
    btn.classList.toggle('active',!!active);
  }
}
$('mode').onchange=()=>{ $('device').hidden=!rescueMode(); };
$('start').onclick=()=>{
  ++load; stopGuide(); setHistory(null);
  session=rescueMode()?takePracticeSession(chart,rate()):takeSession(chart,rate());
  $('pause').disabled=false; $('pause').textContent='暂停'; refreshDeviceButtons();
};
$('guide').onclick=()=>{ if(session && !session.finished){ $('state').textContent='本回合结束后可以试听。'; return; } playGuide(chart,rate()).catch(e=>$('state').textContent=e.message); };
$('pause').onclick=()=>{ if(!session || session.finished) return; session.togglePause(); $('pause').textContent=session.paused?'继续':'暂停'; };
$('save').onclick=()=>saveHistory(history);
for(const btn of document.querySelectorAll('[data-device-lane]')) {
  btn.onclick=()=>{
    if(!session || session.finished || !session.practice) return;
    const lane=Number(btn.dataset.deviceLane);
    if(session.blackedOut(lane)) session.reportRecover(lane,[]);
    else session.reportLost(lane);
    refreshDeviceButtons();
  };
}
$('chart').onchange=async e=>{
  const id=++load;
  try { const input=await readChart(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); raw=input.raw; chart=input.chart; setHistory(null); idle(); $('state').textContent='已载入谱面'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};
$('replay').onchange=async e=>{
  const id=++load;
  try { const input=await readHistory(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); setHistory(input.history); idle(input.round); $('state').textContent='已复算回放'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};
bindKeys((type,lane)=>session?.add(type,lane));
window.addEventListener('blur',()=>{if(session && !session.paused && !session.finished) $('pause').click();});
idle();
function frame(){
  if(session && !session.finished){
    session.frame(); drawTrack($('track'),session.round,session.round.time);
    showResults($('results'),session.round); showStatus($('state'),session); refreshDeviceButtons();
    if(session.finished){
      // 经典模式存 version 1；救回练习存 version 2，附带失联区间与恢复报告。
      setHistory(session.practice
        ? {version:2,chart:raw,events:session.events,blackouts:session.blackouts,recovery:session.recovery}
        : {version:1,chart:raw,events:session.events});
      $('pause').disabled=true;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
