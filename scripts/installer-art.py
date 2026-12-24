# Draws the pictures inside the Windows installer from the brand kit. Run it again only when
# the logo or the name changes: the pictures are kept in src-tauri/installer/.
#   python scripts/installer-art.py        needs Pillow
# Twice the size the installer shows them at, so they stay sharp on a high resolution screen.
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / "design/brand-kit/JobDesk-Brand-Kit"
OUT = ROOT / "src-tauri/installer"


def fit(file, width):
    im = Image.open(file).convert("RGBA")
    im = im.crop(im.getchannel("A").getbbox())
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def font(size):
    for name in ("segoeui.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


# The tall one, on the first and the last page: the logo, the name, and who made it.
side = Image.new("RGB", (328, 628), "#000000")
mark, word = fit(KIT / "dark/brand/mark.png", 170), fit(KIT / "dark/brand/wordmark.png", 210)
side.paste(mark, ((328 - mark.width) // 2, 180), mark)
side.paste(word, ((328 - word.width) // 2, 180 + mark.height + 46), word)
ImageDraw.Draw(side).text((164, 578), "by Akash Saladi", font=font(24), fill="#B8B8B8", anchor="mm")
side.save(OUT / "sidebar.bmp")

# The small one, at the top of the pages between.
head = Image.new("RGB", (300, 114), "#FFFFFF")
row = fit(KIT / "light/brand/horizontal.png", 236)
head.paste(row, (300 - row.width - 24, (114 - row.height) // 2), row)
head.save(OUT / "header.bmp")
print("side", side.size, "head", head.size)
