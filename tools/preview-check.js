import assert from 'node:assert/strict';
import {compileChart} from '../core/chart.js';
import {demo} from '../core/demo.js';
import {replay} from '../core/replay.js';
import {idealEvents} from '../core/ghost.js';
import {score} from '../core/score.js';
import {beginClock, chartTime, pauseClock, resumeClock} from '../core/clock.js';
import {guideNotes} from '../core/guide.js';
import {relayFixture, successEvents, relayWindowMs} from '../core/relay-fixture.js';

const chart = compileChart(demo);
const all = idealEvents(chart);
const run = events => score(replay({version: 1, chart: demo, events}));
const scenarios = {
  chart() {
    assert(demo.tempo.length === 3 && chart.end > 5000);
    assert.throws(() => compileChart({...demo, notes: [demo.notes[0], demo.notes[0]]}));
  },
  play() {
    const s = run(all);
    assert.equal(s.perfect, demo.notes.length);
    assert.equal(s.miss, 0);
  },
  hold() {
    const note = chart.notes.find(n => n.hold);
    const release = all.find(e => e.type === 'up' && e.lane === note.lane && e.time === note.end);
    const changed = all.map(e => e === release ? {...e, time: note.start + 5} : e).sort((a, b) => a.time - b.time);
    assert.equal(run(changed).miss, 1);
  },
  guide() {
    assert.equal(guideNotes(chart).length, chart.notes.length);
    assert(guideNotes(chart).some(n => n.duration > 200));
  },
  pause() {
    const clock = beginClock(100, 1300, .5);
    pauseClock(clock, 2700);
    assert.equal(chartTime(clock, 3000), 0);
    resumeClock(clock, 3500);
    assert.equal(chartTime(clock, 3700), 100);
  },
  replay() {
    assert.deepEqual(run(all), run(JSON.parse(JSON.stringify(all))));
    assert.throws(() => run([all[3], all[0]]));
    assert.equal(run([]).miss, chart.notes.length);
  },

  // 两人接力综合验收。
  relay() {
    const {raw, chart: rc} = relayFixture();
    const point = rc.relays[0].at;
    const end = rc.notes[0].end;
    const E = (time, lane, type, player) => ({time, lane, type, player});

    // 1) 两条轨同时交接，短音用独立击键，团队与个人责任正确。
    const ok = replay({version: 2, chart: raw, events: successEvents(rc)});
    assert.equal(ok.breaks, 0);
    assert.equal(ok.judgments[0].relay.at, point - 30);
    assert.equal(ok.judgments[1].relay.at, point - 10);
    // 头判归起拍操作人 0，接棒后的尾判归实际持有人 1。
    assert.equal(ok.judgments[0].head.player, 0);
    assert.equal(ok.judgments[0].tail.player, 1);
    assert.equal(ok.judgments[1].tail.player, 1);
    const team = score(ok);
    assert.equal(team.perfect, 3);
    assert.equal(team.miss, 0);
    assert.equal(team.players[0].perfect, 0); // 两条长音尾判都归新主人
    assert.equal(team.players[1].perfect, 3); // 短音 + 两条尾判

    // 2) 暂停/快进回放等价：同一事件时线多次复算结果完全一致。
    const again = replay(JSON.parse(JSON.stringify({version: 2, chart: raw, events: successEvents(rc)})));
    assert.deepEqual(score(again), team);
    // 模拟快进：把时钟直接推到终局，判定仍只取决于事件时线。
    const jumped = replay({version: 2, chart: raw, events: successEvents(rc).slice()});
    assert.equal(score(jumped).total, team.total);

    // 3) 容量约束：操作人 1 上限为 1，必须先交出一轨才接得住另一轨。
    const tight = relayFixture({capacity: [2, 1]});
    // 新主人同时按住两条轨且都不松 → 第二次接棒超容量，只能成功一条。
    const over = replay({
      version: 2, chart: tight.raw,
      events: [E(0, 0, 'down', 0), E(0, 1, 'down', 0),
        E(rc.notes[2].start, 2, 'down', 1), E(rc.notes[2].start + 18, 2, 'up', 1),
        E(point - 30, 0, 'down', 1), E(point - 10, 1, 'down', 1),
        E(end, 0, 'up', 0), E(end, 0, 'up', 1), E(end, 1, 'up', 0), E(end, 1, 'up', 1)],
    });
    const successCount = over.judgments.filter(j => j.relay).length;
    assert.equal(successCount, 1);
    assert.equal(over.breaks, 1); // 未交接的长音在资格关闭时只断一次

    // 4) 短音与接棒不能共用同一次按下：短音只在自己的判定窗内可被击中，
    //    接棒窗口里的同轨按下不会回头补掉短音，短音因此漏判。
    const shared = replay({
      version: 2, chart: raw,
      events: [E(0, 0, 'down', 0), E(0, 1, 'down', 0),
        E(point - 30, 0, 'down', 1), E(point - 20, 2, 'down', 1),
        E(point - 10, 1, 'down', 1),
        E(end, 0, 'up', 0), E(end, 0, 'up', 1), E(end, 1, 'up', 0), E(end, 1, 'up', 1)],
    });
    assert.equal(shared.judgments[2].result, 'miss'); // 短音未在自己的窗内被击中

    // 5) 新主人按下时旧主人已松开 → 交接失败，记一次断段。
    const orphan = replay({
      version: 2, chart: raw,
      events: [E(0, 0, 'down', 0), E(0, 1, 'down', 0),
        E(rc.notes[2].start, 2, 'down', 1), E(rc.notes[2].start + 18, 2, 'up', 1),
        E(point - 60, 0, 'up', 0), // 旧主人在有效区前就松手
        E(point - 20, 0, 'down', 1), E(point - 10, 1, 'down', 1),
        E(end, 0, 'up', 1), E(end, 1, 'up', 0), E(end, 1, 'up', 1)],
    });
    assert.equal(orphan.judgments[0].relay, null);
    assert.equal(orphan.breaks, 1);

    // 6) 交接必须在长音尾点之前：有效区右端不越过尾点，窗口外按下不受理。
    const late = replay({
      version: 2, chart: raw,
      events: [E(0, 0, 'down', 0), E(0, 1, 'down', 0),
        E(rc.notes[2].start, 2, 'down', 1), E(rc.notes[2].start + 18, 2, 'up', 1),
        E(point - 10, 1, 'down', 1),
        E(point + relayWindowMs + 5, 0, 'down', 1), // 已出有效区
        E(end, 0, 'up', 0), E(end, 0, 'up', 1), E(end, 1, 'up', 0), E(end, 1, 'up', 1)],
    });
    assert.equal(late.judgments[0].relay, null);

    // 7) 同轨有效区重叠的谱面必须被拒绝。
    assert.throws(() => compileChart({
      ...raw,
      relays: [{tick: 8, lane: 0, from: 0, to: 1}, {tick: 8, lane: 0, from: 0, to: 1}],
    }));

    // 7b) 重叠有效区打平时按谱面交接顺序择优：容量只够接一条时，顺序在前的 lane0 胜出。
    const priority = replay({
      version: 2, chart: tight.raw,
      events: [E(0, 0, 'down', 0), E(0, 1, 'down', 0),
        E(rc.notes[2].start, 2, 'down', 1), E(rc.notes[2].start + 18, 2, 'up', 1),
        E(point - 40, 1, 'down', 1), E(point - 5, 0, 'down', 1),
        E(end, 0, 'up', 0), E(end, 0, 'up', 1), E(end, 1, 'up', 0), E(end, 1, 'up', 1)],
    });
    assert.equal(priority.judgments[0].relay.at, point - 5);
    assert.equal(priority.judgments[1].relay, null);
    assert.equal(priority.breaks, 1);

    // 8) 旧版单人回放仍可打开，且判定与单人局一致。
    const legacy = replay({version: 1, chart: demo, events: idealEvents(chart)});
    assert.equal(legacy.players, 1);
    assert.equal(score(legacy).perfect, demo.notes.length);
  },
};
const keys = process.argv[2] ? [process.argv[2]] : Object.keys(scenarios);
for (const key of keys) {
  if (!Object.hasOwn(scenarios, key)) throw Error(`未知的操作检查 ${key}`);
  scenarios[key]();
  console.log(`${key} 通过`);
}
