<p align="center">
  <img src="assets/banner.png" alt="Vendor Intake. Free vendor onboarding for companies without a vendor system. One file. No server, no account." width="100%">
</p>

<p align="center"><a href="https://github.com/Raxa-Projects/vendor-intake/actions/workflows/test.yml"><img src="https://github.com/Raxa-Projects/vendor-intake/actions/workflows/test.yml/badge.svg" alt="Tests"></a> <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/contributions-welcome-brightgreen" alt="Contributions welcome"></a> <a href="https://github.com/Raxa-Projects/vendor-intake/releases/latest"><img src="https://img.shields.io/github/v/release/Raxa-Projects/vendor-intake?label=download" alt="Latest release"></a></p>

<p align="center">License: MIT · Runs in your browser · No server, no account · Records stay in your own folder · Early version v0.3.0</p>

A new vendor shows up. Somebody needs their W-9, their bank details, a certificate of insurance and a signed agreement. It all comes in by email, half of it is missing, and nobody checks the COI against what the company actually asks for. Then the vendor emails a "new bank account" and AP pays it.

Vendor Intake is for the company that has no vendor system for that. You send the vendor one form. They fill it in on their phone and send back one locked file. You open it, see what's missing, check the COI against your own insurance requirements, and record a decision with the person who signed off.

The tool sends nothing anywhere. There is no server, no account and no subscription. Your records live in a folder you pick, on your computer or a shared drive.

## Not yet checked

This is an early version. Before you trust it with real vendors, these are still open:

| Open item | Note |
|---|---|
| Carrier and broker checks, FMCSA lookups | Not built. The switch in Settings only saves your choice |
| Renewal tracking and reminders | Not built. An exception's end date is recorded, but nothing reminds you |
| A COI sent after the last check | The checklist still uses the last COI check until someone checks the new one |
| Indemnification agreement | Left out until an attorney reviews one. Upload your own agreements |
| Opening Vendor Register.xlsx in Microsoft Excel | Not checked in Excel yet |
| AI review | Reviewed by AI reviewers, the same kind of AI that helped build it, not people. No human or legal review yet |

<p align="center">
  <img src="assets/home.png" alt="The vendor list with five made-up vendors in four status folders, a bank change waiting on a callback and an invite 41 days old." width="820">
</p>

<p align="center"><sub>Each vendor is a folder that moves through 1 New, 2 In Progress, 3 Failed and 4 Complete. All vendors shown here are made up.</sub></p>

## Try it in two minutes

