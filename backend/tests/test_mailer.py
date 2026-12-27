"""Handing one email to the service. Nothing here reaches it."""
import io
import json
import unittest
import urllib.error
from unittest import mock

from backend import mailer


class SendTests(unittest.TestCase):
    def _send(self, **how):
        with mock.patch.object(mailer.urllib.request, "urlopen", **how) as opened:
            return mailer.send("re_key", "Quiz <a@b.co>", "ana@example.com", "subject", "text"), opened

    def test_what_goes_out(self):
        reason, opened = self._send()
        self.assertIsNone(reason)
        request = opened.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.resend.com/emails")
        self.assertEqual(request.get_header("Authorization"), "Bearer re_key")
        self.assertEqual(json.loads(request.data), {
            "from": "Quiz <a@b.co>", "to": ["ana@example.com"], "subject": "subject", "text": "text"})
        self.assertEqual(opened.call_args.kwargs["timeout"], 10)

    def test_a_notice_carries_its_page_its_link_and_its_key(self):
        with mock.patch.object(mailer.urllib.request, "urlopen") as opened:
            mailer.send("re_key", "a@b.co", "c@d.co", "s", "t", html="<p>t</p>",
                        headers={"List-Unsubscribe": "<x>"}, once="notice/1")
        request = opened.call_args.args[0]
        self.assertEqual(request.get_header("Idempotency-key"), "notice/1")
        body = json.loads(request.data)
        self.assertEqual((body["html"], body["headers"]), ("<p>t</p>", {"List-Unsubscribe": "<x>"}))

    def test_a_failure_gives_a_reason_without_key_or_address(self):
        refusal = urllib.error.HTTPError(
            mailer.API_URL, 422, "no", {}, io.BytesIO(b"bad ana@example.com"))
        for error, reason in ((refusal, "HTTP 422"), (TimeoutError("re_key"), "TimeoutError"),
                              (ValueError("ana@example.com"), "ValueError")):
            with self.subTest(reason):
                self.assertEqual(self._send(side_effect=error)[0], reason)


if __name__ == "__main__":
    unittest.main()
