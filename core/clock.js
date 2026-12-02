export function beginClock(wall, lead = 1300, rate = 1) {
  return {wall, lead, rate, paused: null};
}
export function chartTime(clock, wall) {
  return ((clock.paused ?? wall) - clock.wall) * clock.rate - clock.lead;
}
export function pauseClock(clock, wall) {
  if (clock.paused === null) clock.paused = wall;
}
export function resumeClock(clock, wall) {
  if (clock.paused === null) return;
  clock.wall += wall - clock.paused;
  clock.paused = null;
}
