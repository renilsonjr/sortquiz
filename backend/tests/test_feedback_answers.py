"""The two Home questions: when each is asked, what is kept, who reads it."""
import unittest

from fastapi.testclient import TestClient

from backend.db import migrate, settings
from backend.main import create_app
from backend.tests.browser import BROWSER


@unittest.skipUnless(
    settings.environment_has_test_url(),
    "SORT_TESTER_TEST_DATABASE_URL not set; database tests skipped",
)
class FeedbackAnswersTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            cls.conninfo = settings.test_database_url()
            cls.admin = settings.admin_url()
        except settings.DatabaseConfigError as exc:
            raise unittest.SkipTest(str(exc)) from None

    def setUp(self):
        migrate.reset_scratch_to_head(self.admin, settings.SCRATCH_DB_NAME)
        self._sql("INSERT INTO seasons (phase, label) VALUES ('pre_season', 'Pre')")

    def _player(self, username="askedplayer"):
        client = TestClient(create_app(), headers=BROWSER)
        registration = client.post("/api/auth/register", json={"username": username})
        self.assertEqual(registration.status_code, 200, registration.text)
        login_id = registration.json()["login_id"]
        self.assertEqual(
            client.post("/api/auth/login", json={"username": username, "login_id": login_id}).status_code,
            200,
        )
        return client, registration.json()["account_id"]

    def _sql(self, sql, params=()):
        conn = migrate.connect(self.conninfo)
        try:
            migrate.execute(conn, sql, params)
            conn.commit()
        finally:
            conn.close()

    def _one(self, sql, params=()):
        conn = migrate.connect(self.conninfo)
        try:
            return migrate.fetch_one(conn, sql, params)
        finally:
            conn.close()

    def _ask(self, client):
        answer = client.get("/api/feedback/prompt")
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()["ask"]

    def _age_account(self, account_id, days):
        self._sql(
            "UPDATE accounts SET created_at = now() - make_interval(days => %s) WHERE id = %s",
            (days, account_id),
        )

    def _two_plays(self, client):
        for mode in ("easy", "medium"):
            self.assertEqual(
                client.put("/api/loader/best", json={"mode": mode, "score": 5}).status_code, 200
            )

    # -- readiness ---------------------------------------------------------

    def test_a_new_account_is_asked_how_ready_it_feels(self):
        client, _ = self._player()
        self.assertEqual(self._ask(client), "ready_first")

    def test_an_old_account_is_never_asked_for_a_before(self):
        client, account_id = self._player()
        self._age_account(account_id, 30)
        self.assertIsNone(self._ask(client))
        refused = client.post("/api/feedback/readiness", json={"stage": "first", "score": 3})
        self.assertEqual(refused.status_code, 400)

    def test_the_second_question_waits_three_weeks(self):
        client, account_id = self._player()
        self.assertEqual(
            client.post("/api/feedback/readiness", json={"stage": "first", "score": 2}).status_code, 204
        )
        self.assertIsNone(self._ask(client))
        # too early for the second one
        self.assertEqual(
            client.post("/api/feedback/readiness", json={"stage": "later", "score": 4}).status_code, 400
        )
        self._sql(
            "UPDATE readiness_answers SET created_at = now() - interval '22 days' WHERE account_id = %s",
            (account_id,),
        )
        self.assertEqual(self._ask(client), "ready_later")
        self.assertEqual(
            client.post("/api/feedback/readiness", json={"stage": "later", "score": 4}).status_code, 204
        )
        self.assertIsNone(self._ask(client))

    def test_a_skip_ends_the_readiness_questions(self):
        client, account_id = self._player()
        self.assertEqual(
            client.post("/api/feedback/readiness", json={"stage": "first"}).status_code, 204
        )
        self._sql(
            "UPDATE readiness_answers SET created_at = now() - interval '40 days' WHERE account_id = %s",
            (account_id,),
        )
        self.assertIsNone(self._ask(client))

    def test_readiness_scores_outside_one_to_five_are_refused(self):
        client, _ = self._player()
        for score in (0, 6):
            self.assertEqual(
                client.post("/api/feedback/readiness", json={"stage": "first", "score": score}).status_code,
                422,
            )

    # -- recommendation ----------------------------------------------------

    def test_the_recommendation_question_waits_for_two_plays(self):
        client, account_id = self._player()
        self._age_account(account_id, 30)
        self.assertIsNone(self._ask(client))
        self._two_plays(client)
        self.assertEqual(self._ask(client), "recommend")

    def test_an_answer_is_kept_once_and_not_asked_again(self):
        client, account_id = self._player()
        self._age_account(account_id, 30)
        self._two_plays(client)
        sent = client.post("/api/feedback/recommend", json={"score": 9, "comment": "  Helped  me a lot. "})
        self.assertEqual(sent.status_code, 204, sent.text)
        self.assertIsNone(self._ask(client))
        # a second answer from another tab changes nothing
        client.post("/api/feedback/recommend", json={"score": 1, "comment": "changed"})
        row = self._one("SELECT score, comment FROM app_feedback WHERE account_id = %s", (account_id,))
        self.assertEqual((row["score"], row["comment"]), (9, "Helped me a lot."))

    def test_no_thanks_is_kept_without_a_score_or_comment(self):
        client, account_id = self._player()
        self._age_account(account_id, 30)
        self._two_plays(client)
        self.assertEqual(
            client.post("/api/feedback/recommend", json={"comment": "ignored"}).status_code, 204
        )
        row = self._one("SELECT score, comment FROM app_feedback WHERE account_id = %s", (account_id,))
        self.assertEqual((row["score"], row["comment"]), (None, ""))
        self.assertIsNone(self._ask(client))

    def test_a_long_comment_and_a_bad_score_are_refused(self):
        client, account_id = self._player()
        self.assertEqual(
            client.post("/api/feedback/recommend", json={"score": 8, "comment": "x" * 501}).status_code, 400
        )
        self.assertEqual(client.post("/api/feedback/recommend", json={"score": 11}).status_code, 422)
        self.assertIsNone(self._one("SELECT 1 AS yes FROM app_feedback WHERE account_id = %s", (account_id,)))

    # -- who reads it ------------------------------------------------------

    def test_the_questions_need_a_session(self):
        guest = TestClient(create_app(), headers=BROWSER)
        self.assertEqual(guest.get("/api/feedback/prompt").status_code, 401)
        self.assertEqual(guest.post("/api/feedback/recommend", json={"score": 5}).status_code, 401)
        self.assertEqual(guest.get("/api/feedback/summary").status_code, 401)

    def test_only_the_owner_reads_the_summary_and_is_never_asked(self):
        player, player_id = self._player("plainplayer")
        self.assertEqual(player.get("/api/feedback/summary").status_code, 403)
        owner, owner_id = self._player("theowner")
        self._sql("UPDATE accounts SET is_owner = true WHERE id = %s", (owner_id,))
        self.assertIsNone(self._ask(owner))
        self.assertEqual(owner.get("/api/feedback/summary").status_code, 200)

    def test_the_summary_counts_and_names_nobody(self):
        scores = {"promoterone": 10, "promotertwo": 9, "neutralone": 7, "detractor": 3}
        for name, score in scores.items():
            client, account_id = self._player(name)
            self._age_account(account_id, 30)
            client.post("/api/feedback/recommend", json={"score": score, "comment": f"from {score}"})
        skipper, skipper_id = self._player("skipper")
        skipper.post("/api/feedback/recommend", json={})
        # one before-and-after pair
        pair, pair_id = self._player("newhire")
        pair.post("/api/feedback/readiness", json={"stage": "first", "score": 2})
        self._sql(
            "UPDATE readiness_answers SET created_at = now() - interval '22 days' WHERE account_id = %s",
            (pair_id,),
        )
        pair.post("/api/feedback/readiness", json={"stage": "later", "score": 4})
        owner, owner_id = self._player("theowner")
        self._sql("UPDATE accounts SET is_owner = true WHERE id = %s", (owner_id,))
        body = owner.get("/api/feedback/summary").json()
        self.assertEqual(
            body["recommend"],
            {"answers": 4, "skipped": 1, "promoters": 2, "passives": 1, "detractors": 1,
             "average": 7.2, "nps": 25},
        )
        self.assertEqual(len(body["comments"]), 4)
        self.assertEqual(set(body["comments"][0]), {"score", "comment", "created_at"})
        self.assertNotIn("promoterone", str(body))
        self.assertEqual(body["readiness"]["pairs"], 1)
        self.assertEqual(body["readiness"]["first_average"], 2.0)
        self.assertEqual(body["readiness"]["later_average"], 4.0)

    def test_an_empty_summary_has_no_score(self):
        owner, owner_id = self._player("theowner")
        self._sql("UPDATE accounts SET is_owner = true WHERE id = %s", (owner_id,))
        body = owner.get("/api/feedback/summary").json()
        self.assertIsNone(body["recommend"]["nps"])
        self.assertEqual(body["readiness"]["pairs"], 0)
        self.assertEqual(body["comments"], [])
