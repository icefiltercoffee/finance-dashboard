# Vendored dependency: three.js

| | |
|---|---|
| Package | [three](https://www.npmjs.com/package/three) |
| Version | 0.185.1 |
| Licence | MIT — full text in `LICENSE` |
| Files | `three.module.min.js`, `three.core.min.js` (the minified ESM build; `three.module.min.js` imports `three.core.min.js`, so both are required) |
| Obtained via | `npm pack three@0.185.1`, files copied from `package/build/` |

Vendored rather than loaded from a CDN so the dashboard is fully self-contained:
it works offline, it survives a CDN going away, and it can be published as a
single self-contained bundle like the other dashboards in this workspace.

## `addons/` — GLTFLoader

| | |
|---|---|
| Files | `addons/GLTFLoader.js`, `addons/BufferGeometryUtils.js`, `addons/SkeletonUtils.js` |
| Source | `three/examples/jsm/{loaders/GLTFLoader.js, utils/BufferGeometryUtils.js, utils/SkeletonUtils.js}` |
| Version | 0.185.1 — must match the core build above; addons are not version-locked by npm the way the core build is |
| Licence | MIT, same as core |
| Obtained via | `curl` from `https://unpkg.com/three@0.185.1/examples/jsm/...` (examples/jsm isn't part of the `npm pack` build output, so it's fetched separately) |
| Modified | Only the `import ... from 'three'` line in each file, rewritten to `from '../three.module.min.js'` (or `./BufferGeometryUtils.js` / `./SkeletonUtils.js` for the two GLTFLoader pulls in). No other code changed. |

Used by `src/anatomy/glbModel.js` to load `/assets/anatomy/human-muscular.glb`.
Unminified — three doesn't publish a minified build of the examples/jsm addons,
so this matches upstream distribution rather than being an inconsistency with
the minified core files above.

### Upgrading the addons

```bash
cd vendor/three/addons
for f in loaders/GLTFLoader.js utils/BufferGeometryUtils.js utils/SkeletonUtils.js; do
  curl -s -o "$(basename $f)" "https://unpkg.com/three@<version>/examples/jsm/$f"
done
sed -i '' "s|} from 'three';|} from '../three.module.min.js';|" GLTFLoader.js BufferGeometryUtils.js SkeletonUtils.js
sed -i '' "s|from '../utils/BufferGeometryUtils.js'|from './BufferGeometryUtils.js'|; s|from '../utils/SkeletonUtils.js'|from './SkeletonUtils.js'|" GLTFLoader.js
```

Then bump the version in this file and re-run `npm test`.

## The `human-muscular.glb` asset

No `.glb` is included in this repository yet — see `/assets/anatomy/README.md`
for the mesh-naming contract it must satisfy. Until it's supplied, the viewer
(`src/anatomy/`) falls back to a cropped frame of `Muscle Humanoid.png`
(Joseph's reference image, not a licensed 3D asset). When a real `.glb` is
added:

1. Record it here — source, licence, and whether attribution is required.
2. Put the file at `assets/anatomy/human-muscular.glb`, not in `vendor/`.
3. Confirm the licence permits commercial use and redistribution before use.

## Upgrading

```bash
npm pack three@<version>
tar -xzf three-<version>.tgz
cp package/build/three.module.min.js package/build/three.core.min.js package/LICENSE vendor/three/
```

Then update the version in this file and re-run `npm test`.
