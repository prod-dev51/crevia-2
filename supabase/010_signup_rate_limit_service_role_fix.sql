-- =============================================================================
-- Crevia 2.0 — 010 · Fix: let the signup-ip-check Edge Function (service_role)
-- call public.record_ip_rate_limit(), and keep it off the member API surface.
-- -----------------------------------------------------------------------------
-- File:   supabase/010_signup_rate_limit_service_role_fix.sql
-- Target: The Crevia 2.0 Supabase project ONLY (never Crevia v1.0).
-- Apply:  AFTER 000 → 001 → ... → 009. Idempotent; safe to run again.
--
-- Root cause it fixes (2026-12-31):
--   The Edge Function `signup-ip-check` calls record_ip_rate_limit() with its
--   service-role client — the only DB call that function makes as service_role.
--   000 revoked PUBLIC execute on every public function and re-granted it only
--   to `authenticated`, so the live DB answered
--     "permission denied for function record_ip_rate_limit"  (PostgREST 403)
--   and the Edge Function returned 503 { error: "rate_limit_unavailable" }.
--
-- Least-privilege fix:
--   · GRANT EXECUTE on this single function to service_role — exactly what the
--     Edge Function needs. The function is SECURITY DEFINER, owned by postgres
--     with a locked search_path, so service_role needs no table grants: the
--     insert into public.ip_rate_limits still runs as the function owner.
--   · REVOKE EXECUTE from authenticated / anon — no member-facing code calls
--     this RPC (only the server-side Edge Function does), so members must not
--     be able to invoke the limiter directly through PostgREST.
--   · No security control is weakened: hashed-IP rate limiting (5 requests per
--     hour per IP hash), RLS policies and every other grant stay as they are.
-- =============================================================================

revoke all on function public.record_ip_rate_limit(text, text, integer, integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.record_ip_rate_limit(text, text, integer, integer) to service_role';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on function public.record_ip_rate_limit(text, text, integer, integer) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function public.record_ip_rate_limit(text, text, integer, integer) from anon';
  end if;
end $$;

comment on function public.record_ip_rate_limit(text, text, integer, integer) is
  'Hashed-IP rate limiter (HMAC hash only, never a raw IP). EXECUTE: service_role only — called by the signup-ip-check Edge Function. SECURITY DEFINER, search_path locked.';
