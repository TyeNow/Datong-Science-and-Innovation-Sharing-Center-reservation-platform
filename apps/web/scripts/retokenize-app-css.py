#!/usr/bin/env python3
"""V2.6.2 · 把 app.css 里散落的浅蓝晒硬编码色值映射到记录纸语义变量。

原则：亮色下变量值 = 原色（外观不变），暗色下自动换成可读的一套。
不做全局 hex→var 的粗暴替换 —— 同一个色值在 background / color / border
三种语境下的语义不同，必须按属性分别映射。
"""
import re, sys, pathlib

MAP_BG = {
    # 近白 / 浅蓝白卡片底
    '#fff': 'var(--rp-surface)', '#ffffff': 'var(--rp-surface)',
    '#fbfdff': 'var(--rp-surface)', '#fbfdfe': 'var(--rp-surface)',
    '#fafcfe': 'var(--rp-surface)', '#f8fbfd': 'var(--rp-surface)',
    '#f7fbff': 'var(--rp-surface)', '#f7fbfd': 'var(--rp-surface)',
    '#f7fafc': 'var(--rp-surface)', '#f7f9fc': 'var(--rp-surface)',
    '#f6fbfd': 'var(--rp-surface)', '#f6fbfe': 'var(--rp-surface)',
    '#f5fafd': 'var(--rp-surface)', '#f4f9fd': 'var(--rp-surface)',
    '#f3f9fd': 'var(--rp-surface)', '#f2f8fd': 'var(--rp-surface)',
    '#f2f8fc': 'var(--rp-surface)', '#f2f7fb': 'var(--rp-surface)',
    # 更淡一档的分区底 → 页面底色
    '#f2f7fa': 'var(--rp-bg)', '#f2f6f9': 'var(--rp-bg)',
    '#f1f7fb': 'var(--rp-bg)', '#f0f3f6': 'var(--rp-bg)',
    '#eef7fd': 'var(--rp-bg)', '#eef6fb': 'var(--rp-bg)',
    '#eef5f9': 'var(--rp-bg)', '#eef4f8': 'var(--rp-bg)',
    '#eef3f7': 'var(--rp-bg)', '#eef2f5': 'var(--rp-bg)',
    '#eaf5fc': 'var(--rp-bg)', '#eaf3f9': 'var(--rp-bg)',
    '#eaf1f6': 'var(--rp-bg)', '#e9f2f8': 'var(--rp-bg)',
    '#edf5fa': 'var(--rp-bg)', '#edf2f6': 'var(--rp-bg)',
    '#f4f8fb': 'var(--rp-bg)', '#f4f9fb': 'var(--rp-bg)',
    '#f7fbfe': 'var(--rp-bg)', '#e6f3fa': 'var(--rp-bg)',
    # 品牌蓝底 → 墨底（配套文字由脚本改成 --rp-bg）
    '#01507c': 'var(--rp-ink)',
    # 状态底
    '#fff7ed': 'var(--rp-warn-bg)', '#fffbf1': 'var(--rp-warn-bg)',
    '#fff8e8': 'var(--rp-warn-bg)', '#fff4dc': 'var(--rp-warn-bg)',
    '#fdf8ec': 'var(--rp-warn-bg)', '#fff7e6': 'var(--rp-warn-bg)',
    '#fffaf0': 'var(--rp-warn-bg)', '#fdf5e3': 'var(--rp-warn-bg)',
    '#e4f6ec': 'var(--rp-success-bg)', '#f4fbf7': 'var(--rp-success-bg)',
    '#eaf7ee': 'var(--rp-success-bg)',
    '#fde8dc': 'var(--rp-danger-bg)', '#fdecec': 'var(--rp-danger-bg)',
}

