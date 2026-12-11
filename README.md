# Vendor Intake

Free, MIT-licensed vendor onboarding and screening for companies that can't afford a paid prequalification service. One HTML file. No server, no account. Records stay in a folder on your own computer or shared drive.

Status: early build (v0.1.0). Slice 1 of build step 2 is in: records folder, settings and the insurance requirements editor. Vendor forms, reviews and renewals come next.

![Insurance requirements editor](docs/screenshot-requirements.png)

## Try it

1. Download `dist/vendor-intake.html`.
2. Open it in Chrome or Edge on a computer.
3. Click Choose records folder, or Try the demo (made-up records kept in this browser only).

## What works now

| Area | What it does |
|---|---|
| Records folder | Creates `settings.json`, `rules/`, `agreements/`, `invites/`, `_locks/` and the four status folders: `1 New`, `2 In Progress`, `3 Failed`, `4 Complete` |
| Settings | Company, vendor types, FMCSA lookups (off), track all policies (off), Tier 3 second sign-off |
| Insurance requirements | Sourced samples for five vendor groups. Each limit has a target and a minimum accepted. Each line shows its public sources and a 1 to 10 score |
| Invite gate | A vendor type stays locked until each of its groups is accepted, edited or marked not required, with a name, title and date |
| Versions | Every decision saves a new file in `rules/insurance-requirements/` (`v0001.json`, `v0002.json` ...). Nothing is overwritten. If two people save at once, the second gets a warning and nothing is lost |

The samples are not insurance or legal advice. The company chooses its own limits and the record shows who chose them.

## Build and test

```
npm install
npm test
```

`npm test` builds `dist/vendor-intake.html`, runs the unit and schema tests, then a browser test of the built file in demo mode.

| Path | What it is |
|---|---|
| `src/` | App source: `index.html`, `css/app.css`, `js/rules.js` (pure logic), `js/store.js` (folder reads and writes), `js/app.js` (screens) |
| `build.mjs` | Inlines everything into one HTML file |
| `schemas/` | JSON Schemas for `settings.json` and each requirements version |
| `samples/insurance-requirements.sample.json` | The shipped samples (version 0) |
| `tests/` | `unit/*.test.mjs` (node:test) and `e2e.mjs` (Playwright) |
| `docs/schema.md` | The data model in plain English |

## License

MIT. See LICENSE.
