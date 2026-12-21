/* Joseph's 3D mosasaurus, alive in the Finance background: it swims a lap behind the painted fish and the palace,
   roars when the page opens, and dives as he scrolls to the numbers.
   Model: tools/mosasaurus/build.sh. Movement: swimmer.js. Cutout: tools/mosasaurus/cutout.py. */
import {
  DirectionalLight, HemisphereLight, LinearFilter, OrthographicCamera, Scene, TextureLoader, Vector3, Vector4, WebGLRenderer,
} from '../three/three.module.min.js';
import { GLTFLoader } from '../three/addons/GLTFLoader.js';
import { NODES, createSwimmer } from './swimmer.js';
import { clock, driftShader, files } from '../scene/drift.js';

const ROOF = .60;                 // the cutout and the canvas start here, just above the waterline
const ROAR_AFTER = 1.2;

const bodyShader = `
  uniform vec3 spine[${NODES}], spineRight[${NODES}], spineUp[${NODES}];
  uniform float swimPhase, swimJaw, swimFlare, swimStroke, swimSize;
  varying float swimAlong;

  vec2 swimTurn(vec2 q, float a) { float c = cos(a), s = sin(a); return vec2(c * q.x - s * q.y, s * q.x + c * q.y); }

  void swimFlap(inout vec3 p, inout vec3 n, vec2 root, float angle) {
    float side = p.x < 0. ? -1. : 1.;
    p.xy = swimTurn(vec2(p.x * side, p.y) - root, angle) + root;
    n.xy = swimTurn(vec2(n.x * side, n.y), angle);
    p.x *= side; n.x *= side;
  }

  void swimBody(inout vec3 p, inout vec3 n) {
    float out_ = abs(p.x);
    // The lower jaw turns on its hinge; the skin of the cheek stretches between.
    vec2 d = p.zy - vec2(.63, .03);
    float jaw = smoothstep(-.02, .10, d.x) * (1. - smoothstep(.02, .42, atan(d.y, d.x))) * swimJaw;
    p.zy = swimTurn(d, jaw) + vec2(.63, .03);
    n.zy = swimTurn(n.zy, jaw);
    // Flippers: slow strokes from the shoulder, the back pair a beat later.
    float front = smoothstep(.17, .34, out_) * smoothstep(.10, .20, p.z);
    float back = smoothstep(.09, .17, out_) * smoothstep(.13, .25, -p.y) * (1. - smoothstep(.02, .12, p.z));
    swimFlap(p, n, vec2(.15, -.07), front * (.05 + swimFlare + .20 * swimStroke * sin(swimPhase * .62)));
    swimFlap(p, n, vec2(.10, -.13), back * (.04 + swimFlare * .5 + .17 * swimStroke * sin(swimPhase * .62 - 1.3)));
    // Every slice sits on its own place along the spine.
    float at = clamp((.97 - p.z) / 2.02, 0., 1.) * ${(NODES - 1).toFixed(1)};
    int i = int(min(floor(at), ${(NODES - 2).toFixed(1)}));
    float f = at - float(i);
    vec3 right = normalize(mix(spineRight[i], spineRight[i + 1], f)), up = normalize(mix(spineUp[i], spineUp[i + 1], f));
    vec3 ahead = cross(right, up);
    // A curve through the slices, so the skin never shows a corner.
    vec3 a = spine[max(i - 1, 0)], b = spine[i], c = spine[i + 1], e = spine[min(i + 2, ${NODES - 1})];
    vec3 centre = .5 * (2. * b + (c - a) * f + (2. * a - 5. * b + 4. * c - e) * f * f + (3. * b - a - 3. * c + e) * f * f * f);
    swimAlong = at / ${(NODES - 1).toFixed(1)};
    p = centre + (right * p.x + up * p.y) * swimSize;
    n = normalize(right * n.x + up * n.y + ahead * n.z);
  }
`;

