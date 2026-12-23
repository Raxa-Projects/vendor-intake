# Contributing to Vendor Intake

Thanks for stopping by. Vendor Intake is a free tool for companies that onboard vendors by email and spreadsheet, and every bit of help makes it better for them. You don't need to be a developer to help. Some of the most useful contributions here need no code.

## Ways to help, easiest first

| You are... | You can... | Time |
|---|---|---|
| Anyone | Try the demo and tell us what confused you. Open a [bug report](../../issues/new?template=bug_report.yml) | 10 minutes |
| A business owner, office manager or AP person | Tell us how you onboard vendors today and what's missing. Open an [idea or feature](../../issues/new?template=feature_request.yml) | 15 minutes |
| A risk or insurance person | Check a sample limit, tier or source. Use the [requirement check](../../issues/new?template=requirement_check.yml) form | 30 minutes |
| An Excel user | Open Vendor Register.xlsx from the demo in Microsoft Excel and tell us if anything looks off | 10 minutes |
| A developer | Pick up an open issue, or open one first for your idea | Varies |

Not sure where you fit? Open an issue and say hi. That counts.

## Before you start on code

1. Look for an open issue first. If there isn't one, open one so we can agree on the idea before you spend time on it.
2. Comment on the issue so nobody else picks it up at the same time.
3. Keep each pull request to one change. Small pull requests get reviewed fast.

## Running it locally

```bash
git clone https://github.com/Raxa-Projects/vendor-intake.git
cd vendor-intake
npm install
npx playwright install chromium
npm test
```

`npm test` builds `dist/vendor-intake.html`, runs the unit and schema tests, then the browser test of the built file in demo mode twice: served from a local address, and opened from disk the way a download is. The same check runs on every pull request, and it fails if `dist/` wasn't rebuilt.

To see your change by hand, run `npm run build`, open `dist/vendor-intake.html` in Chrome or Edge, and click **Try the demo** so no real records folder is touched. Opened from disk, demo vendors stay in the tab only; served from a local address, they stay in this browser's storage. Either way the app keeps the reviewer's name, title, role and a device ID in the browser's local storage.

| Path | What it is |
|---|---|
| `src/` | Reviewer app: `index.html`, `css/app.css`, `js/rules.js`, `js/vendor.js` and `js/coi.js` (pure logic; `coi.js` holds the help terms and the sample certificate), `js/zip.js`, `js/seal.js`, `js/xlsx.js`, `js/store.js` (folder reads and writes), `js/memfolder.js` (the demo's in-memory folder, used when the browser gives the page no private storage, as it does for a file opened from disk), `js/app.js`, `js/vendors-app.js` and `js/help-app.js` (screens) |
| `src/form/` | The vendor form: `index.html`, `form.css`, `form.js`, `help.js` (the What this means dialog) |
| `build.mjs` | Inlines everything into one HTML file per app. The reviewer app carries the vendor form inside it |
| `schemas/` | JSON Schemas for `settings.json`, requirements versions, `submission.json` and vendor log events |
| `samples/` | Shipped requirement samples, a made-up submission and the sample form settings |
| `tests/` | `unit/*.test.mjs` (node:test) and `e2e.mjs` (Playwright: reviewer app, vendor form on a phone, import, demo vendors) |
| `docs/schema.md` | The data model in plain English |

## The house rules for changes

These keep the tool safe for the people who rely on it.

1. **Made-up data only.** Never put a real vendor, person, tax ID, bank account or certificate in code, tests, screenshots, issues, or pull requests. Use obviously fake names like Jane Doe and Sample HVAC Co.
2. **Nothing leaves the computer.** No network calls, analytics, trackers, CDNs, or outside libraries.
3. **It suggests, the reviewer decides.** The tool can point out a gap or a limit that's short. It never makes the call.
4. **Cite the source.** A sample limit or requirement needs a public source in `samples/insurance-requirements.sample.json`. If it's general practice and not from a source, say so.
5. **Not legal or insurance advice.** Wording should inform, not instruct.
6. **Keep the wording plain.** Short sentences. Words an office manager uses, not a lawyer.
7. **Add or update a test** for anything that changes behavior.

## Pull request checklist

- [ ] `npm test` passes
- [ ] Only made-up data
- [ ] No network calls or outside libraries added
- [ ] Changed sample requirements cite a public source
- [ ] `dist/` rebuilt with `npm run build`
- [ ] Screenshots updated with `npm run screenshots` if the screens changed

## What happens after you open a pull request

- We aim to reply within 2 days, even if it's just "got it, looking soon."
- A maintainer reviews it. Changes to sample requirements get a closer look, so they may take longer.
- Once it's merged, you're added to the contributors list in the README. Thank you.

## Reporting a security or privacy problem

Vendor records hold tax forms and bank details. If you find a way the tool could expose them, please don't open a public issue. Follow [SECURITY.md](SECURITY.md) instead.

## Code of conduct

Be kind. Everyone here is volunteering their time. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
