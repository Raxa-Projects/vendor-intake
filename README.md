# Vendor Intake

Free, MIT-licensed vendor onboarding and screening for companies that can't afford a paid prequalification service. One HTML file. No server, no account. Records stay in a folder on your own computer or shared drive.

Status: early build (v0.2.0). Build step 2, the foundation, is in: records folder, settings, insurance requirements editor, agreements, Invite, the vendor form, Import, the vendor file and the vendor register. Review checklists, decisions and the insurance step come in build step 3.

![Insurance requirements editor](docs/screenshot-requirements.png)

## Try it

1. Download `dist/vendor-intake.html`.
2. Open it in Chrome or Edge on a computer.
3. Click Choose records folder, or Try the demo (made-up records; opened from a file on your computer, they last until you close or reload the tab). In the demo, Add sample vendors fills the four folders with made-up vendors.

To see the vendor side, open `dist/vendor-form-sample.html` in any browser, phone included. It uses made-up company settings.

## What works now

```mermaid
flowchart LR
    A[Requirements accepted] --> B[Invite: vendor form + passphrase]
    B --> C[Vendor fills the form on any device]
    C --> D[Locked .visub file comes back by email]
    D --> E[Import: unlock, check codes, compare]
    E --> F[Vendor folder in 1 New]
    F --> G[Start review: moves to 2 In Progress]
```

| Area | What it does |
|---|---|
| Records folder | `settings.json`, `rules/`, `agreements/`, `invites/`, `_locks/` and the four status folders: `1 New`, `2 In Progress`, `3 Failed`, `4 Complete` |
| Insurance requirements | Sourced samples with a target and a minimum accepted. A vendor type stays locked for invites until each of its groups is accepted, edited or marked not required |
| Agreements | Your own PDF or text documents, versioned. Changing one flags vendors who agreed to the old version (review fix 6) |
| Invite | Makes one vendor form (`invites/V-0001 ... vendor form.html`) and a 12-character passphrase you give the vendor by phone. Post the form on your website or a share link |
| Vendor form | Welcome, Business, Contacts, Tax (W-9), Payment, Insurance (when the form asks for it), Agreements, Review and sign, Final copy, Download. Phone first, with bigger text and Back and Next pinned to the bottom on a phone, WCAG 2.2 AA target (review fix 8). The tax ID is never autosaved and only the last 4 digits go in the file; saved progress clears after download (review fix 2). Answers save on the device as the vendor types; coming back opens Welcome back with Continue or Start over |
| Locked file | AES-256-GCM with a key from the passphrase (PBKDF2-SHA256, 600,000 rounds). Each file inside has a SHA-256 check code; the vendor and the reviewer see the same short code |
| Final copy | Before locking, the vendor sees exactly what the company gets, with an Edit link on each part and the file size. Big photos are made smaller when attached. The file aims under 14 MB, since email services take about 20 to 25 MB and email adds about a third on the way; if it's bigger, the vendor is told which attachment to make smaller |
| Import | Unlocks the file, checks every code, shows what changed since the last submission, saves the original file and the documents in the vendor folder |
| Checks against your own records | Import compares the file with what you sent, never with what the vendor's file says: the form's settings against the copy recorded at Invite, and each agreement's text against your own saved version. If a vendor edited the form or the agreement text, Import says so and it shows on What's missing. Insurance is always compared to your own requirements. Someone who also rewrites the form's code could hide an edit, so your own copy of each agreement is always the one that counts. There's no admin password in the form: vendors never get the reviewer app or your requirements, and a password in a public tool would be public |
| Vendor folders | Every change is a new dated file in `log/` with the person's name. `vendor.json` is rebuilt from the log. Moving a folder copies it, checks every hash, then removes the original |
| Shared folder | Review locks in `_locks/` (30 minutes idle; an approver can take over), sync conflict copies flagged, duplicate folders set aside (never deleted), hand-moved folders fixed |
| Invite aging | A chip at 30 days in 1 New, with Make a new form (review fix 5) |
| What's missing | A card on the vendor screen that names each gap from fixed rules: no submission yet, bank change not called back or not approved, agreements not agreed or agreed to an older version, W-9 name not matching the legal name, no signed tax form, paper signature, payments to a different address, a 24-hour emergency number that is just the main number, no certificate of insurance, and each insurance note the vendor added. No AI. Insurance limits aren't checked here yet. The reviewer makes the call |
| Insurance notes | On the Insurance step the vendor attaches their COI. Under each coverage asked for, "Different from what we asked for? Add a note" lets them pick why (not required for their business, exempt under state law, already waived, or other), explain in a few words and attach proof if they have it. A note never counts as meeting the requirement; it shows on What's missing as "Vendor says ... Your call." |
| Reviewer on a phone | Home opens on the vendors that need you as big cards (Needs me or All). A vendor opens on What's missing with Start review; the history and documents sit behind Open the full file. Invite, Import and Settings are under Menu. Real records still need a computer: phone browsers can't open a folder, so on a phone the reviewer app runs the demo |
| Bank changes | A new account or remit-to address is flagged. Log the callback on a number already on file; a second person approves (review fix 7) |
| Help | A Help screen for reviewers: getting started, the records folder, inviting, insurance terms, the sample certificate, target and minimum limits, bank changes and agreements. A search box filters topics and terms |
| Vendor help and sample certificate | A "? Help with this step" button under each step heading opens two or three plain notes for that step. "What this means" in the header opens every term: plain notes on additional insured, endorsements, primary and noncontributory, waiver of subrogation and more. A sample certificate built from the requirements you picked at Invite, with your company as additional insured, your limits, the endorsements to attach and what is usually accepted or sent back. The vendor can download it for their agent. It's an original layout, not an ACORD form, and it never reads or checks a real certificate |
| Vendor Register.xlsx | Rebuilt from the vendor folders. Last 4 digits only. No coverage or renewal columns yet |

The first screen says: "Vendor Intake walks you through a typical vendor review. Set it up to fit your business. Every business has its own risk appetite, so the final call is always yours."

Not in this build on purpose: renewal tracking, Expiring Items and the Renewals panel. They wait on the open boundary question (brief open decision 6).

The samples are not insurance or legal advice. The company chooses its own limits and the record shows who chose them.

## Build and test

```
npm install
npm test
```

`npm test` builds `dist/vendor-intake.html`, runs the unit and schema tests, then the browser test of the built file in demo mode twice: served from a local address, and opened from disk the way a download is.

| Path | What it is |
|---|---|
| `src/` | Reviewer app: `index.html`, `css/app.css`, `js/rules.js`, `js/vendor.js` and `js/coi.js` (pure logic; `coi.js` holds the help terms and the sample certificate), `js/zip.js`, `js/seal.js`, `js/xlsx.js`, `js/store.js` (folder reads and writes), `js/memfolder.js` (the demo's in-memory folder, used when the browser gives the page no private storage, as it does for a file opened from disk), `js/app.js`, `js/vendors-app.js` and `js/help-app.js` (screens) |
| `src/form/` | The vendor form: `index.html`, `form.css`, `form.js`, `help.js` (the What this means dialog) |
| `build.mjs` | Inlines everything into one HTML file per app. The reviewer app carries the vendor form inside it |
| `schemas/` | JSON Schemas for `settings.json`, requirements versions, `submission.json` and vendor log events |
| `samples/` | Shipped requirement samples, a made-up submission and the sample form settings |
| `tests/` | `unit/*.test.mjs` (node:test) and `e2e.mjs` (Playwright: reviewer app, vendor form on a phone, import, demo vendors) |
| `docs/schema.md` | The data model in plain English |

## License

MIT. See LICENSE.
