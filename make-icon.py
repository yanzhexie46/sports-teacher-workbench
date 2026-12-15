"""生成工作台快捷方式图标：圆角方块（竖向渐变）+ 白色「体」字，输出多尺寸 ico。"""
from PIL import Image, ImageDraw, ImageFont
import os

S = 256
TOP = (18, 165, 148)     # 上：teal-500 偏亮
BOTTOM = (13, 120, 110)  # 下：teal-700
FG = (255, 255, 255)

# 竖向渐变底
grad = Image.new('RGB', (1, S))
for y in range(S):
    t = y / (S - 1)
    grad.putpixel((0, y), tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)))
grad = grad.resize((S, S), Image.BILINEAR).convert('RGBA')

# 圆角蒙版（4x 超采样）
sup = 4
mask = Image.new('L', (S * sup, S * sup), 0)
pad = 6 * sup
ImageDraw.Draw(mask).rounded_rectangle(
    [pad, pad, S * sup - pad, S * sup - pad], radius=54 * sup, fill=255
)
mask = mask.resize((S, S), Image.LANCZOS)

img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
img.paste(grad, (0, 0), mask)

font = None
for path, size in (
    (r"C:\Windows\Fonts\msyhbd.ttc", 172),
    (r"C:\Windows\Fonts\msyh.ttc", 172),
    (r"C:\Windows\Fonts\simhei.ttf", 172),
):
    if os.path.exists(path):
        try:
            font = ImageFont.truetype(path, size)
            break
        except OSError:
            continue

if font is not None:
    d = ImageDraw.Draw(img)
    box = d.textbbox((0, 0), "体", font=font)
    w, h = box[2] - box[0], box[3] - box[1]
    x = (S - w) / 2 - box[0]
    y = (S - h) / 2 - box[1] - 6
    d.text((x, y), "体", font=font, fill=FG)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon.ico")
img.save(out, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
img.resize((256, 256), Image.LANCZOS).save(
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "icon-preview.png")
)
print("saved", out)

