"""Versus invitations: who may be asked, who sees it, what a yes does (#674)."""
import os
import threading
import uuid
from datetime import timedelta
from unittest import mock

from backend import retention
from backend.db import migrate
from backend.ranked.clock import system_clock
from backend.tests.test_versus_rooms import VersusRoomsTestCase as _Rooms
from backend.versus import invites

INVITES = "/api/versus/invites"


def email_environment(value):
    """The settings with emails on for *value*, or off."""
    return {
        "SORT_TESTER_EMAIL_NOTICES": value or "", "SORT_TESTER_RESEND_API_KEY": "re_x",
        "SORT_TESTER_EMAIL_FROM": "Sort Quiz <notices@mail.example.com>",
        "SORT_TESTER_APP_ORIGIN": "http://testserver",
    }


class VersusInvitesTests(_Rooms):
    def setUp(self):
        super().setUp()
        self.ana = self._player("anahost")
        self.bea = self._player("beajoiner")

    def _ask(self, client, username, game="quiz", **more):
        return client.post(INVITES, json={"username": username, "game": game, **more})

    def _waiting(self, client):
        answer = client.get(INVITES)
        self.assertEqual(answer.status_code, 200, answer.text)
        return answer.json()["invites"]

    def _room(self, client, room):
        return client.get(f"/api/versus/rooms/{room['id']}").json()

    def _id(self, username):
        return self._one("SELECT id FROM accounts WHERE username = %s", (username,))["id"]

    # -- asking and answering ----------------------------------------------

    def test_a_challenge_is_seen_and_taken_and_the_duel_starts(self):
        room = self._ask(self.ana, "BEAjoiner", "handler").json()
        self.assertEqual((room["state"], room["invited"]["username"], room["invited"]["answer"]),
                         ("waiting", "beajoiner", None))
        [seen] = self._waiting(self.bea)
        self.assertEqual((seen["from"]["username"], seen["game"], seen["rematch"]),
                         ("anahost", "handler", False))
        self.assertLessEqual(seen["seconds_left"], 300)
        taken = self.bea.post(f"{INVITES}/{seen['id']}/accept")
        self.assertEqual(taken.status_code, 200, taken.text)
        self.assertEqual((taken.json()["id"], taken.json()["state"]), (room["id"], "full"))
        self.assertEqual(self._room(self.ana, room)["guest"]["username"], "beajoiner")
        self.assertEqual(self._waiting(self.bea), [])
        started = self.ana.post(f"/api/versus/rooms/{room['id']}/start")
        self.assertEqual(started.status_code, 200, started.text)

    def test_not_now_closes_the_room_and_says_so(self):
        room = self._ask(self.ana, "beajoiner").json()
        [seen] = self._waiting(self.bea)
        self.assertEqual(self.bea.post(f"{INVITES}/{seen['id']}/decline").status_code, 200)
        after = self._room(self.ana, room)
        self.assertEqual((after["state"], after["invited"]["answer"]), ("closed", "declined"))
        self.assertEqual(self.bea.post(f"{INVITES}/{seen['id']}/accept").status_code, 409)

    def test_one_that_ran_out_or_was_cancelled_opens_nothing(self):
        room = self._ask(self.ana, "beajoiner").json()
        [seen] = self._waiting(self.bea)
        self._sql("UPDATE versus_rooms SET expires_at = now() - interval '1 second' WHERE id = %s",
                  (room["id"],))
        self.assertEqual(self._waiting(self.bea), [])
        self.assertEqual(self.bea.post(f"{INVITES}/{seen['id']}/accept").status_code, 409)
        room = self._ask(self.ana, "beajoiner").json()
        [seen] = self._waiting(self.bea)
        self.ana.post(f"/api/versus/rooms/{room['id']}/leave")
        self.assertEqual(self._waiting(self.bea), [])
        self.assertEqual(self.bea.post(f"{INVITES}/{seen['id']}/accept").status_code, 409)

    def test_nobody_else_can_take_it_or_use_its_code(self):
        carlos = self._player("carlosthird")
        room = self._ask(self.ana, "beajoiner").json()
        [seen] = self._waiting(self.bea)
        self.assertEqual(self._waiting(carlos), [])
        self.assertEqual(carlos.post(f"{INVITES}/{seen['id']}/accept").status_code, 409)
        carlos.post(f"{INVITES}/{seen['id']}/decline")
        self.assertEqual(len(self._waiting(self.bea)), 1)
        for client in (carlos, self.bea):
            joined = client.post("/api/versus/rooms/join", json={"code": room["code"]})
            self.assertEqual(joined.status_code, 404)

    def test_the_guest_leaving_a_kept_room_closes_it(self):
        room = self._ask(self.ana, "beajoiner").json()
        [seen] = self._waiting(self.bea)
        self.bea.post(f"{INVITES}/{seen['id']}/accept")
        self.bea.post(f"/api/versus/rooms/{room['id']}/leave")
        self.assertEqual(self._room(self.ana, room)["state"], "closed")

    def test_a_rematch_waits_one_minute_and_a_late_yes_gets_five(self):
        room = self._ask(self.ana, "beajoiner", rematch=True).json()
        self.assertLessEqual(room["seconds_left"], 60)
        [seen] = self._waiting(self.bea)
        self.assertTrue(seen["rematch"])
        taken = self.bea.post(f"{INVITES}/{seen['id']}/accept").json()
        self.assertGreater(taken["seconds_left"], 240)

    # -- two at once --------------------------------------------------------

    def test_crossed_challenges_meet_in_one_room(self):
        first = self._ask(self.ana, "beajoiner").json()
        second = self._ask(self.bea, "anahost").json()
        self.assertEqual((second["id"], second["state"]), (first["id"], "full"))

    def test_crossed_at_the_same_moment_is_still_one_room(self):
        rooms_seen, gate = [], threading.Barrier(2)

        def ask(client, username):
            gate.wait()
            rooms_seen.append(self._ask(client, username, rematch=True).json())

        threads = [threading.Thread(target=ask, args=pair)
                   for pair in ((self.ana, "beajoiner"), (self.bea, "anahost"))]
        [thread.start() for thread in threads]
        [thread.join() for thread in threads]
        self.assertEqual(len({room["id"] for room in rooms_seen}), 1)
        self.assertEqual(self._one("SELECT count(*) AS n FROM versus_rooms WHERE state = 'full'")["n"], 1)

    def test_a_new_challenge_ends_the_one_before(self):
        self._player("carlosthird")
        self._ask(self.ana, "beajoiner")
        self._ask(self.ana, "carlosthird")
        self.assertEqual(self._waiting(self.bea), [])

    def test_taking_one_gives_up_your_own(self):
        carlos = self._player("carlosthird")
        self._ask(self.bea, "carlosthird")
        self._ask(self.ana, "beajoiner")
        [seen] = self._waiting(self.bea)
        self.bea.post(f"{INVITES}/{seen['id']}/accept")
        self.assertEqual(self._waiting(carlos), [])

    # -- limits -------------------------------------------------------------

    def test_three_without_a_yes_rest_until_tomorrow(self):
        for _ in range(3):
            self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 200)
        self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 429)
        self.assertTrue(self.ana.post(f"{INVITES}/find", json={"username": "beajoiner"}).json()["resting"])
        # The other way round is not resting: that invitation is taken.
        self.assertEqual(self._ask(self.bea, "anahost").json()["state"], "full")
        self._sql("UPDATE versus_invites SET created_at = created_at - interval '1 day', answer = NULL")
        self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 200)

    def test_a_yes_starts_the_count_again(self):
        for _ in range(2):
            self._ask(self.ana, "beajoiner")
        self._ask(self.ana, "beajoiner")
        [seen] = self._waiting(self.bea)
        self.bea.post(f"{INVITES}/{seen['id']}/accept")
        for _ in range(3):
            self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 200)
        self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 429)

    def test_ten_in_an_hour(self):
        me, them = self._id("anahost"), self._id("beajoiner")
        for _ in range(10):
            self._sql("INSERT INTO versus_invites (from_account_id, to_account_id, answer, created_at)"
                      " VALUES (%s, %s, 'accepted', now() - interval '5 minutes')", (me, them))
        self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 429)
        self._sql("UPDATE versus_invites SET created_at = now() - interval '61 minutes'")
        self.assertEqual(self._ask(self.ana, "beajoiner").status_code, 200)

    # -- off, and stopped ----------------------------------------------------

    def test_off_and_stopped_look_like_no_answer(self):
        quiet = {}
        for how in ("no answer", "off", "stopped"):
            if how == "off":
                self.bea.put(f"{INVITES}/preferences", json={"on": False})
            if how == "stopped":
                self.bea.put(f"{INVITES}/preferences", json={"on": True})
                said = self.bea.post(f"{INVITES}/stop", json={"username": "anahost"}).json()
                self.assertEqual([row["username"] for row in said["stopped"]], ["anahost"])
            answer = self._ask(self.ana, "beajoiner")
            self.assertEqual(answer.status_code, 200, how)
            self.assertEqual(len(self._waiting(self.bea)), 1 if how == "no answer" else 0, how)
            self._sql("UPDATE versus_rooms SET expires_at = now() - interval '1 second'")
            after = self._room(self.ana, answer.json())
            quiet[how] = {key: after[key] for key in ("state", "guest", "invited", "seconds_left")}
        self.assertEqual(quiet["off"], quiet["no answer"])
        self.assertEqual(quiet["stopped"], quiet["no answer"])
        again = self.bea.post(f"{INVITES}/allow", json={"username": "anahost"}).json()
        self.assertEqual(again, {"on": True, "stopped": []})

    # -- finding people -------------------------------------------------------

    def test_find_needs_the_whole_name_and_never_yourself(self):
        for name in ("beajoin", "anahost", "nobody", "%"):
            found = self.ana.post(f"{INVITES}/find", json={"username": name})
            self.assertEqual(found.status_code, 404, name)
            self.assertEqual(self._ask(self.ana, name).status_code, 404, name)
        found = self.ana.post(f"{INVITES}/find", json={"username": " BeaJoiner "}).json()
        self.assertEqual(set(found), {"username", "tag", "avatar", "resting"})

    def test_people_are_recent_opponents_then_the_board(self):
        self.assertEqual(self.ana.get(f"{INVITES}/people").json(), {"recent": [], "top": [], "by_email": False})
        self._sql("INSERT INTO seasons (phase, label) VALUES ('pre_season', 'Pre')")
        carlos = self._player("carlosthird")
        for one, other, name in ((self.ana, self.bea, "beajoiner"), (self.bea, carlos, "carlosthird")):
            room = self._ask(one, name).json()
            [seen] = self._waiting(other)
            other.post(f"{INVITES}/{seen['id']}/accept")
            match = one.post(f"/api/versus/rooms/{room['id']}/start").json()
            for player in (one, other):
                player.post(f"/api/versus/matches/{match['id']}/forfeit")
            one.get(f"/api/versus/matches/{match['id']}")
            self._sql("UPDATE versus_matches SET winner_account_id = guest_account_id")
        people = self.ana.get(f"{INVITES}/people").json()
        self.assertEqual([(row["username"], row["duels"]) for row in people["recent"]], [("beajoiner", 1)])
        self.assertEqual([(row["username"], row["wins"]) for row in people["top"]], [("carlosthird", 1)])
        self.assertNotIn(str(self._id("beajoiner")), str(people))

    # -- the edges -------------------------------------------------------------

    def test_everything_needs_an_account_and_a_real_id(self):
        guest = self.ana.__class__(self.ana.app, headers=dict(self.ana.headers))
        for path in ("", "/people", "/preferences"):
            self.assertEqual(guest.get(INVITES + path).status_code, 401, path)
        self.assertEqual(self._ask(guest, "beajoiner").status_code, 401)
        self.assertEqual(self.ana.post(f"{INVITES}/nonsense/accept").status_code, 404)
        self.assertEqual(self.ana.post(f"{INVITES}/{uuid.uuid4()}/accept").status_code, 409)
        self.assertEqual(self._ask(self.ana, "beajoiner", "chess").status_code, 400)

    def test_a_deleted_account_takes_its_invitations_and_stops(self):
        self.bea.post(f"{INVITES}/stop", json={"username": "anahost"})
        self._ask(self.ana, "beajoiner")
        self._sql("DELETE FROM accounts WHERE username = 'anahost'")
        for table in ("versus_invites", "versus_invite_stops"):
            self.assertEqual(self._one(f"SELECT count(*) AS n FROM {table}")["n"], 0, table)

    def test_an_invitation_goes_after_seven_days_and_the_sweep_does_it(self):
        self._ask(self.ana, "beajoiner")
        conn = migrate.connect(self.conninfo)
        self.addCleanup(conn.close)
        for age, left in ((timedelta(days=6), 1), (timedelta(days=8), 0)):
            self._sql("UPDATE versus_invites SET created_at = %s", (system_clock().now() - age,))
            retention.sweep(conn, clock=system_clock())
            self.assertEqual(self._one("SELECT count(*) AS n FROM versus_invites")["n"], left)

    # -- one that was over before it was seen -------------------------------
    def _missed(self, client):
        return client.get(INVITES).json()["missed"]

    def _run_out(self, room):
        self._sql("UPDATE versus_rooms SET expires_at = now() - interval '1 second' WHERE id = %s",
                  (room["id"],))

    def test_a_missed_challenge_waits_for_the_player_until_closed(self):
        room = self._ask(self.ana, "beajoiner", "handler").json()
        self.assertIsNone(self._missed(self.bea))
        self._run_out(room)
        seen = self._missed(self.bea)
        self.assertEqual((seen["from"]["username"], seen["game"]), ("anahost", "handler"))
        self.assertIsNone(self._missed(self.ana))
        # the room is swept long before the day ends
        self._sql("DELETE FROM versus_rooms WHERE id = %s", (room["id"],))
        self.assertEqual(self._missed(self.bea)["id"], seen["id"])
        self.ana.post(f"{INVITES}/{seen['id']}/close")
        self.assertIsNotNone(self._missed(self.bea), "somebody else cannot close it")
        self.assertEqual(self.bea.post(f"{INVITES}/{seen['id']}/close").status_code, 200)
        self.assertIsNone(self._missed(self.bea))

    def test_an_answer_or_a_challenge_back_puts_it_away(self):
        self._run_out(self._ask(self.ana, "beajoiner").json())
        self.assertIsNotNone(self._missed(self.bea))
        self._ask(self.bea, "anahost")
        self.assertIsNone(self._missed(self.bea))

    def test_not_missed_when_declined_a_rematch_stopped_or_from_yesterday(self):
        self._ask(self.ana, "beajoiner")
        [seen] = self._waiting(self.bea)
        self.bea.post(f"{INVITES}/{seen['id']}/decline")
        self.assertIsNone(self._missed(self.bea))
        self._run_out(self._ask(self.ana, "beajoiner", rematch=True).json())
        self.assertIsNone(self._missed(self.bea))
        self._run_out(self._ask(self.ana, "beajoiner").json())
        self.assertIsNotNone(self._missed(self.bea))
        self.bea.post(f"{INVITES}/stop", json={"username": "anahost"})
        self.assertIsNone(self._missed(self.bea))
        self.bea.post(f"{INVITES}/allow", json={"username": "anahost"})
        self._sql("UPDATE versus_invites SET created_at = created_at - interval '1 day'")
        self.assertIsNone(self._missed(self.bea))

    def test_whoever_challenges_learns_only_whether_emails_exist(self):
        for value, said in ((None, False), ("somebody", False), ("everyone", True)):
            with self.subTest(value), mock.patch.dict(os.environ, email_environment(value)):
                self.assertIs(self.ana.get(INVITES).json()["by_email"], said)
                self.assertIs(self.ana.get(f"{INVITES}/people").json()["by_email"], said)

    def test_the_day_turns_at_midnight_in_new_jersey(self):
        noon = system_clock().now().replace(year=2027, month=1, day=20, hour=3, minute=0)
        start = invites.day_start(noon)
        self.assertEqual(start.isoformat(), "2027-01-19T00:00:00-05:00")


# The room tests belong to their own module; here they are only the set-up.
for _name in [name for name in dir(_Rooms) if name.startswith("test_")]:
    if _name not in VersusInvitesTests.__dict__:
        setattr(VersusInvitesTests, _name, None)
del _Rooms
