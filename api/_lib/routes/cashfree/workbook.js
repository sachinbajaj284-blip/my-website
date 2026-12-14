/*
  GET /api/cashfree/workbook?order_id=...

  Automatic delivery for the paid Stream & Career Clarity Workbook.

  The workbook PDF is NOT stored in this repository (it is public) and is
  NOT a static file on the site. It lives in a private location the owner
  controls, named by the WORKBOOK_PDF_URL environment variable (e.g. a
  Firebase Storage download URL, an R2/S3 object, or any direct PDF link
  that is unguessable). This function fetches those bytes server-side and
  streams them to the buyer, so the private URL is never exposed to the
  browser.

  It hands the file over only after proving the order was paid for this
  exact product:
    - a real Cashfree order must be PAID and carry sku
      "stream-career-workbook" (create-order tagged the sku server-side;
      the browser never gets to name the price or the product), or
    - a manual/off-platform grant (see /api/entitlements/grant) whose
      recorded sku is the workbook.

  The order_id is the proof of purchase the buyer already holds from the
  payment-return page — the same order-id-only trust model the rest of the
  site's unlocks use. A light rate limit keeps the endpoint from being
  used to brute-force order ids.

  If WORKBOOK_PDF_URL is not configured yet (or the fetch fails), the
  endpoint answers 503 with { fallback:"whatsapp" } and the client offers
  the buyer the WhatsApp hand-off instead — so a sale is never stranded.
*/
const { json, setCors } = require("../../http");
const { fetchCashfreeOrder, hasCredentials } = require("../../cashfree");
const { readOrder } = require("../../fulfillment");
const { isManualOrderId, findManualEntitlement } = require("../../entitlements");
const { checkRateLimit, clientKey } = require("../../rateLimit");

const WORKBOOK_SKU = "stream-career-workbook";
const FILENAME = "Lume-Live-Stream-Career-Clarity-Workbook.pdf";
const SOURCE_FETCH_TIMEOUT_MS = 12000;
const MAX_PDF_BYTES = 25 * 1024 * 1024; // generous ceiling; the workbook is ~250 KB

function getOrderId(req){
  try{
    const url = new URL(req.url, "https://lumelive.co.in");
    return String(url.searchParams.get("order_id") || "").trim();
  }catch(err){
    return "";
  }
}

// Pulls the workbook bytes from the private source named by WORKBOOK_PDF_URL.
// Returns a Buffer, or null if the source is unset / unreachable / not a PDF.
async function loadWorkbookBytes(){
  const src = String(process.env.WORKBOOK_PDF_URL || "").trim();
  if(!/^https:\/\//i.test(src)){ return null; }

  const controller = new AbortController();
  const timer = setTimeout(function(){ controller.abort(); }, SOURCE_FETCH_TIMEOUT_MS);
  try{
    const resp = await fetch(src, { signal: controller.signal, redirect: "follow" });
    if(!resp.ok){
      console.error("[lume workbook] source fetch returned " + resp.status);
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    if(!buf.length || buf.length > MAX_PDF_BYTES){
      console.error("[lume workbook] source returned an unexpected size: " + buf.length);
      return null;
    }
    // Sanity-check it really is a PDF, so a misconfigured URL (an HTML error
    // page, say) is never streamed to a buyer as their product.
    if(buf.slice(0, 5).toString("latin1") !== "%PDF-"){
      console.error("[lume workbook] source did not return a PDF");
      return null;
    }
    return buf;
  }catch(err){
    console.error("[lume workbook] source fetch failed:", String(err && err.message || err));
    return null;
  }finally{
    clearTimeout(timer);
  }
}

async function sendPdf(res){
  const buf = await loadWorkbookBytes();
  if(!buf){
    // Paid, but the file source isn't ready. Tell the client to offer the
    // WhatsApp hand-off rather than showing a raw error.
    return json(res, 503, {
      error: "Your workbook download is being set up. Please tap “Get it on WhatsApp” and we'll send it to you right away.",
      fallback: "whatsapp"
    });
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", 'attachment; filename="' + FILENAME + '"');
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Cache-Control", "no-store, private");
  res.end(buf);
}

module.exports = async function handler(req, res){
  setCors(req, res, "GET,OPTIONS");

  if(req.method === "OPTIONS"){
    res.statusCode = 204;
    return res.end();
  }
  if(req.method !== "GET"){
    return json(res, 405, { error: "Method not allowed" });
  }

  try{
    // checkRateLimit returns true when allowed, false when over the limit
    // (and true if its backend is unavailable, i.e. fail open).
    const allowed = await checkRateLimit({ key: "workbook:" + clientKey(req), limit: 30, windowMs: 60 * 1000 });
    if(allowed === false){
      return json(res, 429, { error: "Too many requests. Please wait a moment and try again." });
    }
  }catch(err){
    // Rate-limit backend down is not the buyer's problem — fail open.
  }

  const orderId = getOrderId(req);
  if(!/^[A-Za-z0-9_-]{3,45}$/.test(orderId)){
    return json(res, 400, { error: "A valid order_id is required." });
  }

  // Manual / off-platform grants resolve from Firestore, with no gateway call.
  if(isManualOrderId(orderId)){
    let record;
    try{
      record = await findManualEntitlement(orderId);
    }catch(err){
      console.error("[lume workbook] manual entitlement lookup failed:", String(err && err.message || err));
      return json(res, 502, { error: "Could not verify that order right now. Please retry in a moment." });
    }
    if(!record || String(record.sku || "") !== WORKBOOK_SKU){
      return json(res, 403, { error: "This order does not include the workbook." });
    }
    return sendPdf(res);
  }

  if(!hasCredentials()){
    return json(res, 500, { error: "Payment verification is not configured." });
  }

  let lookup;
  try{
    lookup = await fetchCashfreeOrder(orderId);
  }catch(err){
    return json(res, 502, { error: "Could not reach the payment gateway to verify your order. Please retry in a moment." });
  }
  if(!lookup.ok){
    const code = lookup.status === 404 ? 404 : 502;
    return json(res, code, { error: code === 404 ? "Order not found." : "Could not verify your order right now. Please retry in a moment." });
  }

  const order = readOrder(lookup.data);
  if(order.status !== "PAID"){
    return json(res, 402, { error: "This order has not been paid yet." });
  }
  if(order.sku !== WORKBOOK_SKU){
    return json(res, 403, { error: "This order does not include the workbook." });
  }

  return sendPdf(res);
};
