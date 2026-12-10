"""Tests for the local server and profile storage (stdlib unittest)."""
import json
import tempfile
import threading
import unittest
import urllib.request
from pathlib import Path

from shocker_chess.server import ProfileStore, make_server


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.httpd = make_server("127.0.0.1", 0, Path(self.tmp.name))
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.tmp.cleanup()

    def req(self, path, method="GET", data=None, headers=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(r) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_static_and_health(self):
        status, body = self.req("/")
        self.assertEqual(status, 200)
        self.assertIn(b"Shocker Chess", body)
        status, body = self.req("/api/health")
        self.assertTrue(json.loads(body)["ok"])

    def test_profile_roundtrip_and_backup(self):
        self.assertEqual(self.req("/api/profile"), (200, b"{}"))
        for n in (1, 2):
            status, _ = self.req("/api/profile", "PUT", json.dumps({"games": [n]}).encode(), {"Content-Type": "application/json"})
            self.assertEqual(status, 200)
        self.assertEqual(json.loads(self.req("/api/profile")[1]), {"games": [2]})
        backup = Path(self.tmp.name) / "profile.backup.json"
        self.assertEqual(json.loads(backup.read_text()), {"games": [1]})

    def test_rejects_bad_json_and_foreign_origin(self):
        self.assertEqual(self.req("/api/profile", "PUT", b"{not json")[0], 400)
        status, _ = self.req("/api/profile", "PUT", b"{}", {"Origin": "http://evil.example"})
        self.assertEqual(status, 403)

    def test_store_atomic(self):
        store = ProfileStore(Path(self.tmp.name) / "x")
        store.write(b'{"a": 1}')
        self.assertEqual(json.loads(store.read()), {"a": 1})
        with self.assertRaises(ValueError):
            store.write(b"nope")
        self.assertEqual(json.loads(store.read()), {"a": 1})


if __name__ == "__main__":
    unittest.main()
