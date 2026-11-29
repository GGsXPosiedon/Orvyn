import base64
import io
import json
import os
import threading
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

from llm import ChatError
from orvyn import HOSTED_ORIGIN, SupportServer
from speech import synthesize


class SarvamTests(unittest.TestCase):
    def test_sarvam_contract_and_secret_stays_server_side(self):
        audio = base64.b64encode(b"ID3example").decode()
        with patch.dict(os.environ, {"SARVAM_API_KEY": "test-secret"}, clear=True), patch("speech.urlopen") as upstream:
            upstream.return_value.__enter__.return_value = io.BytesIO(json.dumps({"audios": [audio]}).encode())
            result = synthesize({"text": "Check your audio device."})
        request = upstream.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.sarvam.ai/text-to-speech")
        self.assertEqual(request.get_header("Api-subscription-key"), "test-secret")
        self.assertEqual(json.loads(request.data), {
            "text": "Check your audio device.", "language_code": "en-IN", "model": "bulbul:v4-flash",
            "speaker": "simran_en_customer", "output_audio_codec": "mp3", "speech_sample_rate": 24000,
        })
        self.assertEqual(result["audio"], audio)
        self.assertNotIn("test-secret", json.dumps(result))

    def test_invalid_requests_never_contact_sarvam(self):
        with patch("speech.urlopen") as upstream:
            for body in [None, [], {}, {"text": 1}, {"text": " "}, {"text": "x" * 2501}]:
                with self.subTest(body=str(body)[:30]), self.assertRaises(ChatError) as caught:
                    synthesize(body)
                self.assertEqual(caught.exception.status, 400)
            upstream.assert_not_called()

    def test_missing_key_is_clear_and_does_not_fallback(self):
        with patch.dict(os.environ, {}, clear=True), patch("speech.urlopen") as upstream:
            with self.assertRaises(ChatError) as caught:
                synthesize({"text": "Hello"})
            self.assertEqual(caught.exception.status, 503)
            upstream.assert_not_called()

    def test_provider_errors_do_not_expose_credentials_or_bodies(self):
        for status, expected in [(401, 503), (429, 429), (500, 502)]:
            with self.subTest(status=status), patch.dict(os.environ, {"SARVAM_API_KEY": "private-key"}), patch(
                "speech.urlopen", side_effect=HTTPError("https://api.sarvam.ai", status, "private-key", {}, io.BytesIO(b"secret provider body")),
            ):
                with self.assertRaises(ChatError) as caught:
                    synthesize({"text": "Hello"})
                self.assertEqual(caught.exception.status, expected)
                self.assertNotIn("private-key", str(caught.exception))
                self.assertNotIn("provider body", str(caught.exception))

    def test_malformed_audio_is_rejected(self):
        with patch.dict(os.environ, {"SARVAM_API_KEY": "test"}), patch("speech.urlopen") as upstream:
            for audios in [[], ["not base64"], [base64.b64encode(b"<html>error</html>").decode()], ["a", "b"]]:
                upstream.return_value.__enter__.return_value = io.BytesIO(json.dumps({"audios": audios}).encode())
                with self.assertRaises(ChatError) as caught:
                    synthesize({"text": "Hello"})
                self.assertEqual(caught.exception.status, 502)


class FakeVoice:
    def __init__(self):
        self.calls = []

    def start(self, language=""):
        self.calls.append(language)
        return {"id": "job", "state": "starting", "remaining": 3}

    def close(self):
        pass


class LocalRouteTests(unittest.TestCase):
    def setUp(self):
        self.server = SupportServer(0, enable_windows=False)
        self.server.voice = FakeVoice()
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.client = build_opener(ProxyHandler({}))

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def post(self, path, body, origin=None, token=None):
        request = Request(self.server.origin + path, data=json.dumps(body).encode(), headers={
            "Content-Type": "application/json", "Origin": origin or self.server.origin,
            "X-Orvyn-Token": self.server.token if token is None else token,
        })
        try:
            with self.client.open(request) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    def test_voice_requires_local_origin_and_connection_token(self):
        self.assertEqual(self.post("/api/voice/listen", {}, token="wrong")[0], 403)
        self.assertEqual(self.post("/api/voice/listen", {}, origin=HOSTED_ORIGIN)[0], 400)
        self.assertEqual(self.post("/api/voice/listen", {"language": "en-IN"})[0], 200)
        self.assertEqual(self.server.voice.calls, ["en-IN"])

    def test_local_speech_route_uses_sarvam_service(self):
        with patch("speech.synthesize", return_value={"audio": "example", "provider": "sarvam"}) as synthesis:
            status, result = self.post("/api/speech", {"text": "Hello"})
        self.assertEqual(status, 200)
        self.assertEqual(result["provider"], "sarvam")
        synthesis.assert_called_once_with({"text": "Hello"})


if __name__ == "__main__":
    unittest.main()
