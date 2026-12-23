#!/usr/bin/env python3
"""把得意黑（Smiley Sans，SIL OFL 1.1）裁成界面用的子集，写入 src/ui/fonts.css。

用法：python3 tools/font.py <smiley-sans-*.woff2>
依赖：pip install fonttools brotli
字体来源：npm 包 @fontsource/smiley-sans 或 https://github.com/atelier-anchor/smiley-sans

OFL 的保留字体名是 Smiley 与「得意黑」，裁剪后的版本不能沿用，因此改名为 Pelican Display。
"""
import base64, glob, io, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
NAME = 'Pelican Display'

chars = {chr(c) for c in range(0x20, 0x7F)} | set('·×−—–…‘’“”「」《》、。，！？：；（）％～→←↑↓°')
# 界面与场景里出现过的所有字
for path in glob.glob(os.path.join(ROOT, 'src', '**', '*'), recursive=True):
    if path.endswith(('.js', '.html')):
        chars |= {c for c in open(path, encoding='utf8').read() if ord(c) > 0x7F}
# 玩家会给路线起名字：再加上 GB2312 一级常用字
for hi in range(0xB0, 0xD8):
    for lo in range(0xA1, 0xFF):
        try:
            chars.add(bytes([hi, lo]).decode('gb2312'))
        except UnicodeDecodeError:
            pass

font = TTFont(sys.argv[1])
opt = subset.Options()
opt.layout_features = ['kern', 'tnum', 'calt', 'ccmp', 'locl']
opt.name_IDs = [0, 13, 14]
opt.hinting = False
opt.notdef_outline = True
sub = subset.Subsetter(opt)
sub.populate(unicodes=[ord(c) for c in chars])
sub.subset(font)
for table in ('vhea', 'vmtx'):
    if table in font:
        del font[table]
for nid, text in ((1, NAME), (2, 'Regular'), (3, f'{NAME} 1.0; subset'), (4, NAME), (5, 'Version 1.0; subset of an OFL font by atelierAnchor'), (6, NAME.replace(' ', '')), (13, 'Licensed under the SIL Open Font License, Version 1.1'), (14, 'https://openfontlicense.org')):
    font['name'].setName(text, nid, 3, 1, 0x409)
font.flavor = 'woff2'
buf = io.BytesIO()
font.save(buf)
data = buf.getvalue()
css = ("/* 由 tools/font.py 生成。字体版权归 atelierAnchor，SIL Open Font License 1.1，见 licenses/OFL.txt */\n"
       f"@font-face{{font-family:'{NAME}';font-style:normal;font-weight:400;font-display:block;"
       f"src:url(data:font/woff2;base64,{base64.b64encode(data).decode()}) format('woff2')}}\n")
open(os.path.join(ROOT, 'src', 'ui', 'fonts.css'), 'w', encoding='utf8').write(css)
print(f'{len(font.getBestCmap())} 字，woff2 {len(data) / 1024:.0f} KB，css {len(css) / 1024:.0f} KB')
