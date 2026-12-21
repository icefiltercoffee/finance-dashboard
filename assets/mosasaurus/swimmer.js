/* How the mosasaurus moves: where it is, where it is heading, and how its body follows.
   No drawing here. Units: 1 = the painting's width; x right, y up (the painting's top is 0), z towards you. */
import { Vector3 } from '../three/three.module.min.js';

export const NODES = 33;                       // slices of the body, nose to tail
const NOSE = .97, TAIL = -1.05, CHEST = .35;   // along the model
const MODEL = 1.9;                             // the model's length
const CRUISE = .046, DIVE = .36;
const STEP = 1 / 120;
const UP = new Vector3(0, 1, 0);
const TILT = 7 * Math.PI / 180;                // seen from slightly above, as before

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = t => t * t * t * (t * (6 * t - 15) + 10);
const smooth = (a, b, v) => ease(clamp((v - a) / (b - a), 0, 1));
const keyed = keys => t => {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) return mix(keys[i - 1][1], keys[i][1], ease((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])));
  return keys.at(-1)[1];
};

/* The roar: the head goes up, the jaw opens, both hold still, then settle. The body only glides. */
const JAW_SHUT = .5;
const ROAR = {
  seconds: 3,
  slow: keyed([[0, 1], [.9, .5], [1.9, .5], [3, 1]]),
  neck: keyed([[0, 0], [1, .64], [1.8, .64], [2.9, 0]]),
  jaw: keyed([[.3, JAW_SHUT], [1, -.40], [1.8, -.40], [2.5, JAW_SHUT]]),
  flare: keyed([[0, 0], [1, .26], [1.8, .26], [2.9, 0]]),
  still: keyed([[0, 0], [.6, 1], [2.1, 1], [3, 0]]),
};
const SLOPE = .28;                             // the steepest it swims up or down on its lap

