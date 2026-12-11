"""DOK, safety and sort methods questions (#618, #619, #620)."""
from pathlib import Path
from random import Random
import unittest

from backend.ranked import belt_options, chart_progress, ranks, scoring
from backend.ranked_bank import dok
from backend.ranked_bank.catalog import load_reviewed_bank

DOC = Path(__file__).parents[2] / 'docs' / 'season-2' / 'dok-questions.md'


class DokBankTests(unittest.TestCase):
    def test_it_is_the_list_the_owner_was_sent(self):
        rows = [
            [cell.strip() for cell in line.strip('|').split('|')]
            for line in DOC.read_text().splitlines() if line.startswith('|')
        ]
        rows = [row for row in rows if row[0][1:].isdigit()]
        self.assertEqual(
            [(r[0].lower(), r[1], [r[2], *r[3].split(' / ')]) for r in rows],
            [
                (q.canonical_id.removeprefix('dok-'), q.en, [a.en for a in q.answers])
                for q in dok.ALL
            ],
        )

    def test_what_the_owner_asked_for_in_the_dok_part(self):
        self.assertEqual(
            [(q.en, q.correct.en) for q in dok.ALL if q.category == 'dok'],
            [
                ('Which procedure does operations use to clear a jam?', 'Conveyor securing'),
                ('You see a package leaking, fuming or smoking. What do you do?',
                 'Call the supervisor, leave the area and do not touch it'),
                ('The belt is secured. Who can unsecure it?', 'The person who secured it'),
                ('What are the 3 Ds?',
                 'Designated walk path, designated walk entrance and designated break area'),
            ],
        )
        # drivers' habits are not a sorter's, and a leak is not touched
        for question in dok.ALL:
            words = ' '.join([question.en, *(a.en for a in question.answers)])
            self.assertNotIn('Seeing Habit', words)
        self.assertNotIn('leaking', ' '.join(q.correct.en for q in dok.ALL))

    def test_ids_fit_the_column_and_never_repeat(self):
        keys = [q.canonical_id for q in dok.ALL]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertTrue(all(dok.is_dok(key) for key in keys))
        for question in dok.ALL:
            ids = [a.id for a in question.answers]
            self.assertEqual(len(set(ids)), 4)
            self.assertTrue(all(len(one) <= 16 for one in ids))

    def test_the_right_answer_lands_in_every_place(self):
        rng = Random(5)
        places = {
            dok.draw_options(dok.ALL[0], rng).index(dok.ALL[0].correct.id) for _ in range(200)
        }
        self.assertEqual(places, {0, 1, 2, 3})

    def test_a_promotion_is_five_different_questions_and_reaches_all(self):
        rng, seen = Random(2), set()
        for _ in range(500):
            drawn = dok.draw_promotion(rng)
            self.assertEqual(len({q.canonical_id for q in drawn}), 5)
            seen |= set(drawn)
        self.assertEqual(seen, set(dok.ALL))

    def test_a_question_with_a_repeated_or_missing_answer_is_refused(self):
        for answers in (
            [('A', 'A'), ('A', 'B'), ('C', 'C'), ('D', 'D')],
            [('A', 'A'), ('B', 'B'), ('C', 'C')],
            [('A', 'A'), ('B', ''), ('C', 'C'), ('D', 'D')],
        ):
            with self.assertRaises(ValueError):
                dok._question('dok', 'x', 'Q?', '¿Q?', answers)

    def test_a_stored_question_is_found_by_its_content(self):
        for question in dok.ALL:
            self.assertIs(dok.find(question.canonical_id, dok.content_digest(question)), question)
            self.assertIsNone(dok.find(question.canonical_id, '0' * 64))

    def test_the_chart_and_its_bank_know_nothing_about_them(self):
        bank = load_reviewed_bank()
        ids = {i for row in chart_progress.chart_rows(bank) for i in row['questions']}
        self.assertFalse(ids & {q.canonical_id for q in dok.ALL})
        self.assertFalse(set(belt_options.all_belts(bank)) & {q.correct_belt for q in dok.ALL})


class DokPointsTests(unittest.TestCase):
    def test_a_bonus_only_adds(self):
        points = [scoring.answer_points('dok', r) for r in ('correct', 'wrong', 'timeout', None)]
        self.assertEqual(points, [20, 0, 0, 0])

    def test_a_bonus_is_held_by_the_cap_like_everything_else(self):
        settled = scoring.settle(990, ranks.NORMAL, 'completed', [('dok', 'correct')])
        self.assertEqual((settled.raw_score, settled.points_after), (20, 1000))

    def test_a_promotion_miss_costs_ten_and_a_perfect_one_passes(self):
        lost = scoring.settle(1000, ranks.PROMOTION, 'completed', [('dok', 'correct'), ('dok', 'wrong')])
        self.assertEqual((lost.raw_score, lost.points_after), (-10, 990))
        quit_ = scoring.settle(1000, ranks.PROMOTION, 'quit', [('dok', 'correct'), ('dok', None)])
        self.assertEqual(quit_.points_after, 990)
        won = scoring.settle(1000, ranks.PROMOTION, 'completed', [('dok', 'correct')] * 5)
        self.assertEqual((won.points_after, won.badge_after), (1001, 'Bronze'))


if __name__ == '__main__':
    unittest.main()