function swims(material, uniforms) {
  material.metalness = 0;
  material.metalnessMap = null;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${bodyShader}`)
      .replace('#include <beginnormal_vertex>', `
        vec3 swimPoint = position, objectNormal = normal;
        swimBody(swimPoint, objectNormal);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = swimPoint;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float swimAlong;
        uniform float swimGlow;
        uniform sampler2D cutout;
        uniform vec4 cutoutMap;
        ${driftShader}`)
      // Deep blue skin with glowing stars, as in Joseph's picture.
      .replace('#include <map_fragment>', `#include <map_fragment>
        float tint = diffuseColor.b / max(diffuseColor.r, .004);
        float blue = smoothstep(1.25, 2.4, tint) * (1. - smoothstep(.12, .3, diffuseColor.r));
        float star = smoothstep(2.4, 4., tint) * smoothstep(.06, .20, diffuseColor.b);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.28, 1.05, 1.6), blue);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = max(roughnessFactor, .62);`)
      .replace('#include <emissivemap_fragment>', `
        float swimLit = exp(-pow((swimAlong - swimGlow) / .15, 2.));
        totalEmissiveRadiance += vec3(.10, .62, 1.5) * star * (2. + 34. * swimLit);`)
      // Whatever is painted in front of it stays in front, wherever it has drifted to.
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        vec2 cutAt = gl_FragCoord.xy * cutoutMap.zw + cutoutMap.xy, moved = drift(vec2(cutAt.x * 4480., (1. - cutAt.y * ${(1 - ROOF).toFixed(2)}) * 2520.));
        cutAt += vec2(-moved.x / 4480., moved.y / ${(2520 * (1 - ROOF)).toFixed(1)});
        gl_FragColor *= 1. - texture2D(cutout, cutAt).r;`);
  };
}

function createView(model, cutout, creatures, school) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0, 0);
  const camera = new OrthographicCamera(0, 1, 0, -1, .1, 10), scene = new Scene();
  camera.position.z = 5;
  scene.add(model, new HemisphereLight(0xa9dcf2, 0x1d4c70, 2.1));
  const light = (colour, strength, x, y, z) => {
    const lamp = new DirectionalLight(colour, strength);
    lamp.position.set(x, y, z);
    scene.add(lamp);
  };
  light(0xc9f1ff, 2.6, 1.5, 5, 1.6);     // the shafts coming down through the surface
  light(0x9fd0f5, 1.1, -2, .6, 4);       // the water in front
  light(0xffb98a, .4, 3, -2.5, -1.5);    // the coral and palace behind and below

  for (const map of [cutout, creatures, school]) { map.generateMipmaps = false; map.minFilter = map.magFilter = LinearFilter; }
  creatures.flipY = school.flipY = false;
  const vectors = () => ({ value: Array.from({ length: NODES }, () => new Vector3()) }), number = value => ({ value });
  const clockTime = number(0), clockAmount = number(0);
  const uniforms = {
    spine: vectors(), spineRight: vectors(), spineUp: vectors(),
    swimPhase: number(0), swimJaw: number(0), swimFlare: number(0), swimStroke: number(1), swimSize: number(1), swimGlow: number(-1),
    cutout: number(cutout), cutoutMap: number(new Vector4()),
    driftCreatures: number(creatures), driftSchool: number(school), driftTime: clockTime, driftAmount: clockAmount,
  };
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    swims(mesh.material, uniforms);
  });

  return {
    canvas: renderer.domElement,
    resize(width, height, ratio, view) {
      Object.assign(camera, { left: view.left, right: view.right, top: view.top, bottom: view.bottom });
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      const w = renderer.domElement.width, h = renderer.domElement.height, deep = (1 - ROOF) * .5625;
      uniforms.cutoutMap.value.set(view.left, (view.bottom + .5625) / deep, (view.right - view.left) / w, (view.top - view.bottom) / deep / h);
    },
    draw(body) {
      model.visible = !body.gone;
      for (let i = 0; i < NODES; i++) {
        uniforms.spine.value[i].copy(body.place[i]);
        uniforms.spineRight.value[i].copy(body.right[i]);
        uniforms.spineUp.value[i].copy(body.up[i]);
      }
      uniforms.swimPhase.value = body.phase;
      uniforms.swimJaw.value = body.jaw;
      uniforms.swimFlare.value = body.flare;
      uniforms.swimStroke.value = body.stroke;
      uniforms.swimSize.value = body.size;
      uniforms.swimGlow.value = body.glow;
      clockTime.value = clock.seconds;
      clockAmount.value = clock.amount * clock.amount * (3 - 2 * clock.amount);
      renderer.render(scene, camera);
    },
    dispose() { renderer.dispose(); renderer.forceContextLoss(); },
  };
}

