"""Denoises the baked light and packs it for the web.
Run: py -3.13 tools/assets/lightmaps.py <bake dir> <public dir> [day|night]
Stored as sqrt(light / scale), 8 bit; the shader squares it back. Prints each map's scale."""
import sys, json, numpy as np, cv2, oidn
from pathlib import Path
SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
SIZE = {'walls': 3072, 'trim': 3072, 'floor': 2048}
SCALE = {'day': 26.0, 'night': 0.8}
dev = oidn.NewDevice(oidn.DEVICE_TYPE_CPU); oidn.CommitDevice(dev)
for when in sys.argv[3:] or ('day', 'night'):
    for g, n in SIZE.items():
        p = SRC/f'lm_{g}_{when}.npy'
        a = np.nan_to_num(np.load(p).astype(np.float32)[..., :3]).copy(order='C'); out = np.zeros_like(a)
        f = oidn.NewFilter(dev, 'RTLightmap'); oidn.SetSharedFilterImage(f, 'color', a, oidn.FORMAT_FLOAT3, a.shape[1], a.shape[0]); oidn.SetSharedFilterImage(f, 'output', out, oidn.FORMAT_FLOAT3, a.shape[1], a.shape[0])
        oidn.CommitFilter(f); oidn.ExecuteFilter(f); print(oidn.GetDeviceError(dev)); oidn.ReleaseFilter(f)
        out = np.maximum(out, 0); q = [np.percentile(out, x) for x in (50, 95, 99.5)]
        im = cv2.resize(out, (n, n), interpolation=cv2.INTER_AREA) if n != out.shape[0] else out
        e = (np.sqrt(np.clip(im/SCALE[when], 0, 1))*255+.5).astype(np.uint8)[..., ::-1]
        cv2.imwrite(str(OUT/f'{g}-{when}.webp'), e, [cv2.IMWRITE_WEBP_QUALITY, 88]); print(g, when, q, (OUT/f'{g}-{when}.webp').stat().st_size//1024, 'KB', flush=True)
