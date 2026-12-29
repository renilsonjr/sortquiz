# Releases — what is running, and what you can go back to

Issue [#274](https://github.com/renilsonjr/sortquiz/issues/274). Deploy steps
live in [[rollout-runbook]]; this is the record of what each deploy actually
put there, which is what a rollback needs.

## What a version is here

A version is **three things that have to agree**, not a name:

| | Where |
|---|---|
| the string | `backend/version.py`, served by `/health` and shown at the foot of Profile → Settings |
| the commit | a git tag `v<version>` |
| the thing that runs | the image digest published from that commit |

If the three disagree, the number on screen is a guess. That is why the app
**asks `/health`** for the version instead of drawing one of its own: what a
player reads is what is serving them.

## The limit a rollback has

**Code goes back in a minute. The database does not.**

A migration that has already changed the tables does not undo itself, so a
rollback is only safe to a version that works with the **current** schema.
That is why every row below records its migration. Reading across the
`Migration` column tells you how far back you may go:

* same migration number → the older image can serve the current database;
* a lower migration number → **do not swap back**. Fix forward, or restore
  the database ([[restore-runbook]]), which also undoes everything players
  did since the restore point.

## How to read a rollback out of this table

1. Find the row that is live now.
2. Walk **down**, towards the older rows, while the `Migration` column stays
   the same.
3. The last such row is the oldest image you may safely go back to.
4. Deploy its digest the ordinary way ([[rollout-runbook]] §2).

The app runs in **single-revision mode**, so a rollback is a deploy of the
older digest — not a traffic split. `az containerapp ingress traffic set` is
refused outright on this app.

## The record

Newest first. `Version` is what `backend/version.py` held at that commit.

| Date | Version | Commit | Image digest | Migration | Revision | What went in |
|---|---|---|---|---|---|---|
| 2026-12-29 | 0.1.1-dev | `14d4947` | `44611d0a…` | 0070 | `challenger1229` | The top 3 rule is only for Challengers, and the owner can try the winners' profile (#688, #689) |
| 2026-12-29 | 0.1.1-dev | `f989e88` | `582880e9…` | 0070 | `campeoes1229` | Home congratulates the Season 1 winners, each leaderboard says which season it is, and the winners get an animated profile (#685, #686) |
| 2026-12-27 | 0.1.1-dev | `5073e19` | `5891da54…` | 0069 | `desafio0069`, then `ensaio1227` and `emails1228` | An email when somebody challenges you and the challenge you missed, what the app says about email, and duels in the manual (#677, #678, #680). The other two are the same image: `ensaio1227` rehearsed email notices with two accounts, and `emails1228` (2026-12-28) opened them to everyone |
| 2026-12-27 | 0.1.1-dev | `c34c7a0` | `caf4c064…` | 0068 | `duelos1` | Supervisors' chat in Sort Social, duel reactions, duel invitations and the rematch, the emails' new looks, and email notices for the people who use the app, turned off (#666, #669, #670, #671, #673, #675) |
| 2026-12-27 | 0.1.1-dev | `f786bec` | `28128c2a…` | 0063 | `avisos1227`, then `email1227` | Bag chart in the Sort chart, Buffalo to GOLD, red numbers on the owner's tools, email notices (#651, #652, #653, #655). `email1227` is the same image with the email settings turned on |
| 2026-12-26 | 0.1.1-dev | `301cc3f` | `82f79fbe…` | 0061 | `fotos1226` | Season 2, temporary chart changes, profile photos, optional password (everything from #626 to #650). Deployed after Season 1 closed |
| 2026-12-10 | 0.1.1-dev | `4d6e2cc` | `bae351be…` | 0058 | `ownerpw1` | The owner chooses a password in place of the drawn Quiz Code (#613). Live until the row above |
| 2026-11-24 to 12-10 | 0.1.1-dev | — | — | 0039 to 0058 | not recorded | See [the images published in between](#published-with-no-deploy-recorded) |
| 2026-11-23 | **0.1.0** | `0b294fe` | `79799130…` | 0039 | `v010` | **Release 0.1.0**, tagged `v0.1.0`. Plus resolved recovery messages deleted after 30 days (#364) and a finishing pass (#343, #348, #349) |
| 2026-11-23 | 0.1.0-dev | `db3a914` | — | 0039 | — | Documentation only (#362). Never deployed on its own |
| 2026-11-23 | 0.1.0-dev | `fd017f3` | `9ddea543…` | 0039 | `polish1` | The five desktop screens that had none, the sidebar and shell fixes, the polish pass, and this version record (#273, #274, #341, #342, #344, #360) |
| 2026-11-23 | — | `26e0611` | `c201053c…` | 0039 | `limits1` | Quiz Code check limits and dependency updates |
| 2026-11-23 | — | `8fcb263` | `032b58de…` | 0039 | `desk1` | Desktop shell: sidebar, wider column, Home and leaderboard in two columns, keyboard in the Ranked quiz (#273) |
| 2026-11-23 | — | `675d9c8` | `3e029ae1…` | 0039 | `icons2` | The chosen profile icon drawn large enough to see (#272) |
| 2026-11-23 | — | `7f8b4f3` | `e975f5da…` | 0039 | `icons1` | Promotion ends at the first miss, the way back after leaving a match, sign out other devices, owner deletes an account, profile icons (#268–#272) |
| 2026-11-23 | — | `6b4a966` | `dd585b08…` | 0038 | `quiz1` | — |

Rows before `quiz1` were not recorded at the time.

**The database is on migration 0070** (2026-12-29). By the rule above,
`challenger1229` and `campeoes1229` match it. The image before them, `5073e19`
(0069), is the one exception: 0070 only adds an empty column that image never reads, and it went
on answering between the migration and the new image. Signing in and playing on
that pair was not tried. Keep it for an outage, and never undo the migration.
Going back further was not checked.

### Published with no deploy recorded

Read back from the publish workflow's logs on 2026-12-27. Each image was pushed
by a run that succeeded, but **whether or when it was deployed was not written
here**, and whether the registry still holds it was not checked.
The time is when the publish run started, in UTC, and the migration is the
newest one in that commit.

| Published | Commit | Image digest | Migration | Last change in it |
|---|---|---|---|---|
| 2026-12-10 13:42 | `36580d0` | `98786105…` | 0058 | Owner: a group report of Quiz Cup, on screen and as a PDF (#610) (#611) |
| 2026-12-09 17:05 | `703afac` | `5b730d5d…` | 0058 | Quiz Cup: a balance may travel to 800000, up from 100000 (#608) |
| 2026-12-09 05:06 | `81cbfd5` | `384982c3…` | 0057 | Season: the owner can move the day the running season ends (#607) |
| 2026-12-08 18:36 | `099facd` | `f0db39db…` | 0057 | deps: bump the minor-and-patch group across 1 directory with 12 updates (#606) |
| 2026-12-07 07:02 | `c850145` | `9ffdcebe…` | 0057 | Versus: Share sends a link that opens the room, with a dare (#598) |
| 2026-12-06 23:30 | `bff899e` | `e87f2e15…` | 0057 | Toolbox: the Sort chart is a sixth tool for supervisors and the owner (#597) |
| 2026-12-06 22:53 | `856dcef` | `dd43c20f…` | 0057 | Polish: press feedback, a 44px touch target, steady digits, and three smaller things (#596) |
| 2026-12-06 19:17 | `d0bf8b5` | `25e1330a…` | 0057 | Home: a picture above the greeting (#595) |
| 2026-12-06 08:35 | `443b0bd` | `53b163b3…` | 0057 | Feedback: a recommendation score and readiness before and after (#594) |
| 2026-12-06 02:00 | `c947478` | `38089f65…` | 0056 | Home: show only the pinned notices to players (#591) |
| 2026-12-05 21:40 | `19ea1bb` | `40b0bac7…` | 0056 | Loader: a second mini-game, with a saved best score and a leaderboard (#590) |
| 2026-12-05 19:47 | `5c129d4` | `2426cb91…` | 0054 | Model-based property tests for the Ranked attempt engine (#585) |
| 2026-12-05 16:37 | `e1374e1` | `1d37227a…` | 0054 | Time cards: a time can be edited and cleared (#580) |
| 2026-12-05 07:55 | `ab3c63b` | `6e05d0b5…` | 0054 | New hires: a fifth tool, for people in their 30-day training pack (#579) |
| 2026-12-05 06:43 | `e46c342` | `55647480…` | 0053 | Time cards: start date per person, and sorting (#578) |
| 2026-12-05 05:37 | `e2cc8b2` | `8e884a26…` | 0052 | Owner Home: notice board, Quiz Cup podium and a toolbox with pictures (#577) |
| 2026-12-05 03:49 | `9d6e7de` | `a1f65005…` | 0052 | Car check and Employee check: two tools on the supervisor Home (#575) |
| 2026-12-04 06:24 | `701b534` | `17f609f9…` | 0047 | The brand works during a match, and asks before leaving (#562) |
| 2026-12-04 05:20 | `c79f124` | `18add538…` | 0047 | The brand at the top goes Home (#561) |
| 2026-12-03 11:40 | `7459397` | `b03c0685…` | 0047 | Manual: what happens after the season, plus two fixes the rehearsal found (#559) |
| 2026-12-03 09:25 | `57a7461` | `975314ba…` | 0046 | Ranked: a range question explains its range, not one example code (#555) |
| 2026-12-03 08:49 | `2c9b3ed` | `fc8ce4a5…` | 0046 | Manual: retake every screen for Season 1, and fix two things the retake found (#554) |
| 2026-12-03 03:00 | `a0991bb` | `0d90b1ee…` | 0046 | Versus in the player manual + "Understand the rules" on each mode (#550) |
| 2026-12-02 10:38 | `030e475` | `b97bb5ee…` | 0046 | Profile: the last seven days, milestones, and a way to the icon picker (#549) |
| 2026-12-02 06:58 | `e6eca96` | `60dcfd9e…` | 0046 | Home: 'How to win a free hat' opens the manual; the manual shows the label (#540) |
| 2026-12-02 05:06 | `24e7f7a` | `614ffb7a…` | 0046 | App image: raise OpenSSL past the HIGH finding the scan now blocks on (#535) |
| 2026-11-29 08:25 | `45f05f2` | `81062a0b…` | 0046 | Chart progress: one bar in four groups replaces the ten ZIP digits (#527) |
| 2026-11-29 07:46 | `e8a439d` | `8fb45be6…` | 0046 | Practice my weak spots: a Practice round on the rows that need work (#526) |
| 2026-11-28 08:08 | `1e3028c` | `fbe72193…` | 0046 | Clean the Quiz Code words and endings; tell an approved player once (#516, #517) (#522) |
| 2026-11-28 06:54 | `f32bbe3` | `5acb464a…` | 0045 | Know the chart: the filters stay, and the routes fit (#521) |
| 2026-11-27 14:33 | `ea1c677` | `d1a2b6a4…` | 0042 | Gold was unreadable as a word in the day theme (#496) |
| 2026-11-27 11:52 | `9a3c394` | `f0576c23…` | 0042 | Reduced motion switched the whole app off, not just the movement (#493) |
| 2026-11-27 01:31 | `7edfbeb` | `8cbe2fb6…` | 0042 | perf(boot): compress, preload the module graph, and open on the RJ mark (#490) |
| 2026-11-26 21:49 | `ee123d6` | `d1adeb06…` | 0042 | Handler: one-minute round, readable in light mode, a way out of a round (#489) |
| 2026-11-26 20:45 | `e0050a6` | `19211f73…` | 0042 | Handler leaderboard, per mode and per season (#417) (#488) |
| 2026-11-26 09:45 | `7c3f0e6` | `7e4e9511…` | 0040 | Security badge: link to the current ImmuniWeb result (#480) |
| 2026-11-26 08:42 | `b3f66de` | `cf77d310…` | 0040 | Sign-up confirmation: escape the username and the new Quiz Code (#479) |
| 2026-11-25 20:43 | `159fb34` | `60c626fa…` | 0040 | Add a privacy page, linked from sign-in and Settings (#473) |
| 2026-11-25 10:46 | `55a62a3` | `3492453b…` | 0040 | Profile icons, the Settings order, and a 100,000-point ceiling (#471) |
| 2026-11-25 09:46 | `ce74d7c` | `4614a51a…` | 0039 | Manual: username + Quiz Code screenshots; fix the save-form layout (#470) |
| 2026-11-25 07:11 | `481edcf` | `cdccfcc7…` | 0039 | Manual part 5 and PDF link versioning (#451) (#466) |
| 2026-11-25 06:26 | `4d2db7f` | `12c9b376…` | 0039 | Ask before reusing src/ and assets/ (#462) (#464) |
| 2026-11-25 05:43 | `b747a1c` | `023ae637…` | 0039 | Remove the repeated sub-labels across the app (20) (#461) |
| 2026-11-24 21:04 | `c7ed87b` | `4f68e26c…` | 0039 | Sweep retention once a minute instead of on every Ranked request (#450) |
| 2026-11-24 18:42 | `bd678f2` | `d01da4f6…` | 0039 | The verdict mark and the hat holder, drawn (#440) (#441) |

## Why this table is the only way back

**Azure keeps no old revisions.** Checked on 2026-11-23: the app is in
`Single` revision mode with no retention set, and `az containerapp revision
list` returned **one** row — the active one. Every earlier revision was
removed. So "roll back to the previous revision" is not a thing that can be
done here: the revision is gone, and only the **image in the registry**
survives.

That makes this table the rollback path, not a convenience. A row missing
from it is a version you cannot return to without digging.

### Recovering a digest that was never written down

The publish workflow prints it, and GitHub keeps the log:

```sh
gh run list --workflow "App image publish" --limit 10 --json databaseId,headSha,createdAt,conclusion
gh run view <id> --log | grep -oE "imageSha256=[0-9a-f]{64}"
```

That is how `limits1`'s digest was recovered on 2026-11-23, after it had
already been deleted from Azure. The workflow log outlives the revision, so
it — not a note taken at deploy time — is the record to trust.

## Cutting a release

**`v0.1.0` was cut on 2026-11-23**, once #273 closed, and is live as revision
`v010`. Release notes live on the tag; the owner chose not to publish a
GitHub Release.

The steps, for next time:

1. Drop the `-dev` suffix in `backend/version.py`, in its own pull request.
2. Merge it, and let CI pass on `main`.
3. Tag that commit: `git tag -a v0.1.0 -m "Sort Quiz 0.1.0" && git push origin v0.1.0`.
4. Publish the image **from `main`** (the `publish` environment accepts no
   other branch) and deploy it.
5. Add the row here, and write the release notes on the tag from the issues
   it closed.
6. Bump the string to the next `-dev` so `main` never claims to be a release
   that has already shipped.

## What the numbers mean

The owner's rule (#274):

* **patch**, `0.1.0 → 0.1.1` — a fix. Nothing new to learn, nothing moved.
* **minor**, `0.1 → 0.2` — something new, or a screen that works differently.
* **major**, `0.x → 1.0` — reserved for when the app is past its pilot.

A migration does not force a bump of its own; it is recorded in the table
because it bounds the rollback, not because it changes the number.
