from os import environ
from playwright.sync_api import sync_playwright
import pathlib as _p
HERE = _p.Path(__file__).resolve().parent
import pathlib
BASE="http://127.0.0.1:8800/old"; SHOTS=HERE / "shots"
DESK=dict(viewport={"width":1280,"height":800}); PHONE=dict(viewport={"width":390,"height":844},device_scale_factor=2,is_mobile=True,has_touch=True)
SEED=open(str(HERE / "regress_browser.py")).read().split('SEED = """')[1].split('"""')[0]
def note(nid,title,subject,pages):
    now="2026-11-20T10:00:00.000Z"; return {"id":nid,"title":title,"subject":subject,"date":now,"modified":now,"pages":pages}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=environ.get("CHROMIUM_EXECUTABLE"))
    def seed(pg):
        pg.evaluate(SEED,{"note":note("s1","Physics lab","physics",2),"canvas":None})
        pg.evaluate(SEED,{"note":note("s2","Biology cells","bio",1),"canvas":None})
        pg.evaluate(SEED,{"note":note("s3","History essay","history",3),"canvas":None})
    def shoot(name,kw,url,full=False,pre=None,after=None):
        ctx=b.new_context(**kw); pg=ctx.new_page(); pg.goto(BASE+url); pg.wait_for_timeout(500)
        if pre: pre(pg); pg.reload(); pg.wait_for_timeout(400)
        if after: after(pg)
        pg.screenshot(path=str(SHOTS/f"before_{name}.png"),full_page=full); ctx.close()
    shoot("index_desktop",DESK,"/index.html",full=True)
    shoot("index_mobile",PHONE,"/index.html",full=True)
    shoot("notes_desktop",DESK,"/notes.html",pre=seed)
    shoot("notes_mobile",PHONE,"/notes.html")
    shoot("settings_mobile",PHONE,"/notes.html",after=lambda pg:(pg.click('#page-home .nav-item[data-page="settings"]'),pg.wait_for_timeout(300)))
    def canvas(kw,name):
        ctx=b.new_context(**kw); pg=ctx.new_page(); pg.goto(BASE+"/notes.html"); pg.wait_for_timeout(300)
        pg.evaluate(SEED,{"note":note("cv-"+name,"Physics lab","physics",1),"canvas":None})
        pg.goto(BASE+f"/canvas.html?id=cv-{name}"); pg.wait_for_timeout(900)
        pg.click('button[data-tool="pen"]'); pg.mouse.move(200,260); pg.mouse.down()
        for i in range(1,20): pg.mouse.move(200+i*15,260+(i%3)*8)
        pg.mouse.up(); pg.wait_for_timeout(2200)
        pg.screenshot(path=str(SHOTS/f"before_canvas_{name}.png")); ctx.close()
    canvas(DESK,"desktop"); canvas(PHONE,"mobile")
    b.close()
print("before shots:", sorted(p.name for p in SHOTS.glob("before_*")))
