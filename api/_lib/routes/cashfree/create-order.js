/*
  Deployable Cashfree create-order endpoint for Lume Live.

  Endpoint:
  /api/cashfree/create-order

  Required environment variables:
  CASHFREE_CLIENT_ID=...
  CASHFREE_CLIENT_SECRET=...
  CASHFREE_ENV=production or sandbox
  CASHFREE_API_VERSION=2025-01-01
  LUME_PUBLIC_BASE_URL=https://lumelive.co.in
*/

const crypto = require("crypto");
const { checkRateLimit, clientKey } = require("../../rateLimit");
const { json, setCors, readBody } = require("../../http");
const { getProduct } = require("../../catalog");
const { quote } = require("../../coupons");
const { requireAccount } = require("../../account");
const { normalizeCode, isValidCode } = require("../../referrals");
const partners = require("../../partners");

/*
  Before paying, the client chooses how they want the session to happen —
  video call, voice call, or chat. That choice is made on our page and then
  the browser leaves for Cashfree and comes back on a fresh page load, so
  the order itself is the only place it can survive the round trip. Tag it
  on here and order-status.js reads it back when the payment is confirmed.

  Normalised to a fixed set rather than stored verbatim: the value arrives
  from the browser, and nothing free-typed should land in the owner's Sheet.
  Video is tested first because "Video Call (Google Meet / Zoom)" would also
  match the voice pattern on the word "call".
*/
const SESSION_MODES = [
  { match: /video|meet|zoom/i, label: "Video call" },
  { match: /chat|whatsapp|text|message/i, label: "Chat (WhatsApp)" },
  { match: /voice|phone|call/i, label: "Voice call" }
];

function sessionModeOf(notes){
  const raw = notes && typeof notes === "object" ? String(notes.sessionMode || "") : "";
  if(!raw) return "";
  const hit = SESSION_MODES.find(function(m){ return m.match.test(raw); });
  return hit ? hit.label : "";
}

