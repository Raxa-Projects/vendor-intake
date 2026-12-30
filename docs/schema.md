# Data model: insurance requirements

Each saved version is one JSON file: `rules/insurance-requirements/v0001.json`, `v0002.json` and so on. The newest number is the one in force. Older files are never changed, so every vendor review can point to the version it was judged against. Version 0 is the shipped sample, built into the app. Schema: `schemas/insurance-requirements.schema.json`.

```
version file
├── version, previousVersion, savedAt, savedBy {name, title, at}, changeNote
├── notice            (the "not insurance or legal advice" line)
├── sources           {SAN: {title, url, revised, checkedOn, authority 0-4, industryOnly}}
└── groups[]          one per vendor type and tier
    ├── id            service-provider-tier-1/2/3, motor-carrier, broker-forwarder
    ├── whoFits       {summary, examples[]}  service-provider tiers: what work falls here, shown where a tier is picked
    ├── status        sample | accepted | edited | not-required
    ├── decidedBy     {name, title, at}   required once decided
    ├── notRequiredReason                 required for not-required
    ├── mainCoverages lines whose earliest expiry sets the renewal date
    ├── lines[]
    │   ├── id, label, requirement (always | if-applicable | not-required), appliesWhen
    │   ├── umbrellaCountsToward, underlyingMustList   (umbrella only)
    │   ├── basis          'author-opinion' when no government or university source backs the sample; no score then
    │   ├── sources[], score {authority, currency, consensus, fit, total, band, checkedOn}
    │   └── limits[]  {key, label, target, minimum, sample {value, text}}
    └── conditions[]  additional insured, P&NC, waiver, notice days, AM Best {target, minimum}, ...
```

`basis` was added after v0.3.0 and `schemaVersion` stays `1.0`. The current schema accepts files saved before it. The v0.3.0 schema doesn't allow unknown fields, so it rejects a file that has `basis`. The app doesn't check files against the schema; if you do that with your own tool, update your copy of the schema first. Going back to an older app doesn't remove `basis` from files already saved.

## Target and minimum accepted

| Vendor's limit | Result |
|---|---|
| At or above target | Pass |
| Between minimum and target | Below target: the approver signs a business decision with a reason |
| Under minimum | Fail: exception path or not approved |
| Not given | Needs info |

Target and minimum start equal, so a company that doesn't want the middle band never sees it. In the editor the minimum follows the target until someone changes it.

An umbrella set to count toward GL and auto adds its limit to their per-occurrence limits (follow form), not to aggregates.

## Checks beyond the schema

`rules.js` `checkVersion` blocks a save when:

