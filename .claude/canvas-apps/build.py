# An app in Clew (the mailing): turns the captures in out/ into artboards (after render.sh).
# Usage: python3 build.py <output folder> <assets.json>
# assets.json maps what the canvas keeps as uploads to their addresses: {"font": "/_blob/…", "img": {"<sha>": "/_blob/…"}}.
# With no assets file only the runtime-free copies in out/static are written, to compare with the captures.
import json, re, os, sys
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=HERE+'/out'
ROOT=sys.argv[1] if len(sys.argv)>1 else None
ASSETS=json.load(open(sys.argv[2])) if len(sys.argv)>2 else None
os.makedirs(OUT+'/static', exist_ok=True)
if ROOT: os.makedirs(ROOT+'/project', exist_ok=True)
B=[('Main.dc.html','Utskick-a','1 · A tool: the form and its document',1600,1180),
   ('Block.dc.html','Utskick-block','2 · The blocks, a repeated group',1600,1180),
   ('Saknas.dc.html','Utskick-saknas','3 · Skapa PDF pressed too early',1600,1180),
   ('Assistent.dc.html','Utskick-ai','4 · Filled in by the assistant',1600,1180),
   ('Telefon.dc.html','Utskick-mobil','5 · On a phone',390,1500),
   ('IngMedarbetare.dc.html','Ingang-medarbetare','10 · The entrance, as everyone sees it',1600,1800),
   ('IngKommunikator.dc.html','Ingang-kommunikator','11 · The same entrance, the profession\'s view',1600,1100),
   ('IngSida.dc.html','Ingang-sida','12 · A guidance page written in Clew',1600,2200),
   ('IngMobil.dc.html','Ingang-mobil','13 · The entrance on a phone',390,1500),
   ('AdmLista.dc.html','IngangAdmin-lista','14 · Administration: the entrances',1600,700),
   ('AdmInnehall.dc.html','IngangAdmin-innehall','15 · What a view holds',1600,1500),
   ('AdmInstallningar.dc.html','IngangAdmin-installningar','16 · Views, audiences, editors, assistant',1600,1500),
   ('AdmSida.dc.html','IngangAdmin-sida','17 · Writing a page: a block selected on the canvas',1600,2640),
   ('Chef.dc.html','Chef-a','18 · A second entrance: managers (assumed content)',1600,1420),
   ('ChefMobil.dc.html','Chef-mobil','19 · The managers entrance on a phone',390,1500),
   ('GranskaStart.dc.html','Granska-a','20 · A tool that takes a file: Granska avtal',1600,1220),
   ('GranskaFynd.dc.html','Granska-fynd','21 · The findings beside the contract',1600,1960),
   ('GranskaAssistent.dc.html','Granska-ai','22 · Asked about the open contract',1600,1960),
   ('GranskaMobil.dc.html','Granska-mobil','23 · The findings on a phone',390,1500),
   ('Mina.dc.html','Mina-a','32 · Mina verktyg: the person\'s own tools in Eneo, shown as an entrance',1600,640),
   ('AdmSidaBlock.dc.html','IngangAdmin-sidablock','17b · Writing a page: adding and ordering blocks',1600,2640),
   ('SamtalGranskning.dc.html','Samtal-a','33 · A file in the conversation is handed to Eneo',1600,1100),
   ('SamtalUtkast.dc.html','Samtal-utkast','34 · Making a tool of it, in Eneo\'s pane',1600,1420),
   ('SamtalVerktyg.dc.html','Samtal-verktyg','35 · Clew\'s assistant opens a tool that exists',1600,1100),
   ('IngSidaMobil.dc.html','Ingang-sidamobil','29 · The guidance page on a phone',390,3050),
   ('AdmValj.dc.html','IngangAdmin-valj','30 · Choosing things of connected systems',1600,1280),
   ('System.dc.html','System-a','0 · How the parts hang together',1800,1180)]
def split(css):
    out=[]; depth=0; start=0
    for i,ch in enumerate(css):
        if ch=='{': depth+=1
        elif ch=='}':
            depth-=1
            if depth==0: out.append(css[start:i+1].strip()); start=i+1
        elif ch==';' and depth==0: out.append(css[start:i+1].strip()); start=i+1
    return [r for r in out if r]
sheet=lambda c: c.replace('-','_')+'.css'
def face(url): return '@font-face{font-family:"Raleway Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url("%s") format("woff2-variations")}' % url
LOCAL_FONT='file:///workspace/packages/ui/node_modules/@fontsource-variable/raleway/files/raleway-latin-wght-normal.woff2'
used=set()
for f,c,t,W,H in B:
    d=json.load(open(f'{OUT}/{c}.json'))
    raw=re.sub(r'@import\s+url\("[^"]*"\)[^;]*;','',d['css'])
    css='\n'.join(r for r in split(raw) if not r.startswith('@import') and not r.startswith('@font-face'))
    css=re.sub(r'\b100d?vh\b','var(--board-h, 100vh)',css); css=re.sub(r'\b100d?vw\b','var(--board-w, 100vw)',css)
    assert '/@fs/' not in css, c
    body=re.sub(r'<script[^>]*>.*?</script>','',d['body'],flags=re.S).strip()
    assert '{{' not in body, f
    assert '/branding/' not in body and '/api/' not in body and 'src="data:' not in body, f
    shas=re.findall(r'@@IMG:([0-9a-f]+)@@',body); used.update(shas)
    attrs=' '.join(f'{k}="{v}"' for k,v in d['htmlAttrs'] if k!='lang')
    wrap=lambda b: f'<div {attrs} style="width: {W}px; height: {H}px; position: relative; overflow: hidden; transform: translate(0); --board-h: {H}px; --board-w: {W}px; background: var(--color-background-body); color: var(--color-text-primary)">\n{b}\n</div>'
    open(f'{OUT}/static/{sheet(c)}','w').write(css)
    local=re.sub(r'@@IMG:([0-9a-f]+)@@',lambda m: f'../img-{m.group(1)}.jpg',body)
    open(f'{OUT}/static/{c}.html','w').write(f'<!doctype html><html lang="sv"><head><meta charset="utf-8"><link rel="stylesheet" href="./{sheet(c)}"><style>body{{margin:0}}{face(LOCAL_FONT)}</style></head><body>{wrap(local)}</body></html>')
    if not (ROOT and ASSETS): continue
    placed=re.sub(r'@@IMG:([0-9a-f]+)@@',lambda m: ASSETS['img'][m.group(1)],body)
    open(f'{ROOT}/project/{sheet(c)}','w').write(css)
    open(f'{ROOT}/project/{f}','w').write(f'''<!doctype html>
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
{face(ASSETS['font'])}
</style>
</helmet>
{wrap(placed)}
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
print('pictures used:', ' '.join(sorted(used)))
if ROOT and ASSETS:
    for f in sorted(os.listdir(ROOT+'/project')): print(f, os.path.getsize(ROOT+'/project/'+f))
