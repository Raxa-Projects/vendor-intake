# Data model: insurance requirements

Each saved version is one JSON file: `rules/insurance-requirements/v0001.json`, `v0002.json` and so on. The newest number is the one in force. Older files are never changed, so every vendor review can point to the version it was judged against. Version 0 is the shipped sample, built into the app. Schema: `schemas/insurance-requirements.schema.json`.

```
version file
├── version, previousVersion, savedAt, savedBy {name, title, at}, changeNote
├── notice            (the "not insurance or legal advice" line)
├── sources           {SAN: {title, url, revised, checkedOn, authority 0-4, industryOnly}}
└── groups[]          one per vendor type and tier
    ├── id            service-provider-tier-1/2/3, motor-carrier, broker-forwarder
    ├── status        sample | accepted | edited | not-required
    ├── decidedBy     {name, title, at}   required once decided
    ├── notRequiredReason                 required for not-required
    ├── mainCoverages lines whose earliest expiry sets the renewal date
    ├── lines[]
    │   ├── id, label, requirement (always | if-applicable | not-required), appliesWhen
    │   ├── umbrellaCountsToward, underlyingMustList   (umbrella only)
    │   ├── sources[], score {authority, currency, consensus, fit, total, band, checkedOn}
    │   └── limits[]  {key, label, target, minimum, sample {value, text}}
    └── conditions[]  additional insured, P&NC, waiver, notice days, AM Best {target, minimum}, ...
```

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
