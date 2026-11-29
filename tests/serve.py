"""Local stand-in for Vercel static hosting.
- applies the headers from vercel.json (exact paths and '/(.*)')
- unknown paths get 404.html with status 404 (as Vercel does)
- /old/... serves the ORIGINAL uploaded snapshot on the same origin (for upgrade tests)
"""
import json, os, sys, http.server, socketserver, pathlib
import pathlib as _p
HERE = _p.Path(__file__).resolve().parent
FINAL = pathlib.Path(__file__).resolve().parents[1]
ORIG = pathlib.Path(os.environ.get("STUDYCANVAS_ORIGINAL", "/path/to/original/snapshot"))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8800
CFG = json.loads((FINAL / "vercel.json").read_text())

def extra_headers(path):
    out = {}
    for rule in CFG.get("headers", []):
        src = rule["source"]
        if src == "/(.*)" or src == path:
            for h in rule["headers"]:
                out[h["key"]] = h["value"]
    return out

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, path):
        clean = path.split("?")[0].split("#")[0]
        if clean.startswith("/old/"):
            base, rel = ORIG, clean[len("/old/"):]
        else:
            base, rel = FINAL, clean.lstrip("/")
        full = (base / rel).resolve()
        if full.is_dir():
            full = (full / "index.html").resolve()
        return str(full) if full.is_relative_to(base.resolve()) else None
    def send_head(self):
        clean = self.path.split("?")[0]
        p = self.translate_path(self.path)
        is_old = clean.startswith("/old/")
        if p is None or not os.path.isfile(p):
            body = (FINAL / "404.html").read_bytes()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            if not is_old:
                for key, value in extra_headers(clean).items():
                    self.send_header(key, value)
            self.end_headers()
            self._body = body
            return _Empty()
        self.send_response(200)
        ctype = self.guess_type(p)
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "application/manifest+json"):
            ctype += "; charset=utf-8" if "charset" not in ctype else ""
        self.send_header("Content-Type", ctype)
        size = os.path.getsize(p)
        self.send_header("Content-Length", str(size))
        if not is_old:
            for k, v in extra_headers(clean).items():
                self.send_header(k, v)
        self.end_headers()
        return open(p, "rb")
    def do_GET(self):
        f = self.send_head()
        if hasattr(self, "_body"):
            self.wfile.write(self._body); return
        try:
            self.copyfile(f, self.wfile)
        finally:
            f.close()

class _Empty:
    def close(self): pass

class T(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True

if __name__ == "__main__":
    with T(("127.0.0.1", PORT), H) as srv:
        print(f"serving on {PORT}", flush=True)
        srv.serve_forever()
