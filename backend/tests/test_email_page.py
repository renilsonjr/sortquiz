"""How the emails look: what a mail program needs to draw them."""
import re
import unittest
from pathlib import Path

from backend import email_notices, email_page, notice_sender, owner_email

ROOT = Path(__file__).resolve().parents[2]
SET = email_notices.Settings("re_x", "Quiz <a@b.co>", "https://quiz.test/", None)


def every_email():
    told = owner_email.Plan({"photos": 1, "messages": 2}, {}, True)
    return {
        "owner": owner_email.message(told, SET.app_url)[2],
        "code": email_notices.code_page(SET, "123456"),
        "notice": notice_sender.written(SET, "news", "Title", "One\nTwo", "tok")[1],
    }


class PageTests(unittest.TestCase):
    def test_every_email_has_the_logo_and_the_same_looks(self):
        for name, page in every_email().items():
            with self.subTest(name):
                self.assertIn(">Sort Quiz</p>", page)
                self.assertIn(email_page.PLACE, page)
                self.assertIn(">Open Sort Quiz</a>", page)
                pictures = re.findall(r'src="https://quiz\.test/([^"]+)"', page)
                self.assertEqual(len(pictures), page.count("<img"))
                for path in pictures:
                    # the same for everybody, and in the image that is deployed
                    self.assertTrue((ROOT / path).is_file(), path)

    def test_nothing_a_mail_program_would_drop(self):
        for name, page in every_email().items():
            with self.subTest(name):
                for unwanted in ("<script", "<style", "<link", "var(--", "display:flex", ".webp", ".svg"):
                    self.assertNotIn(unwanted, page)
                self.assertLess(len(page), 20_000)
                self.assertEqual(page.count("<table"), page.count("</table>"))

    def test_words_stay_words(self):
        self.assertIn("a &lt;b&gt;<br>c", email_page.paragraph("a <b>\nc"))
        self.assertIn("&lt;i&gt;", email_page.page("", "", first_words="<i>"))


if __name__ == "__main__":
    unittest.main()