MAP_COLOR = {
    # 标题 / 正文级深蓝 → 墨色
    '#1f3f55': 'var(--rp-ink)', '#2c4d63': 'var(--rp-ink)',
    '#123e5c': 'var(--rp-ink)', '#184870': 'var(--rp-ink)',
    '#0d476c': 'var(--rp-ink)', '#0d3d5c': 'var(--rp-ink)',
    '#124c71': 'var(--rp-ink)', '#14537c': 'var(--rp-ink)',
    '#173a54': 'var(--rp-ink)', '#23435c': 'var(--rp-ink)',
    '#28506a': 'var(--rp-ink)', '#33485c': 'var(--rp-ink)',
    '#3b5266': 'var(--rp-ink)', '#24435a': 'var(--rp-ink)',
    '#43566a': 'var(--rp-ink)', '#3a5367': 'var(--rp-ink)',
    '#3c5062': 'var(--rp-ink)', '#3c4b5b': 'var(--rp-ink)',
    '#2c3e4d': 'var(--rp-ink)', '#3d566b': 'var(--rp-ink)',
    '#476274': 'var(--rp-ink)', '#1b2733': 'var(--rp-ink)',
    # 次要灰蓝 → 弱化墨色
    '#4a5b6b': 'var(--rp-muted)', '#5a6b7a': 'var(--rp-muted)',
    '#5a7185': 'var(--rp-muted)', '#5c7488': 'var(--rp-muted)',
    '#5b6b7a': 'var(--rp-muted)', '#6b7a89': 'var(--rp-muted)',
    '#6b7d8d': 'var(--rp-muted)', '#6b8798': 'var(--rp-muted)',
    '#7a8896': 'var(--rp-muted)', '#7a8b9b': 'var(--rp-muted)',
    '#7b8e9d': 'var(--rp-muted)', '#7c8b99': 'var(--rp-muted)',
    '#8493a1': 'var(--rp-muted)', '#8a98a5': 'var(--rp-muted)',
    '#8a9bab': 'var(--rp-muted)', '#9aa7b2': 'var(--rp-muted)',
    '#9aa8b5': 'var(--rp-muted)', '#92a1ae': 'var(--rp-muted)',
    '#8ea4b5': 'var(--rp-muted)', '#8aa89a': 'var(--rp-muted)',
    '#a7b3bf': 'var(--rp-muted)',
    # 链接 / 强调蓝 → 朱砂
    '#01507c': 'var(--rp-seal)', '#01466e': 'var(--rp-seal)',
    '#0173b0': 'var(--rp-seal)', '#0f6a9c': 'var(--rp-seal)',
    '#1a7fbd': 'var(--rp-seal)', '#1a7fb4': 'var(--rp-seal)',
    '#0a7bb0': 'var(--rp-seal)', '#1e5ea8': 'var(--rp-seal)',
    '#3a6a8a': 'var(--rp-muted)',
    # 状态字
    '#8a6415': 'var(--rp-warn)', '#8a5a0d': 'var(--rp-warn)',
    '#7a5a1e': 'var(--rp-warn)', '#6b5423': 'var(--rp-warn)',
    '#b45309': 'var(--rp-warn)', '#ad4e00': 'var(--rp-warn)',
    '#96660a': 'var(--rp-warn)', '#d99a20': 'var(--rp-warn)',
    '#14663a': 'var(--rp-success)', '#157a3d': 'var(--rp-success)',
    '#1f7a3d': 'var(--rp-success)', '#2f4b3c': 'var(--rp-success)',
    '#2e7d5b': 'var(--rp-success)', '#3a8f72': 'var(--rp-success)',
    '#b3261e': 'var(--rp-danger)', '#9a3412': 'var(--rp-danger)',
    '#cf1322': 'var(--rp-danger)', '#c0392b': 'var(--rp-danger)',
    '#c2410c': 'var(--rp-danger)',
    # 深底上的浅色字（侧栏 / 代码块 / 引导块）
    '#c3d7e4': 'var(--rp-ink)', '#6fb6dd': 'var(--rp-seal)',
    '#8fb4ca': 'var(--rp-muted)', '#7095ad': 'var(--rp-muted)',
    '#a8cbe0': 'var(--rp-muted)', '#a9d2ec': 'var(--rp-muted)',
    '#d4e7f4': 'var(--rp-muted)', '#dcecf6': 'var(--rp-muted)',
    '#c7dcea': 'var(--rp-muted)', '#8fbdd8': 'var(--rp-muted)',
    '#b9d0e2': 'var(--rp-muted)', '#cfe3f2': 'var(--rp-muted)',
    '#a9cee7': 'var(--rp-muted)', '#b8d6ec': 'var(--rp-muted)',
    '#ffd666': 'var(--rp-warn)',
}