module.exports = async function handler(req, res){
  setCors(req, res, "POST,OPTIONS");

  if(req.method === "OPTIONS"){
    res.statusCode = 204;
    return res.end();
  }

  if(req.method !== "POST"){
    return json(res, 405, { error: "Method not allowed" });
  }

  const allowed = await checkRateLimit({
    key: "create-order:" + clientKey(req),
    limit: 8,
    windowMs: 10 * 60 * 1000
  });
  if(!allowed){
    return json(res, 429, { error: "Too many requests. Please wait a few minutes and try again, or pay by UPI." });
  }

  const clientId = process.env.CASHFREE_CLIENT_ID;
  const clientSecret = process.env.CASHFREE_CLIENT_SECRET;
  if(!clientId || !clientSecret){
    return json(res, 500, { error: "Cashfree credentials are not configured." });
  }

  /*
    Who is buying. Checked before the body is even read: an order that
    belongs to nobody should not reach Cashfree, cost a rate-limit slot's
    worth of work, or burn a coupon's per-customer allowance.

    The page shows a sign-in screen before it gets here, so in normal use
    this never fires. It fires for a request that skipped the page.
  */
  const identity = await requireAccount(req);
  if(!identity.ok){
    return json(res, identity.status, { error: identity.error, code: identity.code });
  }
  const account = identity.account;

  let body;
  try{ body = await readBody(req); }
  catch(err){
    if(err && err.statusCode === 413){
      return json(res, 413, { error: "Request body too large." });
    }
    return json(res, 400, { error: "Invalid JSON body." });
  }

  const sku = String(body.sku || "");
  const product = getProduct(sku);
  if(!product){
    return json(res, 400, { error: "Unknown payment item." });
  }

  /*
    The partner joining fee is only sold to someone the owner approved
    after their vetting call — partner-with-us.html promises "you pay only
    after the call", and this is what keeps that true for a request that
    skips the dashboard.

    412 rather than 401/403: cashfree-payments.js reads those two as
    "show the sign-in screen", and this person is signed in. The
    dashboard checks the same rule before it offers the button, so in
    normal use this never fires.
  */
  if(sku === partners.JOIN_SKU){
    if(!account){
      return json(res, 412, { error: "Sign in with the Google account we approved to pay the joining fee.", code: "NO_ACCOUNT" });
    }
    let gate;
    try{
      gate = await partners.canJoin({ uid: account.uid, email: account.email });
    }catch(err){
      console.error("[lume create-order] partner approval check failed:", String(err && err.message || err));
      return json(res, 503, { error: "We can't check your partner approval right now. Please try again in a few minutes." });
    }
    if(!gate.ok){
      return json(res, 412, {
        error: gate.reason === "ALREADY_PARTNER"
          ? "You're already a Lume Live partner — there's nothing more to pay."
          : "The joining fee opens after your vetting call. Apply on the Partner With Us page and we'll set one up.",
        code: gate.reason
      });
    }
  }

  /*
    A partner's link, if the client arrived on one. Only the shape is
    checked here — no lookup, so a report sale never waits on it or fails
    over it. Fulfilment decides whether it earns anything, once the money
    has arrived (see creditReport in api/_lib/partners.js).

    Only tagged on the SKUs that pay commission, which also keeps the
    other orders' tag count where it was.
  */
  const rawPartnerCode = partners.earnsCommission(sku) ? normalizeCode(body.partner_code) : "";
  const partnerCode = isValidCode(rawPartnerCode) ? rawPartnerCode : "";

  const customer = body.customer || {};
  // The account's number is the one Firebase sent an OTP to, so it is a
  // better fallback than nothing at all — and on a checkout that never
  // asked for a phone it is the only way to deliver what was bought.
  const accountPhone = account ? String(account.phone || "") : "";
  const phone = String(customer.phone || accountPhone || "").replace(/\D/g, "").slice(-10);
  // The account's email is a better fallback than a Lume Live inbox
  // address: it came from the token, and it is where this person already
  // expects to hear from us.
  const accountEmail = account ? account.email : "";
  const email = String(customer.email || accountEmail || "hello@lumelive.co.in").slice(0, 120);
  const name = String(customer.name || (account && account.name) || "Lume Live Customer").slice(0, 80);
  /*
    A phone number is no longer required to buy anything.

    It used to be: a session or a report has to reach somebody, and a
    WhatsApp number was how. But the number was asked for on the form
    directly under the Create Account and Sign In buttons, which made it
    read as a second sign-in step — and since every account now carries
    an address the person proved they can read, there is somewhere to
    send the thing they bought without it.

    The number is still accepted and still used when the page has one
    (checkout fills it from the account where it can, and the booking
    form still asks). It simply no longer stands between a client and
    paying.
  */

  /*
    The price is decided here and nowhere else.

    body.amount exists in the payload the browser sends and is
    deliberately ignored: the charge is product.amount from the
    server-side catalogue, minus a discount this endpoint recalculates
    from the coupon code. /api/coupons/validate ran the same quote()
    a moment ago to draw the checkout screen, but its answer is not
    carried over — the client only gets to send a code, never a number.

    The customer goes in too, because per-person rules are the whole
    point of a "first session" offer and the validate call often could
    not evaluate them — it runs before the phone number has been typed.
    This is where "one per customer" is actually enforced, against the
    contact details we are about to charge.

    A code that has expired, been fully claimed, been switched off, or
    already been used by this person in the seconds between validating
    and paying loses its discount here. That is the safe way for the
    race to end; the alternative is honouring a dead offer.
  */
  const requestedCoupon = String(body.coupon_code || body.coupon || "").trim();
  const priced = await quote({
    code: requestedCoupon,
    packId: sku,
    /*
      The account's email, and ONLY the account's email — never the one
      typed into the form, even when the form supplied one.

      Two rules depend on which address this is, and they pull in
      opposite directions if it is the typed one:

      - "one per customer" wants the address that identifies the buyer.
        Before accounts, leaving the email blank was a way to look like a
        new person; now every order carries an identity, so the limit
        means what it says.
      - restricted_to_emails, which addresses a code to named accounts,
        is only a restriction if the address cannot be chosen by the
        person being restricted. Passing the typed address made it
        satisfiable by anyone who knew the recipient's email and put it
        in the checkout form — signed in as themselves, with their own
        card. For LUMEDEMO, an unlimited 100%-off code on every SKU,
        that is the difference between an internal tool and a free shop.

      So it comes off the verified Firebase token. `email` above, which
      may be the typed one, stays what it is — a delivery detail for
      Cashfree and the receipt, which is all it was ever good for.

      With LUME_REQUIRE_ACCOUNT=0 there is no token and this is empty,
      which checkCustomerRules treats as "not the named account" and
      refuses. That is the right way round: the kill switch exists to
      keep the site taking money, not to open the invitation codes.
    */
    customer: {
      phone: phone,
      email: accountEmail,
      // Off the token too. Codes addressed to one account need it true.
      email_verified: Boolean(account && account.emailVerified),
      /*
        Off the verified token, for the same reason `email` is: the
        referral gate on FRIEND100 is answered by the ledger against THIS
        uid, and a uid taken from the body would let anyone claim to be
        somebody a friend referred.
      */
      uid: account ? account.uid : ""
    }
  });
  const couponApplied = priced.ok && priced.reason === "applied" && priced.coupon;

  // A code was asked for and refused. Stop here rather than creating a
  // full-price order at Cashfree the client never agreed to — they chose
  // this price with a discount on it. The page shows the reason and lets
  // them decide whether to pay full price or try another code.
  if(requestedCoupon && !couponApplied){
    return json(res, 409, {
      error: priced.message,
      coupon_rejected: { code: requestedCoupon, reason: priced.reason, message: priced.message },
      list_amount: product.amount
    });
  }

  const chargeAmount = couponApplied ? priced.final_amount : product.amount;
  const couponCode = couponApplied ? priced.coupon.code : "";
  /*
    Whether this order is a demonstration rather than a sale.

    Taken from the coupon that was actually applied, by the same quote()
    call that decided the price — not from a list of code names kept here,
    which would be a second place to edit every time a demo code is added
    and a silent revenue error when somebody forgot.

    Tagged onto the order because that is the only thing that survives the
    trip to the gateway and back: fulfilment reads it off the order
    Cashfree returns, so the ₹1 lands in the books marked as a demo
    whether it was confirmed by the browser poll or by the webhook.
  */
  const isDemo = Boolean(couponApplied && priced.coupon.is_demo);

  const env = (process.env.CASHFREE_ENV || "production").toLowerCase();
  const base = env === "sandbox" ? "https://sandbox.cashfree.com/pg" : "https://api.cashfree.com/pg";
  const publicBase = process.env.LUME_PUBLIC_BASE_URL || "https://lumelive.co.in";
  const suffix = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const orderId = ("lume_" + product.alias + "_" + suffix).slice(0, 45);
  const requestId = crypto.randomUUID();
  const returnUrl = body.returnUrl || (publicBase + "/payment-return.html?order_id={order_id}");
  const sessionMode = sessionModeOf(body.notes);

  const cashfreePayload = {
    order_id: orderId,
    order_amount: chargeAmount,
    order_currency: "INR",
    order_note: couponCode ? product.label + " (" + couponCode + ")" : product.label,
    customer_details: {
      customer_id: phone || ("guest_" + Date.now()),
      customer_name: name,
      customer_email: email,
      customer_phone: phone || "9999999999"
    },
    order_meta: {
      return_url: returnUrl,
      notify_url: process.env.CASHFREE_NOTIFY_URL || undefined,
      payment_methods: "cc,dc,upi,nb,app,paylater"
    },
    // Cashfree returns order_tags verbatim on the status call, which is how
    // the coupon survives the redirect to the gateway and back. The tag is
    // written from the server's own verdict, so what order-status.js counts
    // as redeemed is what was actually discounted here. Values must be
    // strings.
    order_tags: Object.assign(
      { sku, source: "lume-live-website" },
      // Whose purchase this is, taken from the verified token and not
      // from the payload. order-status.js reads it back when Cashfree
      // confirms payment, so the entitlement is written against the
      // account rather than only against typed-in contact details.
      account ? { account_uid: account.uid } : {},
      account && account.email ? { account_email: account.email } : {},
      sessionMode ? { session_mode: sessionMode } : {},
      // Only ever written, never absent-as-false: a missing tag reads as a
      // real sale, which is the right default for every order that does
      // not come from a demo code.
      isDemo ? { demo: "1" } : {},
      partnerCode ? { partner_code: partnerCode } : {},
      couponCode ? {
        coupon_code: couponCode,
        coupon_discount: String(priced.discount_amount),
        list_amount: String(product.amount)
      } : {}
    )
  };

  let response, data;
  try{
    const controller = new AbortController();
    const timer = setTimeout(function(){ controller.abort(); }, 12000);
    try{
      response = await fetch(base + "/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-id": clientId,
          "x-client-secret": clientSecret,
          "x-api-version": process.env.CASHFREE_API_VERSION || "2025-01-01",
          "x-request-id": requestId,
          "x-idempotency-key": requestId
        },
        body: JSON.stringify(cashfreePayload),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }catch(err){
    return json(res, 502, { error: "Could not reach the payment gateway. Please try again in a moment, or pay by UPI." });
  }

  data = await response.json().catch(() => ({}));
  if(!response.ok){
    return json(res, response.status, { error: "Cashfree order creation failed.", details: data });
  }

  return json(res, 200, {
    order_id: data.order_id,
    cf_order_id: data.cf_order_id,
    payment_session_id: data.payment_session_id || data.payment_sessions_id,
    // What was actually charged, so the modal can correct itself if its
    // own arithmetic ever disagrees. order_amount comes back from Cashfree
    // rather than from our own variable — it is the number the client is
    // about to be asked for.
    order_amount: data.order_amount,
    list_amount: product.amount,
    discount_amount: couponApplied ? priced.discount_amount : 0,
    coupon_code: couponCode
  });
};
