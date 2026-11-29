"""Reproduce the audit's data-safety findings on the ORIGINAL build (served at /old/). Each line states what happened."""
import json, pathlib
import pathlib as _p
HERE = _p.Path(__file__).resolve().parent
from os import environ
from playwright.sync_api import sync_playwright
BASE="http://127.0.0.1:8800/old"; OUT=HERE / "out"
SEED=open(str(HERE / "regress_browser.py")).read().split('SEED = """')[1].split('"""')[0]
ALPHA="""([x,y])=>{const r=drawCanvas.getBoundingClientRect();const px=Math.round((x-r.left)*drawCanvas.width/r.width),py=Math.round((y-r.top)*drawCanvas.height/r.height);return drawCanvas.getContext('2d').getImageData(px,py,1,1).data[3];}"""
def note(nid,title,mod="2026-11-20T10:00:00.000Z"): return {"id":nid,"title":title,"subject":"physics","date":mod,"modified":mod,"pages":1}
def stroke(pg,x0,y0,x1,y1,steps=8):
    pg.mouse.move(x0,y0); pg.mouse.down()
    for i in range(1,steps+1): pg.mouse.move(x0+(x1-x0)*i/steps,y0+(y1-y0)*i/steps)
    pg.mouse.up(); pg.wait_for_timeout(120)
res={}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=environ.get("CHROMIUM_EXECUTABLE"))
    # (a) window resize within 1.5 s of drawing (before autosave)
    ctx=b.new_context(viewport={"width":1280,"height":800}); pg=ctx.new_page()
    pg.goto(BASE+"/notes.html"); pg.wait_for_timeout(300); pg.evaluate(SEED,{"note":note("ra","Resize test"),"canvas":None})
    pg.goto(BASE+"/canvas.html?id=ra"); pg.wait_for_timeout(800)
    pg.click('button[data-tool="pen"]'); stroke(pg,300,300,600,300)
    pg.set_viewport_size({"width":1100,"height":760}); pg.wait_for_timeout(600)
    res["a_resize_keeps_unsaved_stroke"]=pg.evaluate(ALPHA,[450,300])==255
    res["a_resize_stroke_alpha_after"]=pg.evaluate(ALPHA,[450,300])
    ctx.close()
    # (b) back button with a failing save: does it warn, or leave silently?
    ctx=b.new_context(viewport={"width":1280,"height":800}); pg=ctx.new_page()
    pg.goto(BASE+"/notes.html"); pg.wait_for_timeout(300); pg.evaluate(SEED,{"note":note("bk","Back test"),"canvas":None})
    pg.goto(BASE+"/canvas.html?id=bk"); pg.wait_for_timeout(800)
    pg.click('button[data-tool="pen"]')
    pg.evaluate("()=>{window.__o=IDBObjectStore.prototype.put; IDBObjectStore.prototype.put=function(){throw new DOMException('Quota exceeded','QuotaExceededError')};}")
    stroke(pg,300,500,700,520)
    pg.click("#btn-back"); pg.wait_for_timeout(1500)
    res["b_back_with_failed_save_leaves_silently"]=pg.url.endswith("notes.html")
    ctx.close()
    # (c) import of an OLDER backup over a NEWER local note
    ctx=b.new_context(viewport={"width":1280,"height":800}); pg=ctx.new_page()
    pg.goto(BASE+"/notes.html"); pg.wait_for_timeout(300)
    pg.evaluate(SEED,{"note":note("cc","Newer local copy","2026-12-01T10:00:00.000Z"),"canvas":None})
    pg.reload(); pg.wait_for_timeout(300)
    f=OUT/"orig_conflict.json"; f.write_text(json.dumps({"version":"2.0","notes":[note("cc","Older backup copy","2026-01-01T00:00:00.000Z")],"canvases":[]}))
    pg.click('#page-home .nav-item[data-page="settings"]'); pg.wait_for_timeout(150)
    pg.set_input_files("#import-json-input",str(f)); pg.wait_for_timeout(900)
    res["c_import_overwrites_newer_local_note"]=pg.evaluate("(async()=>{const d=await new Promise(r=>{const q=indexedDB.open('studycanvas_db',1);q.onsuccess=()=>r(q.result)});return await new Promise(r=>{const g=d.transaction('notes').objectStore('notes').get('cc');g.onsuccess=()=>r(g.result.title)})})()")=="Older backup copy"
    ctx.close()
    # (d) PDF export while offline (jsPDF is loaded from a CDN in the original)
    ctx=b.new_context(viewport={"width":1280,"height":800}); pg=ctx.new_page()
    pg.goto(BASE+"/notes.html"); pg.wait_for_timeout(300); pg.evaluate(SEED,{"note":note("pf","PDF offline"),"canvas":None})
    pg.goto(BASE+"/canvas.html?id=pf"); pg.wait_for_timeout(800)
    ctx.set_offline(True); pg.click("#btn-export-pdf"); pg.wait_for_timeout(2500)
    res["d_pdf_export_fails_offline_original"]=not pg.evaluate("typeof window.jspdf !== 'undefined'")
    ctx.close(); b.close()
for k,v in res.items(): print(f"{k}: {v}")
json.dump(res,open(str(HERE / "repro_original.json"),"w"),indent=1)
