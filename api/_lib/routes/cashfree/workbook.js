/*
  GET /api/cashfree/workbook?order_id=...

  Automatic delivery for the paid Stream & Career Clarity Workbook.

  The workbook PDF is NOT stored in this repository (it is public) and is
  NOT a static file on the site. It lives in the project's private Firebase
  Storage bucket, at the object path named by WORKBOOK_STORAGE_PATH
  (default "products/Stream-Career-Clarity-Workbook.pdf"). This function
  reads those bytes server-side via the Admin SDK and streams them to the
  buyer, so the file is never exposed to the browser and the bucket stays
  private.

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

  If the file isn't in the bucket yet (or the read fails), the endpoint
  answers 503 with { fallback:"whatsapp" } and the client offers the buyer
  the WhatsApp hand-off instead — so a sale is never stranded.
*/
const { json, setCors } = require("../../http");
const { fetchCashfreeOrder, hasCredentials } = require("../../cashfree");
const { readOrder } = require("../../fulfillment");
const { isManualOrderId, findManualEntitlement } = require("../../entitlements");
const { checkRateLimit, clientKey } = require("../../rateLimit");
const { storageBucket } = require("../../firebaseAdmin");

const WORKBOOK_SKU = "stream-career-workbook";
const FILENAME = "Lume-Live-Stream-Career-Clarity-Workbook.pdf";
const DEFAULT_STORAGE_PATH = "products/Stream-Career-Clarity-Workbook.pdf";
const MAX_PDF_BYTES = 25 * 1024 * 1024; // generous ceiling; the workbook is ~250 KB

function getOrderId(req){
  try{
    const url = new URL(req.url, "https://lumelive.co.in");
    return String(url.searchParams.get("order_id") || "").trim();
  }catch(err){
    return "";
  }
}

// Reads the workbook bytes from Firebase Storage (private bucket).
// Returns a Buffer, or null if the object is missing / unreadable / not a PDF.
async function loadWorkbookBytes(){
  const objectPath = String(process.env.WORKBOOK_STORAGE_PATH || DEFAULT_STORAGE_PATH).trim();
  try{
    const file = storageBucket().file(objectPath);
    const [exists] = await file.exists();
    if(!exists){
      console.error("[lume workbook] storage object not found: " + objectPath);
      return null;
    }
    const [buf] = await file.download();
    if(!buf || !buf.length || buf.length > MAX_PDF_BYTES){
      console.error("[lume workbook] storage object has an unexpected size: " + (buf ? buf.length : 0));
      return null;
    }
    // Sanity-check it really is a PDF, so a wrong object (an image, say) is
    // never streamed to a buyer as their product.
    if(buf.slice(0, 5).toString("latin1") !== "%PDF-"){
      console.error("[lume workbook] storage object is not a PDF");
      return null;
    }
    return buf;
  }catch(err){
    console.error("[lume workbook] storage read failed:", String(err && err.message || err));
    return null;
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
