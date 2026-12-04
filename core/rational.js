const absBig = value => value < 0n ? -value : value;
function gcdBig(a, b) {
  a = absBig(a);
  b = absBig(b);
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}
export const Rational = {
  of(value, denominator = 1n) {
    let n = BigInt(value);
    let d = BigInt(denominator);
    if (d === 0n) throw Error('拍位比例分母不能为零。');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcdBig(n, d);
    return {n: n / g, d: d / g};
  },
  add(a, b) { return this.of(a.n * b.d + b.n * a.d, a.d * b.d); },
  sub(a, b) { return this.of(a.n * b.d - b.n * a.d, a.d * b.d); },
  abs(a) { return a.n < 0n ? {n: -a.n, d: a.d} : a; },
  cmp(a, b) {
    const left = a.n * b.d;
    const right = b.n * a.d;
    return left === right ? 0 : left < right ? -1 : 1;
  },
  number(a) { return Number(a.n) / Number(a.d); },
  zero() { return {n: 0n, d: 1n}; },
};