- a minimum is higher than its target;
- only one of target and minimum is filled in;
- a group is being accepted while a required or if-applicable line has no target. "Company sets" lines (carrier pollution, broker cyber and employer's liability, any umbrella) need an amount or Not required first.

## Scores

Brief section 14. Total = authority (0-4) + currency (0-2) + consensus (0-2) + fit (0-2). Authority is the lowest of the cited sources. Industry-only sources cap at 6. Currency drops a point 12 months after `checkedOn`. Weak (3-4) or lower samples are not prefilled. A unit test recomputes every stored score.

# Data model: vendors (build step 2)

```
Vendor Records/
  agreements/              Terms v1.pdf, Terms v2.pdf, index-v0001.json ... (append-only)
  invites/                 V-0001 Sample HVAC Co vendor form.html
  _locks/V-0001.json       {name, device, at}: who is reviewing; ends after 30 idle minutes
  1 New/ 2 In Progress/ 3 Failed/ 4 Complete/
    V-0001 Sample HVAC Co/
      vendor.json          summary, rebuilt from log/ every time
      log/                 one dated file per event, never changed
      submissions/         the locked .visub file as received, plus submission.json
      documents/           W-9 or W-8BEN-E, signed page, printable summary
      Vendor File.html     printable, made on request
  _set aside/              duplicate folders the reviewer chose not to keep
  Vendor Register.xlsx
```

| Status | Folder |
|---|---|
| Invited, Submitted | 1 New |
| In review, Needs info | 2 In Progress |
| Not approved | 3 Failed |
| Approved, Approved with exception, Inactive | 4 Complete |

Log events (`schemas/vendor-event.schema.json`): `invited`, `form-reissued`, `submission-imported`, `review-started`, `status-fixed`, `bank-callback-logged`, `bank-change-approved`, `coi-checked`, `decision-made`, `approval-signed`.

A `decision-made` event keeps the decision (approve, approve-exception, not-approved, needs-info), the items the reviewer checked, the exception (the failed items, reason, optional conditions and end date), a business decision with a reason for each below-target item, who signed and their role, and the COI check it was judged against. When Settings lists additional approvers, the decision carries a copy of that list as `route`, so a later change in Settings doesn't move a decision already sent. The vendor stays In review until each approver signs an `approval-signed` event in turn (`step` 0, 1, ...). The last one sets the final status; a no from any of them ends it as Not approved, with a note. If a new submission or a new COI check lands before the last one signs, the decision is withdrawn and the vendor has to be reviewed and decided again. The exception end date is recorded only; nothing tracks renewals yet.

Settings `work` holds the kind of work picked on the Setup screen (`type`, `tolerance`, who set it and when). It sets the risk level and where the sliders start. The limits themselves live only in the insurance requirements: Setup fills in the editor, and nothing changes until someone saves a group there. An umbrella turned on from Setup is required with a $1M minimum accepted and marked `basis: author-opinion`.

Settings `approvals.approvers` is the ordered list of additional approvers (a title, and a name if the step is for one person). The older `exceptionApprovers` and `tier3SecondSignoff` fields are kept so older settings files still load.

A `coi-checked` event keeps what the reviewer entered from the certificate (named insured, and per line the carrier, AM Best rating, expiry and limits), the conditions answered, the requirement group and version it was judged against, the result per line and condition, and the named insured vs W-9 name result. A COI has no tax ID box, so the name check compares the named insured with the W-9 legal name and DBA. Spelling and punctuation don't count; a different company type (LLC vs Inc) does.

## The sample certificate in a vendor form

At Invite the reviewer picks the insurance requirements group that fits the work. The form config gets an `insurance` block built from that group by `sampleSpec()` in `src/js/coi.js`: coverage rows with the target limits, lines that apply only in some cases (with the reason), the description of operations wording (additional insured, primary and noncontributory, waiver of subrogation), the endorsements to attach, and what is usually accepted or sent back. Policy numbers, insurers and the agent are made up. The block is null when the form asks for no insurance: no group of the vendor type is in force, or the picked group has every coverage set to Not required. The `invited` and `form-reissued` events record the group as `requirementsGroup`. A group in force with every coverage off is still named there, and `asks()` in `src/js/coi.js` says whether a group asks for anything. "Make a new form" keeps the group on the vendor's record while it is in force. When it is not, the reviewer picks one of the groups in force; when none is in force the new form asks for no insurance and the group on the record becomes null. At review, `coiGroups()` in the same file lists the groups a certificate can be checked against, and `coiNeeded()` says whether a vendor needs a check before a plain approval: a vendor invited under a group that asks for nothing does not, unless the reviewer checked them against a group that does. The certificate card and the review checklist both use it.

It is guidance for the vendor's agent. Nothing reads, looks up or checks a real certificate.

## The locked submission file (.visub)

`VISUB1` + newline, a 4-byte header length, a small JSON header (vendor ID, form ID, salt, IV, rounds), then AES-256-GCM ciphertext. The header is bound to the ciphertext, so it can't be swapped. Inside is a plain zip:

| File | What it is |
|---|---|
| `submission.json` | The answers (`schemas/submission.schema.json`). Tax ID and bank account: last 4 digits only |
| | `insurance` lists what the form asked for and any note the vendor added ("Different from what we asked for? Add a note"). The reviewer app checks against its own requirements, never against this list |
| `documents/w9.pdf` | Signed W-9 (or `w8`, `signed`, `coi`, `endorsements`, and `proof-<coverage>` for an insurance note) |
| `summary.html` | Printable copy |
| `manifest.json` | SHA-256 for every file. The check code is the first 16 hex digits of the manifest's own SHA-256 |

The passphrase is 12 characters from an alphabet without I, O, 0 or 1. It is made at Invite, kept in the vendor's `invited` event, and given to the vendor by phone. Anyone who can open the records folder can read it; folder permissions are the access control.
