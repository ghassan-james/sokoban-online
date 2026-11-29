import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
src, out, prev = sys.argv[1], sys.argv[2], sys.argv[3]
im = Image.open(src).convert('RGB')
a = np.asarray(im).astype(np.float64)
mask = Image.new('L', im.size, 0)
poly = [(86,341),(97,327),(103,313),(114,306),(131,306),(141,313),(148,328),(152,337),(136,336),(124,341),(121,352),(121,366),(114,369),(99,357)]
ImageDraw.Draw(mask).polygon(poly, fill=255)
mask = mask.filter(ImageFilter.MaxFilter(5))
m = np.asarray(mask) > 0
x0, y0, x1, y1 = 70, 290, 170, 390
sub = a[y0:y1, x0:x1].copy(); mm = m[y0:y1, x0:x1]
sub[mm] = sub[~mm].mean(axis=0)
for _ in range(4000):
    avg = (np.roll(sub,1,0)+np.roll(sub,-1,0)+np.roll(sub,1,1)+np.roll(sub,-1,1))/4
    sub[mm] = avg[mm]
a[y0:y1, x0:x1] = sub
res = Image.fromarray(np.clip(a,0,255).astype(np.uint8))
res.save(out, 'WEBP', quality=88, method=6)
res.crop((40,260,400,480)).resize((720,440)).save(prev)
