export function phraseGroups(notes) {
  const groups = new Map();
  for (const note of notes) {
    const index = Math.floor(note.tick / 8);
    if (!groups.has(index)) groups.set(index, []);
    groups.get(index).push(note.id);
  }
  return [...groups].map(([index, ids]) => ({index, ids}));
}
