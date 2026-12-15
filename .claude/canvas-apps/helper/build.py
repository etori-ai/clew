# The canvas "Clew · en hjälpreda, en katalog, två vägar in": turns the captures in ../out (after ../render.sh) into
# its artboards. The same steps as ../build.py, for this canvas's boards and the typeface uploaded to it.
# Usage: python3 build.py <output folder>   (boards.json beside it lists [file, capture, title, width, height])
import json, re, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE) + '/out'
ROOT = sys.argv[1]
os.makedirs(ROOT, exist_ok=True)
FONT = json.load(open(HERE + '/assets.json'))['font']
B = json.load(open(HERE + '/boards.json'))

def split(css):
    out = []; depth = 0; start = 0
    for i, ch in enumerate(css):
        if ch == '{': depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0: out.append(css[start:i + 1].strip()); start = i + 1
        elif ch == ';' and depth == 0: out.append(css[start:i + 1].strip()); start = i + 1
    return [r for r in out if r]

sheet = lambda c: c.replace('-', '_') + '.css'
face = '@font-face{font-family:"Raleway Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url("%s") format("woff2-variations")}' % FONT
for f, c, t, W, H in B:
    d = json.load(open(f'{OUT}/{c}.json'))
    raw = re.sub(r'@import\s+url\("[^"]*"\)[^;]*;', '', d['css'])
    css = '\n'.join(r for r in split(raw) if not r.startswith('@import') and not r.startswith('@font-face'))
    css = re.sub(r'\b100d?vh\b', 'var(--board-h, 100vh)', css); css = re.sub(r'\b100d?vw\b', 'var(--board-w, 100vw)', css)
    assert '/@fs/' not in css, c
    body = re.sub(r'<script[^>]*>.*?</script>', '', d['body'], flags=re.S).strip()
    assert '{{' not in body, f
    assert '/branding/' not in body and '/api/' not in body and 'src="data:' not in body and '@@IMG' not in body, f
    attrs = ' '.join(f'{k}="{v}"' for k, v in d['htmlAttrs'] if k != 'lang')
    wrap = f'<div {attrs} style="width: {W}px; height: {H}px; position: relative; overflow: hidden; transform: translate(0); --board-h: {H}px; --board-w: {W}px; background: var(--color-background-body); color: var(--color-text-primary)">\n{body}\n</div>'
    open(f'{ROOT}/{sheet(c)}', 'w').write(css)
    open(f'{ROOT}/{f}', 'w').write(f'''<!doctype html>
<html lang="sv">
<head>
<meta charset="utf-8">
<title>{t}</title>
<script src="./support.js"></script>
<link rel="stylesheet" href="./{sheet(c)}">
</head>
<body>
<x-dc>
<helmet>
<style>
body{{margin:0}}
{face}
</style>
</helmet>
{wrap}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{W},"height":{H}}}}}'>
class Component extends DCLogic {{
renderVals() {{
return {{}};
}}
}}
</script>
</body>
</html>
''')
    print(f, os.path.getsize(f'{ROOT}/{f}'), sheet(c), os.path.getsize(f'{ROOT}/{sheet(c)}'))
