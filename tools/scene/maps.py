"""Reads the painting and writes the maps the moving background needs (assets/scene/):
  waves.webp      R where the two big waves are · G, B which way their water already runs
  creatures.webp  R, G, B how strongly each creature moves its patch of water (neighbours never share a channel)
  school.webp     R head to tail of each small fish · G its own beat
  spray.json      where drops leave the crests, and which way
Needs numpy, Pillow and scipy:  python3 maps.py ../../assets/background.jpg ../../assets/mosasaurus/cutout.webp ../../assets/scene"""
import json, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

W, H = 1120, 630                       # a quarter of the painting
art = Image.open(sys.argv[1]).convert('RGB')
cut = Image.open(sys.argv[2]).convert('L')
out = sys.argv[3]
K = 2576 / W                           # the outlines below were read off a 2576-wide copy
yy, xx = np.mgrid[0:H, 0:W].astype(float)
smooth = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
save = lambda a, name: Image.fromarray(np.clip(a * 255 + .5, 0, 255).astype('uint8')).save(f'{out}/{name}', lossless=True, quality=100, method=6, exact=True)

# ---------- the two waves ----------
big = np.asarray(art.resize((W * 2, H * 2), Image.LANCZOS)).astype(float) / 255
light = big @ [.2126, .7152, .0722]
small = np.asarray(art.resize((W, H), Image.LANCZOS)).astype(float) / 255
grey = small @ [.2126, .7152, .0722]
# Water and foam are busy; the sky behind is smooth apart from pin-prick stars.
rough = nd.gaussian_filter(np.abs(light - nd.gaussian_filter(light, 3)), 5)[::2, ::2]
X, Y = xx * K, yy * K
wave = (rough > .0085) & (Y < 800) & ((X < 1110) | (X > 1420))
# The Milky Way is busy too: it lies between the crests.
wave &= ~((X > 620) & (X < 1940) & (Y < 560))
wave = nd.binary_opening(wave, iterations=3)
names, n = nd.label(wave)
sizes = nd.sum(wave, names, range(1, n + 1))
wave = np.isin(names, 1 + np.argsort(sizes)[-2:])
wave = nd.binary_fill_holes(nd.binary_closing(np.pad(wave, 20, mode='edge'), iterations=8))[20:-20, 20:-20]
inside = nd.distance_transform_edt(wave) - nd.distance_transform_edt(~wave)
wave_mask = smooth(-7, 1, inside) * (1 - smooth(770, 806, Y))

# Direction: the painted streaks already follow the water, so read their angle.
gx, gy = nd.gaussian_filter(light, 1.5, order=(0, 1)), nd.gaussian_filter(light, 1.5, order=(1, 0))
def tensor(s):
    return [nd.gaussian_filter(v, s)[::2, ::2] for v in (gx * gx, gy * gy, gx * gy)]
def angle(s):
    a, b, c = tensor(s)
    return np.cos(np.arctan2(2 * c, a - b)), np.sin(np.arctan2(2 * c, a - b)), np.hypot(a - b, 2 * c) / (a + b + 1e-9)
c1, s1, k1 = angle(9); c2, s2, k2 = angle(26)
c, s = c1 * k1 + c2 * k2 * .6, s1 * k1 + s2 * k2 * .6
th = np.arctan2(s, c) / 2 + np.pi / 2             # along the streak
vx, vy = np.cos(th), np.sin(th)
# Up the face, over the top, down the lip.
def round_(cx, cy, way):
    dx, dy = X - cx, Y - cy; r = np.hypot(dx, dy) + 1
    return -dy / r * way, dx / r * way
rx, ry = np.where(X < 1288, round_(455, 390, 1), round_(2075, 430, -1))
over = np.where(X < 1288, (1 - smooth(520, 660, X)) * (1 - smooth(400, 520, Y)), smooth(1900, 2010, X) * (1 - smooth(430, 540, Y)))
tx, ty = rx * over, ry * over - (1 - over)
sign = np.where(vx * tx + vy * ty < 0, -1., 1.)
vx, vy = vx * sign, vy * sign
soft = nd.gaussian_filter(wave.astype(float), 7) + 1e-3
vx, vy = nd.gaussian_filter(vx * wave, 7) / soft, nd.gaussian_filter(vy * wave, 7) / soft
# Nearer water is bigger, so it runs faster; it slows to nothing at the horizon.
near = np.where(X < 1288, 1 - smooth(150, 1080, X), smooth(1450, 2350, X))
speed = (.14 + .86 * near) * smooth(3, 14, inside) * (1 - smooth(700, 800, Y))
vx, vy = vx * speed, vy * speed
save(np.dstack([wave_mask, vx * .5 + .5, vy * .5 + .5]), 'waves.webp')

# ---------- spray ----------
edge = wave & ~nd.binary_erosion(wave)
nx, ny = nd.gaussian_filter(-inside, 5, order=(0, 1)), nd.gaussian_filter(-inside, 5, order=(1, 0))
m = np.hypot(nx, ny) + 1e-9; nx, ny = nx / m, ny / m
py, px = np.nonzero(edge & (Y < 770) & (xx > 2) & (xx < W - 3) & (yy > 2) & (ny < .55))
rng = np.random.default_rng(4)
crisp = nd.gaussian_filter(grey, 1.2)
drops = []
for x, y in zip(px, py):                             # step in from the mask's edge to the foam itself
    ux, uy = nx[y, x], ny[y, x]
    for k in range(48):
        a, b = int(round(x - ux * k)), int(round(y - uy * k))
        if 0 <= a < W and 0 <= b < H and crisp[b, a] > .26:
            if near[b, a] > .10: drops.append([a * 4, b * 4, round(float(ux), 2), round(float(uy), 2), round(float(near[b, a] ** 1.3 * .92 + .08), 2)])
            break
