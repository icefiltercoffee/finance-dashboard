/* Joseph's 3D Mosasaurus, swimming in the empty water of the Finance background.
   Built the way the Health & Fitness triceratops is: one live model, moved in the shader.
   Model: tools/mosasaurus/build.sh, from his "Cute Mosasaurus.glb". */
import {
  Box3, DirectionalLight, HemisphereLight, OrthographicCamera, Scene, Vector3, WebGLRenderer,
} from '../three/three.module.min.js';
import { GLTFLoader } from '../three/addons/GLTFLoader.js';

const FRAME_MS = 1000 / 30;
const MARGIN = 1.24;              // room round the animal for its own movement
/* The gap in the painting, as fractions of it: between the coral tree and the first fish. */
const GAP = { left: .238, right: .438, middle: .716 };

const swimShader = `
  uniform float swimTime;

  vec3 swimFlap(vec3 p, vec2 root, float angle) {
    float side = sign(p.x), c = cos(angle), s = sin(angle);
    vec2 q = vec2(abs(p.x), p.y) - root;
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y) + root;
    return vec3(side * q.x, q.y, p.z);
  }

  vec3 swimAt(vec3 p) {
    float t = swimTime, out_ = abs(p.x);
    // Flippers: slow strokes from the shoulder, the back pair a beat later.
    float front = smoothstep(.17, .34, out_) * smoothstep(.10, .20, p.z);
    float back = smoothstep(.09, .17, out_) * smoothstep(.13, .25, -p.y) * (1. - smoothstep(.02, .12, p.z));
    p = swimFlap(p, vec2(.15, -.07), front * (.05 + .20 * sin(t * 1.25)));
    p = swimFlap(p, vec2(.10, -.13), back * (.04 + .17 * sin(t * 1.25 - 1.3)));
    // The body: one wave running from the neck down to the tail, widest at the tail.
    float s = clamp((.95 - p.z) / 1.9, 0., 1.);
    p.x += (.012 + .135 * s * s) * sin(t * 1.25 - s * 4.2);
    p.y += .022 * s * s * sin(t * .83 - s * 2.5);
    return p;
  }

  vec3 swimNormal(vec3 p, vec3 n) {
    vec3 a = normalize(abs(n.y) < .9 ? cross(n, vec3(0., 1., 0.)) : cross(n, vec3(1., 0., 0.)));
    vec3 b = cross(n, a), o = swimAt(p);
    return normalize(cross(swimAt(p + a * .004) - o, swimAt(p + b * .004) - o));
  }
`;

function swims(material, time) {
  material.onBeforeCompile = shader => {
    shader.uniforms.swimTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${swimShader}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        objectNormal = swimNormal(position, objectNormal);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = swimAt(position);`);
    // Deep blue skin with glowing stars, as in Joseph's picture.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float tint = diffuseColor.b / max(diffuseColor.r, .004);
        float blue = smoothstep(1.25, 2.4, tint) * (1. - smoothstep(.12, .3, diffuseColor.r));
        float star = smoothstep(2.4, 4., tint) * smoothstep(.06, .20, diffuseColor.b);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.28, 1.05, 1.6), blue);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = max(roughnessFactor, .62);`)
      .replace('#include <emissivemap_fragment>', `
        totalEmissiveRadiance += vec3(.10, .62, 1.5) * star * 2.;`);
  };
}

