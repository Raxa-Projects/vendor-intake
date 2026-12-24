# Security and privacy

Vendor Intake keeps records that can hold tax forms, the last 4 digits of bank accounts, contacts and signed agreements. The tool sends nothing anywhere, but bugs could still put those records at risk, and a bank change is a common way to steal a payment.

## Reporting a problem

Please don't open a public issue for a security or privacy problem.

Use GitHub's private reporting instead: go to the **Security** tab of this repository and click **Report a vulnerability**. If that isn't available, email info@raxarisk.com with "Security" in the subject.

Helpful details:

- What you found and how to reproduce it, using made-up data only
- Which browser and version you used
- What could happen if someone used it

We aim to reply within 3 days and will keep you posted until it's fixed. With your permission, we'll credit you in the release notes.

## What counts

- Anything that sends data off the computer
- Anything that saves records somewhere other than the folder the user picked
- A full tax ID or bank account number ending up in a file
- A way to open a locked vendor file without the passphrase
- A way to edit a vendor form or an agreement so Import doesn't flag it
- A way to approve a bank change or a decision without the sign-off the tool asks for
- A way to change a vendor's history without leaving a record

## Supported versions

Only the latest release and the `main` branch get fixes.
