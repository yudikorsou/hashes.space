#!/usr/bin/env python3
"""Writes the dictionaries (demo/i18n/<code>.json, English text -> translation) and engine.js into mempool-space.part.html,
between the I18N markers. Run it after a dictionary or the engine changes, then rebuild mempool.html."""
import json, glob, os, re
d = os.path.dirname(os.path.abspath(__file__)); part = os.path.join(d, '..', 'mempool-space.part.html')
dicts = {}
for f in sorted(glob.glob(os.path.join(d, '*.json'))):
    c = os.path.basename(f)[:-5]
    if c.startswith('en'): continue
    dicts[c] = {k: v for k, v in json.load(open(f, encoding='utf-8')).items() if isinstance(v, str) and v.strip() and v != k}
    for sub in ('extra', 'extra2', 'fixes'):   # fixes: single corrections found after review, e.g. the theme named Space is outer space   # later batches: texts with numbers in them, the language button, the Academy subtitles, the About page
        x = os.path.join(d, sub, c + '.json')
        if os.path.exists(x): dicts[c].update({k: v for k, v in json.load(open(x, encoding='utf-8')).items() if isinstance(v, str) and v.strip() and v != k})
NUM = re.compile(r'\d[\d,.]*\d|\d')   # a text with numbers also gets a template ("{0} transactions"), so the same sentence works with any number
for c, m in dicts.items():
    for k, v in list(m.items()):
        nk, nv = NUM.findall(k), NUM.findall(v)
        if not nk or sorted(nk) != sorted(nv): continue
        seq = []
        def sub_k(mm): seq.append(mm.group(0)); return '{%d}' % (len(seq) - 1)
        tk = NUM.sub(sub_k, k); tv = NUM.sub(lambda mm: '{%d}' % seq.index(mm.group(0)), v)
        m.setdefault(tk, tv)
data = 'window.HS_I18N=' + json.dumps(dicts, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/') + ';'
block = '<!--I18N-START-->\n<script>' + data + '</script>\n<script>\n' + open(os.path.join(d, 'engine.js'), encoding='utf-8').read() + '</script>\n<!--I18N-END-->'
s = open(part, encoding='utf-8').read()
if '<!--I18N-START-->' in s: s = re.sub(r'<!--I18N-START-->.*<!--I18N-END-->', lambda m: block, s, flags=re.S)
else: s = s.rstrip('\n') + '\n' + block + '\n'
open(part, 'w', encoding='utf-8').write(s)
print('languages:', ', '.join(f'{c} ({len(v)})' for c, v in dicts.items()))
