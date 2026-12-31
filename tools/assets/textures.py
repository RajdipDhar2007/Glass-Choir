"""Resizes the stone and wood textures (Poly Haven, CC0) and the stained glass for the web.
Run: py -3.13 tools/assets/textures.py <texture dir> <windows.png> <public/chapel>"""
import sys, cv2, numpy as np
from pathlib import Path
T, W, O = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
for key, src, n in (('ashlar', 'sandstone_blocks_08', 1024), ('plain', 'beige_wall_001', 1024), ('floor', 'checkered_pavement_tiles', 1024), ('wood', 'dark_wood', 1024)):
    d, r, m = (cv2.imread(str(T/f'{src}_{k}.jpg')) for k in ('diff', 'rough', 'nor'))
    f = lambda i, s=n: cv2.resize(i, (s, s), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(O/f'{key}.webp'), f(d), [cv2.IMWRITE_WEBP_QUALITY, 82])
    # normal in red and green, roughness in blue: one picture instead of two
    m = f(m); cv2.imwrite(str(O/f'{key}-nr.webp'), np.dstack([f(r)[..., 1], m[..., 1], m[..., 2]]), [cv2.IMWRITE_WEBP_QUALITY, 84])
w = cv2.imread(W); cv2.imwrite(str(O/'windows.webp'), w, [cv2.IMWRITE_WEBP_QUALITY, 80])
cv2.imwrite(str(O/'windows-small.webp'), cv2.resize(w, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), [cv2.IMWRITE_WEBP_QUALITY, 82])
for p in sorted(O.glob('*.webp')): print(p.name, p.stat().st_size//1024, 'KB')
