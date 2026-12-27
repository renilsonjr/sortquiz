# Email notices for the people who use the app

**Status:** design approved by the owner on December 27, 2026. Nothing is built.

The owner can send a notice from the app by email to the people who asked for it. Email first; text messages (SMS) are a later stage. Everything is sent by the owner by hand: there are no automatic reminders.

## What the owner decided

1. Email first. SMS later, on the same preferences and the same sending screen.
2. The app stays for Saddle Brook, Twilight. Emails say so. Other shifts and buildings are a separate project.
3. The addresses live in the app's own database. Resend only delivers.
4. The person chooses the kinds of notice. Nothing is ticked for them.

This replaces the rule of November 14, 2026 that the app collects no email address (Decisions 14 and 15). The old rule stays in force, and the privacy page stays as it is, until stage 3 is deployed.

## The person: Settings, Email notices

Only for a signed-in account.

1. They type an address. The app sends a six-digit code to it.
2. They type the code in the app. Only then is the address confirmed and used.
3. They tick what they want:

| Kind | For |
|---|---|
| Work schedule | hours and days |
| Sort changes | a code that goes to another belt |
| Training & Quiz Cup | practice, the competition, start dates |
| News | what is new in the app |

They can change the kinds, change the address (a new code) or turn the emails off at any time. Turning them off deletes the address. So does deleting the account.

Every email has a link that turns the emails off without signing in. The link opens a page with one button, because mail scanners open links by themselves and must not unsubscribe anybody. The mail program's own unsubscribe button works too, in one press.

**Code rules.** Ten minutes, five tries, then a new code. At most three codes a day per account and three a day per address, so nobody can use the form to flood another person. The screen says the same thing whether or not the address is already used by another account. An address that is not confirmed is deleted within 24 hours.

## The owner: the notice board

The form that writes a notice gains one choice, **Send by email too**, and the kind of notice. It is off by default.

1. The next screen shows the email as it will arrive and how many people it goes to.
2. "Send me a test" sends it to the owner only.
3. "Send" confirms. An email that has left cannot be called back. Editing or removing the notice later sends nothing.

A notice for supervisors only goes only to approved supervisors who asked for that kind. This is checked again when each email leaves.

Three starting texts can be picked and edited: time to train, Quiz Cup, start date. The text goes as the owner wrote it; nothing is translated. The fixed parts (the reason they receive it, the link to stop) are in English and Spanish.

The top of the email reads "Sort Quiz · Saddle Brook · Twilight".

The owner sees counts: how many will receive it, how many Resend accepted, how many failed. Never the addresses. "Accepted" is not "read" or "delivered", and the screen does not say so.

## The daily limit

Resend's free plan allows 100 emails a day and 3,000 a month, and each person counts as one. The owner's own notices use the same 100.

- Notices use at most 80 in any 24 hours. The rest is kept for codes and for the owner's own notices.
- If a notice goes to more people than fit, the preview says how many go now and how many wait for the next days, before the owner confirms.
- The owner can cancel what has not left yet.
- The number is a server setting, so a paid plan needs no code change.

## How it works inside

Three parts, each testable alone:

| Part | Does | Does not |
|---|---|---|
| Subscriptions | address, code, kinds, turning off | send notices |
| Notice emails | choose who receives, preview, count, create the queue | talk to Resend |
| Sender | take the queue, call Resend, write down the result | know who or why |

**Tables** (each needs a GRANT to the runtime role before the image):

- `email_subscriptions`: one row per account. Address, when it was confirmed, the four kinds, the token of the link to stop, and the code waiting to be typed, kept only as a hash.
- `email_sends`: one row per notice sent. The title and text as sent, the kind, the audience and when. Deleted after 30 days, and its deliveries with it.
- `email_deliveries`: one row per person per send. The account and the state, **never the address**, which is read at the moment of sending. Someone who turned the emails off a second earlier receives nothing.

**Never twice.** Each email is one call to Resend, marked as tried before it, with its own idempotency key. After a crash or a timeout the same email is sent again with the same key, which Resend honours for 24 hours. Past that, it is marked as failed and not tried again: a missing email is better than a repeated one. (First written as groups of up to 100. Resend refuses a repeated group whose content changed, so one person turning the emails off would have failed everybody else in it.) Two accounts with the same address receive one email, and its link to stop turns off both.

**Failures.** A refusal for the daily limit waits, and what has not left three days after the notice stays. Any other temporary failure is tried three times. The app never logs an address, a code, a link or the key. A failure never blocks posting the notice on the board.

The sender runs like the owner's own emails, looking once a minute, in a thread of its own so neither waits for the other. The existing sending key is enough.

**The link to stop and the origin check.** The app refuses every write that does not come from its own pages (`backend/origin_guard.py`). A mail program's one-click request comes from elsewhere, so that one address needs an exception. It carries no session, needs the token, and can only turn emails off.

## Bounces and spam complaints

Resend stops sending by itself to an address that bounced or complained. In this stage the app does not learn about it, so the count may include a few such addresses. Reading those events needs a webhook, which waits until the numbers ask for it.

## Privacy

On the same day the option goes live:

- the privacy page changes in English and Spanish: what is kept, why, for how long, that Resend delivers the emails, and how to stop. The sentences "No email address" and "nothing is shared with anyone" come out;
- the deletion screens name the email address;
- Decisions 14 and 15 are updated.

**After a database restore**, somebody who had turned the emails off could be back on the list. So a restore turns all email subscriptions off and deletes the addresses, and people sign up again. It also empties the queue, because emails that already left would be waiting again. This goes in the restore runbook as a step before the app serves anyone.

## Stages

1. **Mockup.** The person's screen, the owner's preview, the email itself. The owner approves before anything is built.
2. **Domain.** Verify a subdomain of sortquiz.app at Resend, for sending only, with records at name.com.
3. **Sign-up.** Subscriptions, code, link to stop, deletion, privacy page. Off by a server setting until stage 4 is ready.
4. **Sending.** Choice on the notice board, preview, test, queue, limit, counts.
5. **Rehearsal and launch.** The owner and a few people first, then everybody.
6. **Later: SMS.**
7. **Later: other shifts and buildings.**

Launch as soon as stage 5's rehearsal passes, without waiting for Season 2 (owner decision, 2026-12-27, evening). Nothing new is switched on during the season's own rehearsal (January 9 to 13).

## Waiting on the owner

- **Work schedule:** the hours belong to the employer. The owner confirms with management that they may be sent this way. Without an answer the emails launch without that kind.
- **Domain records** at name.com.

## Left out on purpose

Automatic reminders, choosing people by hand, attachments, pictures, statistics of who opened an email, replies, and scheduling an email for later.

## How it is tested

With a stand-in for Resend, never a real email: confirming and expiring codes, limits per account and per address, each kind and audience, turning off during a send, a crash between the call and the answer, the daily limit, deletion of the account, and the restore step. Then stage 5 with real addresses of people who agreed.

## Sources

[Resend plans and limits](https://resend.com/pricing), [batch sending](https://resend.com/docs/api-reference/emails/send-batch-emails), [unsubscribe headers](https://resend.com/docs/dashboard/emails/add-unsubscribe-to-transactional-emails), [suppression](https://resend.com/docs/dashboard/emails/email-suppressions), [domains](https://resend.com/docs/dashboard/domains/introduction). Read on December 27, 2026.
