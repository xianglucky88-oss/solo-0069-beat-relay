import {lanes} from '../core/lanes.js';

// 操作人 0：D F J K；操作人 1：R U I O（两套键合，同一台键盘即可合奏）。
const bank = [
  ['KeyD', 'KeyF', 'KeyJ', 'KeyK'],
  ['KeyR', 'KeyU', 'KeyI', 'KeyO'],
];

export function bindKeys(callback) {
  for (const [type, eventName] of [['down', 'keydown'], ['up', 'keyup']]) {
    window.addEventListener(eventName, event => {
      if (event.repeat || event.target.matches?.('input, select, textarea')) return;
      let hit = null;
      for (let player = 0; player < bank.length; player++) {
        const lane = bank[player].indexOf(event.code);
        if (lane >= 0) { hit = {player, lane}; break; }
      }
      if (!hit) return;
      event.preventDefault();
      callback(type, hit.lane, hit.player);
    });
  }
  for (const [lane, button] of [...document.querySelectorAll('[data-lane]')].entries()) {
    const player = Number(button.dataset.player ?? 0);
    button.addEventListener('pointerdown', event => {
      button.setPointerCapture(event.pointerId);
      callback('down', lane, player);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      button.addEventListener(type, () => callback('up', lane, player));
    }
  }
}

export {lanes};
