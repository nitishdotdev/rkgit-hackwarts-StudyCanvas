"""Static checks: metadata, canonical, robots, sitemap, JSON-LD, headers, analytics scope, asset presence."""
import json, re, pathlib, xml.dom.minidom, sys
from html import unescape
import pathlib as _p
HERE = _p.Path(__file__).resolve().parent
F = pathlib.Path(__file__).resolve().parents[1]
SITE = "https://www.studycanvas.me"
R = []
def check(name, ok, detail=""):
    R.append({"name": name, "pass": bool(ok), "detail": str(detail)[:240]})
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" — {str(detail)[:200]}"), flush=True)

idx = (F/"index.html").read_text(encoding="utf-8")
priv = (F/"privacy.html").read_text(encoding="utf-8")
notes = (F/"notes.html").read_text(encoding="utf-8")
canvas = (F/"canvas.html").read_text(encoding="utf-8")
notfound = (F/"404.html").read_text(encoding="utf-8")

# Google Search Console verification tag preserved exactly
check("gsc verification tag preserved", 'name="google-site-verification" content="56XIlLfXD0IZ2FJd1B_2Cgu5cxth95HndgFNBCx83YY"' in idx)
title = re.search(r"<title>(.*?)</title>", idx).group(1)
check("landing title length 30-60", 30 <= len(title) <= 60, len(title))
public_pages = {f"{SITE}/": idx, f"{SITE}/privacy.html": priv}
descriptions = []
for url, source in public_pages.items():
    head = source.split("</head>")[0]
    titles = re.findall(r"<title>(.*?)</title>", head)
    desc = re.findall(r'<meta name="description" content="([^"]*)"', head)
    descriptions.extend(desc)
    check(f"{url}: one description of 120–160 characters", len(desc) == 1 and 120 <= len(unescape(desc[0])) <= 160)
    check(f"{url}: one title and matching social titles", len(titles) == 1 and all(
        re.findall(rf'<meta {attribute} content="([^"]*)"', head) == titles
        for attribute in ('property="og:title"', 'name="twitter:title"')))
    check(f"{url}: matching social descriptions", len(desc) == 1 and all(
        re.findall(rf'<meta {attribute} content="([^"]*)"', head) == desc
        for attribute in ('property="og:description"', 'name="twitter:description"')))
    check(f"{url}: one canonical and matching og:url", all(
        re.findall(pattern, head) == [url]
        for pattern in (r'<link rel="canonical" href="([^"]*)"', r'<meta property="og:url" content="([^"]*)"')))
    check(f"{url}: absolute social images and large image card", all(tag in head for tag in (
        f'property="og:image" content="{SITE}/og-image.png"', f'name="twitter:image" content="{SITE}/og-image.png"',
        'property="og:image:width" content="1200"', 'property="og:image:height" content="630"',
        'name="twitter:card" content="summary_large_image"')))
check("public descriptions are unique", len(set(descriptions)) == len(public_pages))
check("landing robots index,follow", 'name="robots" content="index, follow' in idx)
check("app pages noindex meta", all('name="robots" content="noindex, nofollow"' in s for s in (notes, canvas)))
check("404 page noindex", 'name="robots" content="noindex, nofollow"' in notfound)
check("404 page has one description", notfound.split("</head>")[0].count('name="description"') == 1)
check("privacy indexable", 'name="robots" content="index, follow"' in priv)

ld = json.loads(re.search(r'<script type="application/ld\+json">\n(.*?)\n  </script>', idx, re.S).group(1))
graph = {node["@type"]: node for node in ld["@graph"]}
check("homepage JSON-LD includes site, page, web app, creator and FAQ", set(graph) == {
    "WebSite", "WebPage", "WebApplication", "Organization", "FAQPage"}, list(graph))
app = graph["WebApplication"]
team = graph["Organization"]
check("app schema has no unverified pricing or ratings", not any(k in app for k in ("offers", "aggregateRating", "review", "isAccessibleForFree")))
check("creator references match the visible credit", team["name"] in idx.split("<footer")[1]
      and app["creator"]["@id"] == graph["WebSite"]["creator"]["@id"] == team["@id"])
faq = graph["FAQPage"]
visible_faq = re.findall(r'<summary>(.*?)</summary>\s*<p>(.*?)</p>', idx, re.S)
check("FAQ schema questions and answers match visible content", [
    (q["name"], q["acceptedAnswer"]["text"]) for q in faq["mainEntity"]
] == [(unescape(question), unescape(answer)) for question, answer in visible_faq])
check("homepage graph describes the canonical page", graph["WebPage"]["url"] == f"{SITE}/"
      and graph["WebPage"]["hasPart"]["@id"] == faq["@id"] == f"{SITE}/#faq"
      and graph["WebPage"]["about"]["@id"] == app["@id"])
