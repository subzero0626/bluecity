"""개발용 서버: 브라우저가 옛 파일을 기억하지 않도록 캐시를 끈다.
사용: python serve.py            (이 PC에서만)
      python serve.py --lan      (같은 와이파이의 폰에서도 접속)
"""
import http.server
import sys

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
print(f"Blue City: http://127.0.0.1:8080  (bind {host})")
http.server.ThreadingHTTPServer((host, 8080), NoCache).serve_forever()
