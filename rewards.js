// Rewards page: a catalog of reward cards. All rules are checked again by the server; this page only shows and guides.

var STATE_INFO = {
  available: { label: "Available" }, out_of_stock: { label: "Out of stock" }, discontinued: { label: "Discontinued" },
  coming_soon: { label: "Coming soon" }, ended: { label: "Ended" },
};

var ERROR_TEXT = {
  redeem_closed: "Rewards are not open yet.",
  reward_not_found: "This reward is no longer listed.",
  reward_out_of_stock: "Sorry, this reward is out of stock.",
  reward_discontinued: "This reward has been discontinued.",
  reward_coming_soon: "This reward is not available yet.",
  reward_ended: "This reward has ended.",
  redeem_too_many_open: "You have too many requests waiting. Please wait until they are finished.",
  reward_not_eligible: "You do not meet all the conditions for this reward yet.",
  bad_input: "Please check the details you entered.",
  payout_id_in_use: "This UPI ID is already used by another account.",
  payout_id_locked: "Your account already has a different UPI ID. Contact support to change it.",
  device_not_registered: "Open the app once on your phone and sign in, then come back.",
  account_banned: "This account is suspended. Please contact support.",
  redeem_cannot_cancel: "This request can no longer be cancelled.",
  redeem_not_found: "Request not found.",
};

function friendlyError(message) {
  var text = String(message || "");
  var keys = Object.keys(ERROR_TEXT);
  for (var i = 0; i < keys.length; i++) if (text.indexOf(keys[i]) !== -1) return ERROR_TEXT[keys[i]];
  return "Something went wrong. Please try again, or email support.";
}

function stateLabel(state) { return (STATE_INFO[state] || STATE_INFO.available).label; }

function stockText(card) {
  if (card.stock_total === null || card.stock_total === undefined) return "";
  var left = Number(card.stock_left || 0);
  return left > 0 ? left + " left" : "No stock left";
}

function progressPct(balance, cost) {
  var c = Number(cost);
  if (!(c > 0)) return 0;
  return Math.max(0, Math.min(100, Math.floor((Number(balance) / c) * 100)));
}

function ctaFor(card, data) {
  if (!data.enabled) return { text: "Rewards are not open yet", disabled: true };
  if (card.state !== "available") return { text: stateLabel(card.state), disabled: true };
  if (card.eligible) return { text: "Redeem", disabled: false };
  if (Number(data.open_requests) >= Number(data.max_open_requests)) return { text: "Too many requests open", disabled: true };
  return { text: "Not eligible yet", disabled: true };
}

function checkLine(check) {
  var text = check.label;
  if (!check.ok && check.have !== undefined && check.have !== null && check.key !== "coins") text += " (you: " + check.have + ")";
  if (!check.ok && check.key === "coins") text += " (you have " + Number(check.have).toLocaleString("en-IN") + ")";
  return text;
}

function categories(cards) {
  var seen = {};
  cards.forEach(function (c) { if (c.category) seen[c.category] = true; });
  return Object.keys(seen).sort();
}