chance = np.array([d[4] for d in drops])
drops = [drops[i] for i in sorted(rng.choice(len(drops), min(300, len(drops)), replace=False, p=chance / chance.sum()))]
json.dump(drops, open(f'{out}/spray.json', 'w'), separators=(',', ':'))
print('spray points', len(drops))

# ---------- the creatures ----------
cw = cut.width
sea = np.zeros((1260, 2240)); c_ = np.asarray(cut).astype(float) / 255; sea[1260 - c_.shape[0]:] = c_
BOX = dict(big=(830, 1150, 1410, 1365), upper=(1180, 975, 1525, 1108), small=(1120, 1096, 1312, 1176), school=(760, 1322, 1135, 1425),
           jelly_left=(462, 1200, 702, 1425), jelly_top=(1550, 958, 1702, 1100), jelly_tiny=(1325, 1172, 1415, 1226), jelly_low=(1368, 1303, 1535, 1420))
# Corners of a box that belong to a neighbour.
NOT_ITS_OWN = dict(big=[(1128, 1100, 1420, 1176), (700, 1318, 1066, 1500), (1325, 1100, 1420, 1228)], school=[(1066, 1300, 1200, 1350)], jelly_left=[(400, 1100, 515, 1290)], upper=[(1000, 1100, 1400, 1200)], small=[(1100, 1050, 1400, 1100), (1100, 1176, 1400, 1300)])
CHANNEL = dict(big=0, jelly_top=0, jelly_left=0, upper=1, jelly_tiny=1, jelly_low=1, small=2, school=2)
q = 2576 / 2240
masks = {}
for name, (x0, y0, x1, y1) in BOX.items():
    keep = np.zeros_like(sea); keep[int(y0 / q):int(y1 / q), int(x0 / q):int(x1 / q)] = 1
    for cx0, cy0, cx1, cy1 in NOT_ITS_OWN.get(name, []): keep[int(cy0 / q):int(cy1 / q), int(cx0 / q):int(cx1 / q)] = 0
    masks[name] = sea * keep > .22
def dist(m): return nd.distance_transform_edt(~m)
far = {n: dist(m) for n, m in masks.items()}
# The islands stay still, so they count as neighbours too.
land = sea > .22; land[:, 515:1275] = False; land[:790] = False
for m in masks.values(): land &= ~m
far['land'] = dist(nd.binary_opening(land, iterations=2))
weights = np.zeros((1260, 2240, 3))
for name, d in far.items():
    if name == 'land': continue
    others = np.min([v for k, v in far.items() if k != name], axis=0)
    reach = np.minimum(80., others * .5 + d * .5 + 1e-6)            # stop half way to a neighbour
    w = 1 - smooth(.42, 1., d / np.maximum(reach, 1e-6))
    w = nd.gaussian_filter(w, 3)
    x0, y0, x1, y1 = BOX[name]
    weights[..., CHANNEL[name]] = np.maximum(weights[..., CHANNEL[name]], w)
save(np.asarray([np.asarray(Image.fromarray(weights[..., i].astype('float32')).resize((W, H), Image.BOX)) for i in range(3)]).transpose(1, 2, 0)[378:], 'creatures.webp')

# ---------- the school ----------
x0, y0, x1, y1 = [int(v / q) for v in BOX['school']]
part = sea[y0:y1, x0:x1] > .30
names, n = nd.label(nd.binary_dilation(part))
R = np.zeros(part.shape); G = np.zeros(part.shape); sizes = nd.sum(part, names, range(1, n + 1))
fish = [i + 1 for i in range(n) if sizes[i] > 25]
near_id = np.zeros(part.shape, int)
idx = nd.distance_transform_edt(~np.isin(names, fish), return_distances=False, return_indices=True)
near_id = names[idx[0], idx[1]]
for i in fish:
    ys, xs = np.nonzero(names == i); here = near_id == i
    gx_ = np.mgrid[0:part.shape[0], 0:part.shape[1]][1]
    R[here] = np.clip((xs.max() - gx_[here]) / (xs.max() - xs.min()), 0, 1); G[here] = rng.random()
save(np.dstack([R, G, R * 0]), 'school.webp')
print('fish in the school', len(fish), 'box', [round(v * 4480 / 2240) for v in (x0, y0, x1, y1)])

# ---------- pictures for checking ----------
if len(sys.argv) > 4:
    chk = np.asarray(art.resize((2240, 1260))).astype(float) / 255 * .8
    wm = np.asarray(Image.fromarray(wave_mask.astype('float32')).resize((2240, 1260)))
    chk[..., 0] = np.maximum(chk[..., 0], wm * .28)
    im = Image.fromarray((np.clip(chk, 0, 1) * 255).astype('uint8'))
    from PIL import ImageDraw
    d = ImageDraw.Draw(im)
    for j in range(6, H, 13):
        for i in range(6, W, 13):
            if wave_mask[j, i] > .3:
                a, b = i * 2, j * 2; e, f = a + vx[j, i] * 24, b + vy[j, i] * 24
                d.line([a, b, e, f], fill=(255, 230, 0), width=2); d.ellipse([e - 3, f - 3, e + 3, f + 3], fill=(255, 60, 60))
    im.save(sys.argv[4] + '/flow.png')
    Image.fromarray((np.clip(weights[756:] * .75 + sea[756:, :, None] * .25, 0, 1) * 255).astype('uint8')).save(sys.argv[4] + '/creat.png')