export async function mountMosasaurus({ model: modelUrl, cutout: cutoutUrl }) {
  // Exactly over the painting (body::before), and under everything else on the page.
  const water = document.createElement('div');
  water.setAttribute('aria-hidden', 'true');
  water.style.cssText = 'position:fixed;inset:0 0 auto;height:100vh;height:100lvh;z-index:-1;pointer-events:none;overflow:hidden';
  document.body.append(water);

  const picture = url => new TextureLoader().loadAsync(url);
  const [{ scene: model }, ...maps] = await Promise.all([new GLTFLoader().loadAsync(modelUrl), picture(cutoutUrl), picture(files.creatures), picture(files.school)]);
  const view = createView(model, ...maps), canvas = view.canvas, swimmer = createSwimmer();
  canvas.dataset.mosasaurus = '';
  canvas.style.cssText = 'position:absolute;left:0;display:block;opacity:0;transition:opacity .6s ease';
  water.append(canvas);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let animation = null, previous = null, drawn = '', stopped = false, held = false, waited = 0, roared = false;

  function place() {
    const width = water.clientWidth, height = water.clientHeight;
    if (!width || !height) return false;
    const art = Math.max(width, height * 16 / 9), from = (width - art) / 2;
    const top = Math.floor(ROOF * art * 9 / 16), deep = height - top, ratio = Math.min(2, devicePixelRatio || 1);
    if (deep < 40) return false;                         // too short a window to show any water
    const now = `${width} ${height} ${ratio}`;
    if (now !== drawn) {
      Object.assign(canvas.style, { top: `${top}px`, width: `${width}px`, height: `${deep}px` });
      const seen = { left: -from / art, right: (width - from) / art, top: -top / art, bottom: -height / art };
      view.resize(width, deep, ratio, seen);
      swimmer.plan(seen);
      drawn = now;
    }
    return true;
  }
  function pause() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = previous = null;
  }
  function advance(seconds) {
    swimmer.advance(seconds);
    if (!roared && (waited += seconds) > ROAR_AFTER) { roared = true; swimmer.roar(); }
  }
  function tick(now) {
    animation = null;
    if (previous !== null) advance((now - previous) / 1000);
    previous = now;
    const body = swimmer.pose();
    view.draw(body);
    if (body.gone) { previous = null; return; }          // it rests, out of sight, while he reads the numbers
    animation = requestAnimationFrame(tick);
  }
  function sync() {
    if (stopped || !place()) return;
    if (!held) view.draw(swimmer.pose());
    canvas.style.opacity = 1;
    if (still.matches || document.hidden || held) pause();
    else if (animation === null && !swimmer.state.gone) animation = requestAnimationFrame(tick);
  }
  // The numbers rise over the water from below, so it goes at the first touch of the scroll.
  let last = scrollY;
  if (last > 6 && !still.matches) swimmer.dive();      // the page reopened part way down
  function scrolled() {
    if (still.matches) return;
    const down = scrollY > last;
    last = scrollY;
    if (down && scrollY > 6) swimmer.dive();
    else if (!down && scrollY < innerHeight * .4) swimmer.surface();
    sync();
  }

  canvas.addEventListener('webglcontextlost', () => { stopped = true; pause(); water.remove(); }, { once: true });
  new ResizeObserver(sync).observe(water);
  addEventListener('scroll', scrolled, { passive: true });
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);

  return {
    roar() { swimmer.roar(); sync(); },
    // For checking the movement moment by moment.
    hold() { held = true; pause(); },
    run(seconds) { for (let t = 0; t < seconds - 1e-6; t += 1 / 60) advance(1 / 60); view.draw(swimmer.pose()); return swimmer.state; },
    swimmer,
  };
}

const file = name => new URL(name, import.meta.url).href;
export const mosasaurus = mountMosasaurus({ model: file('mosasaurus.glb'), cutout: file('cutout.webp') }).catch(error => console.warn('Mosasaurus not shown:', error));