function filterCards(cards, f) {
  var q = String(f.search || "").trim().toLowerCase();
  return cards.filter(function (c) {
    if (f.category && c.category !== f.category) return false;
    if (f.onlyAvailable && c.state !== "available") return false;
    if (q && (c.title + " " + c.short_description + " " + c.value_text).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

function safeUrl(u) { return /^https?:\/\//i.test(String(u || "")) ? String(u) : ""; }

async function loadRewards(client) {
  var res = await client.rpc("get_rewards");
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, data: res.data };
}

async function submitReward(client, card, input) {
  var value = String(input || "").trim();
  if (card.input_type && card.input_type !== "none" && !value) return { ok: false, message: "Please fill in: " + (card.input_label || "the details") + "." };
  var res = await client.rpc("request_reward", { p_reward: card.id, p_input: value });
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, message: "Request sent for " + card.title + ". We will check it and let you know." };
}

async function cancelRequest(client, id) {
  var res = await client.rpc("cancel_redemption", { p_id: id });
  if (res.error) return { ok: false, message: friendlyError(res.error.message) };
  return { ok: true, message: "Request cancelled. Your XCoins were returned." };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { friendlyError, stateLabel, stockText, progressPct, ctaFor, checkLine, categories, filterCards, safeUrl, loadRewards, submitReward, cancelRequest };
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    var $ = function (id) { return document.getElementById(id); };
    var cfg = window.XCOIN_SITE || {};
    var client = window.supabase && cfg.supabaseUrl
      ? window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, { db: { schema: "xcoin" }, auth: { persistSession: true } }) : null;
    var data = null;
    var filter = { category: "", onlyAvailable: false, search: "" };

    function esc(t) { var d = document.createElement("div"); d.textContent = t == null ? "" : String(t); return d.innerHTML; }
    function fmt(n) { return Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }); }
    function say(ok, text) { var m = $("msg"); m.className = ok ? "ok" : "err"; m.textContent = text; window.scrollTo({ top: 0, behavior: "smooth" }); }

    function renderFilters() {
      var cats = categories(data.rewards);
      var html = '<input type="text" id="search" placeholder="Search rewards" value="' + esc(filter.search) + '">';
      html += '<button class="chip2' + (filter.category === "" ? " on" : "") + '" data-cat="">All</button>';
      cats.forEach(function (c) { html += '<button class="chip2' + (filter.category === c ? " on" : "") + '" data-cat="' + esc(c) + '">' + esc(c) + "</button>"; });
      html += '<button class="chip2' + (filter.onlyAvailable ? " on" : "") + '" id="only-av">Only available</button>';
      $("filters").innerHTML = html;
    }

    function renderCards() {
      var cards = filterCards(data.rewards, filter);
      $("no-cards").style.display = cards.length ? "none" : "block";
      $("cards").innerHTML = cards.map(function (c) {
        var cta = ctaFor(c, data);
        var steps = String(c.guide || "").split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
        var img = safeUrl(c.image_url);
        var how = "";
        if (c.details || steps.length || c.criteria_text || c.warning) {
          how = '<details class="how"><summary>How it works</summary>' + (c.details ? "<p>" + esc(c.details) + "</p>" : "") +
            (steps.length ? "<ol>" + steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>" : "") +
            (c.criteria_text ? '<p><b>Also needed:</b> ' + esc(c.criteria_text) + "</p>" : "") +
            (c.warning ? '<div class="note">' + esc(c.warning) + "</div>" : "") + "</details>";
        }
        return '<div class="rcard"><div class="img">' + (img ? '<img src="' + esc(img) + '" alt="">' : '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C9 8 7 7 7 5s3-3 5 3c2-6 5-5 5-3s-2 3-5 3"/></svg>') +
          '<span class="badge2 ' + esc(c.state) + '">' + esc(stateLabel(c.state)) + "</span>" + (stockText(c) ? '<span class="left">' + esc(stockText(c)) + "</span>" : "") + '</div><div class="body">' +
          '<small class="muted">' + esc(c.category || "") + "</small><h3>" + esc(c.title) + "</h3><div>" + esc(c.value_text) + " " + esc(c.short_description) + "</div>" +
          '<div class="price"><i class="xc">×</i>' + fmt(c.cost_coins) + " XC<small>" + progressPct(data.balance, c.cost_coins) + '%</small></div><div class="bar"><i style="width:' + progressPct(data.balance, c.cost_coins) + '%"></i></div>' +
          '<ul class="checks">' + (c.checks || []).map(function (k) { return '<li class="' + (k.ok ? "ok" : "no") + '">' + (k.ok ? "Done: " : "Pending: ") + esc(checkLine(k)) + "</li>"; }).join("") + "</ul>" +
          how + '<div class="cta"><button class="btn" data-redeem="' + esc(c.id) + '"' + (cta.disabled ? " disabled" : "") + ">" + esc(cta.text) + "</button></div></div></div>";
      }).join("");
    }

    function renderHistory() {
      var rows = data.history || [];
      $("history").innerHTML = rows.length === 0 ? '<p class="muted">You have not requested anything yet.</p>' :
        '<table class="reqtable"><tr><th>Date</th><th>Reward</th><th>Status</th><th></th></tr>' + rows.map(function (h) {
          return "<tr><td>" + esc(new Date(h.created_at).toLocaleDateString("en-IN")) + "</td><td>" + esc(h.reward_title || "Reward") + "<br><span class='muted'>" + fmt(h.coins) + " XC</span></td><td>" +
            esc(h.status === "paid" ? "delivered" : h.status) + (h.payment_ref ? "<br><span class='muted'>ref " + esc(h.payment_ref) + "</span>" : "") +
            (h.status === "rejected" && h.admin_note ? "<br><span class='muted'>" + esc(h.admin_note) + "</span>" : "") + "</td><td>" +
            (h.status === "pending" ? '<button class="btn" data-cancel="' + esc(h.id) + '" style="margin:0;padding:6px 12px">Cancel</button>' : "") + "</td></tr>";
        }).join("") + "</table>";
    }

    async function refresh() {
      var r = await loadRewards(client);
      if (!r.ok) { say(false, r.message); return false; }
      data = r.data;
      $("login-view").style.display = "none"; $("app-view").style.display = "block";
      $("who").textContent = data.name; $("balance").textContent = fmt(data.balance); $("level").textContent = data.level;
      $("closed-note").style.display = data.enabled ? "none" : "block";
      $("open-count").textContent = data.open_requests + " of " + data.max_open_requests + " requests open";
      var next = data.rewards.filter(function (c) { return c.state === "available" && Number(c.cost_coins) > Number(data.balance); }).sort(function (a, b) { return a.cost_coins - b.cost_coins; })[0];
      $("goal").innerHTML = next ? "Next goal<br><b>" + esc(next.title) + '</b><div class="bar"><i style="width:' + progressPct(data.balance, next.cost_coins) + '%"></i></div>' + fmt(next.cost_coins - data.balance) + " XCoins to go" : "";
      renderFilters(); renderCards(); renderHistory();
      return true;
    }

    function openModal(card) {
      var needs = card.input_type && card.input_type !== "none";
      $("modal-box").innerHTML = "<h3>Redeem " + esc(card.title) + "</h3><p>This uses <b>" + fmt(card.cost_coins) + " XCoins</b>. They are held now and returned if the request is rejected or cancelled.</p>" +
        (card.warning ? '<div class="note">' + esc(card.warning) + "</div>" : "") +
        (needs ? '<label for="m-input">' + esc(card.input_label || "Details") + '</label><input id="m-input" type="text" autocomplete="off">' : "") +
        '<div style="display:flex;gap:10px;margin-top:10px"><button class="btn" id="m-go">Confirm</button><button class="btn" id="m-cancel" style="background:#fff;color:#0b1530;border:1px solid #dfe5f0">Cancel</button></div>';
      $("modal").className = "modal-back show";
      $("m-cancel").onclick = function () { $("modal").className = "modal-back"; };
      $("m-go").onclick = async function () {
        $("m-go").disabled = true;
        var r = await submitReward(client, card, needs ? $("m-input").value : "");
        $("modal").className = "modal-back"; say(r.ok, r.message);
        await refresh();
      };
    }

    $("login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!client) { say(false, "This page could not start. Please email support."); return; }
      var res = await client.auth.signInWithPassword({ email: $("email").value.trim(), password: $("password").value });
      if (res.error) { say(false, "We could not sign you in. Check your email and password."); return; }
      $("msg").className = ""; await refresh();
    });
    $("filters").addEventListener("click", function (e) {
      var t = e.target; if (!data || !t || !t.getAttribute) return;
      if (t.id === "only-av") { filter.onlyAvailable = !filter.onlyAvailable; renderFilters(); renderCards(); return; }
      if (t.hasAttribute("data-cat")) { filter.category = t.getAttribute("data-cat"); renderFilters(); renderCards(); }
    });
    $("filters").addEventListener("input", function (e) { if (data && e.target && e.target.id === "search") { filter.search = e.target.value; renderCards(); } });
    $("cards").addEventListener("click", function (e) {
      var id = e.target && e.target.getAttribute && e.target.getAttribute("data-redeem"); if (!id || !data) return;
      var card = data.rewards.filter(function (c) { return c.id === id; })[0]; if (card) openModal(card);
    });
    $("history").addEventListener("click", async function (e) {
      var id = e.target && e.target.getAttribute && e.target.getAttribute("data-cancel"); if (!id) return;
      var r = await cancelRequest(client, id); say(r.ok, r.message); await refresh();
    });
    $("tab-rewards").onclick = function () { $("view-rewards").style.display = "block"; $("view-requests").style.display = "none"; $("tab-rewards").className = "tab on"; $("tab-requests").className = "tab"; };
    $("tab-requests").onclick = function () { $("view-rewards").style.display = "none"; $("view-requests").style.display = "block"; $("tab-requests").className = "tab on"; $("tab-rewards").className = "tab"; };
    $("logout").onclick = async function () { await client.auth.signOut(); location.reload(); };
    if (client) client.auth.getSession().then(function (s) { if (s.data && s.data.session) refresh(); });
  });
}
