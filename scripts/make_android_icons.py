#!/usr/bin/env python3
"""生成 Android 启动图标（各密度 mipmap）。

素材用主站的 PWA 图标（apps/web/public/brand/pwa-*.png）。
- ic_launcher        传统方形图标（API 24–25 用）
- ic_launcher_round 圆形图标
- ic_launcher_foreground 自适应图标前景层（API 26+）
- ic_launcher_background 自适应图标背景层（纯品牌色）
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
BRAND_DIR = os.path.join(HERE, "..", "apps", "web", "public", "brand")
RES = os.path.join(HERE, "..", "android", "app", "src", "main", "res")
BRAND = (1, 80, 124)

# 各密度目录与边长（px）
DENSITIES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}
# 自适应图标：前景层需 108dp（比 48dp 标称大 1.5 倍），背景层同尺寸
ADAPTIVE_SIZES = {
    "mipmap-mdpi": 108,
    "mipmap-hdpi": 162,
    "mipmap-xhdpi": 216,
    "mipmap-xxhdpi": 324,
    "mipmap-xxxhdpi": 432,
}


def load_square() -> Image.Image:
    """普通方形图标：白底 + 校徽（与 PWA any 图标一致）。"""
    return Image.open(os.path.join(BRAND_DIR, "pwa-512.png")).convert("RGBA")


def load_round() -> Image.Image:
    return Image.open(os.path.join(BRAND_DIR, "pwa-round-512.png")).convert("RGBA")


def make_foreground(size: int) -> Image.Image:
    """自适应前景层：透明底 + 居中校徽，图形落在中心 1/3 安全区。"""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    inner = int(size * 0.42)
    em = load_square().resize((inner, inner), Image.LANCZOS)
    # 去掉白底，改成透明，让背景层的品牌色透出来
    px = em.load()
    for y in range(inner):
        for x in range(inner):
            r, g, b, a = px[x, y]
            if r > 235 and g > 235 and b > 235:
                px[x, y] = (255, 255, 255, 0)
    off = (size - inner) // 2
    canvas.alpha_composite(em, (off, off))
    return canvas


def make_background(size: int) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), BRAND + (255,))
    return canvas


def main() -> None:
    square = load_square()
    round_icon = load_round()
    for folder, size in DENSITIES.items():
        out = os.path.join(RES, folder)
        os.makedirs(out, exist_ok=True)
        square.resize((size, size), Image.LANCZOS).save(
            os.path.join(out, "ic_launcher.png"), "PNG", optimize=True)
        round_icon.resize((size, size), Image.LANCZOS).save(
            os.path.join(out, "ic_launcher_round.png"), "PNG", optimize=True)
        print(f"{folder}: legacy {size}px")

    for folder, size in ADAPTIVE_SIZES.items():
        out = os.path.join(RES, folder)
        os.makedirs(out, exist_ok=True)
        make_foreground(size).save(os.path.join(out, "ic_launcher_foreground.png"), "PNG", optimize=True)
        make_background(size).save(os.path.join(out, "ic_launcher_background.png"), "PNG", optimize=True)
        print(f"{folder}: adaptive {size}px")


if __name__ == "__main__":
    main()
