/* Life in the Finance background: the two big waves, the sea, the fish, the jellyfish and the lights.
   One canvas lies exactly over the painting (body::before) and under the mosasaurus. Everywhere it draws nothing, the
   painting shows through untouched. Maps: tools/scene/maps.py. Creature movement and the shared clock: drift.js.
   Units: pixels of the 4480 x 2520 painting, y down. */
import { clock, driftShader, files } from './drift.js';

const W = 4480, H = 2520;
const CALM = .4;                                       // pace of the two big waves and their spray (Joseph, 21 Dec 2026)

const header = `#version 300 es
  precision highp float;
  #define texture2D texture
`;
const fullVertex = `${header}
  uniform vec4 view;                                   // left, top, right, bottom in painting pixels
  out vec2 p;
  void main() {
    vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    p = mix(view.xy, view.zw, q);
    gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0., 1.);
  }`;

const paintingFragment = `${header}
  in vec2 p;
  out vec4 colour;
  uniform sampler2D plate, waves;
  ${driftShader}

  vec3 paint(vec2 q) { return texture(plate, q / vec2(${W}., ${H}.), -.6).rgb; }

  float grain(vec2 q) {
    vec2 i = floor(q), f = fract(q);
    f = f * f * (3. - 2. * f);
    vec4 v = fract(vec4(0., .1031, .11369, .21679) + dot(i, vec2(.1031, .11369)));
    v *= v + 33.33;
    v = fract(v * (v + v));
    return mix(mix(v.x, v.y, f.x), mix(v.z, v.w, f.x), f.y);
  }

  // The Garden's sea (Garden Desktop/prototype/sea.js, oceanSwell and its night light), same size and speed.
  vec2 oceanSwell(vec2 q) {
    float t = driftTime;
    float bend = 1.9 * sin(q.x * .013 + q.y * .018) + 1.2 * sin(q.x * .028 - q.y * .017 + t * .45);
    float swell = sin(q.y * .105 + q.x * .019 + bend - t * 2.25);
    float chop = sin(q.y * .237 - q.x * .032 - .67 * bend - t * 3.2);
    return vec2(1.1 * swell + .7 * chop, 3.1 * swell + 1.35 * chop);
  }

  vec4 sea(vec2 q) {
    // The figure stands still, and so does the waterline the mosasaurus swims under.
    float figure = 1. - smoothstep(20., 34., abs(q.x - 2246.)) * 1.;
    figure *= 1. - smoothstep(1398., 1416., q.y);
    float mask = smoothstep(1378., 1404., q.y) * (1. - smoothstep(1496., 1522., q.y)) * (1. - figure);
    if (mask < .004) return vec4(0.);
    float depth = smoothstep(1366., 1470., q.y);
    vec2 swell = oceanSwell(q);
    vec3 c = paint(q + swell * mask * mix(.28, 1., depth) * driftAmount);
    float light = dot(c, vec3(.2126, .7152, .0722));
    float sparkle = grain(vec2(q.x * .026 + driftTime * .87, q.y * .16 - driftTime * 1.4));
    float crest = smoothstep(.3, 3.3, swell.y) * smoothstep(.27, .93, sparkle);
    float reflection = smoothstep(.10, .38, light);
    float gold = smoothstep(.02, .16, c.r - c.b);
    c += (crest - .22 * gold) * reflection * mix(vec3(.052, .095, .153), c * .6, gold) * driftAmount;
    return vec4(c, 1.) * mask;
  }

  vec4 bigWaves(vec2 q) {
    vec3 map = texture(waves, q / vec2(${W}., ${H}.)).rgb;
    if (map.r < .004) return vec4(0.);
    vec2 way = (map.gb * 255. - 127.5) / 127.5;
    float pace = length(way), t = driftTime * ${CALM};
    float side = q.x < 2240. ? 1. : -1., tall = smoothstep(1330., 700., q.y) * smoothstep(.12, .8, pace);
    // The whole wave gathers and swells.
    vec2 heave = vec2(side * 13. * sin(t * 1.15 - q.y * .0034), 20. * sin(t * 1.15 + side * q.x * .0030 + .8)) * tall * map.r;     // still at its outer edge, so no second outline shows against the painting
    q -= heave * driftAmount;
    // Foam boils where it is.
    vec3 here = paint(q);
    float foam = smoothstep(.16, .42, dot(here, vec3(.2126, .7152, .0722))) * smoothstep(.10, .5, pace);
    vec2 boil = vec2(grain(q * .016 + vec2(t * .9, -t * 1.7)), grain(q * .016 + vec2(40. - t * 1.1, t * 1.5))) - .5;
    q += boil * 22. * foam * map.r * driftAmount;
    // The water itself runs along its painted streaks: two copies, each fading out before it starts again.
    float turn = t / 1.7 + 1.6 * grain(q * .0022);
    float a = fract(turn), b = fract(turn + .5), w = abs(2. * a - 1.);
    vec2 run = way * mix(235., 150., foam) * map.r * driftAmount;
    vec3 c = mix(paint(q - run * (a - .5)), paint(q - run * (b - .5)), w);
    // Two copies laid together look soft; give back the contrast they lose.
    vec3 around = textureLod(plate, q / vec2(${W}., ${H}.), 5.).rgb;
    float lost = mix(1., 1. / sqrt(w * w + (1. - w) * (1. - w)), .55 * driftAmount * smoothstep(.05, .3, pace));
    c = max(around + (c - around) * lost, 0.);
    return vec4(c, 1.) * map.r;
  }

  vec4 creatures(vec2 q) {
    vec3 own = driftOwn(q);
    float mask = smoothstep(0., .06, max(own.r, max(own.g, own.b)));
    if (mask < .004) return vec4(0.);
    return vec4(paint(q - drift(q)), 1.) * mask;
  }

  // Lamps in the coral tree, the palace and the pearl swell and settle, each patch in its own time. Only light is added.
  vec3 glow(vec2 q) {
    if (q.y < 1560. || (q.x > 1010. && q.x < 2560.)) return vec3(0.);
    vec3 c = paint(q);
    float warm = smoothstep(.30, .85, c.r) * smoothstep(.02, .30, c.r - c.b);
    float pearl = (1. - smoothstep(.55, 1., length((q - vec2(3655., 1715.)) / vec2(200., 150.)))) * smoothstep(.45, .9, c.g);
    float patch_ = grain(q * .006 + 3.) * 6.283 * 2.;
    float beat = .5 + .5 * sin(driftTime * 1.25 + patch_), slow = .5 + .5 * sin(driftTime * .8);
    return c * (warm * .30 * beat + pearl * .16 * slow) * (1.15 - c) * driftAmount;
  }

  void main() {
    vec4 c = vec4(0.);
    if (p.y < 1420.) c = bigWaves(p);
    if (p.y > 1360. && p.y < 1530.) { vec4 s = sea(p); c = s + c * (1. - s.a); }
    if (p.y > 1552.) { c = creatures(p); c.rgb += glow(p); }
    colour = c;
  }`;

