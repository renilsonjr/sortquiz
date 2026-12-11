"""The small sort and the damaged box (#623, #624)."""
from random import Random
import unittest

from backend.ranked import belt_options, chart_progress
from backend.ranked_bank import packages
from backend.ranked_bank.catalog import load_reviewed_bank
from backend.ranked_bank.coverage import available_range_prefixes


class PackageRuleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bank = load_reviewed_bank()
        cls.belts = sorted({*belt_options.all_belts(cls.bank), 'GREY'})

    def test_the_limits_are_sixteen_by_sixteen_by_seven_and_eight_pounds(self):
        self.assertTrue(packages.is_small_sort((16, 16, 7), 8))
        # whichever way the box is turned
        self.assertTrue(packages.is_small_sort((7, 16, 16), 8))
        for inches, pounds in (((16, 16, 7), 9), ((17, 10, 5), 4), ((16, 16, 8), 4), ((17, 17, 8), 9)):
            self.assertFalse(packages.is_small_sort(inches, pounds))

    def test_every_small_box_is_inside_the_limits_and_goes_to_grey(self):
        for question in packages.SMALL_BOXES:
            self.assertTrue(packages.is_small_sort(question.inches, question.pounds), question)
            self.assertEqual(question.correct_belt, 'GREY')

    def test_every_near_miss_is_over_exactly_one_limit_and_follows_its_zip(self):
        for question in packages.NEAR_MISSES:
            with self.subTest(question=question.canonical_id):
                heavy = question.pounds > packages.MAX_POUNDS
                big = not packages.is_small_sort(question.inches, 1)
                self.assertNotEqual(heavy, big)
                # the belt is the reviewed chart's, and an Easy row of it
                rows = [
                    q for q in self.bank.questions
                    if q.context.service == 'GND' and q.context.mode == 'ordinary'
                    and question.route.region_label in q.presentation.region_label.split(', ')
                    and question.route.routing_code in available_range_prefixes(q)
                ]
                self.assertEqual([q.correct_belt for q in rows], [question.correct_belt])
                self.assertEqual(rows[0].difficulty, 'Easy')
                self.assertEqual(question.route.belt, question.correct_belt)
                self.assertIn(question.correct_belt, question.text.en.explanation)
                self.assertIn(question.correct_belt, question.text.es.explanation)

    def test_damage_goes_to_blue_and_bags_to_grey(self):
        self.assertEqual(packages.DAMAGED.correct_belt, 'BLUE')
        self.assertEqual({q.correct_belt for q in packages.BAGS}, {'GREY'})

    def test_they_are_all_easy_and_named_apart(self):
        self.assertEqual({q.difficulty for q in packages.ALL}, {'Easy'})
        ids = [q.canonical_id for q in packages.ALL]
        self.assertEqual(len(ids), len(set(ids)))

    def test_what_the_page_is_sent_never_tells_a_near_miss_from_a_small_box(self):
        small, miss = packages.SMALL_BOXES[0].shown(), packages.NEAR_MISSES[0].shown()
        self.assertEqual((small['kind'], set(small)), (miss['kind'], set(miss)))

    def test_a_quiz_draws_damaged_about_half_the_time_and_reaches_every_question(self):
        rng = Random(7)
        drawn = [packages.draw(rng) for _ in range(2000)]
        damaged = sum(q is packages.DAMAGED for q in drawn)
        self.assertTrue(900 < damaged < 1100, damaged)
        self.assertEqual({q.canonical_id for q in drawn}, {q.canonical_id for q in packages.ALL})

    def test_the_label_is_the_same_on_every_read_and_never_points_to_the_answer(self):
        for question in (*packages.SMALL_BOXES, packages.DAMAGED):
            for attempt in range(30):
                first = packages.label_route(question, self.bank, attempt_id=attempt, seq=4)
                again = packages.label_route(question, self.bank, attempt_id=attempt, seq=4)
                self.assertEqual(first, again)
                self.assertNotEqual(first.belt, question.correct_belt)
        self.assertIsNone(packages.label_route(packages.BAGS[0], self.bank, attempt_id=1, seq=1))

    def test_the_options_hold_the_answer_grey_and_the_belt_on_the_label(self):
        for question in packages.ALL:
            for seed in range(20):
                route = packages.label_route(question, self.bank, attempt_id=seed, seq=1)
                options = packages.draw_options(question, self.belts, route, Random(seed))
                self.assertEqual(len(options), 4)
                self.assertEqual(len(set(options)), 4)
                self.assertIn(question.correct_belt, options)
                self.assertIn('GREY', options)
                if route is not None:
                    self.assertIn(route.belt, options)

    def test_the_chart_and_its_bank_know_nothing_about_them(self):
        # tie-breaks, Versus and chart progress all read this bank
        self.assertNotIn('GREY', belt_options.all_belts(self.bank))
        ids = {i for row in chart_progress.chart_rows(self.bank) for i in row['questions']}
        self.assertFalse(ids & {q.canonical_id for q in packages.ALL})

    def test_a_stored_question_is_found_by_its_content(self):
        for question in packages.ALL:
            digest = packages.content_digest(question)
            self.assertIs(packages.find(question.canonical_id, digest), question)
            self.assertIsNone(packages.find(question.canonical_id, '0' * 64))


if __name__ == '__main__':
    unittest.main()
