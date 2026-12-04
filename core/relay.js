// 两人四轨接力（错拍接力）判定核心。
//
// 制谱者给出起始轨道归属、每人同时最多承担的未结清长音数，以及换手拍点。
// 每个拍点两侧各 windowMs 毫秒是有效区，同轨有效区互不重叠；跨轨有效区
// 可能重叠，互相制约的交接先暂定，资格关闭后按确定的局内时刻统一结算：
//   1) 成功接过的长音最多；2) 谱面交接顺序；3) 实际交接时刻（更早优先）。

export const relayWindowMs = 50;

// 把原始换手点编译成实时毫秒，并校验其落在同一条长音区间内。
export function compileRelays(chart, raw) {
  const relays = [];
  for (const [order, r] of (Array.isArray(raw.relays) ? raw.relays : []).entries()) {
    const at = tickAt(chart.tempo, r.tick);
    const note = chart.notes.find(n => n.lane === r.lane && n.hold > 0 &&
      n.start <= at && at < n.end);
    if (!note) throw Error('换手拍点必须落在同轨长音的区间内。');
    // 同一条长音上，本次换手的旧主人须等于起拍主人或上一次换手的新主人。
    const previous = relays.filter(x => x.noteId === note.id).at(-1);
    const expectedFrom = previous ? previous.to : note.owner;
    if ((r.from ?? expectedFrom) !== expectedFrom) {
      throw Error('换手的旧主人需与长音当前归属一致。');
    }
    relays.push({
      order,
      lane: r.lane,
      from: expectedFrom,
      to: r.to ?? (expectedFrom === 0 ? 1 : 0),
      tick: r.tick,
      at,
      noteId: note.id,
      window: relayWindowMs,
    });
  }
  // 同轨有效区不得重叠。
  for (let i = 0; i < relays.length; i++) {
    for (let j = i + 1; j < relays.length; j++) {
      const a = relays[i], b = relays[j];
      if (a.lane === b.lane && Math.abs(a.at - b.at) < a.window + b.window) {
        throw Error('同轨换手有效区发生重叠。');
      }
    }
  }
  return relays;
}

function tickAt(tempo, tick) {
  const segment = tempo.findLast(point => point.tick <= tick);
  return segment.elapsed + (tick - segment.tick) * 60000 / (segment.bpm * 4);
}

export function capacityOf(chart, player) {
  return Array.isArray(chart.capacity) ? chart.capacity[player] : 2;
}

// 新的一局：两套键合各自记录四轨物理按下区间，长音按操作人挂账。
export function newRelayState() {
  return {
    // held[player][lane] = {down, up}（up 为 null 表示仍按着）或 null
    held: [Array(4).fill(null), Array(4).fill(null)],
    // lane -> {noteId, owner} 当前这条轨长音的名义主人
    owners: Array(4).fill(null),
    // order -> 候选按下列表，资格关闭前暂定
    attempts: new Map(),
    // 所有登记为接棒候选的物理按下事件（无论最终成败，都不再算误击）
    relayPresses: new Set(),
    // 成功接棒实际消费的按下事件
    consumed: new Set(),
    settled: new Set(),
    // 已记过断段的长音，未交接只断一次
    broken: new Set(),
  };
}

export function markDown(round, player, lane, time) {
  const slot = round.relay.held[player][lane];
  if (slot && slot.up === null) return false; // 已按着，不能再送一次新击键
  round.relay.held[player][lane] = {down: time, up: null};
  return true;
}

export function markUp(round, player, lane, time) {
  const slot = round.relay.held[player][lane];
  if (slot && slot.up === null) slot.up = time;
}

// 该玩家在 time 时刻是否物理按着这条轨。
export function isHolding(round, player, lane, time) {
  const slot = round.relay.held[player][lane];
  return Boolean(slot && slot.down <= time && (slot.up === null || slot.up > time));
}

// 这次按下是否是该玩家这条轨上一次新的物理击键。
function isFreshDown(round, player, lane, time) {
  const slot = round.relay.held[player][lane];
  return Boolean(slot && slot.down === time);
}

export function findRelay(chart, lane, time) {
  return chart.relays.find(r => r.lane === lane &&
    time >= r.at - r.window && time <= r.at + r.window &&
    time < chart.notes[r.noteId].end);
}

export function registerAttempt(round, relay, event) {
  if (!round.relay.attempts.has(relay.order)) round.relay.attempts.set(relay.order, []);
  round.relay.attempts.get(relay.order).push({
    event, time: event.time, player: event.player,
  });
  round.relay.relayPresses.add(event);
}

export function isRelayPress(round, event) {
  return round.relay.relayPresses.has(event);
}

// 有效区关闭时刻：拍点 + 窗口 与 长音尾点 取较早者。
export function closeAt(chart, relay) {
  return Math.min(relay.at + relay.window, chart.notes[relay.noteId].end);
}