const sprayVertex = `${header}
  uniform vec4 view; uniform vec2 pixels; uniform float driftTime, driftAmount;
  in vec4 place; in vec2 own;                          // x, y, way out of the crest · size, seed
  out float fade; out float soft;
  float chance(float n) { return fract(sin(n * 78.23 + own.y * 191.3) * 4375.5); }
  void main() {
    float life = mix(1.0, 2.1, chance(1.)) , t = driftTime * ${CALM} / life + chance(2.), age = fract(t) * life, throw_ = floor(t);
    float force = mix(70., 250., chance(3. + throw_)) * own.x;
    float toward = place.x < 2240. ? 1. : -1.;
    vec2 speed = place.zw * force + vec2(toward * 70., -95.) * own.x * mix(.5, 1.3, chance(5. + throw_));
    vec2 at = place.xy + speed * age + vec2(0., 150. * own.x) * age * age;
    fade = smoothstep(0., .14, fract(t)) * (1. - smoothstep(.55, 1., fract(t))) * driftAmount;
    float size = mix(3., 9., pow(chance(7. + throw_), 3.)) * mix(.3, 1., own.x);
    soft = chance(8. + throw_);
    at = (at - view.xy) / (view.zw - view.xy);
    gl_Position = vec4(at.x * 2. - 1., 1. - at.y * 2., 0., 1.);
    gl_PointSize = max(size * pixels.x / (view.z - view.x), 1.3);
  }`;
const sprayFragment = `${header}
  in float fade; in float soft;
  out vec4 colour;
  void main() {
    float d = length(gl_PointCoord * 2. - 1.);
    float a = (1. - smoothstep(.35, 1., d)) * fade * mix(.45, .9, soft);
    colour = vec4(vec3(.72, .85, .92) * a, a);
  }`;

const picture = async src => { const image = new Image(); image.src = src; await image.decode(); return image; };

