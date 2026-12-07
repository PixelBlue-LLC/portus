#!/usr/bin/env python3
"""
Portus 数据接口的最小示例（只用 Python 标准库）。
A minimal Portus data feed server (Python standard library only).

它把一个文件按 Portus 的格式提供在 http://127.0.0.1:8787/portus.json：
It serves a file in the Portus format at http://127.0.0.1:8787/portus.json:

  - 文件是 .json：原样返回（要符合 docs/DATA-FEED.md 的格式）
    A .json file is returned as is (it must follow docs/DATA-FEED.md)
  - 文件是 .csv：表头 account,symbol,qty,avgCost（可选 cash 行：account,CASH,金额）
    A .csv file with the header account,symbol,qty,avgCost (optional cash rows: account,CASH,amount)

真正的适配器可以把读文件换成读你自己的券商或记账软件——那部分代码、登录信息都留在你自己的电脑上。
A real adapter would replace the file reading with your own broker or bookkeeping source;
that code and any credentials stay on your own computer.

用法 / Usage:
  python3 serve_feed.py sample-feed.json
  python3 serve_feed.py my-holdings.csv --port 8787
然后在 Portus 设置 → 数据接口 填 http://localhost:8787/portus.json
Then enter http://localhost:8787/portus.json under Settings → Data feed in Portus.
"""
import argparse
import csv
import json
import sys
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# 只允许 Portus 的网页读取；自己在本机跑 Portus 开发版时也允许 localhost
ALLOWED_ORIGINS = {'https://pixelbluellc.com', 'http://localhost:5173', 'http://localhost:4173'}


def build_feed(path: Path) -> dict:
    if path.suffix.lower() == '.json':
        return json.loads(path.read_text(encoding='utf-8'))
    accounts: dict[str, dict] = {}
    with path.open(newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            name = (row.get('account') or 'Default').strip()
            acc = accounts.setdefault(name, {'name': name, 'holdings': []})
            sym = (row.get('symbol') or '').strip()
            if sym.upper() == 'CASH':
                acc['cash'] = float(row.get('qty') or 0)
                continue
            if not sym:
                continue
            acc['holdings'].append({'symbol': sym, 'qty': float(row['qty']), 'avgCost': float(row['avgCost'])})
    return {
        'portus': 1,
        'source': f'serve_feed.py ({path.name})',
        'asOf': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'accounts': list(accounts.values()),
    }


def make_handler(path: Path):
    class Handler(BaseHTTPRequestHandler):
        def _cors(self):
            origin = self.headers.get('Origin', '')
            if origin in ALLOWED_ORIGINS:
                self.send_header('Access-Control-Allow-Origin', origin)
                self.send_header('Vary', 'Origin')
            # 网页（公网地址）读本机地址时，浏览器可能先发一次预检请求问「允不允许访问本地网络」
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')

        def do_OPTIONS(self):
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self):
            if self.path.split('?')[0] != '/portus.json':
                self.send_response(404)
                self.end_headers()
                return
            try:
                body = json.dumps(build_feed(path), ensure_ascii=False).encode('utf-8')
            except Exception as e:  # 文件读不了：返回 500，Portus 会显示「地址返回了错误」
                print(f'error: {e}', file=sys.stderr)
                self.send_response(500)
                self._cors()
                self.end_headers()
                return
            self.send_response(200)
            self._cors()
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt, *args):
            print(f'{self.address_string()} {fmt % args}', file=sys.stderr)

    return Handler


def main() -> int:
    ap = argparse.ArgumentParser(description='Serve holdings in the Portus data feed format.')
    ap.add_argument('file', type=Path, help='.json in the Portus format, or .csv with account,symbol,qty,avgCost')
    ap.add_argument('--port', type=int, default=8787)
    args = ap.parse_args()
    if not args.file.exists():
        print(f'not found: {args.file}', file=sys.stderr)
        return 1
    # 只监听本机，不对局域网开放
    server = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(args.file))
    print(f'Serving {args.file} at http://localhost:{args.port}/portus.json  (Ctrl+C to stop)')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == '__main__':
    sys.exit(main())
