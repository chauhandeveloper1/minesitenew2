// Account deletion from the website: sign in, then ask the server to delete the user's XCoin data.
// The server function (xcoin.request_account_deletion) only ever deletes the signed-in user's own data.

/** Core logic (kept separate so it can be tested without a browser). */
async function deleteAccountFlow(client, email, password, confirmText) {
  if (String(confirmText).trim() !== "DELETE") {
    return { ok: false, message: "Please type DELETE (in capital letters) to confirm." };
  }
  if (!email || !password) {
    return { ok: false, message: "Enter your email and password." };
  }
  const signIn = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (signIn.error) {
    return { ok: false, message: "We could not sign you in. Check your email and password." };
  }
  const del = await client.rpc("request_account_deletion");
  if (del.error) {
    try { await client.auth.signOut(); } catch (_) { /* ignore */ }
    const text = String(del.error.message || "");
    if (text.includes("profile_missing")) {
      return { ok: false, message: "No XCoin data was found for this account. It may already be deleted." };
    }
    if (text.includes("account_banned")) {
      return { ok: false, message: "This account is suspended. Please email support to delete it." };
    }
    return { ok: false, message: "Something went wrong. Please try again, or email support." };
  }
  try { await client.auth.signOut(); } catch (_) { /* the account may already be gone */ }
  return { ok: true, message: "Your account and XCoin data were deleted." };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { deleteAccountFlow };
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    var form = document.getElementById("delete-form");
    if (!form) return;
    var msg = document.getElementById("msg");
    var btn = document.getElementById("go");
    var cfg = window.XCOIN_SITE || {};
    var client = null;
    if (window.supabase && cfg.supabaseUrl) {
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, {
        db: { schema: "xcoin" },
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      msg.className = "";
      msg.textContent = "";
      if (!client) {
        msg.className = "err";
        msg.textContent = "This page could not start. Please email support to delete your account.";
        return;
      }
      btn.disabled = true;
      var result = await deleteAccountFlow(
        client,
        document.getElementById("email").value,
        document.getElementById("password").value,
        document.getElementById("confirm").value
      );
      msg.className = result.ok ? "ok" : "err";
      msg.textContent = result.message;
      btn.disabled = false;
      if (result.ok) form.reset();
    });
  });
}
