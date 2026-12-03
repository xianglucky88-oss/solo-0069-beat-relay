// 听写拍格画布：四轨行 × 连续格列。
// 编辑态：点按空格放短键；在同一轨按下并拖到结束格拉成长音；
// 点选已有音符后可拖右端点改结束格，双击删除；支持光标格。
// 复盘态：叠画标准答案（空心虚线）、配对状态、多写/漏写标记与播放头；
// 点击任意音符/格位通过 onLocate 交回应用层定位原声。

import {lanes, colors} from '../core/lanes.js';

const LABEL_W = 58;
const TOP = 34;
const ROW_H = 76;
const CELL_W = 24;
const PAD_BOTTOM = 12;

function hexAlpha(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function roundRect(ctx, x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class DictationGrid {
  constructor(canvas, scroll, handlers = {}) {
    this.canvas = canvas;
    this.scroll = scroll;
    this.ctx = canvas.getContext('2d');
    this.handlers = handlers;
    this.view = null;
    this.gesture = null;
    this.hover = null;
    this.focus = null;
    this.playCell = null;
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    this._sizeKey = '';
    this._onPointerDown = e => this._pointerDown(e);
    this._onPointerMove = e => this._pointerMove(e);
    this._onPointerUp = e => this._pointerUp(e);
    this._onPointerCancel = () => { this.gesture = null; this.render(); };
    this._onDblClick = e => this._dblClick(e);
    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    canvas.addEventListener('pointercancel', this._onPointerCancel);
    canvas.addEventListener('dblclick', this._onDblClick);
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('dblclick', this._onDblClick);
  }

  setView(view) { this.view = view; this.render(); }
  setPlayCell(cell) { this.playCell = cell; this.render(); }
  setFocus(focus) {
    this.focus = focus;
    this.render();
    if (focus) this.scrollToCell(focus.cell);
  }
  clearFocus() { this.focus = null; this.render(); }
  scrollToCell(cell) {
    const x = LABEL_W + cell * CELL_W;
    this.scroll.scrollLeft = Math.max(0, x - this.scroll.clientWidth * 0.35);
  }

  _metrics() {
    const v = this.view;
    const rows = v.lanes.length;
    const W = LABEL_W + v.grid.cellCount * CELL_W + 10;
    const H = TOP + rows * ROW_H + PAD_BOTTOM;
    return {W, H, rows};
  }

  _resize() {
    const {W, H} = this._metrics();
    const key = `${W}x${H}@${this._dpr}`;
    if (key === this._sizeKey) return;
    this._sizeKey = key;
    this.canvas.width = Math.round(W * this._dpr);
    this.canvas.height = Math.round(H * this._dpr);
    this.canvas.style.width = `${W}px`;
    this.canvas.style.height = `${H}px`;
  }

  _cellAt(event) {
    const v = this.view;
    if (!v) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const cell = Math.floor((x - LABEL_W) / CELL_W);
    const row = Math.floor((y - TOP) / ROW_H);
    if (row < 0 || row >= v.lanes.length) return null;
    if (cell < 0 || cell >= v.grid.cellCount) return null;
    return {lane: v.lanes[row], row, cell, x, y};
  }

  _rowY(lane) {
    const row = this.view.lanes.indexOf(lane);
    if (row < 0) return null;
    const top = TOP + row * ROW_H;
    return {top, center: top + ROW_H / 2};
  }

  _itemAt(lane, cell) {
    for (let i = this.view.items.length - 1; i >= 0; i--) {
      const a = this.view.items[i];
      if (a.lane === lane && cell >= a.s && cell <= a.e) return a;
    }
    return null;
  }

  _itemRightX(a) { return LABEL_W + (a.e + 1) * CELL_W - 3; }

  _nearEndHandle(event, item) {
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const rowY = this._rowY(item.lane);
    if (!rowY || Math.abs(y - rowY.center) > ROW_H / 2) return false;
    return Math.abs(x - this._itemRightX(item)) <= 12;
  }

  _pointerDown(event) {
    const hit = this._cellAt(event);
    if (!hit) return;
    event.preventDefault();
    try { this.canvas.setPointerCapture(event.pointerId); } catch { /* 忽略 */ }
    if (this.view.mode === 'review') {
      this.handlers.onLocate?.({lane: hit.lane, cell: hit.cell});
      return;
    }
    const item = this._itemAt(hit.lane, hit.cell);
    if (item) {
      this.handlers.onSelect?.(item.id);
      if (this._nearEndHandle(event, item)) {
        this.gesture = {kind: 'resize-end', id: item.id, lane: item.lane, endCell: item.e};
      } else {
        this.gesture = {kind: 'select', id: item.id};
      }
      this.render();
      return;
    }
    this.handlers.onSelect?.(null);
    this.gesture = {kind: 'create', lane: hit.lane, anchor: hit.cell, current: hit.cell};
    this.render();
  }

  _pointerMove(event) {
    const hit = this._cellAt(event);
    this.hover = hit;
    if (this.gesture) {
      if (this.gesture.kind === 'create' && hit) this.gesture.current = hit.cell;
      if (this.gesture.kind === 'resize-end') {
        const item = this.view.items.find(a => a.id === this.gesture.id);
        if (item && hit) this.gesture.endCell = Math.max(item.s, hit.cell);
      }
    }
    this.render();
  }

  _pointerUp() {
    const gesture = this.gesture;
    this.gesture = null;
    if (!gesture) { this.render(); return; }
    if (gesture.kind === 'create') {
      const s = Math.min(gesture.anchor, gesture.current);
      const e = Math.max(gesture.anchor, gesture.current);
      this.handlers.onCommit?.({lane: gesture.lane, s, e, kind: s === e ? 'short' : 'long'});
    } else if (gesture.kind === 'resize-end') {
      this.handlers.onResizeEnd?.(gesture.id, gesture.endCell);
    }
    this.render();
  }

  _dblClick(event) {
    if (this.view.mode === 'review') return;
    const hit = this._cellAt(event);
    if (!hit) return;
    const item = this._itemAt(hit.lane, hit.cell);
    if (item) this.handlers.onDelete?.(item.id);
  }

  render() {
    const v = this.view;
    if (!v) return;
    this._resize();
    const ctx = this.ctx;
    const {W, H} = this._metrics();
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#121522';
    ctx.fillRect(0, 0, W, H);

    const gx = LABEL_W;
    const gridW = v.grid.cellCount * CELL_W;
    // 弱起区底色（格位 0..upbeatCells，与第一完整小节连续）。
    if (v.grid.upbeatCells > 0) {
      ctx.fillStyle = 'rgba(248,207,114,0.10)';
      ctx.fillRect(gx, TOP, v.grid.upbeatCells * CELL_W, H - TOP - PAD_BOTTOM);
    }
    // 行带与轨标签。
    for (let r = 0; r < v.lanes.length; r++) {
      const lane = v.lanes[r];
      const top = TOP + r * ROW_H;
      ctx.fillStyle = hexAlpha(colors[lane], 0.07);
      roundRect(ctx, 2, top + 4, W - 4, ROW_H - 8, 8);
      ctx.fill();
      ctx.fillStyle = colors[lane];
      ctx.font = 'bold 20px system-ui,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lanes[lane], LABEL_W / 2, top + ROW_H / 2);
      ctx.strokeStyle = '#2a3149';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL_W, top);
      ctx.lineTo(W - 10, top);
      ctx.stroke();
    }
    // 格线与小节线。
    for (let c = 0; c <= v.grid.cellCount; c++) {
      const x = gx + c * CELL_W;
      const isBar = v.grid.barlines.includes(c);
      const isUpbeatEnd = Math.abs(c - v.grid.upbeatCells) < 1e-6;
      ctx.strokeStyle = isUpbeatEnd ? '#f8cf72' : isBar ? '#46507a' : '#20263a';
      ctx.lineWidth = isBar || isUpbeatEnd ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, TOP);
      ctx.lineTo(x, H - PAD_BOTTOM);
      ctx.stroke();
    }
    // 顶部标记。
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '11px system-ui,sans-serif';
    if (v.grid.upbeatCells > 0) {
      ctx.fillStyle = '#f8cf72';
      ctx.fillText(`弱起 ${v.grid.upbeat} 拍`, gx + 4, 16);
    }
    v.grid.barlines.forEach((c, i) => {
      const x = gx + c * CELL_W + 4;
      ctx.fillStyle = i === 0 ? '#9ef7dc' : '#7d89ad';
      ctx.fillText(i === 0 ? '第一完整小节' : `第 ${i + 1} 小节`, x, 16);
    });

    // 悬停格。
    if (this.hover && !this.gesture && v.mode === 'edit') {
      const ry = this._rowY(this.hover.lane);
      if (ry) {
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fillRect(gx + this.hover.cell * CELL_W + 1, ry.top + 6, CELL_W - 2, ROW_H - 12);
      }
    }
    // 键盘光标。
    if (v.cursor) {
      const ry = this._rowY(v.cursor.lane);
      if (ry) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        roundRect(ctx, gx + v.cursor.cell * CELL_W + 1.5, ry.top + 6, CELL_W - 3, ROW_H - 12, 6);
        ctx.stroke();
      }
    }

    const result = v.mode === 'review' && v.result ? v.result : null;
    const pairByAnswer = new Map();
    const pairByKey = new Map();
    const missingIds = new Set();
    if (result) {
      for (const p of result.pairs) { pairByAnswer.set(p.answer.id, p); pairByKey.set(p.key.id, p); }
      for (const m of result.missing) missingIds.add(m.id);
    }

    // 复盘：先画标准答案空心虚线（对照答案开启时）。
    if (result && v.showAnswer) {
      for (const key of result.keys) {
        if (!v.lanes.includes(key.lane)) continue;
        const ry = this._rowY(key.lane);
        if (!ry) continue;
        const x = gx + key.s * CELL_W + 3;
        const w = Math.max(10, (key.e - key.s + 1) * CELL_W - 6);
        const y = ry.center - 15, h = 30;
        ctx.save();
        ctx.strokeStyle = missingIds.has(key.id) ? '#ff6b81' : hexAlpha(colors[key.lane], 0.95);
        ctx.lineWidth = missingIds.has(key.id) ? 2.5 : 2;
        ctx.setLineDash([6, 4]);
        roundRect(ctx, x, y, w, h, 8);
        ctx.stroke();
        ctx.restore();
        if (missingIds.has(key.id)) this._tag(ctx, x + 2, y - 8, '漏', '#ff6b81');
      }
    }

    // 用户填答。
    for (const item of v.items) {
      const ry = this._rowY(item.lane);
      if (!ry) continue;
      const pair = pairByAnswer.get(item.id);
      const isExtra = result && !pair;
      const selected = item.id === v.selectedId;
      const x = gx + item.s * CELL_W + 3;
      const w = Math.max(12, (item.e - item.s + 1) * CELL_W - 6);
      const y = ry.center - 13, h = 26;
      ctx.fillStyle = hexAlpha(colors[item.lane], 0.9);
      roundRect(ctx, x, y, w, h, 9);
      ctx.fill();
      if (result) {
        let stroke = null;
        if (isExtra) stroke = '#ff6b81';
        else if (pair && !pair.exact) stroke = '#f8cf72';
        else if (pair) stroke = '#57dbc0';
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = isExtra ? 2.5 : 2;
          roundRect(ctx, x, y, w, h, 9);
          ctx.stroke();
        }
        if (isExtra) this._tag(ctx, x + 2, y - 8, '多', '#ff6b81');
        else if (pair && !pair.exact) this._tag(ctx, x + w - 20, y - 8,
          pair.tailState === 'denied' ? '尾' : '!', '#f8cf72');
      }
      if (selected && v.mode === 'edit') {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        roundRect(ctx, x - 2, y - 2, w + 4, h + 4, 11);
        ctx.stroke();
        ctx.fillStyle = '#0d0f19';
        ctx.strokeStyle = '#ffffff';
        for (const hx of [x, x + w]) {
          ctx.beginPath(); ctx.arc(hx, ry.center, 5, 0, Math.PI * 2);
          ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    }

    // 手势预览。
    const gesture = this.gesture;
    if (gesture && gesture.kind === 'create') {
      const ry = this._rowY(gesture.lane);
      if (ry) {
        const s = Math.min(gesture.anchor, gesture.current);
        const e = Math.max(gesture.anchor, gesture.current);
        const x = gx + s * CELL_W + 3;
        const w = Math.max(12, (e - s + 1) * CELL_W - 6);
        ctx.fillStyle = hexAlpha(colors[gesture.lane], 0.4);
        roundRect(ctx, x, ry.center - 13, w, 26, 9);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5;
        roundRect(ctx, x, ry.center - 13, w, 26, 9);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (gesture && gesture.kind === 'resize-end') {
      const item = v.items.find(a => a.id === gesture.id);
      if (item) {
        const ry = this._rowY(item.lane);
        const e = gesture.endCell ?? item.e;
        const x = gx + item.s * CELL_W + 3;
        const w = Math.max(12, (e - item.s + 1) * CELL_W - 6);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        roundRect(ctx, x, ry.center - 15, w, 30, 9); ctx.stroke();
      }
    }

    // 定位高亮。
    const focus = this.focus ?? v.focus ?? null;
    if (focus) {
      const ry = this._rowY(focus.lane);
      if (ry) {
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(gx + focus.cell * CELL_W + 1, ry.top + 2, CELL_W - 2, ROW_H - 4);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
        roundRect(ctx, gx + focus.cell * CELL_W + 1.5, ry.top + 5, CELL_W - 3, ROW_H - 10, 7);
        ctx.stroke();
      }
    }
    // 原声播放头。
    const playCell = this.playCell ?? v.playCell ?? null;
    if (playCell != null && Number.isFinite(playCell)) {
      const x = gx + playCell * CELL_W;
      ctx.save();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.shadowColor = 'rgba(255,255,255,0.8)';
      ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(x, TOP - 6); ctx.lineTo(x, H - PAD_BOTTOM); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x - 6, TOP - 8); ctx.lineTo(x + 6, TOP - 8); ctx.lineTo(x, TOP + 2);
      ctx.closePath(); ctx.fill();
    }
  }

  _tag(ctx, x, y, text, color) {
    ctx.font = 'bold 10px system-ui,sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const width = ctx.measureText(text).width + 8;
    ctx.fillStyle = color;
    roundRect(ctx, x, y - 8, width, 15, 4);
    ctx.fill();
    ctx.fillStyle = '#14161f';
    ctx.fillText(text, x + 4, y + 0.5);
  }
}
