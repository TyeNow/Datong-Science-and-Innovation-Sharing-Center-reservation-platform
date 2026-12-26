#!/usr/bin/env python3
"""V2.6.2 · 第二轮：处理多值声明里的残留色值（border-left / box-shadow /
linear-gradient / 自定义属性 / outline / scrollbar-color 等）。"""
import re, sys, pathlib

BG = {
    '#f1f5f9': 'var(--rp-bg)', '#e6f0f6': 'var(--rp-surface)',
    '#dceaf3': 'var(--rp-surface)', '#f6f9fb': 'var(--rp-surface)',
    '#e6f1fa': 'var(--rp-bg)', '#f2f5f7': 'var(--rp-bg)',
    '#eef3f7': 'var(--rp-surface)', '#f8fbfd': 'var(--rp-surface)',
    '#dcebf4': 'var(--rp-bg)', '#dbe8f1': 'var(--rp-surface)',
    '#eaf3f9': 'var(--rp-surface)', '#eaf1f6': 'var(--rp-surface)',
    '#e6eef4': 'var(--rp-line)',
}
LINE = {
    '#edf2f6': 'var(--rp-line)', '#eef3f7': 'var(--rp-line)',
    '#c7dcea': 'var(--rp-line)', '#b9d0e2': 'var(--rp-line)',
    '#a9cee7': 'var(--rp-line-strong)', '#c6d9e7': 'var(--rp-line-strong)',
    '#dceaf3': 'var(--rp-line)', '#dbe8f1': 'var(--rp-line)',
    '#eaf3f9': 'var(--rp-surface)', '#eaf1f6': 'var(--rp-surface)',
    '#f2f5f7': 'var(--rp-surface)',
    '#1a7fbd': 'var(--rp-seal)', '#1a7fb4': 'var(--rp-seal)',
    '#0a7bb0': 'var(--rp-seal)', '#1e5ea8': 'var(--rp-seal)',
    '#6fb6dd': 'var(--rp-seal)',
    '#d99a20': 'var(--rp-warn)', '#157a3a': 'var(--rp-success)',
    '#3a8f72': 'var(--rp-success)', '#c9922f': 'var(--rp-warn)',
    '#7a5fb0': 'var(--rp-muted)', '#2f8ea8': 'var(--rp-blue)',
    '#b8d6ec': 'var(--rp-line-strong)',
}
COLOR = {
    '#3c5a70': 'var(--rp-muted)', '#7d9aad': 'var(--rp-muted)',
    '#9aa8b4': 'var(--rp-muted)', '#134a70': 'var(--rp-ink)',
    '#14567f': 'var(--rp-ink)', '#1a7fbd': 'var(--rp-seal)',
    '#6fb6dd': 'var(--rp-seal)', '#d99a20': 'var(--rp-warn)',
}
# 渐变里的第二个色标：改为对应的记录纸派生色
GRAD = {
    '#0a7bb0': 'var(--rp-blue)', '#1c6188': 'var(--rp-blue)',
    '#6b92a8': 'var(--rp-blue)', '#1a7fb4': 'var(--rp-blue)',
    '#0b3f66': 'var(--rp-blue)', '#123b5c': 'var(--rp-blue)',
    '#4aa3c7': 'var(--rp-blue)', '#dcebf4': 'var(--rp-line)',
    '#f6f9fb': 'var(--rp-bg)',
}
# 深色底（墨底/深墨块）上的文字与描边
DARK_BG = {'#0f2739', '#013b5e', '#012a45', '#011c30'}
DARK_COLOR = {'#dcecf6': 'var(--rp-muted)'}

ALL = {}
for tbl in (BG, LINE, COLOR, GRAD):
    ALL.update(tbl)

DECL = re.compile(r'([-a-zA-Z-]+)\s*:\s*([^;{}]+);')


def main():
    p = pathlib.Path(sys.argv[1])
    s = p.read_text(encoding='utf-8')

    # 块级：底色是深墨时，块内浅色字改成弱化墨色
    def block(m):
        body = m.group(0)
        for d in DARK_BG:
            if re.search(r'background[^;]*' + d, body):
                for k, v in DARK_COLOR.items():
                    body = re.sub(re.escape(k) + r'(?![0-9a-fA-F])', v, body, flags=re.I)
        return body

    s = re.sub(r'\{[^{}]*\}', block, s)

    def repl(m):
        prop, val = m.group(1).lower(), m.group(2)
        if prop.startswith('--'):
            table = GRAD
        elif 'gradient' in val:
            table = GRAD
        elif prop in ('background', 'background-color'):
            table = BG
        elif prop == 'color':
            table = COLOR
        else:
            table = LINE
        out = val
        for hexv, var in table.items():
            out = re.sub(re.escape(hexv) + r'(?![0-9a-fA-F])', var, out, flags=re.I)
        return f'{m.group(1)}: {out};'

    s = DECL.sub(repl, s)
    p.write_text(s, encoding='utf-8')
    print('done', p)


main()