export function createSwimmer() {
  const at = new Vector3(), heading = new Vector3(-1, 0, 0), aim = new Vector3(), side = new Vector3();
  let size = .2, view = null, loop = null, along = 0;
  let trail = [], speed = CRUISE, phase = 0, bank = 0, mode = 'loop', roar = -1, gone = false, spare = 0;

  /* A long lap: left through the open water, round to face you, right behind the fish,
     and round again behind the palace. */
  function plan(next) {
    view = next;
    size = clamp((view.right - view.left) * .55, .145, .2);
    const radius = size * .42, left = Math.max(.262, view.left + .035), right = Math.max(left + radius * 2 + .05, Math.min(.80, view.right + .07));
    const out = Math.min(.70, -view.bottom / .5625 - .075) * -.5625, back = Math.min(.772, -view.bottom / .5625 - .055) * -.5625;
    const straight = right - left - 2 * radius, bend = Math.PI * radius, drop = bend + Math.min(straight, size * 1.1), length = 2 * (straight + bend);
    loop = { length, start: Math.max(.425, view.left + .185), at(d, into) {
      d = ((d % length) + length) % length;
      if (d < straight) return into.set(right - radius - d, out, -radius);
      d -= straight;
      if (d < bend) { const a = d / radius; return into.set(left + radius - Math.sin(a) * radius, mix(out, back, ease(d / drop)), -Math.cos(a) * radius); }
      d -= bend;
      if (d < straight) return into.set(left + radius + d, mix(out, back, ease(Math.min(1, (bend + d) / drop))), radius);
      d -= straight;
      const a = d / radius; return into.set(right - radius + Math.sin(a) * radius, mix(back, out, ease(d / bend)), Math.cos(a) * radius);
    } };
    loop.from = right - radius - loop.start;
  }

  function remember() {
    const last = trail.at(-1), d = last ? last.d + last.p.distanceTo(at) : 0;
    if (last && d - last.d < size * .004) return;
    trail.push({ d, p: at.clone(), bank });
    while (trail.length > 2 && trail[1].d < d - size * 1.2) trail.shift();
  }

  /** Puts it in the open water with its body already behind it. */
  function begin() {
    trail = []; mode = 'loop'; roar = -1; gone = false; speed = CRUISE; bank = 0; spare = 0;
    // It opens on one straight, gentle climb into the light.
    const lane = loop.at(loop.from, side).clone();
    for (let d = size * 1.3; d >= 0; d -= size * .005) { at.set(lane.x + d, lane.y - .062 - d * SLOPE, lane.z); remember(); }
    along = loop.from;
    heading.set(-1, SLOPE, 0).normalize();
  }

  function nearest() {
    const p = new Vector3(); let best = 9;
    for (let d = 0; d < loop.length; d += .004) { const far = loop.at(d, p).distanceTo(at); if (far < best) { best = far; along = d; } }
  }

  function step() {
    const roaring = roar >= 0;
    let turn = 2.4, pace = CRUISE;
    if (mode === 'dive') {
      // Head first, the way it is already facing.
      aim.set((heading.x < 0 ? -1 : 1) * .42, -.9, heading.z * .25);
      turn = 5.2; pace = DIVE;
    } else {
      const ahead = size * .34;
      for (let i = 0; i < 400 && Math.hypot(loop.at(along, aim).x - at.x, aim.z - at.z) < ahead; i++) along += .0008;
      aim.sub(at);
      if (roaring) {
        // It holds its course and glides up, and the raised head always stays under the surface.
        aim.set(heading.x, 0, heading.z).normalize();
        aim.y = SLOPE * clamp((-.349 - size * .33 - at.y) / .04, 0, 1);
      } else if (mode === 'loop') {
        const most = SLOPE * Math.hypot(aim.x, aim.z);
        aim.y = clamp(aim.y, -most, most);
      }
      if (mode === 'rise') { const below = loop.at(along, side).y - at.y; pace = mix(CRUISE, .16, clamp(below / .11, 0, 1)); turn = 3.4; if (below < .012) mode = 'loop'; }
    }
    aim.normalize();
    const flat = Math.atan2(heading.x, heading.z);
    heading.lerp(aim, 1 - Math.exp(-turn * STEP)).normalize();
    let swing = Math.atan2(heading.x, heading.z) - flat;
    swing = Math.atan2(Math.sin(swing), Math.cos(swing)) / STEP;
    bank += (clamp(-swing * .32, -.38, .38) - bank) * (1 - Math.exp(-2 * STEP));
    speed += (pace - speed) * (1 - Math.exp(-(mode === 'loop' ? 1.5 : 3.6) * STEP));
    const now = speed * (roaring ? ROAR.slow(roar) : 1);
    at.addScaledVector(heading, now * STEP);
    phase += STEP * Math.min(10, .9 + 1.5 * now / CRUISE) * (roaring ? 1 - ROAR.still(roar) : 1);
    remember();
    if (roaring && (roar += STEP) >= ROAR.seconds) roar = -1;
    if (mode === 'dive' && at.y < view.bottom - size * 1.15) gone = true;
  }

  function behind(d, into) {
    let lo = 0, hi = trail.length - 1;
    if (d <= trail[0].d) { into.copy(trail[0].p).addScaledVector(heading, d - trail[0].d); return trail[0].bank; }
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (trail[mid].d <= d) lo = mid; else hi = mid; }
    const a = trail[lo], b = trail[hi], t = clamp((d - a.d) / (b.d - a.d || 1), 0, 1);
    into.lerpVectors(a.p, b.p, t);
    return mix(a.bank, b.bank, t);
  }

  const place = Array.from({ length: NODES }, () => new Vector3()), roll = new Float32Array(NODES);
  const body = { place, right: place.map(() => new Vector3()), up: place.map(() => new Vector3()), jaw: JAW_SHUT, flare: 0, phase: 0, stroke: 1, glow: -1, size: 0, gone: false };
  const forward = new Vector3(), direction = new Vector3();

  /** The body as it is now, slice by slice. */
  function pose() {
    const unit = size / MODEL * (1 + at.z * 1.3), gap = (NOSE - TAIL) / (NODES - 1), chest = Math.round((NOSE - CHEST) / gap), head = trail.at(-1).d;
    const r = Math.max(0, roar), on = roar >= 0;
    const neck = on ? ROAR.neck(r) : 0;
    const effort = clamp(speed / CRUISE, 1, 4), beat = phase;
    // Behind the chest every slice passes where the chest has been.
    for (let i = chest; i < NODES; i++) roll[i] = behind(head - (i - chest) * gap * unit, place[i]);
    // Ahead of it the neck carries the head, and leans into the turn.
    side.crossVectors(UP, heading).normalize();
    for (let i = chest - 1; i >= 0; i--) {
      const f = (chest - i) / chest, lift = neck * smooth(0, .62, f);
      direction.copy(heading).applyAxisAngle(side, -lift).applyAxisAngle(UP, -bank * .45 * f);
      place[i].copy(place[i + 1]).addScaledVector(direction, gap * unit);
      roll[i] = bank * (1 - .5 * f);
    }
    // One wave from the shoulders to the tail, always sideways, widest at the tail. The head stays quiet.
    for (let i = 0; i < NODES; i++) {
      forward.subVectors(place[Math.max(0, i - 1)], place[Math.min(NODES - 1, i + 1)]).normalize();
      body.right[i].crossVectors(UP, forward).normalize().applyAxisAngle(forward, roll[i]);
    }
    for (let i = 0; i < NODES; i++) {
      const s = i / (NODES - 1), wide = (.006 + .135 * s * s) * (.82 + .18 * effort) * unit;
      place[i].addScaledVector(body.right[i], wide * Math.sin(beat - s * 4.2));
    }
    for (let i = 0; i < NODES; i++) {
      forward.subVectors(place[Math.max(0, i - 1)], place[Math.min(NODES - 1, i + 1)]).normalize();
      body.right[i].addScaledVector(forward, -body.right[i].dot(forward)).normalize();
      body.up[i].crossVectors(forward, body.right[i]).applyAxisAngle(side.set(1, 0, 0), TILT);
      body.right[i].applyAxisAngle(side, TILT);
    }
    for (const p of place) p.y -= p.z * Math.sin(TILT);
    body.jaw = on ? ROAR.jaw(r) : JAW_SHUT + .05 * Math.sin(phase * .31);
    body.flare = on ? ROAR.flare(r) : 0;
    body.phase = beat;
    body.stroke = mode === 'dive' ? .45 : 1;
    // The stars in its skin light up from the head to the tail.
    body.glow = on ? mix(-.25, 1.35, clamp((r - .6) / 1.8, 0, 1)) : -1;
    body.size = unit;
    body.gone = gone;
    return body;
  }

  return {
    plan(next) { const first = !view, old = size; plan(next); if (first || Math.abs(old - size) > .004) begin(); else nearest(); },
    begin,
    advance(seconds) { spare += Math.min(.1, seconds); while (spare >= STEP) { spare -= STEP; if (!gone) step(); } },
    roar() { if (mode === 'loop' && roar < 0) roar = 0; },
    dive() { if (mode !== 'dive') { mode = 'dive'; roar = -1; } },
    /** Comes up again from below, or simply turns back if it has not gone yet. */
    surface() {
      if (mode !== 'dive') return;
      const fresh = gone;
      if (gone) {
        gone = false; trail = []; speed = .17; bank = 0;
        heading.set(-.34, .94, -.06).normalize();
        const x = loop.start + size * .12, y = view.bottom - size * .45;
        for (let d = size * 1.3; d >= 0; d -= size * .005) { at.set(x, y, -.04).addScaledVector(heading, -d); remember(); }
      }
      mode = 'rise';
      if (fresh) along = loop.from + size * .3; else nearest();
    },
    pose,
    get state() { return { mode, roar, gone, at: at.toArray(), speed }; },
  };
}
