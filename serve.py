"""개발용 서버: 브라우저가 옛 파일을 기억하지 않도록 캐시를 끈다.
사용: python serve.py            (이 PC에서만)
      python serve.py --lan      (같은 와이파이의 폰에서도 접속)

MIME 타입을 직접 박아 둔다 (2026-12-05):
  Windows 에서는 파이썬 mimetypes 가 레지스트리를 읽는데, .js 가 text/plain 으로
  등록돼 있는 PC 가 있다. 그러면 브라우저가 **ES 모듈 실행을 거부**해서
  (type="module" 은 자바스크립트 MIME 만 허용) 화면이 빈 채로 아무 동작도 안 한다.
  파일은 200 으로 잘 내려가므로 원인을 찾기 어렵다. 그래서 레지스트리를 믿지 않는다.
"""
import http.server
import sys

MIME = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".glb": "model/gltf-binary",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
}


class Dev(http.server.SimpleHTTPRequestHandler):
    # guess_type() 은 이 표를 mimetypes 보다 먼저 본다
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **MIME}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
print(f"Blue City: http://127.0.0.1:8080  (bind {host})")
print(".js -> " + Dev.extensions_map[".js"])
http.server.ThreadingHTTPServer((host, 8080), Dev).serve_forever()
