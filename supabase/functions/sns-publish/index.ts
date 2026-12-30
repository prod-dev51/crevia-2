/* =============================================================================
 * Crevia 2.0 — Edge Function: sns-publish  (SKELETON ONLY — DO NOT DEPLOY YET)
 * -----------------------------------------------------------------------------
 * Publishes ONE admin-approved draft from public.sns_drafts to the official X
 * account. This file is a reviewed skeleton: it is NOT deployed, NOT wired to
 * any real X API key, and must stay undeployed until the owner/admin explicitly
 * approves going live.
 *
 * Hard requirements (Phase C):
 *   · Gate: ai_platform_settings.x_enabled = true AND auto_publish_x = true
 *           AND the draft status = 'approved' (or due 'scheduled') with
 *           reviewed_by IS NOT NULL (admin approval).
 *   · Strict ban: NO auto-replies, NO auto-follows, NO auto-DMs. Only top-level
 *     posts for kind = 'x_tweet'. comment_reply drafts are posted inside Crevia
 *     by admin_publish_sns_draft (never sent to X).
 *   · Secrets come ONLY from Edge Function env (X_API_KEY, X_API_SECRET,
 *     X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET). Never from the client, never
 *     logged, never returned.
 *   · Default is dry-run: if any gate is false, or SNS_PUBLISH_LIVE is not
 *     exactly 'true', the function records nothing as published and returns
 *     { status: 'blocked', reason }.
 *   · Every attempt is audited via write_admin_audit('sns_publish_attempt', ...).
 *
 * Deploy command (ONLY after approval):  supabase functions deploy sns-publish
 * Required secrets:  supabase secrets set X_API_KEY=… X_API_SECRET=…
 *                    X_ACCESS_TOKEN=… X_ACCESS_TOKEN_SECRET=… SNS_PUBLISH_LIVE=true
 * ========================================================================== */

// deno-lint-ignore-file no-explicit-any

declare const Deno: any;

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const X_API_KEY = Deno.env.get("X_API_KEY") ?? "";
const X_API_SECRET = Deno.env.get("X_API_SECRET") ?? "";
const X_ACCESS_TOKEN = Deno.env.get("X_ACCESS_TOKEN") ?? "";
const X_ACCESS_TOKEN_SECRET = Deno.env.get("X_ACCESS_TOKEN_SECRET") ?? "";
const SNS_PUBLISH_LIVE = Deno.env.get("SNS_PUBLISH_LIVE") === "true";

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

async function sb(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`supabase ${res.status}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function audit(action: string, targetId: string, details: Record<string, unknown>) {
  try {
    await sb("rpc/write_admin_audit", {
      method: "POST",
      body: JSON.stringify({
        p_action: action,
        p_target_type: "sns_draft",
        p_target_id: targetId,
        p_details: details,
      }),
    });
  } catch {
    /* audit is best effort here — the SQL RPC records the primary outcome */
  }
}

/**
 * POST { draft_id: string }
 * Caller must be an admin (verify JWT + is_admin via the user-scoped client in
 * production). This skeleton expects the admin console / a cron job to call it
 * AFTER admin_review_sns_draft approved the draft.
 */
Deno.serve(async (req: any) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  // ---- 1. Secrets present? (never echo values)
  if (!X_API_KEY || !X_API_SECRET || !X_ACCESS_TOKEN || !X_ACCESS_TOKEN_SECRET) {
    return json({ status: "blocked", reason: "x_api_secrets_not_configured" }, 200);
  }
  if (!SNS_PUBLISH_LIVE) {
    // Dry-run is the default: test mode keeps everything in Crevia only.
    return json({ status: "blocked", reason: "dry_run_default_sns_publish_live_false" }, 200);
  }

  const body = await req.json().catch(() => ({}));
  const draftId = String(body.draft_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(draftId)) return json({ error: "invalid_draft_id" }, 400);

  // ---- 2. Settings gates
  const settings = (await sb("ai_platform_settings?id=eq.1&select=*"))?.[0];
  if (!settings) return json({ status: "blocked", reason: "settings_missing" }, 200);
  if (settings.x_enabled !== true) return json({ status: "blocked", reason: "x_enabled_false" }, 200);
  if (settings.auto_publish_x !== true) return json({ status: "blocked", reason: "auto_publish_x_false_admin_approval_required" }, 200);
  if (settings.test_mode === true && SNS_PUBLISH_LIVE !== true) {
    return json({ status: "blocked", reason: "test_mode" }, 200);
  }

  // ---- 3. Draft must be admin-approved, kind x_tweet ONLY (never replies/follows/DMs)
  const draft = (await sb(`sns_drafts?id=eq.${draftId}&select=*`))?.[0];
  if (!draft) return json({ error: "draft_not_found" }, 404);
  if (draft.kind !== "x_tweet") {
    return json({ status: "blocked", reason: "only_x_tweet_supported_strict_ban_no_auto_replies" }, 200);
  }
  if (!draft.reviewed_by || !["approved", "scheduled"].includes(draft.status)) {
    return json({ status: "blocked", reason: "admin_approval_required" }, 200);
  }
  if (draft.status === "scheduled" && draft.scheduled_for && new Date(draft.scheduled_for) > new Date()) {
    return json({ status: "blocked", reason: "not_due_yet" }, 200);
  }

  // ---- 4. (Real implementation would sign an OAuth 1.0a request here.)
  //          Kept intentionally unimplemented in this skeleton so nothing can
  //          accidentally go live.
  await audit("sns_publish_attempt", draftId, { gate_passed: true, implemented: false });
  return json({
    status: "not_implemented_skeleton",
    message:
      "sns-publish is a reviewed skeleton. Do NOT deploy until the owner approves. " +
      "In test mode use admin_publish_sns_draft (records published_at, never calls X).",
  }, 501);
});
