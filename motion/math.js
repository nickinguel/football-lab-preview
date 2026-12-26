// Football.Motion : primitives numériques pures, sans Three.js ni Unity.
// Portage C# direct possible ; toutes les entrées/sorties sont des nombres.
export function clamp(value, min, max) {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
    throw new RangeError('clamp expects finite numbers and min <= max');
  }
  return Math.max(min, Math.min(max, value));
}
export function lerp(a, b, t) {
  return a + (b - a) * t;
}
export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}
export function normalizedPhase(seconds, start, end) {
  if (!Number.isFinite(seconds) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new RangeError('expected finite time and end > start');
  }
  return clamp((seconds - start) / (end - start), 0, 1);
}
export function interpolate3(a, b, t) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 3 || b.length !== 3) {
    throw new TypeError('expected two three-component arrays');
  }
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