function createView(model) {
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0, 0);
  const camera = new OrthographicCamera(-1, 1, 1, -1, .1, 20);
  const turn = 68 * Math.PI / 180, lift = 7 * Math.PI / 180;
  camera.position.set(Math.sin(turn) * Math.cos(lift), Math.sin(lift), Math.cos(turn) * Math.cos(lift)).multiplyScalar(6);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  const scene = new Scene();
  scene.add(model);
  scene.add(new HemisphereLight(0xa9dcf2, 0x1d4c70, 2.1));
  const light = (colour, strength, x, y, z) => {
    const lamp = new DirectionalLight(colour, strength);
    lamp.position.set(x, y, z).applyQuaternion(camera.quaternion);
    scene.add(lamp);
  };
  light(0xc9f1ff, 2.6, 1.5, 5, 1.6);     // the shafts coming down through the surface
  light(0x9fd0f5, 1.1, -2, .6, 4);       // the water in front
  light(0xffb98a, .4, 3, -2.5, -1.5);    // the coral and palace behind and below

  const time = { value: 0 }, bounds = new Box3(), point = new Vector3();
  model.updateMatrixWorld(true);
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; ++i) {
      bounds.expandByPoint(point.fromBufferAttribute(positions, i).applyMatrix4(camera.matrixWorldInverse));
    }
    mesh.material.metalness = 0;
    mesh.material.metalnessMap = null;
    swims(mesh.material, time);
    mesh.frustumCulled = false;
  });
  const size = bounds.getSize(new Vector3()), centre = bounds.getCenter(new Vector3());

  return {
    canvas: renderer.domElement,
    shape: size.x / size.y,
    resize(width, height, ratio) {
      const half = size.x * MARGIN / 2;
      camera.left = centre.x - half;
      camera.right = centre.x + half;
      camera.top = centre.y + half * height / width;
      camera.bottom = centre.y - half * height / width;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
    },
    draw(seconds) {
      time.value = seconds;
      model.position.y = .02 * Math.sin(seconds * .6);
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

async function mount() {
  // Exactly over the painting (body::before), and under everything else on the page.
  const water = document.createElement('div');
  water.setAttribute('aria-hidden', 'true');
  water.style.cssText = 'position:fixed;inset:0 0 auto;height:100vh;height:100lvh;z-index:-1;pointer-events:none;overflow:hidden';
  document.body.append(water);

  const { scene: model } = await new GLTFLoader().loadAsync(new URL('mosasaurus.glb', import.meta.url).href);
  const view = createView(model), canvas = view.canvas;
  canvas.dataset.mosasaurus = '';
  canvas.style.cssText = 'position:absolute;display:block;opacity:0;transition:opacity .6s ease';
  water.append(canvas);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const opening = document.querySelector('.hero');
  let onOpening = true, animation = null, previous = null, seconds = 0, drawn = '', stopped = false;

  function place() {
    const width = water.clientWidth, height = water.clientHeight;
    if (!width || !height) return false;
    const art = Math.max(width, height * 16 / 9), from = (width - art) / 2;
    const edge = (12 - from) / art;                       // where a narrow screen cuts the painting
    const left = Math.max(GAP.left, edge), right = left > GAP.left ? Math.max(GAP.right, edge + .086) : GAP.right;
    const long = (right - left) * art, w = Math.round(long * MARGIN), h = Math.round(long / view.shape * MARGIN * 1.12);
    canvas.style.left = `${Math.round(from + (left + right) / 2 * art - w / 2)}px`;
    canvas.style.top = `${Math.round(GAP.middle * art * 9 / 16 - h / 2)}px`;
    const ratio = Math.min(2, devicePixelRatio || 1), now = `${w} ${h} ${ratio}`;
    if (now !== drawn) {
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      view.resize(w, h, ratio);
      drawn = now;
    }
    return true;
  }
  function pause() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = previous = null;
  }
  function tick(now) {
    if (previous === null || now - previous >= FRAME_MS - 2) {
      seconds += previous === null ? 0 : Math.min(.1, (now - previous) / 1000);
      previous = now;
      view.draw(seconds);
    }
    animation = requestAnimationFrame(tick);
  }
  function sync() {
    if (stopped || !place()) return;
    view.draw(seconds);
    canvas.style.opacity = 1;
    // It rests while he reads the numbers, when the tab is hidden, and with reduced motion on.
    if (still.matches || document.hidden || !onOpening) pause();
    else if (animation === null) animation = requestAnimationFrame(tick);
  }

  canvas.addEventListener('webglcontextlost', () => { stopped = true; pause(); water.remove(); }, { once: true });
  new ResizeObserver(sync).observe(water);
  if (opening) new IntersectionObserver(([entry]) => { onOpening = entry.isIntersecting; sync(); }).observe(opening);
  document.addEventListener('visibilitychange', sync);
  still.addEventListener('change', sync);
}

mount().catch(error => console.warn('Mosasaurus not shown:', error));
