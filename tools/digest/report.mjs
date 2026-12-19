/*
  The weekly business digest: the arithmetic.

  Pure functions only. Nothing here touches Firestore, the network or the
  clock, so tests can run it on plain arrays and the numbers can be checked
  by hand. digest.mjs does the reading and the sending.

  What counts as what:
    * Revenue is entitlements with source null: ordinary gateway sales.
      "manual" (a direct UPI/bank transfer) is shown on its own line, and
      "demo" (a ₹1 demonstration order) is not income at all. This is the
      same rule api/_lib/entitlements.js documents for adding up earnings.
    * A week is seven whole days in India time, Monday 00:00 IST to the
      next Monday 00:00 IST, so the numbers match the calendar you work in.
    * Every figure is compared with the week before it.

  Nothing that names a person (name, phone, email, UPI ID) ever leaves
  this file. summaryForClaude() builds the numbers-only payload that is
  the only thing sent to the Claude API.
*/

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

// Anything Firestore may hand back as a time: epoch ms, an ISO string, or
// a Timestamp object. Returns epoch ms, or null if it can't be read.
export function toMs(value){
  if(value == null || value === "") return null;
  if(typeof value === "number") return Number.isFinite(value) ? value : null;
  if(typeof value === "string"){
    if(/^\d+$/.test(value)) return Number(value);
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  if(typeof value.toMillis === "function") return value.toMillis();
  if(typeof value._seconds === "number") return value._seconds * 1000;
  return null;
}

/*
  The last complete Monday-to-Monday week in IST, before `now`.
  Run on a Monday morning, that is the week that just ended.
*/
export function lastWeek(now){
  const ist = new Date(now + IST_OFFSET_MS);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS;
  const daysSinceMonday = (ist.getUTCDay() + 6) % 7;
  const end = midnightIst - daysSinceMonday * DAY_MS;
  return { start: end - 7 * DAY_MS, end };
}

function within(ms, range){
  return ms != null && ms >= range.start && ms < range.end;
}

function sum(rows, fn){
  return rows.reduce((total, r) => total + (Number(fn(r)) || 0), 0);
}

function topBy(rows, keyFn, valueFn, limit){
  const map = new Map();
  for(const r of rows){
    const k = keyFn(r);
    const prev = map.get(k) || { key: k, count: 0, amount: 0 };
    prev.count += 1;
    prev.amount += Number(valueFn(r)) || 0;
    map.set(k, prev);
  }
  return Array.from(map.values())
    .sort((a, b) => b.amount - a.amount || b.count - a.count || String(a.key).localeCompare(String(b.key)))
    .slice(0, limit);
}

function salesFor(entitlements, range, labelFor){
  const inRange = entitlements.filter(e => within(toMs(e.grantedAt), range) && String(e.status || "PAID") === "PAID");
  const sales = inRange.filter(e => !e.source);
  const manual = inRange.filter(e => e.source === "manual");
  const demo = inRange.filter(e => e.source === "demo");
  // People, not orders: one buyer of two products is one customer.
  const buyers = new Set(sales.map(e => e.uid || e.email || e.phone || e.orderId).filter(Boolean));
  return {
    orders: sales.length,
    revenue: sum(sales, e => e.amount),
    customers: buyers.size,
    manualOrders: manual.length,
    manualRevenue: sum(manual, e => e.amount),
    demoOrders: demo.length,
    bySku: topBy(sales, e => labelFor(e.sku), e => e.amount, 8)
  };
}

function couponsFor(redemptions, range){
  const rows = redemptions.filter(r => within(toMs(r.redeemedAt), range));
  return {
    uses: rows.length,
    discount: sum(rows, r => r.discount),
    byCode: topBy(rows, r => String(r.code || "?"), r => r.discount, 5)
  };
}

function referralsFor(data, range){
  const signups = data.referralAttributions.filter(r => within(toMs(r.created_at), range));
  return {
    newReferrers: data.referrers.filter(r => within(toMs(r.created_at), range)).length,
    referredSignups: signups.length,
    earned: sum(signups, r => r.amount)
  };
}

function partnersFor(data, range){
  const earnings = data.partnerEarnings.filter(r => within(toMs(r.created_at), range) && r.status !== "void");
  return {
    newPartners: data.partners.filter(p => within(toMs(p.joined_at), range)).length,
    reports: earnings.length,
    reportRevenue: sum(earnings, r => r.amount_paid),
    commission: sum(earnings, r => r.commission)
  };
}

/*
  data: arrays of plain documents, keyed by collection name. Missing
  collections are treated as empty, so a site that has never had a
  partner still gets a digest.
*/
export function buildReport(input, { now, labelFor = sku => sku || "unknown" } = {}){
  const data = Object.assign({
    entitlements: [], couponRedemptions: [], referrers: [], referralAttributions: [],
    referralPayouts: [], partners: [], partnerEarnings: []
  }, input);

  const week = lastWeek(now);
  const prior = { start: week.start - 7 * DAY_MS, end: week.start };

  const section = range => ({
    sales: salesFor(data.entitlements, range, labelFor),
    coupons: couponsFor(data.couponRedemptions, range),
    referrals: referralsFor(data, range),
    partners: partnersFor(data, range)
  });

  // What is waiting on you right now, whatever week it started in.
  const pendingPayouts = data.referralPayouts.filter(p => p.status === "pending");
  const owedPartners = data.partnerEarnings.filter(r => r.status === "owed");

  return {
    week,
    current: section(week),
    previous: section(prior),
    todo: {
      referralPayouts: pendingPayouts.length,
      referralPayoutAmount: sum(pendingPayouts, p => p.amount),
      partnerOwed: sum(owedPartners, r => r.commission),
      partnerOwedRows: owedPartners.length
    }
  };
}

/* ---------- Text ---------- */

export function inr(n){
  return "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
}

export function change(now, before){
  if(!before && !now) return "same as last week";
  if(!before) return "new this week";
  const pct = Math.round(((now - before) / before) * 100);
  if(pct === 0) return "same as last week";
  return (pct > 0 ? "up " : "down ") + Math.abs(pct) + "% on last week";
}

function dateIst(ms){
  return new Date(ms + IST_OFFSET_MS).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
  });
}

