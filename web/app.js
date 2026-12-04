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
import {createCalibrationField} from './calibration-field.js';
const $=id=>document.getElementById(id);
let raw=demo, chart=compileChart(raw), session, history, load=0;
const rate=()=>Number($('speed').value);
const calibrationField=createCalibrationField({chart});
function idle(round=newRound(chart)){ drawTrack($('track'),round,0); showResults($('results'),round); }
function setHistory(value){ history=value; $('save').disabled=!value; }
function endSession(){ session=undefined; $('pause').disabled=true; $('pause').textContent='暂停'; }
$('start').onclick=()=>{ ++load; stopGuide(); setHistory(null); session=takeSession(chart,rate(),calibrationField.getCalibration()); $('pause').disabled=false; $('pause').textContent='暂停'; };
$('guide').onclick=()=>{ if(session && !session.finished){ $('state').textContent='本回合结束后可以试听。'; return; } playGuide(chart,rate()).catch(e=>$('state').textContent=e.message); };
$('pause').onclick=()=>{ if(!session || session.finished) return; session.togglePause(); $('pause').textContent=session.paused?'继续':'暂停'; };
$('save').onclick=()=>saveHistory(history);
$('chart').onchange=async e=>{
  const id=++load;
  try { const input=await readChart(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); raw=input.raw; chart=input.chart; calibrationField.setChart(chart); setHistory(null); idle(); $('state').textContent='已载入谱面'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};
$('replay').onchange=async e=>{
  const id=++load;
  try { const input=await readHistory(e.target.files[0]); if(id!==load)return; endSession(); stopGuide(); setHistory(input.history); if(input.history.version===2) calibrationField.adoptSnapshot(input.history.calibration ?? null); idle(input.round); $('state').textContent='已复算回放'; }
  catch(error){if(id===load)$('state').textContent=error.message;}
};
bindKeys((type,lane)=>{
  if(calibrationField.isActive()){ calibrationField.handleKey(type,lane); return; }
  session?.add(type,lane);
});
window.addEventListener('blur',()=>{if(session && !session.paused && !session.finished) $('pause').click();});
idle();
function frame(){
  if(session && !session.finished){
    session.frame(); drawTrack($('track'),session.round,session.round.time);
    showResults($('results'),session.round); showStatus($('state'),session);
    if(session.finished){ setHistory({version:2,chart:raw,calibration:session.calibration ?? null,events:session.events}); $('pause').disabled=true; }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
