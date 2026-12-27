"""The bag chart (#615, #617)."""
from pathlib import Path
from random import Random
import unittest

from backend.ranked import belt_options, chart_progress
from backend.ranked_bank import bag_chart, packages
from backend.ranked_bank.catalog import load_reviewed_bank

DOC = Path(__file__).parents[2] / 'docs' / 'season-2' / 'bag-chart.md'


class BagChartTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bank = load_reviewed_bank()
        cls.belts = sorted({*belt_options.all_belts(cls.bank), 'GREY'})

    def test_it_is_the_chart_the_owner_was_sent(self):
        rows = [
            [cell.strip() for cell in line.strip().strip('|').split('|')]
            for line in DOC.read_text().splitlines() if line.startswith('|')
        ]
        rows = [row for row in rows if row[0].isdigit()]
        self.assertEqual(len(rows), 37)
        self.assertEqual(
            [(r[4], r[5], r[6]) for r in rows],
            [(r[3], r[4].replace('-', ''), r[5]) for r in bag_chart.ROWS],
        )

    def test_every_one_is_hard_and_named_apart(self):
        self.assertEqual({q.difficulty for q in bag_chart.ALL}, {'Hard'})
        self.assertEqual(len({q.canonical_id for q in bag_chart.ALL}), 37)
        labels = {tuple(sorted(q.shown().items())) for q in bag_chart.ALL}
        self.assertEqual(len(labels), 37)

    def test_the_bags_the_owner_named_go_to_blue(self):
        blue = {(q.hub, q.sort, q.zip_code) for q in bag_chart.ALL if q.correct_belt == 'BLUE'}
        for bag in (
            ('CHELMSFORD', 'TWILIGHT', '01800'), ('SADDLE BROOK', 'NIGHT', '07500'),
            ('MEADOWLANDS', 'NIGHT', '07000'),
        ):
            self.assertIn(bag, blue)

    def test_the_sort_tells_the_two_rows_of_a_hub_apart(self):
        cach = {q.sort: q for q in bag_chart.ALL if q.hub == 'CACH'}
        self.assertEqual(
            {sort: q.correct_belt for sort, q in cach.items()},
            {'DAY': 'ORANGE', 'SUNRISE': 'BROWN'},
        )
        self.assertEqual(cach['DAY'].rivals, ('BROWN',))
        self.assertIn('SUNRISE sort goes to BROWN', cach['DAY'].text.en.explanation)
        self.assertIn('SUNRISE va a BROWN', cach['DAY'].text.es.explanation)

    def test_what_the_page_is_sent_never_names_the_answer(self):
        for question in bag_chart.ALL:
            self.assertEqual(
                set(question.shown()), {'kind', 'hub', 'sort', 'city', 'state', 'zip'}
            )
            self.assertIn(question.correct_belt, question.text.es.explanation)

    def test_four_options_with_the_answer_and_the_hubs_other_belt(self):
        for question in bag_chart.ALL:
            for seed in range(20):
                options = bag_chart.draw_options(question, self.belts, Random(seed))
                self.assertEqual((len(options), len(set(options))), (4, 4))
                self.assertLessEqual({question.correct_belt, *question.rivals}, set(options))

    def test_every_bag_can_be_drawn_and_is_found_by_its_content(self):
        rng = Random(3)
        self.assertEqual({bag_chart.draw(rng) for _ in range(2000)}, set(bag_chart.ALL))
        for question in bag_chart.ALL:
            digest = packages.content_digest(question)
            self.assertIs(bag_chart.find(question.canonical_id, digest), question)
            self.assertIsNone(bag_chart.find(question.canonical_id, '0' * 64))

    def test_a_corrected_row_is_still_found_by_a_quiz_that_has_the_old_one(self):
        buffalo = next(q for q in bag_chart.ALL if q.zip_code == '14200')
        self.assertEqual(buffalo.correct_belt, 'GOLD')
        # the content a quiz stored while the row said ORANGE
        old = bag_chart.find(
            buffalo.canonical_id,
            '115ce4a60180d9cb90b306318cb9260a12c50f2a0b5ce574f688f8c7af8b599b',
        )
        self.assertEqual(old.correct_belt, 'ORANGE')
        self.assertNotIn(old, bag_chart.ALL)

    def test_the_route_chart_knows_nothing_about_them(self):
        ids = {i for row in chart_progress.chart_rows(self.bank) for i in row['questions']}
        self.assertFalse(ids & {q.canonical_id for q in bag_chart.ALL})


if __name__ == '__main__':
    unittest.main()