MAP_LINE = {
    '#e6eef4': 'var(--rp-line)', '#e3ecf3': 'var(--rp-line)',
    '#e3e9ef': 'var(--rp-line)', '#e4ecf3': 'var(--rp-line)',
    '#e3eef7': 'var(--rp-line)', '#e2eef6': 'var(--rp-line)',
    '#e2ecf2': 'var(--rp-line)', '#dceaf4': 'var(--rp-line)',
    '#dceaf3': 'var(--rp-line)', '#dbe8f1': 'var(--rp-line)',
    '#dbe7ef': 'var(--rp-line)', '#dbe6ee': 'var(--rp-line)',
    '#dbe4eb': 'var(--rp-line)', '#dbe3ec': 'var(--rp-line)',
    '#dbe3ea': 'var(--rp-line)', '#d8e8f4': 'var(--rp-line)',
    '#d7e6f0': 'var(--rp-line)', '#dcebf4': 'var(--rp-line)',
    '#d9e9f5': 'var(--rp-line)', '#e8eef3': 'var(--rp-line)',
    '#e8eef4': 'var(--rp-line)', '#e2eef6': 'var(--rp-line)',
    '#dceaf4': 'var(--rp-line)',
    '#f0d9a8': 'var(--rp-warn-line)', '#f2d69a': 'var(--rp-warn-line)',
    '#f0e1bd': 'var(--rp-warn-line)', '#f2e6c8': 'var(--rp-warn-line)',
    '#ffd591': 'var(--rp-warn-line)', '#edd6a0': 'var(--rp-warn-line)',
    '#b3e2c7': 'var(--rp-success-line)', '#cfe8dc': 'var(--rp-success-line)',
    '#b8e0c4': 'var(--rp-success-line)',
    '#f0b3b3': 'var(--rp-danger-line)', '#d3c4ea': 'var(--rp-danger-line)',
    '#01507c': 'var(--rp-seal)',
    '#b9d6e9': 'var(--rp-line-strong)', '#c6d9e7': 'var(--rp-line-strong)',
    '#9dc3d9': 'var(--rp-line-strong)', '#8fbdd8': 'var(--rp-line-strong)',
    '#b8d3e5': 'var(--rp-line-strong)', '#cfe3f2': 'var(--rp-line-strong)',
}

BG_PROPS = {'background', 'background-color', 'background-image'}
LINE_PROPS = {'border', 'border-color', 'border-top', 'border-bottom',
              'border-left', 'border-right', 'border-top-color',
              'border-bottom-color', 'border-left-color', 'border-right-color',
              'outline', 'outline-color', 'box-shadow'}

DECL = re.compile(r'([-a-zA-Z]+)\s*:\s*([^;{}]+);')


def convert(text: str) -> str:
    # 先处理「多声明同一块」里的 background 与 color 配对：品牌蓝底 + 白字
    # → 墨底 + 纸字（亮色外观一致，暗色自动反转）
    def block(m):
        body = m.group(0)
        if re.search(r'background[^;]*#01507c', body) and re.search(r'color\s*:\s*#fff\b', body):
            body = re.sub(r'(background[^:]*:\s*[^;]*?)#01507c', r'\1var(--rp-ink)', body)
            body = re.sub(r'color\s*:\s*#fff\b', 'color: var(--rp-bg)', body)
        return body

    text = re.sub(r'\{[^{}]*\}', block, text)

    def repl(m):
        prop, val = m.group(1).lower(), m.group(2)
        if prop in BG_PROPS:
            table = MAP_BG
        elif prop == 'color':
            table = MAP_COLOR
        elif prop in LINE_PROPS:
            table = MAP_LINE
        else:
            return m.group(0)
        out = val
        for hexv, var in table.items():
            out = re.sub(re.escape(hexv) + r'(?![0-9a-fA-F])', var, out, flags=re.I)
        return f'{m.group(1)}: {out};'

    return DECL.sub(repl, text)


def main():
    p = pathlib.Path(sys.argv[1])
    s = p.read_text(encoding='utf-8')
    p.write_text(convert(s), encoding='utf-8')
    print('done', p)


main()
