#!/usr/bin/env python3
"""Writes the PUBLIC copy of the Find Mempool page: demo/mempool.html without the pool security audits
(the four profile-page cards and the four full report pages with their styles). The audits stay only in the private
repository. Usage: tools/strip_audits.py <in.html> <out.html>"""
import re, sys
src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()

def drop_sections(s, open_re):
    """remove every <section ...> block whose opening tag matches open_re (nested <section> handled), plus a comment line right before it"""
    while True:
        m = re.search(open_re, s)
        if not m: return s
        i, depth = m.start(), 0
        for t in re.finditer(r'<section\b|</section>', s[i:]):
            depth += 1 if t.group() != '</section>' else -1
            if depth == 0: end = i + t.end(); break
        else: raise SystemExit('unbalanced section')
        start = i
        c = re.search(r'(?:[ \t]*<!--[^\n]*-->\n)$', s[:i])   # the comment that introduces the block
        if c: start = c.start()
        nl = s.find('\n', end); end = nl + 1 if nl != -1 else end
        s = s[:start] + s[end:]

s = drop_sections(s, r'[ \t]*<section class="pool-audit"')
s = drop_sections(s, r'<section class="learn audit-page"')
s = re.sub(r'^[ \t]*\.(pool-audit|audit-page|ap-|au-)[^\n]*\n', '', s, flags=re.M)
s = re.sub(r"^[ \t]*document\.getElementById\('(audit-page|ocean-audit-page|omega-audit-page|braiins-audit-page)'\)\.hidden = [^\n]*\n", '', s, flags=re.M)
open(dst, 'w', encoding='utf-8').write(s)
