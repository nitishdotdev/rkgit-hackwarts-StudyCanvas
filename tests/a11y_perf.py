"""Custom accessibility checks (DOM rules, not axe-core) and in-browser lab timings (not Lighthouse)."""
import json
import pathlib as _p
HERE = _p.Path(__file__).resolve().parent
from os import environ
from playwright.sync_api import sync_playwright
BASE="http://127.0.0.1:8800"
SEED=open(str(HERE / "regress_browser.py")).read().split('SEED = """')[1].split('"""')[0]
RULES = """()=>{
 const out=[]; const add=(rule,el,detail)=>out.push({rule, target: el.tagName+(el.id?'#'+el.id:'')+(el.className&&typeof el.className==='string'?'.'+el.className.split(' ')[0]:''), detail});
 const visible=el=>{const s=getComputedStyle(el); const r=el.getBoundingClientRect(); return s.display!=='none' && s.visibility!=='hidden' && r.width>0 && r.height>0 && !el.closest('[hidden],[aria-hidden="true"]');};
 const name=el=>(el.getAttribute('aria-label')||el.getAttribute('aria-labelledby')&&document.getElementById(el.getAttribute('aria-labelledby')).textContent||el.textContent||el.getAttribute('title')||'').trim();
 document.querySelectorAll('button, [role=button]').forEach(el=>{ if(visible(el) && !name(el)) add('button-name', el, 'no accessible name'); });
 document.querySelectorAll('a[href]').forEach(el=>{ if(visible(el) && !name(el) && !el.querySelector('img[alt]')) add('link-name', el, 'no accessible name'); });
 document.querySelectorAll('img').forEach(el=>{ if(!el.hasAttribute('alt')) add('image-alt', el, 'missing alt'); });
 document.querySelectorAll('input:not([type=hidden]):not([type=file]):not([type=range]):not([type=color])').forEach(el=>{
   if(visible(el)){ const lab=el.labels&&el.labels.length || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('placeholder'); if(!lab) add('input-label', el, 'no label'); } });
 document.querySelectorAll('input[type=range], input[type=color]').forEach(el=>{ if(visible(el)&&!(el.labels&&el.labels.length)&&!el.getAttribute('aria-label')) add('input-label', el, 'no label'); });
 const ids=[...document.querySelectorAll('[id]')].map(e=>e.id); [...new Set(ids.filter((x,i)=>ids.indexOf(x)!==i))].forEach(id=>out.push({rule:'duplicate-id', target:id, detail:'duplicate'}));
 if(!document.documentElement.lang) out.push({rule:'html-lang', target:'html', detail:'missing lang'});
 const hs=[...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map(h=>+h.tagName[1]);
 hs.forEach((l,i)=>{ if(i>0 && l-hs[i-1]>1) out.push({rule:'heading-order', target:'h'+l, detail:'skips a level after h'+hs[i-1]}); });
 document.querySelectorAll('svg').forEach(el=>{ if(visible(el) && !el.closest('button,a,label,[role=button]') && el.getAttribute('aria-hidden')!=='true' && !el.querySelector('title') && !el.getAttribute('role')) add('svg-decorative', el, 'informative-looking svg not hidden'); });
 return out; }"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=environ.get("CHROMIUM_EXECUTABLE")); results={}
    pages=[("landing","/index.html",{"viewport":{"width":1280,"height":800}}),("landing-m","/index.html",{"viewport":{"width":390,"height":844},"is_mobile":True,"has_touch":True}),
           ("privacy","/privacy.html",{"viewport":{"width":1280,"height":800}}),("notes","/notes.html",{"viewport":{"width":1280,"height":800}}),
           ("notes-settings-m","/notes.html",{"viewport":{"width":390,"height":844},"is_mobile":True,"has_touch":True,"_settings":True}),
           ("canvas","/canvas.html?id=a11y",{"viewport":{"width":1280,"height":800},"_seed":True}),("canvas-m","/canvas.html?id=a11y",{"viewport":{"width":390,"height":844},"is_mobile":True,"has_touch":True,"_seed":True}),
           ("404","/no-such",{"viewport":{"width":1280,"height":800}})]
    for name,url,kw in pages:
        kw=dict(kw); settings=kw.pop("_settings",False); seed=kw.pop("_seed",False)
        ctx=b.new_context(**kw); pg=ctx.new_page()
        pg.goto(BASE+"/notes.html" if seed else BASE+url); pg.wait_for_timeout(250)
        if seed:
            pg.evaluate(SEED,{"note":{"id":"a11y","title":"Accessibility board","subject":"cs","date":"2026-11-20T10:00:00.000Z","modified":"2026-11-20T10:00:00.000Z","pages":1},"canvas":None})
            pg.goto(BASE+url); pg.wait_for_timeout(700)
        if settings:
            pg.click('#page-home .nav-item[data-page="settings"]'); pg.wait_for_timeout(300)
        results[name]=pg.evaluate(RULES)
        ctx.close()
    # performance (lab, single cold load per page; Chromium only, NOT Lighthouse)
    perf={}
    for name,url in [("landing","/index.html"),("notes","/notes.html")]:
        ctx=b.new_context(viewport={"width":1280,"height":800}); pg=ctx.new_page()
        pg.add_init_script("""window.__lcp=0;window.__cls=0;new PerformanceObserver(l=>{for(const e of l.getEntries()){window.__lcp=e.startTime}}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries()){if(!e.hadRecentInput)window.__cls+=e.value}}).observe({type:'layout-shift',buffered:true});""")
        pg.goto(BASE+url, wait_until="load"); pg.wait_for_timeout(800)
        perf[name]=pg.evaluate("""()=>{const n=performance.getEntriesByType('navigation')[0]; const res=performance.getEntriesByType('resource');
          return {dcl_ms:Math.round(n.domContentLoadedEventEnd), load_ms:Math.round(n.loadEventEnd), lcp_ms:Math.round(window.__lcp), cls:+window.__cls.toFixed(4),
                  resources:res.length, transfer_kb:Math.round(res.reduce((a,r)=>a+(r.transferSize||r.encodedBodySize||0),0)/1024)};}""")
        ctx.close()
    b.close()
json.dump({"a11y":results,"perf_lab_chromium":perf}, open(str(HERE / "a11y_perf.json"),"w"), indent=1)
for k,v in results.items(): print(f"{k:18s} violations: {len(v)}", [x['rule'] for x in v][:6])
print("perf (lab, Chromium, not Lighthouse):", json.dumps(perf))
