"""The cutout that lets the mosasaurus swim behind the painted fish, jellyfish, coral and palace.
White = painting in front, black = open water. Run with a Python that has numpy and Pillow:
python3 cutout.py background.jpg cutout.webp"""
import os, sys
from collections import deque
import numpy as np
from PIL import Image
W, H, TOP = 2240, 1260, .60                 # TOP: the cutout starts just above the waterline
a = np.asarray(Image.open(sys.argv[1]).convert('RGB').resize((W, H), Image.LANCZOS)).astype(float)[int(TOP * H):]
r, b = a[..., 0], a[..., 2]
def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)
h = a.shape[0]
yy, xx = np.mgrid[0:h, 0:W]; x, y = xx / W, TOP + yy / H
# Open water has almost no red (never above 14 of 255). Everything painted in it does.
m = smooth(17, 62, r)
# The islands also have dark stone: little red, but far more than water beside its blue.
stone = smooth(.15, .30, r / (b + 10)) * smooth(7, 15, r)
island = (x < .20) | (x > .69) | ((x > .60) & (y > .74)) | ((x > .57) & (y < .87) & (y > .74))
m = np.where(island, np.maximum(m, stone), m)
# Fill the small dark gaps inside the islands. Real openings, such as the arches, stay open.
gap = (m < .5) & island; seen = np.zeros_like(gap)
for sy, sx in zip(*np.nonzero(gap)):
    if seen[sy, sx]: continue
    seen[sy, sx] = True; todo = deque([(sy, sx)]); found = []
    while todo:
        cy, cx = todo.popleft(); found.append((cy, cx))
        for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
            if 0 <= ny < h and 0 <= nx < W and gap[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; todo.append((ny, nx))
    if len(found) < 420:
        f = np.array(found); m[f[:, 0], f[:, 1]] = 1
# The surface: nothing of him above the waterline, with a soft edge.
m = np.maximum(m, 1 - smooth(.608, .624, y))
Image.fromarray((m * 255).astype('uint8')).save(sys.argv[2], quality=86)
print(m.shape, os.path.getsize(sys.argv[2]))
