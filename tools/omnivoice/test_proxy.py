from __future__ import annotations

import asyncio
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
_spec = importlib.util.spec_from_file_location("omnivoice_proxy", HERE / "omnivoice-proxy.py")
proxy = importlib.util.module_from_spec(_spec)
assert _spec.loader is not None
_spec.loader.exec_module(proxy)


class ProxyRoutesTest(unittest.TestCase):
    def setUp(self) -> None:
        self._saved_globals = (proxy._client, proxy._app_started, proxy._voices_dir)
        self._saved_cfg = getattr(proxy.app.state, "cfg", None)
        proxy._client = None
        proxy._app_started = False
        proxy._voices_dir = None
        proxy.app.state.cfg = SimpleNamespace(
            auth_token=None,
            backend="http://127.0.0.1:9",
            model_id="omnivoice",
            backend_timeout=300.0,
        )
        self.client = TestClient(proxy.app)

    def tearDown(self) -> None:
        proxy._client, proxy._app_started, proxy._voices_dir = self._saved_globals
        proxy.app.state.cfg = self._saved_cfg

    def test_health_reports_starting_before_the_backend_client_exists(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"], "Proxy is starting")

    def test_health_probes_the_backend(self) -> None:
        class Response:
            status_code = 200

        class Backend:
            async def get(self, url: str, timeout: float) -> Response:
                return Response()

        proxy._client = Backend()
        proxy._app_started = True
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok"})

    def test_auth_is_open_without_a_configured_token(self) -> None:
        self.assertEqual(self.client.get("/v1/models").status_code, 200)

    def test_auth_requires_a_matching_bearer_token(self) -> None:
        proxy.app.state.cfg.auth_token = "secret"
        self.assertEqual(self.client.get("/v1/models").status_code, 401)
        wrong = self.client.get("/v1/models", headers={"Authorization": "Bearer nope"})
        self.assertEqual(wrong.status_code, 403)
        right = self.client.get("/v1/models", headers={"Authorization": "Bearer secret"})
        self.assertEqual(right.status_code, 200)

    def test_voices_list_only_direct_wav_files(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "anna.wav").write_bytes(b"x")
            (root / "ben.wav").write_bytes(b"x")
            (root / "notes.txt").write_text("x", encoding="utf-8")
            (root / "profiles").mkdir()
            (root / "profiles" / "preset.wav").write_bytes(b"x")
            proxy._voices_dir = root
            response = self.client.get("/v1/voices")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [clone["id"] for clone in response.json()["clones"]],
            ["clone:anna", "clone:ben"],
        )

    def test_missing_input_uses_the_detail_error_shape(self) -> None:
        response = self.client.post("/v1/audio/speech", json={"voice": "alloy"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "'input' is required")

    def test_clone_path_traversal_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            proxy._voices_dir = Path(tmp)
            # The id must be rejected before any backend call; the placeholders
            # keep _generate's startup assertions from masking the validation.
            proxy._client = object()
            proxy._semaphore = object()
            response = self.client.post(
                "/v1/audio/speech", json={"input": "hi", "voice": "clone:../evil"}
            )
        self.assertEqual(response.status_code, 400)
        self.assertIn("clone", response.json()["detail"].lower())

    def test_invalid_speed_is_a_bad_request(self) -> None:
        response = self.client.post("/v1/audio/speech", json={"input": "hi", "speed": "fast"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "'speed' must be a number")

    def test_non_object_body_is_a_bad_request(self) -> None:
        response = self.client.post("/v1/audio/speech", json=["x"])
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "Request body must be a JSON object")

    def test_profile_lock_entries_are_released_when_idle(self) -> None:
        async def use_lock() -> None:
            async with proxy._profile_lock("k"):
                self.assertIn("k", proxy._profile_locks)

        asyncio.run(use_lock())
        self.assertEqual(proxy._profile_locks, {})


if __name__ == "__main__":
    unittest.main()
