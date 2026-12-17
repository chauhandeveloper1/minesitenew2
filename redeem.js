// Payout requests on the website. All rules are checked again on the server; this page only guides the user.

const REASON_TEXT = {
  closed: "Reward payouts are not open yet. Please check back later.",
  level: "You need a higher level to request a payout.",
  account_age: "Your account is too new. Please try again after a few days.",
  email_not_verified: "Please confirm your email address first.",
  device_not_registered: "Open the app once on your phone and sign in, then come back.",
  balance_too_low: "You do not have enough XCoins for the smallest payout yet.",
  request_open: "You already have a payout request in progress.",
};

const ERROR_TEXT = {
  redeem_closed: "Reward payouts are not open yet.",
  redeem_level: "You need a higher level to request a payout.",
  redeem_account_young: "Your account is too new for a payout. Please try again later.",
  redeem_email_not_verified: "Please confirm your email address first.",
  redeem_request_open: "You already have a payout request in progress.",
  redeem_below_min: "The amount is below the smallest payout.",
  redeem_above_max: "The amount is above the largest single payout.",
  redeem_balance: "You do not have enough XCoins for this amount.",
  bad_payout_id: "That UPI ID does not look right. Example: name@bank",
  payout_id_in_use: "This UPI ID is already used by another account.",
  payout_id_locked: "Your account already has a different UPI ID. Contact support to change it.",
  device_not_registered: "Open the app once on your phone and sign in, then come back.",
  account_banned: "This account is suspended. Please contact support.",
  redeem_cannot_cancel: "This request can no longer be cancelled.",
  redeem_not_found: "Request not found.",
};

function friendlyError(message) {
  const text = String(message || "");
  for (const key of Object.keys(ERROR_TEXT)) if (text.includes(key)) return ERROR_TEXT[key];
  return "Something went wrong. Please try again, or email support.";
}

function reasonLines(reasons) {
  return (reasons || []).map((r) => REASON_TEXT[r] || "You cannot request a payout right now.");
}

/** Coins needed for an amount in rupees (rounded to a whole number). */
function coinsFor(rupees, rate) {
  return Math.round(Number(rupees) * Number(rate));
}

function parseRupees(text) {
  const value = Number(String(text).replace(/[^0-9.]/g, ""));
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : NaN;
}

async function loadInfo(client) {
  const res = await client.rpc("get_redeem_info");
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, info: res.data };
}

async function submitRedeem(client, info, rupeesText, upi) {
  const rupees = parseRupees(rupeesText);
  if (!(rupees > 0)) return { ok: false, message: "Enter the amount in rupees." };
  if (rupees < info.min_rupees) return { ok: false, message: "The smallest payout is ₹" + info.min_rupees + "." };
  if (rupees > info.max_rupees) return { ok: false, message: "The largest single payout is ₹" + info.max_rupees + "." };
  const coins = coinsFor(rupees, info.coins_per_rupee);
  if (coins > Number(info.balance)) return { ok: false, message: ERROR_TEXT.redeem_balance };
  const res = await client.rpc("request_redemption", { p_coins: coins, p_upi: String(upi || "").trim() });
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, message: "Request sent for ₹" + rupees + ". We will check it and pay by UPI.", data: res.data };
}

async function cancelRequest(client, id) {
  const res = await client.rpc("cancel_redemption", { p_id: id });
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, message: "Request cancelled. Your XCoins were returned." };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { friendlyError, reasonLines, coinsFor, parseRupees, loadInfo, submitRedeem, cancelRequest };
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    var $ = function (id) { return document.getElementById(id); };
    var cfg = window.XCOIN_SITE || {};
    var msg = $("msg");
    var info = null;
    var client = window.supabase && cfg.supabaseUrl
      ? window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, { db: { schema: "xcoin" }, auth: { persistSession: true } })
      : null;

    function say(ok, text) { msg.className = ok ? "ok" : "err"; msg.textContent = text; }
    function esc(t) { var d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; }
    function fmt(n) { return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }

    async function refresh() {
      var r = await loadInfo(client);
      if (!r.ok) { say(false, r.message); return; }
      info = r.info;
      $("login-card").style.display = "none";
      $("panel").style.display = "block";
      $("balance").textContent = fmt(info.balance);
      $("level").textContent = info.level;
      $("rate").textContent = info.enabled
        ? fmt(info.coins_per_rupee) + " XCoins = ₹1. Payouts from ₹" + info.min_rupees + " to ₹" + info.max_rupees + "."
        : "";
      $("reasons").innerHTML = reasonLines(info.reasons).map(function (t) { return '<p class="note">' + esc(t) + "</p>"; }).join("");
      $("form-card").style.display = info.eligible ? "block" : "none";
      if (info.payout_id) $("upi").value = info.payout_id;
      var rows = info.history || [];
      $("history").innerHTML = rows.length === 0 ? '<p class="muted">Nothing yet.</p>' :
        "<table style='width:100%'><tr><th align=left>Date</th><th align=left>Amount</th><th align=left>Status</th><th></th></tr>" +
        rows.map(function (h) {
          return "<tr><td>" + esc(new Date(h.created_at).toLocaleDateString("en-IN")) + "</td><td>₹" + esc(fmt(h.rupees)) + "</td><td>" + esc(h.status) +
            (h.payment_ref ? " (ref " + esc(h.payment_ref) + ")" : "") + (h.admin_note && h.status === "rejected" ? " – " + esc(h.admin_note) : "") + "</td><td>" +
            (h.status === "pending" ? '<button class="btn" data-cancel="' + esc(h.id) + '">Cancel</button>' : "") + "</td></tr>";
        }).join("") + "</table>";
    }

    $("login-form").addEventListener("submit", async function (e) {
      e.preventDefault(); msg.className = "";
      if (!client) { say(false, "This page could not start. Please email support."); return; }
      var res = await client.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
      if (res.error) { say(false, "We could not sign you in. Check your email and password."); return; }
      await refresh();
    });
    $("rupees").addEventListener("input", function () {
      var rupees = parseRupees($("rupees").value);
      $("coins-needed").textContent = info && rupees > 0 ? "That is " + fmt(coinsFor(rupees, info.coins_per_rupee)) + " XCoins." : "";
    });
    $("redeem-form").addEventListener("submit", async function (e) {
      e.preventDefault(); msg.className = ""; $("redeem-go").disabled = true;
      var r = await submitRedeem(client, info, $("rupees").value, $("upi").value);
      say(r.ok, r.message); $("redeem-go").disabled = false;
      if (r.ok) { $("rupees").value = ""; await refresh(); }
    });
    $("history").addEventListener("click", async function (e) {
      var id = e.target && e.target.getAttribute && e.target.getAttribute("data-cancel");
      if (!id) return;
      var r = await cancelRequest(client, id); say(r.ok, r.message); await refresh();
    });
    $("logout").addEventListener("click", async function () {
      await client.auth.signOut(); location.reload();
    });
    if (client) client.auth.getSession().then(function (s) { if (s.data && s.data.session) refresh(); });
  });
}
