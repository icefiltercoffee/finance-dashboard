/* How the painted fish, the school and the jellyfish move, and the one clock everything shares.
   Used twice: scene.js moves the painting with it, and the mosasaurus moves its cutout with it,
   so he always passes behind the creatures wherever they are at that moment.
   Units: pixels of the 4480 x 2520 painting, y down. His tail beats every 2.6 s; none of these share that beat. */
export const clock = { seconds: 0, amount: 0 };        // amount: 0 = exactly as painted, 1 = full movement

export const files = { creatures: new URL('creatures.webp', import.meta.url).href, school: new URL('school.webp', import.meta.url).href };

export const driftShader = `
  uniform sampler2D driftCreatures, driftSchool;
  uniform float driftTime, driftAmount;

  // One wave from head to tail: the head stays calm, the fins come last and trail behind the body.
  vec2 driftFish(vec2 p, vec2 head, vec2 tail, float wide, float beat, float start) {
    vec2 along = tail - head; float size = length(along); along /= size;
    vec2 across = vec2(-along.y, along.x);
    float s = clamp(dot(p - head, along) / size, 0., 1.1), out_ = dot(p - head, across) / size;
    float t = driftTime * beat + start;
    float body = (.05 + .95 * pow(s, 1.55)) * sin(t - 5.6 * s);
    float fin = .34 * smoothstep(.05, .20, abs(out_)) * sin(t - 7.4 * s - 5. * abs(out_) - .9);
    vec2 roam = vec2(sin(driftTime * .43 + start), .7 * sin(driftTime * .61 + start * 2.)) * wide * .30;
    return across * wide * (body + fin) + along * wide * .16 * s * sin(t * .5) + roam;
  }

  // The bell draws in quickly and opens slowly; each push lifts it, and the threads follow.
  vec2 driftJelly(vec2 p, vec2 bell, vec2 end, float wide, float beat, float start) {
    vec2 along = end - bell; float size = length(along); along /= size;
    vec2 across = vec2(-along.y, along.x);
    float s = clamp(dot(p - bell, along) / size, -.3, 1.1), out_ = dot(p - bell, across);
    float t = driftTime * beat + start, push = pow(.5 + .5 * sin(t + .5 * sin(t)), 2.);
    float hood = 1. - smoothstep(.10, .42, s);
    vec2 shift = across * out_ * -.15 * push * hood;
    shift += across * wide * .8 * pow(max(s, 0.), 1.3) * sin(t - 5.2 * max(s, 0.));
    shift -= along * wide * (.75 * sin(t - .9 - 1.1 * max(s, 0.)));
    return shift + vec2(sin(driftTime * .31 + start) * wide * .5, 0.);
  }

  vec2 driftSmall(vec2 p) {
    vec2 fish = texture2D(driftSchool, (p - vec2(1320., 2298.)) / vec2(652., 180.)).rg;
    float own = fish.y * 6.283;
    float flick = 5.5 * pow(fish.x, 1.4) * sin(driftTime * 9.5 + 2. * sin(driftTime * .5 + own) + own - 2.4 * fish.x);
    return vec2(24. * sin(driftTime * .47) + 3. * sin(driftTime * .9 + own), 9. * sin(driftTime * .71 + 1.) + 2.5 * sin(driftTime * 1.1 + own) + flick);
  }

  // How far the painting has moved at p. Zero everywhere but on a creature and the water close round it.
  vec3 driftOwn(vec2 p) {                             // fades out before the waterline, so no edge shows
    return texture2D(driftCreatures, vec2(p.x / 4480., (p.y - 1512.) / 1008.)).rgb * smoothstep(1552., 1660., p.y);
  }
  vec2 drift(vec2 p) {
    if (p.y < 1552. || p.x < 640. || p.x > 3080.) return vec2(0.);
    vec3 own = driftOwn(p);
    vec2 shift = vec2(0.);
    if (own.r > .003) shift += own.r * (
      p.x < 1230. ? driftJelly(p, vec2(1113., 2165.), vec2(835., 2443.), 24., 1.55, 0.) :
      p.x < 2590. ? driftFish(p, vec2(2414., 2222.), vec2(1478., 2130.), 40., 1.78, 0.) :
                    driftJelly(p, vec2(2777., 1725.), vec2(2930., 1887.), 17., 1.9, 2.1));
    if (own.g > .003) shift += own.g * (
      p.y < 2000. ? driftFish(p, vec2(2614., 1847.), vec2(2070., 1757.), 28., 2.1, 1.7) :
      p.y < 2180. ? driftJelly(p, vec2(2409., 2066.), vec2(2322., 2113.), 9., 2.3, 4.) :
                    driftJelly(p, vec2(2595., 2327.), vec2(2409., 2435.), 19., 1.7, 3.2));
    if (own.b > .003) shift += own.b * (
      p.y < 2180. ? driftFish(p, vec2(2254., 1962.), vec2(1977., 2017.), 17., 3.1, 4.4) : driftSmall(p));
    return shift * driftAmount;
  }
`;
