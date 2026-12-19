# Weekly business digest

Every Monday at about 8:15 IST you get one message covering the week that
just ended (Monday to Sunday, India time), with each number compared to
the week before:

- **Sales:** revenue, orders, customers, average order, and a line for each product.
  Direct UPI/bank transfers are shown separately. ₹1 demo orders are left out.
- **Coupons:** how often each code was used and how much discount it gave.
- **Referrals:** new referrers, sign-ups from referral links, and what referrers earned.
- **Partners:** new partners, reports sold through partners, and commission.
- **Waiting on you:** referral payout requests and partner commission still to pay.

At the top, Claude writes 3 to 5 lines on what changed most and one thing
worth doing this week.

**What it never does:** write to Firestore, move money, or send anything
about a person to Claude. Claude gets totals and product names only.
`tools/digest/digest.test.mjs` checks that on every push.

**Not included yet:** free-checklist leads. They go to the Google Sheet,
not Firestore, so the digest can't count them.

| Piece | File |
|---|---|
| The numbers and the message text | `tools/digest/report.mjs` |
| Reading Firestore, the Claude call, sending | `tools/digest/digest.mjs` |
| Tests (run on every push) | `tools/digest/digest.test.mjs` |
| Monday schedule | `.github/workflows/digest.yml` |

---

## Setup (about 15 minutes)

Add these under **GitHub → this repo → Settings → Secrets and variables →
Actions → New repository secret**.

### 1. Firestore (required)
Use the same service account the website uses in Vercel:

| Name | Value |
|---|---|
| `FIREBASE_PROJECT_ID` | same as in Vercel |
| `FIREBASE_CLIENT_EMAIL` | same as in Vercel |
| `FIREBASE_PRIVATE_KEY` | same as in Vercel, the whole key |

### 2. Where to send it (at least one)

**Telegram:** this can be the bot you made for the listening tool
(see `docs/listening-tool.md`, step 2).

| Name | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | from @BotFather |
| `TELEGRAM_CHAT_ID` | from @userinfobot |

**Email:** this goes through the Apps Script that already sends sign-in codes
(`docs/owner-notifications.md`, "Sending a sign-in code").

| Name | Value |
|---|---|
| `DIGEST_EMAIL_TO` | the address to send it to |
| `OWNER_WEBHOOK_URL` | same as in Vercel |
| `OWNER_WEBHOOK_TOKEN` | same as in Vercel |

### 3. Claude's summary (optional)
Without this secret the digest still arrives, with the numbers only.

1. Sign in at <https://platform.claude.com>. This is a Claude Console account,
   which is separate from a claude.ai subscription.
2. Add a little credit under **Billing**. One digest costs well under ₹5.
3. Go to **API keys → Create key**, then add it as the secret `ANTHROPIC_API_KEY`.

### 4. Test it
1. Go to **Actions → Weekly business digest → Run workflow** and leave
   **dry_run** ticked. The digest appears in the log, and nothing is sent.
2. Run it again with **dry_run** unticked. The message should arrive.

After that it runs on its own every Monday.

You can also run it on your computer, with the Firebase variables set:

```bash
npm run digest
```

That is a dry run that prints the digest. Add `--no-claude` to skip the summary.

---

## If something goes wrong

- **The run is red with "No channel is set up":** add the Telegram secrets or the email secrets.
- **The run is red with "Every channel failed":** the log shows which channel
  failed and why. The digest is printed above the error, so the numbers are not lost.
- **No summary at the top:** the log says why, either because the key is missing or
  because the Claude call failed. The rest of the digest is unaffected.
- **A number looks wrong:** the rules are at the top of `tools/digest/report.mjs`.
  Revenue counts only orders where `source` is empty, the same rule as
  `api/_lib/entitlements.js`.
