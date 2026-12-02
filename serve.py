#!/usr/bin/env python3
"""Local dev server: like `python3 -m http.server`, but tells the browser never to cache (edits show up on reload)."""
import functools, http.server, sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8790
handler = functools.partial(NoCache, directory=sys.path[0] or ".")
print(f"http://127.0.0.1:{port}/")
http.server.ThreadingHTTPServer(("127.0.0.1", port), handler).serve_forever()
