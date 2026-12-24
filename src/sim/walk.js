// Footwork network: decides which foot to lift, when, where to put it down, how high and how fast,
// and where the body weight should go meanwhile. Trained by core/src/bin/footwork.rs, which has the same code in Rust.
import { NET } from './net.js';
const IN = 27, HID = 32, OUT = 7, W1 = (IN + 1) * HID, W2 = W1 + (HID + 1) * HID;
const MID = [0, 0, 0, 0, 0, 0.35, 0.10], SCALE = [1, 1, 1, 0.3, 0.7, 0.2, 0.05];
const W = Float64Array.from(NET), a = new Float64Array(HID), b = new Float64Array(HID), o = new Float64Array(OUT);
function layer(at, x, y) { const n = x.length; for (let i = 0; i < y.length; i++, at += n + 1) { let s = W[at + n]; for (let j = 0; j < n; j++) s += W[at + j] * x[j]; y[i] = s; } }
/** 27 observations in; out: [left, right, ready to lift, weight target, landing place, swing time, height] */
export function footwork(x) {
  layer(0, x, a); for (let i = 0; i < HID; i++) a[i] = Math.tanh(a[i]);
  layer(W1, a, b); for (let i = 0; i < HID; i++) b[i] = Math.tanh(b[i]);
  layer(W2, b, o); return Array.from(o, (y, i) => MID[i] + SCALE[i] * y);
}
let on = NET.length === W2 + (HID + 1) * OUT;
/** false: fighters created from now on use the hand-written step rules instead. */
export function useNetwork(x) { on = x; }
export const networkOn = () => on;
