"""Local web server for Shocker Chess.

Serves the bundled web app on 127.0.0.1 and stores your profile (games, habits, drills)
in a JSON file under ~/.shocker-chess (override with SHOCKER_CHESS_HOME or --data-dir).
Only the Python standard library is used.
"""

import argparse
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import webbrowser
from functools import partial
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from . import __version__

STATIC_DIR = Path(__file__).resolve().parent / "static"
MAX_PROFILE_BYTES = 64 * 1024 * 1024


def default_data_dir() -> Path:
    env = os.environ.get("SHOCKER_CHESS_HOME")
    return Path(env).expanduser() if env else Path.home() / ".shocker-chess"


class ProfileStore:
    """Atomic JSON storage with a rolling backup."""

    def __init__(self, data_dir: Path):
        self.dir = Path(data_dir)
        self.dir.mkdir(parents=True, exist_ok=True)
        self.path = self.dir / "profile.json"
        self.lock = threading.Lock()

    def read(self) -> bytes:
        with self.lock:
            if not self.path.exists():
                return b"{}"
            return self.path.read_bytes()

    def write(self, data: bytes) -> None:
        json.loads(data)  # validate
        with self.lock:
            if self.path.exists():
                backup = self.dir / "profile.backup.json"
                try:
                    shutil.copyfile(self.path, backup)
                except OSError:
                    pass
            fd, tmp = tempfile.mkstemp(dir=self.dir, prefix=".profile-", suffix=".json")
            try:
                with os.fdopen(fd, "wb") as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, self.path)
            except BaseException:
                try:
                    os.unlink(tmp)
                except OSError:
                    pass
                raise


class Handler(SimpleHTTPRequestHandler):
    store: ProfileStore = None  # set by make_server

    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
    }

    def log_message(self, fmt, *args):  # quiet by default
        if os.environ.get("SHOCKER_CHESS_DEBUG"):
            super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _origin_ok(self) -> bool:
        # Block cross-site writes from other web pages to the local API.
        origin = self.headers.get("Origin")
        if not origin:
            return True
        host = self.headers.get("Host", "")
        return origin in (f"http://{host}",)

    def _json(self, status: int, body: bytes):
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/profile":
            return self._json(HTTPStatus.OK, self.store.read())
        if path == "/api/health":
            return self._json(HTTPStatus.OK, json.dumps({"ok": True, "version": __version__, "data": str(self.store.path)}).encode())
        return super().do_GET()

    def do_PUT(self):
        path = self.path.split("?", 1)[0]
        if path != "/api/profile":
            return self._json(HTTPStatus.NOT_FOUND, b'{"error":"not found"}')
        if not self._origin_ok():
            return self._json(HTTPStatus.FORBIDDEN, b'{"error":"forbidden origin"}')
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_PROFILE_BYTES:
            return self._json(HTTPStatus.BAD_REQUEST, b'{"error":"bad length"}')
        data = self.rfile.read(length)
        try:
            self.store.write(data)
        except (ValueError, json.JSONDecodeError):
            return self._json(HTTPStatus.BAD_REQUEST, b'{"error":"invalid json"}')
        return self._json(HTTPStatus.OK, b'{"ok":true}')

    do_POST = do_PUT


def find_port(host: str, preferred: int) -> int:
    for port in [preferred] + list(range(preferred + 1, preferred + 50)):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, port))
                return port
            except OSError:
                continue
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return s.getsockname()[1]


def already_running(host: str, port: int, data_dir: Path):
    """URL of a Shocker Chess server already serving this profile on `port`, else None."""
    import urllib.request
    url = f"http://{'localhost' if host in ('127.0.0.1', '0.0.0.0') else host}:{port}/"
    try:
        with urllib.request.urlopen(url + "api/health", timeout=0.5) as r:
            info = json.loads(r.read().decode("utf-8"))
    except Exception:
        return None
    try:
        same = Path(info.get("data", "")).resolve() == ProfileStore(data_dir).path.resolve()
    except Exception:
        same = False
    return url if same else None


def make_server(host: str, port: int, data_dir: Path) -> ThreadingHTTPServer:
    store = ProfileStore(data_dir)
    handler = type("ShockerHandler", (Handler,), {"store": store})
    return ThreadingHTTPServer((host, port), partial(handler, directory=str(STATIC_DIR)))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="shocker-chess", description="Play a chess bot that learns your habits and coaches your mistakes.")
    ap.add_argument("--port", type=int, default=8765, help="port to listen on (default 8765, next free one is used)")
    ap.add_argument("--host", default="127.0.0.1", help="interface to bind (default 127.0.0.1 - local only)")
    ap.add_argument("--data-dir", type=Path, default=None, help="where to store your profile (default ~/.shocker-chess)")
    ap.add_argument("--no-browser", action="store_true", help="don't open a browser window")
    ap.add_argument("--version", action="version", version=f"shocker-chess {__version__}")
    args = ap.parse_args(argv)

    data_dir = args.data_dir or default_data_dir()
    running = already_running(args.host, args.port, data_dir)
    if running:
        # a second launch (e.g. clicking the app icon again): just open the copy that is already running
        print(f"Shocker Chess is already running at {running}")
        if not args.no_browser:
            webbrowser.open(running)
        return 0
    port = find_port(args.host, args.port)
    httpd = make_server(args.host, port, data_dir)
    url = f"http://{'localhost' if args.host in ('127.0.0.1', '0.0.0.0') else args.host}:{port}/"
    print(f"Shocker Chess {__version__} running at {url}")
    print(f"Your profile is stored in {Path(data_dir) / 'profile.json'}")
    print("Press Ctrl+C to quit.")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nBye!")
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
