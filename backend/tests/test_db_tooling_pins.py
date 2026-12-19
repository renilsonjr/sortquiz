"""The PostgreSQL tooling is pinned to exact, matching versions."""
from pathlib import Path
import re
import unittest


ROOT = Path(__file__).resolve().parents[2]
REQ = (ROOT / "backend" / "requirements.txt").read_text(encoding="utf-8")


class DatabaseToolingPinTests(unittest.TestCase):
    def _pin(self, name):
        """The one exact version *name* is pinned to."""
        found = re.findall(rf"^{re.escape(name)}==(\d+(?:\.\d+)+)$", REQ, re.MULTILINE)
        self.assertEqual(len(found), 1, f"{name} needs exactly one exact pin")
        return found[0]

    def test_driver_and_migration_tool_pinned(self):
        # The versions themselves are not written here: a copy of the number
        # failed every Dependabot update, whether or not anything broke.
        self._pin("alembic")
        # The driver is listed three times, and they only work as one release.
        self.assertEqual(self._pin("psycopg[binary]"), self._pin("psycopg"))
        self.assertEqual(self._pin("psycopg[binary]"), self._pin("psycopg-binary"))

    def test_no_posix_only_or_source_only_dependencies_added(self):
        # The two added lines must be wheel-installable on Linux and Windows.
        self.assertNotIn("psycopg[c]", REQ)  # source build would need libpq headers
