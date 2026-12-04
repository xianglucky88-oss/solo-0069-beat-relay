import {Rational} from './rational.js';
import {mapTickRational} from './anchors.js';

export function evaluateCandidate(oldNote, newNote, segment, anchors) {
  const oldRelative = oldNote.tick - segment.oldStart;
  const newRelative = newNote.tick - segment.newStart;
  const headError = Math.abs(oldRelative - newRelative);
  const sameType = (oldNote.hold > 0) === (newNote.hold > 0);
  const oldTailTick = oldNote.tick + oldNote.hold;
  const newTailTick = newNote.tick + newNote.hold;

  const reasons = [];
  if (headError > 1) reasons.push('head-offset');
  if (!sameType) reasons.push('short-long-type');

  let tailError = null;
  let tailErrorR = Rational.zero();
  let mappedOldTail = null;
  let tailRequired = false;
  let tailOk = true;

  if (oldNote.hold > 0 && newNote.hold > 0) {
    const oldCrosses = oldTailTick > segment.oldEnd;
    const newCrosses = newTailTick > segment.newEnd;
    tailRequired = oldCrosses || newCrosses;
    const mappedR = mapTickRational(oldTailTick, 'old', 'new', anchors);
    if (!mappedR) {
      tailOk = false;
      reasons.push('tail-outside-anchors');
      tailErrorR = Rational.of(1_000_000);
    } else {
      tailErrorR = Rational.abs(Rational.sub(mappedR, Rational.of(newTailTick)));
      tailError = Rational.number(tailErrorR);
      mappedOldTail = Rational.number(mappedR);
      if (tailRequired && Rational.cmp(tailErrorR, Rational.of(1)) > 0) {
        tailOk = false;
        reasons.push('tail-error');
      }
    }
  }

  return {
    ok: reasons.length === 0,
    reasons,
    headError,
    oldRelative,
    newRelative,
    sameType,
    oldTailTick,
    newTailTick,
    oldCrosses: oldNote.hold > 0 && oldTailTick > segment.oldEnd,
    newCrosses: newNote.hold > 0 && newTailTick > segment.newEnd,
    tailRequired,
    tailOk,
    tailError,
    mappedOldTail,
    cost: Rational.add(Rational.of(headError), tailErrorR),
  };
}

function isBetterObjective(candidate, current) {
  if (!current) return true;
  if (candidate.count !== current.count) return candidate.count > current.count;
  return Rational.cmp(candidate.cost, current.cost) < 0;
}

function sameObjective(a, b) {
  return a.count === b.count && Rational.cmp(a.cost, b.cost) === 0;
}

export function alignGroup({segmentIndex, lane, oldNotes, newNotes, segment, anchors}) {
  const n = oldNotes.length;
  const m = newNotes.length;
  const matrix = oldNotes.map(oldNote => newNotes.map(newNote =>
    evaluateCandidate(oldNote, newNote, segment, anchors)));

  const forward = Array.from({length: n + 1}, () => Array(m + 1));
  forward[0][0] = {count: 0, cost: Rational.zero(), ways: 1n};
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue;
      const options = [];
      if (i > 0) options.push(forward[i - 1][j]);
      if (j > 0) options.push(forward[i][j - 1]);
      if (i > 0 && j > 0 && matrix[i - 1][j - 1].ok) {
        const previous = forward[i - 1][j - 1];
        options.push({
          count: previous.count + 1,
          cost: Rational.add(previous.cost, matrix[i - 1][j - 1].cost),
          ways: previous.ways,
        });
      }
      let best = null;
      for (const option of options) if (isBetterObjective(option, best)) best = option;
      let ways = 0n;
      for (const option of options) if (sameObjective(option, best)) ways += option.ways;
      forward[i][j] = {count: best.count, cost: best.cost, ways};
    }
  }

  const backward = Array.from({length: n + 1}, () => Array(m + 1));
  backward[n][m] = {count: 0, cost: Rational.zero(), ways: 1n};
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue;
      const options = [];
      if (i < n) options.push(backward[i + 1][j]);
      if (j < m) options.push(backward[i][j + 1]);
      if (i < n && j < m && matrix[i][j].ok) {
        const next = backward[i + 1][j + 1];
        options.push({
          count: next.count + 1,
          cost: Rational.add(next.cost, matrix[i][j].cost),
          ways: next.ways,
        });
      }
      let best = null;
      for (const option of options) if (isBetterObjective(option, best)) best = option;
      let ways = 0n;
      for (const option of options) if (sameObjective(option, best)) ways += option.ways;
      backward[i][j] = {count: best.count, cost: best.cost, ways};
    }
  }

  const best = forward[n][m];
  const viableEdges = [];
  for (let a = 0; a < n; a++) {
    for (let b = 0; b < m; b++) {
      const candidate = matrix[a][b];
      if (!candidate.ok) continue;
      const prefix = forward[a][b];
      const suffix = backward[a + 1][b + 1];
      const count = prefix.count + 1 + suffix.count;
      const cost = Rational.add(Rational.add(prefix.cost, candidate.cost), suffix.cost);
      if (count === best.count && Rational.cmp(cost, best.cost) === 0) {
        const ways = prefix.ways * suffix.ways;
        viableEdges.push({
          oldIndex: a,
          newIndex: b,
          oldId: oldNotes[a].id,
          newId: newNotes[b].id,
          candidate,
          ways,
          mandatory: ways === best.ways,
        });
      }
    }
  }

  const canonicalEdges = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && matrix[i - 1][j - 1].ok) {
      const candidate = matrix[i - 1][j - 1];
      const previous = forward[i - 1][j - 1];
      const matched = {
        count: previous.count + 1,
        cost: Rational.add(previous.cost, candidate.cost),
      };
      if (sameObjective(matched, forward[i][j])) {
        canonicalEdges.push({oldIndex: i - 1, newIndex: j - 1, oldId: oldNotes[i - 1].id, newId: newNotes[j - 1].id});
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && sameObjective(forward[i - 1][j], forward[i][j])) i--;
    else j--;
  }
  canonicalEdges.reverse();

  return {
    key: `${segmentIndex}:${lane}`,
    segmentIndex,
    lane,
    oldNotes,
    newNotes,
    bestCount: best.count,
    bestCostTicks: Rational.number(best.cost),
    totalPathWays: best.ways,
    viableEdges,
    canonicalEdges,
    matrix,
  };
}
