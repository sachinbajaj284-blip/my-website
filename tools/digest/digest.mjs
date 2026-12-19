/*
  The weekly business digest — reads the week's numbers, asks Claude for a
  short read of them, and sends the result to Telegram and/or email.

    node tools/digest/digest.mjs --dry-run       print it, send nothing
    node tools/digest/digest.mjs                 send it
    node tools/digest/digest.mjs --no-claude     numbers only, no Claude call

  Runs every Monday morning from .github/workflows/digest.yml. Setup and
  secrets: docs/business-digest.md.

  Environment:
    FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY
                         The same service account the site uses. Read-only
                         here: nothing in this script writes to Firestore.
    ANTHROPIC_API_KEY    Optional. Without it the digest is sent without
                         the Claude summary at the top.
    TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
                         Optional. Sends the digest as a Telegram message.
    DIGEST_EMAIL_TO      Optional. Sends it as an email through the Apps
    OWNER_WEBHOOK_URL    Script that already sends your sign-in codes
    OWNER_WEBHOOK_TOKEN  (api/_lib/sendEmail.js).

  Only totals go to Claude — see summaryForClaude() in report.mjs. No
  name, phone number, email address or UPI ID is ever sent.
*/

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { buildReport, renderText, summaryForClaude, weekLabel } from "./report.mjs";

const require = createRequire(import.meta.url);

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const NO_CLAUDE = args.has("--no-claude");

const COLLECTIONS = [
  "entitlements", "couponRedemptions", "referrers", "referralAttributions",
  "referralPayouts", "partners", "partnerEarnings"
];

const MODEL = "claude-opus-5-5";

const SYSTEM_PROMPT = [
  "You write the opening of a weekly business digest for Lume Live, a small Indian career-counselling and",
  "student-wellbeing business that sells reports, counselling sessions and digital products online.",
  "The owner reads it on their phone on Monday morning.",
  "",
  "You get the week's totals and the previous week's as JSON. Write 3 to 5 short lines of plain text:",
  "what changed most, which product or coupon drove it, and one concrete thing worth doing this week.",
  "Use only the numbers given; never invent a figure or a reason you cannot see in them. When a week",
  "has too few orders to read a trend into, say so plainly instead. Amounts are in rupees: write them",
  "as ₹ with Indian digit grouping. No headings, no markdown, no greeting, no sign-off."
].join("\n");

async function loadData(){
  const { db } = require("../../api/_lib/firebaseAdmin.js");
  const firestore = db();
  const data = {};
  for(const name of COLLECTIONS){
    const snap = await firestore.collection(name).get();
    data[name] = snap.docs.map(d => d.data());
  }
  return data;
}

function productLabels(){
  const { SKU_PRICES } = require("../../api/_lib/catalog.js");
  return sku => (SKU_PRICES[sku] && SKU_PRICES[sku].label) || sku || "unknown";
}

/*
  Returns Claude's few lines, or null. Never throws: a digest without the
  summary is still worth sending, so any failure here is logged and skipped.
*/
export async function claudeCommentary(report, { client } = {}){
  try{
    if(!client){
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      client = new Anthropic();
    }
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "low" },
      // If the model declines, the API retries the same request on a
      // fallback model it picks, inside this one call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: JSON.stringify(summaryForClaude(report), null, 2) }]
    });
    if(response.stop_reason === "refusal"){
      console.error("[digest] Claude declined to write the summary; sending numbers only.");
      return null;
    }
    const text = response.content
      .filter(b => b.type === "text")
      .map(b => b.text)
      .join("\n")
      .trim();
    return text || null;
  }catch(err){
    console.error("[digest] Claude summary skipped:", String(err && err.message || err));
    return null;
  }
}

async function sendTelegram(text){
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if(!token || !chat) return null;
  const res = await fetch("https://api.telegram.org/bot" + token + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Telegram caps a message at 4096 characters.
    body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true })
  });
  if(!res.ok){
    console.error("[digest] Telegram returned", res.status, (await res.text().catch(() => "")).slice(0, 200));
    return false;
  }
  return true;
}

async function sendEmailDigest(subject, text){
  const to = process.env.DIGEST_EMAIL_TO;
  if(!to) return null;
  const { sendEmail } = require("../../api/_lib/sendEmail.js");
  const result = await sendEmail({ to, subject, text });
  if(!result.ok) console.error("[digest] email not sent:", result.reason);
  return result.ok;
}

async function main(){
  for(const v of ["FIREBASE_PROJECT_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY"]){
    if(!process.env[v]){
      console.error("\n  " + v + " is not set. See docs/business-digest.md.\n");
      process.exit(1);
    }
  }

  const report = buildReport(await loadData(), { now: Date.now(), labelFor: productLabels() });

  let commentary = null;
  if(NO_CLAUDE){
    console.log("[digest] --no-claude: skipping the summary.");
  }else if(!process.env.ANTHROPIC_API_KEY){
    console.log("[digest] ANTHROPIC_API_KEY is not set: sending numbers only.");
  }else{
    commentary = await claudeCommentary(report);
  }

  const text = renderText(report, commentary);
  const subject = "Lume Live weekly digest — " + weekLabel(report.week);

  console.log("\n" + text);

  if(DRY_RUN){
    console.log("[digest] dry run: nothing sent.");
    return;
  }

  const results = [await sendTelegram(text), await sendEmailDigest(subject, text)];
  const tried = results.filter(r => r !== null);
  if(!tried.length){
    console.error("[digest] No channel is set up: add TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID, or DIGEST_EMAIL_TO. See docs/business-digest.md.");
    process.exit(1);
  }
  if(!tried.some(Boolean)){
    console.error("[digest] Every channel failed; the digest above was not delivered.");
    process.exit(1);
  }
  console.log("[digest] sent.");
}

// Run only when executed directly, so the test can import claudeCommentary.
if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  main().catch(err => {
    console.error("[digest] failed:", err && err.stack || err);
    process.exit(1);
  });
}
