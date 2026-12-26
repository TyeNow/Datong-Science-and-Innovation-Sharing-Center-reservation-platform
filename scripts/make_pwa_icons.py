#!/usr/bin/env python3
"""生成 PWA 所需的全套图标。

PWA 安装到桌面 / 手机主屏时，系统按 manifest 里的 icons 列表取图：
- 192 / 512：普通图标（any purpose），带透明留白；
- 512 maskable：Android 自适应图标，安全区为中心 80%，需要满幅背景色；
- 180 apple-touch-icon：iOS 主屏图标（已有，补齐尺寸校验）。

图标素材用校徽 emblem.png，主色 #01507C。
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw

BRAND = (1, 80, 124)  # #01507C
HERE = os.path.dirname(os.path.abspath(__file__))
BRAND_DIR = os.path.join(HERE, "..", "apps", "web", "public", "brand")


def load_emblem() -> Image.Image:
    em = Image.open(os.path.join(BRAND_DIR, "emblem.png")).convert("RGBA")
    return em


def icon_any(emblem: Image.Image, size: int, pad_ratio: float = 0.12) -> Image.Image:
    """普通图标：白色底 + 校徽居中，四周留白。"""
    canvas = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    inner = int(size * (1 - pad_ratio * 2))
    em = emblem.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.alpha_composite(em, (off, off))
    return canvas


def icon_maskable(emblem: Image.Image, size: int = 512) -> Image.Image:
    """自适应图标：满幅品牌底色 + 居中白色圆盘 + 校徽。

    Android 会把 maskable 图标裁成任意形状（圆、方、squircle），
    所以背景必须满幅、主体必须落在中心 80% 安全区内。
    校徽本身是「蓝字白底」，直接压到蓝底上会糊成一团，
    因此先垫一个白圆盘再放校徽。
    """
    canvas = Image.new("RGBA", (size, size), BRAND + (255,))
    draw = ImageDraw.Draw(canvas)
    # 白色圆盘直径取 78%，留出被裁切的安全边距。
    disc = int(size * 0.78)
    off = (size - disc) // 2
    draw.ellipse([off, off, off + disc, off + disc], fill=(255, 255, 255, 255))
    inner = int(size * 0.68)
    em = emblem.resize((inner, inner), Image.LANCZOS)
    emoff = (size - inner) // 2
    canvas.alpha_composite(em, (emoff, emoff))
    return canvas


def icon_round(emblem: Image.Image, size: int = 512) -> Image.Image:
    """圆形图标：透明外圈，内部白底 + 校徽。"""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    pad = int(size * 0.04)
    draw.ellipse([pad, pad, size - pad, size - pad], fill=(255, 255, 255, 255))
    inner = int(size * 0.78)
    em = emblem.resize((inner, inner), Image.LANCZOS)
    off = (size - inner) // 2
    canvas.alpha_composite(em, (off, off))
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([pad, pad, size - pad, size - pad], fill=255)
    canvas.putalpha(Image.composite(canvas.getchannel("A"), Image.new("L", (size, size), 0), mask))
    return canvas


def main() -> None:
    emblem = load_emblem()
    out = os.path.abspath(BRAND_DIR)
    jobs = [
        ("pwa-192.png", lambda: icon_any(emblem, 192)),
        ("pwa-512.png", lambda: icon_any(emblem, 512)),
        ("pwa-192-maskable.png", lambda: icon_maskable(emblem, 192)),
        ("pwa-512-maskable.png", lambda: icon_maskable(emblem, 512)),
        ("pwa-round-512.png", lambda: icon_round(emblem, 512)),
    ]
    for name, fn in jobs:
        path = os.path.join(out, name)
        fn().save(path, "PNG", optimize=True)
        print(f"{name}: {os.path.getsize(path) // 1024} KB")
    # 顺带校验既有 apple-touch-icon 尺寸
    at = Image.open(os.path.join(out, "apple-touch-icon.png"))
    print("apple-touch-icon.png:", at.size)


if __name__ == "__main__":
    main()