1. Download [`vendor-intake.html`](https://github.com/Raxa-Projects/vendor-intake/releases/latest/download/vendor-intake.html) from the latest release.
2. Open it in Google Chrome or Microsoft Edge on a computer.
3. Click **Try the demo**. On **Set up this records folder**, enter a company name, your name and your title, then click **Create records folder**.
4. Open **Vendors** and click **Add sample vendors**. It adds five made-up vendors. When you open the downloaded file, they stay in this tab only and go away when you close it. The app does keep your name, title and a device ID in this browser.
5. When you're ready to use it for real, reopen the downloaded file (or reload the page and confirm you want to leave the demo). Then click **Choose records folder** on the start screen and pick a folder such as `Vendor Records`.

To see what a vendor sees, open [`dist/vendor-form-sample.html`](dist/vendor-form-sample.html) in any browser, phone included.

Firefox, Safari and phones can fill in the vendor form, but the reviewer app needs Chrome or Edge on a computer, because only they can save into a folder on your computer.

## Features

The checks are suggestions from fixed rules. A person makes every decision. The sample requirements are not legal or insurance advice; confirm them with your insurance broker and attorney.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/features/requirements.png" alt="Insurance requirements editor for Tier 2 with targets, minimums, linked sources and a score for each coverage.">
      <p>Start from sample insurance requirements. Each one links the public schedule it came from and shows a 1 to 10 score. You accept or edit each tier, and the record shows who chose it.</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/features/tiers.png" alt="Who fits note for Tier 2 and all three tiers side by side with examples and two tie-breaker rules.">
      <p>Wherever someone picks a tier, a "who fits" note gives examples, and Compare tiers shows all three side by side. Go by the riskiest task, and pick higher when unsure.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/features/vendor-form-phone.png" alt="The vendor form's welcome step on a phone, listing what to have ready." width="300">
      <p>The vendor fills in one form on any device and sends back one locked file. The tax ID is never autosaved and only the last 4 digits go in the file.</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/features/vendor-sample-certificate.png" alt="A sample proof of insurance built from the company's requirements, marked SAMPLE." width="300">
      <p>The vendor gets a sample certificate built from your requirements to hand their agent. It's an original layout, not an ACORD form.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/features/vendor-screen.png" alt="Vendor screen for V-0001 showing its details, What's missing, the COI card and the bank change callback.">
      <p>Each vendor opens on what's missing, named from fixed rules. A new bank account is flagged until someone calls back on a number already on file and a second person approves.</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/features/coi-check.png" alt="COI check results for V-0005: general liability does not meet the aggregate minimums, every other line meets.">
      <p>Enter what the certificate shows. Each line and endorsement is checked against the vendor's tier, an umbrella counts toward the lines it covers, and the named insured is checked against the W-9.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="assets/features/decision.png" alt="Decision screen for V-0005: approve with exception, reason, conditions, end date and a Vice President of Operations as approver.">
      <p>Approve, approve with exception, not approved, or ask for more info. Exceptions go to your own approvers in order, and the last one has the final say.</p>
    </td>
    <td width="50%" valign="top">
      <img src="assets/features/reviewer-help.png" alt="Reviewer help with topics and a sample certificate preview.">
      <p>Help for reviewers: plain notes on insurance terms, which tier fits, target and minimum limits, bank changes and agreements, with a search box.</p>
    </td>
  </tr>
</table>

Every part in detail: [docs/FEATURES.md](docs/FEATURES.md).

## How it works

```mermaid
flowchart LR
    A[Requirements accepted] --> B[Invite: vendor form + passphrase]
    B --> C[Vendor fills the form on any device]
    C --> D[Locked file comes back by email]
    D --> E[Import: unlock and check]
    E --> F[Vendor folder in 1 New]
    F --> G[Review: what's missing, COI check, checklist]
    G --> H{Decision}
    H -->|Approve| I[4 Complete]
    H -->|Exception| J[Your approvers sign in order]
    J -->|Last one approves| I
    J -->|Not approved| K[3 Failed]
    H -->|Not approved| K
    H -->|Ask for more info| L[Stays in 2 In Progress]
```

## What it saves

```
Vendor Records/
  settings.json
  rules/insurance-requirements/      each saved version of your requirements
  agreements/                        your own agreements, versioned
  invites/V-0001 ... vendor form.html
  _locks/                            who has a vendor open right now
  Vendor Register.xlsx               rebuilt from the vendor folders
  1 New/
    V-0001 Sample HVAC Co/
      vendor.json                    rebuilt from the log
      log/                           one dated file per change, with the person's name
      submissions/                   each locked file the vendor sent
      documents/                     the W-9, COI and other files from inside it
  2 In Progress/
  3 Failed/
  4 Complete/
```

Every change is a new dated file in `log/`, so nothing is overwritten. `vendor.json` and the register are rebuilt from the logs, so don't type in them. Moving a vendor copies the folder, checks every file, then removes the original. The data model is in [docs/schema.md](docs/schema.md).

## What it does not do

- It does not send anything anywhere, including email. The vendor emails the locked file; an approver opens the vendor in the shared folder to sign.
- It does not read a certificate of insurance. A person enters what the COI shows.
- It does not check carriers, brokers or FMCSA records yet.
- It does not track renewals or send reminders yet.
- It does not make the decision. It suggests, you decide.
- It does not replace a full vendor management system. If you onboard hundreds of vendors a month, you have outgrown this.

## Where the content comes from

The sample insurance requirements come from public government and university schedules, plus a few industry articles for brokers and carriers. Each one is linked inside the tool with its source, the date it was checked and a 1 to 10 score. Some of those sources:

- Indiana University vendor insurance policy
- Ohio University contract insurance guide
- San Bernardino County risk management insurance requirements
- City of Sanford FL insurance requirements matrix
- California DGS moving services Attachment D
- 49 CFR 387.9, motor carrier minimum financial responsibility

**About the tiers.** You can change these tiers. I wrote them, and the "who fits" examples, from my own experience in risk management. They haven't been reviewed by an attorney. Check with yours before you rely on them.

No employer or client data, forms or proprietary material was used. All demo, sample and test data is made up, some of it AI-generated.

| File | What it shows |
|---|---|
| [samples/insurance-requirements.sample.json](samples/insurance-requirements.sample.json) | Every sample limit with its sources |
| [docs/FEATURES.md](docs/FEATURES.md) | Every part of the tool in detail |
| [docs/schema.md](docs/schema.md) | The data model in plain English |
| [docs/release-notes/](docs/release-notes/) | What changed in each version |

## Disclaimer

**Not legal or insurance advice.** Vendor Intake is a free tool for keeping your own vendor records. It is not legal, tax or insurance advice, and using it does not make your vendor program compliant with any law or contract.

The sample requirements and tiers are my own views, not facts and not a standard. Rules and market practice change, and this tool may be out of date or wrong. Confirm your requirements with your insurance broker and attorney.

This tool is free and open source, provided as is, with no warranty of any kind. Because it's an early version, you may run into bugs. Check everything it produces before you rely on it, and back up your records folder.

Your business owns and is responsible for its vendor records, their accuracy and their security. These records hold tax forms, bank details and contacts. Keep the folder somewhere only the right people can open. A records folder inside OneDrive, Dropbox, Google Drive or a shared drive is copied to that service and to anyone who shares the folder.

If you would like help setting it up or tailoring it to your business, reach out at [info@raxarisk.com](mailto:info@raxarisk.com).

## Help build it

You don't need to code to help. Risk and AP people who can check a requirement or a step are needed right now.

| I want to... | Start here |
|---|---|
| Report something confusing or broken | [Bug report](../../issues/new?template=bug_report.yml) |
| Check an insurance requirement or a source | [Requirement check](../../issues/new?template=requirement_check.yml) |
| Suggest a feature | [Feature request](../../issues/new?template=feature_request.yml) |
| Write code | [CONTRIBUTING.md](CONTRIBUTING.md) |

Please be kind. See the [code of conduct](CODE_OF_CONDUCT.md). Found a privacy or security problem? See [SECURITY.md](SECURITY.md).

### Contributors

Thank you to everyone who has helped. Your name goes here when your first contribution is merged.

<!-- contributors -->

## Change it

MIT licensed. Use it, change it, have your developer tailor it. The whole tool builds into one HTML file with no outside libraries.

The MIT license lets anyone use, copy, change and share this tool, as long as the copyright and license notice stay with it. See [LICENSE](LICENSE).

The license covers the code, not the RaxaRisk name. Please don't present this tool as your own original work, and don't use the RaxaRisk, LLC name or logo to say or suggest that you work for, partner with, or are endorsed by RaxaRisk. If you share a changed version, label it as your version.

| Command | What it does |
|---|---|
| `npm install` | Gets the test tools. Only needed for the commands below |
| `npm test` | Builds `dist/` and runs the unit tests and the browser tests, on made-up data |
| `npm run screenshots` | Retakes the pictures in `assets/` from the demo |

## Author

Built by RaxaRisk, LLC. The tool is free. If you'd like help setting it up or tailoring it to your business, RaxaRisk offers that as a separate paid service.
