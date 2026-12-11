"""Per-mode attempt settings (issue #8, slice 9)."""
import unittest

from backend.ranked import modes


class ModeSettingsTests(unittest.TestCase):
    def test_normal_and_promotion_are_ten_seconds_a_question(self):
        for mode in ("normal", "promotion"):
            with self.subTest(mode=mode):
                settings = modes.settings_for(mode)
                self.assertEqual(settings.question_seconds, 10)

    def test_season_1_keeps_its_fifteen_and_later_seasons_have_nine(self):
        self.assertEqual(modes.quotas_for(1), (5, 5, 5))
        for number in (2, 3, 10):
            self.assertEqual(modes.quotas_for(number), (3, 3, 3))

    def test_a_mode_without_settings_is_refused(self):
        # tie-break settings arrive with #24, not here
        for mode in ("tiebreak", "practice", ""):
            with self.subTest(mode=mode):
                with self.assertRaises(ValueError):
                    modes.settings_for(mode)


if __name__ == "__main__":
    unittest.main()
