# How to use Vendor Intake

Nine steps, from an empty folder to an approved vendor. The orange ring shows what to click. Every name and number in the pictures is made up.

Don't have the app yet? [Download vendor-intake.html](https://github.com/Raxa-Projects/vendor-intake/releases/latest/download/vendor-intake.html).

## 1. Pick where records get saved

Open the app in Chrome or Edge. Click **Choose a folder**, make a new, empty folder such as Vendor Records, and pick it. This is your records folder. Everything you save goes inside it, on your computer or shared drive.

Just looking? Click **Try the demo**. It uses a pretend folder, so no folders are made on your computer.

![Start screen. A picture shows the Vendor Records folder with 1 New, 2 In Progress, 3 Failed and 4 Complete inside. Choose a folder is circled.](how-to/1-pick-folder.jpg)

## 2. Tell it about your company

Fill in your company, your name and your title. Add the contact email and phone too; you need both before you can invite a vendor. Click **Save and make my folders**.

![Company setup screen filled in with made-up details. Save and make my folders is circled.](how-to/2-company.jpg)

## 3. Set your insurance requirements

Open Tier 1, 2 and 3. Change any limit you want, then click **Accept samples as is**, or **Save edits** if you changed something. The samples are not insurance or legal advice; confirm them with your broker and attorney.

![Tier 2 insurance requirements. Accept samples as is is circled.](how-to/3-requirements.jpg)

## 4. Invite a vendor

Go to **Invite**. Pick the tier, type the vendor name and click **Create vendor form**. Click **Download vendor form**, then post it on your website or send a share link. Give the vendor the passphrase by phone, never by email.

![Vendor form ready screen with a passphrase. Download vendor form is circled.](how-to/4-invite.jpg)

## 5. The vendor fills in the form

They open it on any phone or computer, attach a W-9 and a COI, and sign. At the end they call you for the passphrase, download one locked file and email it to you.

![The vendor form on the Your business step, filled in with made-up details.](how-to/5-vendor-form.jpg)

## 6. Import what they sent

Go to **Import**. Choose the vendor's file, type the passphrase and click **Unlock and check**. Then click **Save to vendor folder** and **Start review**.

![Import screen after unlocking. The file check codes match. Unlock and check is circled.](how-to/6-import.jpg)

## 7. Check the COI

Click **Check a COI** and copy the numbers off the certificate. The app compares them to your requirements. Click **Save COI check**.

![COI check results, each line marked Meets. Save COI check is circled.](how-to/7-coi-check.jpg)

## 8. Make the decision

Click **Go to decision**. Pick your answer, tick each item you looked at and click **Save decision**. The app suggests; you decide.

![Decision screen with Approve picked and both items ticked. Save decision is circled.](how-to/8-decision.jpg)

## 9. Find the finished record

Click **Back to vendors**, then **4 Complete**. The vendor's folder is now inside 4 Complete, in the folder you picked in step 1.

![Vendor list on the 4 Complete tab, showing the approved vendor. The tab is circled.](how-to/9-complete.jpg)

## Your records folder

```mermaid
flowchart TD
    A[The folder you pick] --> B[1 New: form sent, or just came back]
    A --> C[2 In Progress: you are reviewing it]
    A --> D[3 Failed: not approved]
    A --> E[4 Complete: approved]
    A --> F[rules, agreements, invites, _locks and settings.json: the app needs these, leave them alone]
```

Each vendor gets one folder. The app moves it between the four as its status changes. To open your records next time, pick the same folder again.