function build(canvas, { plate, waves, creatures, school, spray }) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return null;
  const program = (vertex, fragment) => {
    const made = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(made, shader); gl.deleteShader(shader);
    }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(made));
    const places = new Map();
    return { use: () => gl.useProgram(made), at: name => gl.getAttribLocation(made, name),
      set(name, ...v) {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
        gl[`uniform${v.length}f`](places.get(name), ...v);
      },
      sampler(name, unit) { gl.uniform1i(gl.getUniformLocation(made, name), unit); } };
  };
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const texture = (unit, source, mips) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    const set = (name, value) => gl.texParameteri(gl.TEXTURE_2D, name, value);
    set(gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    set(gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    // At the painting's own edges the water folds back on itself, so no smear shows.
    set(gl.TEXTURE_WRAP_S, mips ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    set(gl.TEXTURE_WRAP_T, mips ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
  };
  let source = plate;
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (most < W) {
    source = document.createElement('canvas'); source.width = 2240; source.height = 1260;
    source.getContext('2d').drawImage(plate, 0, 0, 2240, 1260);
  }
  texture(0, source, true); texture(1, waves); texture(2, creatures); texture(3, school);

  const painting = program(fullVertex, paintingFragment), drops = program(sprayVertex, sprayFragment);
  painting.use();
  ['plate', 'waves', 'driftCreatures', 'driftSchool'].forEach((name, unit) => painting.sampler(name, unit));
  const points = (shader, rows, layout) => {
    const vao = gl.createVertexArray(), stride = rows[0].length * 4; let offset = 0;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rows.flat()), gl.STATIC_DRAW);
    for (const [name, size] of layout) {
      const at = shader.at(name);
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset); offset += size * 4;
    }
    return { draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.POINTS, 0, rows.length); } };
  };
  const plain = gl.createVertexArray();
  const dropPoints = points(drops, spray.map((s, i) => [...s, i * .137]), [['place', 4], ['own', 2]]);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  if (gl.getError()) return null;

  return {
    draw(view, seconds, amount) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const shader of [painting, drops]) {
        shader.use();
        shader.set('view', ...view); shader.set('driftTime', seconds); shader.set('driftAmount', amount);
        if (shader !== painting) shader.set('pixels', canvas.width, canvas.height);
        if (shader === painting) { gl.bindVertexArray(plain); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
        else dropPoints.draw();
      }
    },
  };
}

export async function mountScene({ plate: plateUrl }) {
  const here = name => new URL(name, import.meta.url).href, list = async name => (await fetch(here(name))).json();
  const holder = document.createElement('div');
  holder.setAttribute('aria-hidden', 'true');
  holder.style.cssText = 'position:fixed;inset:0 0 auto;height:100vh;height:100lvh;z-index:-1;pointer-events:none;overflow:hidden';
  document.body.prepend(holder);                       // first, so the mosasaurus swims over it
  const canvas = document.createElement('canvas');
  canvas.dataset.scene = '';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';

  const [plate, waves, creatures, school, spray] = await Promise.all([
    picture(plateUrl), picture(here('waves.webp')), picture(files.creatures), picture(files.school), list('spray.json')]);
  const scene = build(canvas, { plate, waves, creatures, school, spray });
  if (!scene) { holder.remove(); return null; }
  holder.append(canvas);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let view = null, frame = null, last = null, rate = 0, stopped = false, held = false;

  function place() {
    const width = holder.clientWidth, height = holder.clientHeight;
    if (!width || !height) return false;
    const ratio = Math.min(2, devicePixelRatio || 1), art = Math.max(width, height * W / H), scale = W / art, left = (art - width) / 2;
    const w = Math.min(W, Math.round(width * ratio)), h = Math.round(w * height / width);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    view = [left * scale, 0, (left + width) * scale, height * scale];
    return true;
  }
  const reading = () => scrollY > innerHeight * .85;   // the numbers cover the picture, so it comes to rest
  const wanted = () => !(stopped || held || document.hidden || still.matches);
  function advance(seconds) {
    rate += ((reading() ? 0 : 1) - rate) * (1 - Math.exp(-seconds * 3));
    clock.seconds += seconds * rate;
    clock.amount = Math.min(1, clock.amount + seconds / 1.6);
  }
  const ease = v => v * v * (3 - 2 * v);
  const show = () => scene.draw(view, clock.seconds, ease(clock.amount));
  function tick(now) {
    frame = null;
    if (!wanted()) return sync();
    // 30 frames a second, as the Garden's water.
    if (last === null || now - last >= 29) {
      if (last !== null) advance(Math.min(.1, (now - last) / 1000));
      last = now;
      show();
    }
    if (reading() && rate < .004) { last = null; return; }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    if (stopped || !place()) return;
    if (still.matches) clock.amount = 0;
    canvas.hidden = still.matches;
    if (!wanted()) { if (frame !== null) cancelAnimationFrame(frame); frame = last = null; if (!still.matches && !held) show(); return; }
    show();
    if (frame === null && !(reading() && rate < .004)) frame = requestAnimationFrame(tick);
  }
  canvas.addEventListener('webglcontextlost', () => { stopped = true; clock.amount = 0; holder.remove(); }, { once: true });
  new ResizeObserver(sync).observe(holder);
  addEventListener('scroll', () => { if (frame === null && !reading()) sync(); }, { passive: true });
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);
  sync();
  return {
    // For checking the movement moment by moment.
    hold() { held = true; sync(); },
    at(seconds) { clock.seconds = seconds; clock.amount = 1; place(); show(); },
  };
}
