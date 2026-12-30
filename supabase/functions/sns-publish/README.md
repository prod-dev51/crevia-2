# sns-publish — Edge Function **SKELETON ONLY**

## DO NOT DEPLOY until the admin/owner explicitly approves

This folder is a reviewed skeleton for a future official X (Twitter) publisher.
**Nothing in Phase C deploys it, calls it, or needs it.** In test mode, "publishing" an approved X draft is handled server-side by `public.admin_publish_sns_draft(id)`, which only records `published_at` + `meta.test_mode = true` and **never** performs a real X call.

## What it will do (once approved, in a later phase)

- Publish **one** admin-approved `sns_drafts` row with `kind = 'x_tweet'` to the official `@crevibot` X account.
- Gates (all must be true):
  1. `ai_platform_settings.x_enabled = true`
  2. `ai_platform_settings.auto_publish_x = true`
  3. draft `reviewed_by IS NOT NULL` and `status IN ('approved','scheduled')` (due)
  4. env `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_TOKEN_SECRET` present, and `SNS_PUBLISH_LIVE=true`
- Default is dry-run: missing any gate → `{ status: 'blocked', reason }`, nothing published.
- Every attempt writes `admin_audit_logs` (`sns_publish_attempt`).

## Strict ban (non-negotiable)

- **No auto-replies** to other accounts — `comment_reply` drafts are posted inside Crevia by `admin_publish_sns_draft` and are never sent to X.
- **No auto-follows.**
- **No auto-DMs.**
- Nothing is ever posted without explicit admin approval of that draft.

## Secrets (Edge Function env only — never in `config.js`, never in the browser)

```
supabase secrets set X_API_KEY=… X_API_SECRET=… X_ACCESS_TOKEN=… X_ACCESS_TOKEN_SECRET=… SNS_PUBLISH_LIVE=true
supabase functions deploy sns-publish   # only after approval
```

The current `index.ts` deliberately ends in `501 not_implemented_skeleton` even when every gate passes, so it cannot send anything by accident.
