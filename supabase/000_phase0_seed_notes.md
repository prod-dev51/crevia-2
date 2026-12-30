# Phase 0 Seed Notes — Bootstrapping the First Admin Safely

This file explains how to promote the very first admin account in the **new Crevia 2.0 Supabase project** without ever committing a real user UUID, email address, or secret to git.

> **Never run these steps on the Crevia v1.0 project `dumddjhezpnkusrbvrzy`.**
> Work only inside the new Crevia 2.0 project's **SQL Editor**.

---

## 1. What the migration seeds automatically

`000_phase0_schema.sql` seeds only non-sensitive defaults:

- one `public.platform_settings` row (`id = 1`) with the locked beta limits
- two `public.plans` rows: `free` (50 MB quota, 20 MB video, ads on) and `plus` (500 MB, 50 MB, ads off, themes + analytics on, placeholder price 500 cents)

Re-running the migration never overwrites admin-edited values (`ON CONFLICT DO NOTHING`).

---

## 2. Create (or identify) your own auth user

1. Open the new Crevia 2.0 project → **Authentication → Users**.
2. Create your admin login:
   - either click **Add user → Create new user** (enter your admin email + a strong password, and tick *Auto Confirm User*), or
   - sign up once through the app after Phase 2.
3. In the Users table, copy the **UID** of your admin user (a UUID like `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).
   - `handle_new_user()` (trigger on `auth.users`) automatically creates a matching `public.profiles` row with `status = 'pending'`, `role = 'user'`, `plan_code = 'free'`.
   - If the trigger was skipped during migration (NOTICE: insufficient privilege), create the profile first:

```sql
insert into public.profiles (id, email, display_name, status, role, plan_code)
select id, coalesce(email, ''), 'Crevia Admin', 'pending', 'user', 'free'
from auth.users
where id = '<YOUR_ADMIN_AUTH_UUID>'::uuid
on conflict (id) do nothing;
```

---

## 3. Promote your user to admin (run locally, do not commit the filled-in SQL)

In the **Crevia 2.0** SQL Editor, replace the placeholder **locally** and run:

```sql
-- Replace <YOUR_ADMIN_AUTH_UUID> with the UID copied from Authentication → Users.
-- Do NOT save this filled-in snippet into the repository or screenshots.
update public.profiles
   set role = 'admin',
       status = 'active',
       handle = coalesce(handle, 'admin'),
       display_name = coalesce(nullif(display_name, ''), 'Crevia Admin')
 where id = '<YOUR_ADMIN_AUTH_UUID>'::uuid;

-- Verify (should return 1 row with role = admin, status = active)
select id, handle, role, status, plan_code
from public.profiles
where role = 'admin';
```

Notes:

- The admin does **not** count toward `platform_settings.max_beta_members` (the cap counts `status = 'active' and role = 'user'`), so all 10 beta seats remain available.
- The beta cap trigger only fires when a **non-admin** profile becomes active, so promoting the admin is never blocked by the cap.
- The SQL Editor runs as a privileged role, so RLS and the profile-protection trigger allow this update. Admin activity afterwards (approvals, plan edits, settings changes) is recorded in `public.admin_audit_logs` with `auth.uid()` as the actor.

---

## 4. Optional: verify the auth → profile trigger exists

The migration tries to create a trigger on `auth.users` that calls `public.handle_new_user()`:

```sql
select tgname
from pg_trigger
where tgrelid = 'auth.users'::regclass
  and tgname = 'on_auth_user_created';
```

If the query returns no rows (the SQL editor lacked permission during migration), create it once in the SQL Editor:

```sql
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();
```

If even that is not permitted with your project role, ask Supabase support or fall back to the manual `insert into public.profiles ...` snippet in §2 whenever a user signs up.

---

## 5. Safety checklist

- [ ] The UUID was typed only into the SQL Editor and is **not** in `README.md`, docs, commits, or screenshots.
- [ ] The query ran in the **new** Crevia 2.0 project (ref ≠ `dumddjhezpnkusrbvrzy`).
- [ ] `select count(*) from public.profiles where role = 'admin' and status = 'active'` returns `1`.
- [ ] `select billing_enabled from public.platform_settings where id = 1` returns `false`.
- [ ] `select max_beta_members, per_account_quota_bytes, max_video_bytes from public.platform_settings where id = 1` returns `10 | 52428800 | 20971520`.
- [ ] `select code, per_account_quota_bytes, max_video_bytes from public.plans order by sort_order` returns `free | 52428800 | 20971520` and `plus | 524288000 | 52428800`.