export function weekLabel(week){
  return dateIst(week.start) + " – " + dateIst(week.end - 1);
}

export function renderText(report, commentary){
  const c = report.current;
  const p = report.previous;
  const lines = [];

  lines.push("Lume Live — weekly digest");
  lines.push(weekLabel(report.week));
  lines.push("");

  if(commentary){
    lines.push(commentary.trim());
    lines.push("");
  }

  lines.push("SALES");
  lines.push("Revenue: " + inr(c.sales.revenue) + " (" + change(c.sales.revenue, p.sales.revenue) + ")");
  lines.push("Orders: " + c.sales.orders + " from " + c.sales.customers + " customer" + (c.sales.customers === 1 ? "" : "s") +
    " (" + change(c.sales.orders, p.sales.orders) + ")");
  if(c.sales.orders){
    lines.push("Average order: " + inr(c.sales.revenue / c.sales.orders));
  }
  for(const row of c.sales.bySku){
    lines.push("  • " + row.key + ": " + row.count + " sold, " + inr(row.amount));
  }
  if(c.sales.manualOrders){
    lines.push("Direct transfers (not through the gateway): " + c.sales.manualOrders + ", " + inr(c.sales.manualRevenue));
  }
  if(c.sales.demoOrders){
    lines.push("Demo orders (not counted as revenue): " + c.sales.demoOrders);
  }
  lines.push("");

  lines.push("COUPONS");
  if(c.coupons.uses){
    lines.push("Used " + c.coupons.uses + " time" + (c.coupons.uses === 1 ? "" : "s") + ", " + inr(c.coupons.discount) + " given in discounts");
    for(const row of c.coupons.byCode){
      lines.push("  • " + row.key + ": " + row.count + " use" + (row.count === 1 ? "" : "s") + ", " + inr(row.amount));
    }
  }else{
    lines.push("No coupons used.");
  }
  lines.push("");

  lines.push("REFERRALS");
  lines.push("New referrers: " + c.referrals.newReferrers + " (" + change(c.referrals.newReferrers, p.referrals.newReferrers) + ")");
  lines.push("Sign-ups from referral links: " + c.referrals.referredSignups + ", " + inr(c.referrals.earned) + " earned by referrers");
  lines.push("");

  lines.push("PARTNERS");
  lines.push("New partners: " + c.partners.newPartners);
  lines.push("Reports sold through partners: " + c.partners.reports + ", " + inr(c.partners.reportRevenue) +
    " (commission " + inr(c.partners.commission) + ")");
  lines.push("");

  const t = report.todo;
  if(t.referralPayouts || t.partnerOwedRows){
    lines.push("WAITING ON YOU");
    if(t.referralPayouts){
      lines.push("Referral payout requests: " + t.referralPayouts + ", " + inr(t.referralPayoutAmount) + " — npm run referrals:payouts");
    }
    if(t.partnerOwedRows){
      lines.push("Partner commission owed: " + inr(t.partnerOwed) + " — npm run partners");
    }
  }

  return lines.join("\n").trim() + "\n";
}

/*
  The only thing sent to Claude. Totals and product names, nothing about
  any person. Kept as its own function so the test can check exactly that.
*/
export function summaryForClaude(report){
  const strip = s => ({
    sales: {
      revenue_inr: s.sales.revenue,
      orders: s.sales.orders,
      customers: s.sales.customers,
      direct_transfer_orders: s.sales.manualOrders,
      direct_transfer_revenue_inr: s.sales.manualRevenue,
      by_product: s.sales.bySku.map(r => ({ product: r.key, orders: r.count, revenue_inr: r.amount }))
    },
    coupons: {
      uses: s.coupons.uses,
      discount_inr: s.coupons.discount,
      by_code: s.coupons.byCode.map(r => ({ code: r.key, uses: r.count, discount_inr: r.amount }))
    },
    referrals: {
      new_referrers: s.referrals.newReferrers,
      referred_signups: s.referrals.referredSignups,
      earned_by_referrers_inr: s.referrals.earned
    },
    partners: {
      new_partners: s.partners.newPartners,
      reports_sold: s.partners.reports,
      report_revenue_inr: s.partners.reportRevenue,
      commission_inr: s.partners.commission
    }
  });
  return {
    week: weekLabel(report.week),
    this_week: strip(report.current),
    previous_week: strip(report.previous),
    waiting: {
      referral_payout_requests: report.todo.referralPayouts,
      referral_payout_amount_inr: report.todo.referralPayoutAmount,
      partner_commission_owed_inr: report.todo.partnerOwed
    }
  };
}
