import {lanes} from '../core/lanes.js';
export function bindKeys(callback) {
  for (const [type,eventName] of [['down','keydown'],['up','keyup']]) {
    window.addEventListener(eventName, event => {
      const lane = lanes.indexOf(event.code.replace(/^Key/,''));
      if (lane < 0 || event.repeat || event.target.matches?.('input, select, textarea')) return;
      event.preventDefault();
      callback(type,lane);
    });
  }
  for (const [lane, button] of [...document.querySelectorAll('[data-lane]')].entries()) {
    button.addEventListener('pointerdown', event => {
      button.setPointerCapture(event.pointerId);
      callback('down',lane);
    });
    for (const type of ['pointerup','pointercancel']) button.addEventListener(type,()=>callback('up',lane));
  }
}
