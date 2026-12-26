// Interpolation temporelle des échantillons du rejeu.
// Hermite cubique avec tangentes centrées, borné entre les deux échantillons
// pour éviter les dépassements lors des changements brusques de direction.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function interpolateClamped(previous, start, end, next, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const m0 = (end - previous) * 0.5;
  const m1 = (next - start) * 0.5;
  const value = (2 * t3 - 3 * t2 + 1) * start
    + (t3 - 2 * t2 + t) * m0
    + (-2 * t3 + 3 * t2) * end
    + (t3 - t2) * m1;
  return clamp(value, Math.min(start, end), Math.max(start, end));
}

const TAU = Math.PI * 2;
const unwrap = (from, to) => from + ((((to - from + Math.PI) % TAU) + TAU) % TAU - Math.PI);

export function interpolateAngle(previous, start, end, next, t) {
  const p = unwrap(start, previous);
  const e = unwrap(start, end);
  const n = unwrap(e, next);
  return interpolateClamped(p, start, e, n, t);
}