// 某人名下尚未结清的长音数。
export function ownerLoad(round, player) {
  let total = 0;
  for (const holder of round.relay.owners) if (holder && holder.owner === player) total++;
  return total;
}

// 推进时钟时结算所有到期换手点；跨轨有效区重叠的点联合结算。
// 返回 {handoffs:[{relay,attempt}], expired:[relay...]}。
export function settleDue(round, chart, now) {
  const due = chart.relays.filter(r => !round.relay.settled.has(r.order) && closeAt(chart, r) <= now);
  if (!due.length) return {handoffs: [], expired: []};
  const cluster = collectCluster(round, chart, due);
  const relays = cluster.sort((a, b) => a.order - b.order);
  const chosen = chooseHandoffs(round, chart, relays);
  const handoffs = [];
  const expired = [];
  relays.forEach((relay, index) => {
    round.relay.settled.add(relay.order);
    if (chosen[index]) handoffs.push({relay, attempt: chosen[index]});
    else expired.push(relay);
  });
  return {handoffs, expired};
}

function collectCluster(round, chart, seeds) {
  const orders = new Set(seeds.map(r => r.order));
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of chart.relays) {
      if (orders.has(r.order) || round.relay.settled.has(r.order)) continue;
      for (const order of orders) {
        if (windowsOverlap(chart, r, chart.relays[order])) {
          orders.add(r.order);
          grew = true;
          break;
        }
      }
    }
  }
  return [...orders].map(order => chart.relays[order]);
}

function windowsOverlap(chart, a, b) {
  const aLeft = a.at - a.window, aRight = Math.min(a.at + a.window, chart.notes[a.noteId].end);
  const bLeft = b.at - b.window, bRight = Math.min(b.at + b.window, chart.notes[b.noteId].end);
  return aLeft <= bRight && bLeft <= aRight;
}

// 在每个换手点的候选里组合选择，返回与 relays 等长、元素为 attempt 或 null。
function chooseHandoffs(round, chart, relays) {
  const optionsPerRelay = relays.map(relay => {
    const note = chart.notes[relay.noteId];
    const unique = new Map();
    for (const attempt of round.relay.attempts.get(relay.order) ?? []) {
      if (!unique.has(attempt.event) && eligible(round, chart, relay, note, attempt)) {
        unique.set(attempt.event, attempt);
      }
    }
    return [null, ...[...unique.values()].sort((a, b) => a.time - b.time)];
  });
  let best = null;
  const picked = relays.map(() => null);
  const usedEvents = new Set();
  const walk = index => {
    if (index === relays.length) {
      if (!best || comparePlan(picked, best, relays) < 0) best = picked.slice();
      return;
    }
    for (const option of optionsPerRelay[index]) {
      if (option && (usedEvents.has(option.event) ||
        !capacityAllows(round, chart, relays[index], option, picked, relays))) continue;
      picked[index] = option;
      if (option) usedEvents.add(option.event);
      walk(index + 1);
      if (option) usedEvents.delete(option.event);
    }
    picked[index] = null;
  };
  walk(0);
  return best ?? relays.map(() => null);
}

function eligible(round, chart, relay, note, attempt) {
  if (attempt.player !== relay.to) return false;                       // 须新主人按下
  if (attempt.time >= note.end) return false;                         // 尾点之前完成
  if (!isFreshDown(round, relay.to, relay.lane, attempt.time)) return false;
  if (!isHolding(round, relay.from, relay.lane, attempt.time)) return false; // 旧主人仍按着
  // 新主人接棒后须持续持有至有效区结束或长音尾点（取较早者）。
  const commit = Math.min(relay.at + relay.window, note.end);
  if (!isHolding(round, relay.to, relay.lane, commit)) return false;
  return true;
}

// 暂定组合下，新主人接下这条长音后是否仍不超过其同时承担上限。
function capacityAllows(round, chart, relay, attempt, picked, relays) {
  const player = relay.to;
  let load = ownerLoad(round, player);
  picked.forEach((option, index) => {
    if (!option) return;
    const r = relays[index];
    if (r.to === player) load++;
    if (r.from === player) load--;
  });
  if (relay.from !== player) load++; // 当前这条候选自身
  return load <= capacityOf(chart, player);
}

// 方案比较，越小越优：成功数多 → 谱面顺序上靠后的失败更可接受 → 成功项交接时刻更早。
function comparePlan(a, b, relays) {
  const success = plan => plan.filter(Boolean).length;
  if (success(a) !== success(b)) return success(b) - success(a);
  for (let i = 0; i < relays.length; i++) {
    if (Boolean(a[i]) !== Boolean(b[i])) return a[i] ? -1 : 1; // 顺序靠前的优先成功
  }
  const timeSum = plan => plan.reduce((sum, option) => sum + (option ? option.time : 0), 0);
  return timeSum(a) - timeSum(b);
}