privacy_ld = json.loads(re.search(r'<script type="application/ld\+json">\n(.*?)\n  </script>', priv, re.S).group(1))
check("privacy JSON-LD describes the canonical page on the same site", privacy_ld["@type"] == "WebPage"
      and privacy_ld["url"] == f"{SITE}/privacy.html" and privacy_ld["description"] == descriptions[-1]
      and privacy_ld["isPartOf"]["@id"] == graph["WebSite"]["@id"])

# Analytics only on public pages, once each
check("analytics on landing (once)", idx.count("/_vercel/insights/script.js")==1)
check("analytics on privacy (once)", priv.count("/_vercel/insights/script.js")==1)
check("no analytics on notes/canvas/404", not any("insights" in s for s in (notes, canvas, notfound)))
check("no inline script on any page (CSP)", all(not re.search(r"<script(?![^>]*\bsrc=)(?![^>]*application/ld\+json)[^>]*>", s) for s in (idx,priv,notes,canvas,notfound)))

# Headings: single h1, no skipped levels
def levels(s): return [int(x) for x in re.findall(r"<h([1-6])[ >]", s)]
for name, s in [("landing", idx), ("privacy", priv)]:
    lv = levels(s)
    check(f"{name}: exactly one h1", lv.count(1)==1, lv)
    check(f"{name}: no skipped heading levels", all(b-a<=1 for a,b in zip(lv, lv[1:])), lv)
check("notes: one visible h1 per view (settings view separate)", notes.count("<h1")==2)

# robots / sitemap
robots = (F/"robots.txt").read_text()
rules=[l.strip() for l in robots.splitlines() if l.strip() and not l.strip().startswith("#")]
check("robots: default crawl access and training-only exclusions", rules == [
    "User-agent: *", "Allow: /",
    "User-agent: GPTBot", "User-agent: ClaudeBot", "User-agent: Google-Extended", "Disallow: /",
    f"Sitemap: {SITE}/sitemap.xml",
], rules)
check("robots points to sitemap", f"Sitemap: {SITE}/sitemap.xml" in robots)
dom = xml.dom.minidom.parse(str(F/"sitemap.xml"))
locs = [n.firstChild.data for n in dom.getElementsByTagName("loc")]
check("sitemap: exactly the two canonical public pages", sorted(locs) == sorted(public_pages), locs)

# manifest and icons
man = json.loads((F/"site.webmanifest").read_text())
check("manifest icons exist", all((F/i["src"]).exists() for i in man["icons"]))
for f in ["favicon.svg","favicon.ico","apple-touch-icon.png","icon-192.png","icon-512.png","og-image.png"]:
    check(f"asset present: {f}", (F/f).exists())

# headers in vercel.json
cfg = json.loads((F/"vercel.json").read_text())
allh = {h["key"]: h["value"] for r in cfg["headers"] if r["source"]=="/(.*)" for h in r["headers"]}
csp = allh.get("Content-Security-Policy","")
check("CSP: script-src 'self' only (no unsafe-inline scripts)", "script-src 'self';" in csp and "unsafe-eval" not in csp)
check("CSP: frame-ancestors none and object-src none", "frame-ancestors 'none'" in csp and "object-src 'none'" in csp)
check("security headers present", all(k in allh for k in ["X-Content-Type-Options","X-Frame-Options","Referrer-Policy","Permissions-Policy","Strict-Transport-Security"]))
xr = {r["source"]: r["headers"][0]["value"] for r in cfg["headers"] if r["source"] in ("/notes.html","/canvas.html")}
check("X-Robots-Tag noindex on notes and canvas", xr == {"/notes.html":"noindex, nofollow","/canvas.html":"noindex, nofollow"}, xr)

# zoom restored, no third-party scripts
check("canvas: browser zoom not blocked", "maximum-scale" not in canvas and "user-scalable" not in canvas)
allhtml = idx+priv+notes+canvas+notfound
ext = re.findall(r'<(?:script\b[^>]*\bsrc|link\b[^>]*rel="stylesheet"[^>]*\bhref)="(https?://[^"]+)"', allhtml)
check("no external script/style references", not ext, ext)
check("no CDN script in code", "cdnjs" not in "".join(p.read_text(errors="ignore") for p in F.glob("*.js")))
check("package-lock.json removed", not (F/"package-lock.json").exists())
check("script.js (decorative fade) removed", not (F/"script.js").exists())
check("jsPDF library not loaded (no window.jspdf, no jspdf.umd)", "window.jspdf" not in "".join(p.read_text(errors="ignore") for p in F.glob("*.js")) and "jspdf.umd" not in "".join(p.read_text(errors="ignore") for p in F.glob("*.js")))
json.dump(R, open(str(HERE / "static_results.json"),"w"), indent=1)
print(f"\nSTATIC: {sum(r['pass'] for r in R)}/{len(R)} passed")
sys.exit(0 if all(r["pass"] for r in R) else 1)
