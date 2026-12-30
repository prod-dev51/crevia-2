-- =============================================================================
-- Crevia 2.0 — Phase 0 Schema (Isolated Setup & Architecture/Schema Scaffold)
-- =============================================================================
-- File:    supabase/000_phase0_schema.sql
-- Target:  A NEW, SEPARATE Supabase Free project (never Crevia v1.0's project).
-- Rules:   Free tier only. Billing is DISABLED during beta (billing_enabled=false).
--          No secrets, no real UUIDs, no API keys are stored in this file.
--
-- This migration is idempotent: it can be run repeatedly without error, and
-- re-running it NEVER overwrites admin-edited settings or plans (seed rows use
-- ON CONFLICT DO NOTHING).
--
-- Contents
--   1.  Tables          (platform_settings, plans, profiles, subscriptions, ...)
--   2.  Indexes
--   3.  Helper functions (is_admin, has_active_blog, storage, plan entitlements)
--   4.  Upload guard     (quota, video size, global 80% warn / 90% block, beta cap)
--   5.  Notification / email adapter hooks (in-app inbox fallback)
--   6.  RPC functions    (signup approval, plan admin, analytics, ...)
--   7.  Views            (effective_user_entitlements, media_usage_summary, ...)
--   8.  Seed data        (single platform_settings row + free/plus plans)
--   9.  Row Level Security policies (strict, every table)
--  10.  Grants / revokes
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. TABLES
-- -----------------------------------------------------------------------------

-- 1.1 Platform-wide settings (single row, id = 1). Editable by admins only.
create table if not exists public.platform_settings (
  id                         smallint primary key default 1 check (id = 1),
  platform_name              text not null default 'Crevia 2.0',
  max_beta_members           integer not null default 10  check (max_beta_members >= 0),
  -- Fallback defaults (authoritative per-plan limits live in public.plans).
  per_account_quota_bytes    bigint  not null default 52428800  check (per_account_quota_bytes > 0),
  max_video_bytes            bigint  not null default 20971520  check (max_video_bytes > 0),
  max_images_per_post        integer not null default 5   check (max_images_per_post >= 0),
  max_accounts_per_person    integer not null default 3   check (max_accounts_per_person >= 1),
  storage_warn_ratio         numeric(5,4) not null default 0.8000 check (storage_warn_ratio > 0 and storage_warn_ratio <= 1),
  storage_block_ratio        numeric(5,4) not null default 0.9000 check (storage_block_ratio > 0 and storage_block_ratio <= 1),
  uploads_locked             boolean not null default false,
  global_free_storage_bytes  bigint  not null default 1073741824 check (global_free_storage_bytes > 0), -- 1 GiB free tier
  email_notifications_enabled boolean not null default false,
  billing_enabled            boolean not null default false,   -- real payments are strictly OFF in beta
  signup_open                boolean not null default true,
  updated_at                 timestamptz not null default now(),
  updated_by                 uuid references auth.users(id) on delete set null,
  constraint platform_settings_ratio_order check (storage_warn_ratio <= storage_block_ratio)
);

-- 1.2 Plans / tiers. Admin-editable; zero hardcoded limits in application code.
create table if not exists public.plans (
  code                       text primary key check (code ~ '^[a-z0-9_]{2,24}$'),
  display_name               text not null,
  description                text,
  is_active                  boolean not null default true,
  sort_order                 integer not null default 0,
  monthly_price_usd_cents    integer not null default 0 check (monthly_price_usd_cents >= 0),
  yearly_price_usd_cents     integer check (yearly_price_usd_cents is null or yearly_price_usd_cents >= 0),
  per_account_quota_bytes    bigint not null check (per_account_quota_bytes > 0),
  max_video_bytes            bigint not null check (max_video_bytes > 0),
  max_images_per_post        integer not null default 5 check (max_images_per_post >= 0),
  custom_themes_enabled      boolean not null default false,
  advanced_analytics_enabled boolean not null default false,
  ads_enabled                boolean not null default true,
  features_json              jsonb not null default '{}'::jsonb,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

-- 1.3 Profiles (1:1 with auth.users). Approval-gated: default status = 'pending'.
create table if not exists public.profiles (
  id             uuid primary key references auth.users(id) on delete cascade,
  email          text not null default '',
  handle         text unique check (handle is null or handle ~ '^[a-z0-9_]{3,24}$'),
  display_name   text not null default '',
  avatar_url     text,
  bio            text check (bio is null or char_length(bio) <= 500),
  role           text not null default 'user' check (role in ('user','admin')),
  status         text not null default 'pending' check (status in ('pending','active','suspended','banned','deleted')),
  plan_code      text not null default 'free' references public.plans(code),
  language_code  text not null default 'en',
  is_searchable  boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  last_seen_at   timestamptz
);

-- 1.4 Subscriptions (skeleton for future Paddle / Polar / Creem / manual grants).
create table if not exists public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references public.profiles(id) on delete cascade,
  plan_code                text not null references public.plans(code),
  provider                 text not null default 'none' check (provider in ('none','paddle','polar','creem','manual_admin')),
  provider_customer_id     text,
  provider_subscription_id text,
  status                   text not null default 'active' check (status in ('active','trialing','past_due','canceled','paused','expired','refunded')),
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  grace_period_ends_at     timestamptz,
  cancel_at_period_end     boolean not null default false,
  downgraded_at            timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint subscriptions_provider_sub_unique unique (provider, provider_subscription_id)
);

-- 1.5 Billing webhook event log (idempotent by provider + provider_event_id).
create table if not exists public.billing_events (
  id                 uuid primary key default gen_random_uuid(),
  provider           text not null check (provider in ('paddle','polar','creem','manual_admin','none')),
  provider_event_id  text not null,
  event_type         text not null,
  payload_json       jsonb not null default '{}'::jsonb,
  status             text not null default 'received' check (status in ('received','processing','processed','failed','ignored')),
  error_message      text,
  processed_at       timestamptz,
  created_at         timestamptz not null default now(),
  constraint billing_events_provider_event_unique unique (provider, provider_event_id)
);

-- 1.6 Signup requests (approval queue). IP is stored ONLY as an HMAC hash.
create table if not exists public.signup_requests (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references public.profiles(id) on delete cascade,
  email                   text not null,
  requested_handle        text check (requested_handle is null or requested_handle ~ '^[a-z0-9_]{3,24}$'),
  display_name            text,
  reason                  text check (reason is null or char_length(reason) <= 1000),
  status                  text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  ip_hash                 text check (ip_hash is null or char_length(ip_hash) >= 16),
  ip_duplicate_flag       boolean not null default false,
  ip_related_request_count integer not null default 0 check (ip_related_request_count >= 0),
  ip_over_account_limit   boolean not null default false,
  ip_exception_approved   boolean not null default false,
  ip_exception_note       text,
  admin_note              text,
  reviewed_by             uuid references public.profiles(id) on delete set null,
  reviewed_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- 1.7 Blogs (1 per account — enforced by UNIQUE(owner_id)).
create table if not exists public.blogs (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null unique references public.profiles(id) on delete cascade,
  name               text not null check (char_length(name) between 1 and 80),
  slug               text not null unique check (slug ~ '^[a-z0-9-]{3,32}$'),
  tagline            text check (tagline is null or char_length(tagline) <= 160),
  description        text check (description is null or char_length(description) <= 1000),
  cover_url          text,
  theme_key          text not null default 'mint',   -- saved preference, preserved across downgrades
  default_language   text not null default 'en',
  is_public          boolean not null default true,
  is_suspended       boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 1.8 Posts
create table if not exists public.posts (
  id                 uuid primary key default gen_random_uuid(),
  blog_id            uuid not null references public.blogs(id) on delete cascade,
  author_id          uuid not null references public.profiles(id) on delete cascade,
  title              text not null check (char_length(title) between 1 and 200),
  slug               text check (slug is null or slug ~ '^[a-z0-9-]{1,120}$'),
  content            text not null default '',
  excerpt            text check (excerpt is null or char_length(excerpt) <= 500),
  cover_url          text,
  category           text not null default 'free_talk' check (category in ('daily_life','development','novel','art','game','free_talk','other')),
  language           text not null default 'en' check (language ~ '^[a-z]{2}(-[A-Za-z]{2,4})?$'),
  external_links_json jsonb not null default '[]'::jsonb,
  status             text not null default 'draft' check (status in ('draft','published','archived','hidden')),
  visibility         text not null default 'public' check (visibility in ('public','followers','private')),
  view_count         bigint not null default 0 check (view_count >= 0),
  like_count         integer not null default 0 check (like_count >= 0),
  comment_count      integer not null default 0 check (comment_count >= 0),
  published_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 1.9 Media uploads (attachment usage ledger; drives quota + free-tier guardrails).
create table if not exists public.media_uploads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  post_id       uuid references public.posts(id) on delete set null,
  blog_id       uuid references public.blogs(id) on delete set null,
  bucket        text not null default 'crevia2-media',
  storage_path  text not null,
  file_name     text,
  mime_type     text not null,
  kind          text not null default 'image' check (kind in ('image','video','other')),
  size_bytes    bigint not null check (size_bytes > 0),
  is_deleted    boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (bucket, storage_path)
);

-- 1.10 Comments
create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.posts(id) on delete cascade,
  author_id   uuid not null references public.profiles(id) on delete cascade,
  parent_id   uuid references public.comments(id) on delete cascade,
  content     text not null check (char_length(content) between 1 and 2000),
  is_hidden   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 1.11 Likes / bookmarks / follows
create table if not exists public.likes (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.bookmarks (
  post_id    uuid not null references public.posts(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.follows (
  follower_id  uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

-- 1.12 Notifications (user inbox + admin notification inbox)
create table if not exists public.notifications (
  id              uuid primary key default gen_random_uuid(),
  recipient_id    uuid references public.profiles(id) on delete cascade,
  recipient_role  text not null default 'user' check (recipient_role in ('user','admin')),
  type            text not null check (type in (
                    'signup_request','report','support_ticket','quota_warning',
                    'comment','like','follow','new_post','plan_changed','system','admin_announcement'
                  )),
  title           text not null,
  body            text,
  link            text,
  payload_json    jsonb not null default '{}'::jsonb,
  is_read         boolean not null default false,
  read_at         timestamptz,
  created_at      timestamptz not null default now(),
  constraint notifications_recipient_check check (recipient_role = 'admin' or recipient_id is not null)
);

-- 1.13 Support tickets ("Contact Support" inquiry form)
create table if not exists public.support_tickets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  email       text not null,
  subject     text not null check (char_length(subject) between 1 and 200),
  category    text not null default 'general' check (category in ('general','account','bug','billing','abuse','other')),
  message     text not null check (char_length(message) between 1 and 5000),
  status      text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  admin_reply text,
  replied_by  uuid references public.profiles(id) on delete set null,
  replied_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- 1.14 Reports (post / comment / user abuse reports)
create table if not exists public.reports (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     uuid not null references public.profiles(id) on delete cascade,
  target_type     text not null check (target_type in ('post','comment','user','blog')),
  target_id       uuid not null,
  reason_category text not null check (reason_category in ('spam','abuse','harassment','copyright','misinformation','other')),
  details         text check (details is null or char_length(details) <= 2000),
  status          text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  admin_note      text,
  reviewed_by     uuid references public.profiles(id) on delete set null,
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- 1.15 Analytics events (no raw IPs; optional session hash only)
create table if not exists public.analytics_events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.profiles(id) on delete set null,
  blog_id       uuid references public.blogs(id) on delete set null,
  post_id       uuid references public.posts(id) on delete set null,
  event_type    text not null check (char_length(event_type) between 1 and 64),
  path          text,
  language      text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

-- 1.16 Admin audit logs (append-only)
create table if not exists public.admin_audit_logs (
  id          uuid primary key default gen_random_uuid(),
  admin_id    uuid references public.profiles(id) on delete set null,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- 1.17 IP rate limits (keyed by HMAC hash only; never raw IP)
create table if not exists public.ip_rate_limits (
  id             bigint generated always as identity primary key,
  ip_hash        text not null,
  action         text not null,
  window_start   timestamptz not null,
  window_seconds integer not null default 3600 check (window_seconds > 0),
  hit_count      integer not null default 1 check (hit_count >= 0),
  blocked_until  timestamptz,
  last_seen_at   timestamptz not null default now(),
  unique (ip_hash, action, window_start)
);

-- 1.18 Email outbox (clean adapter hook for future Resend / SMTP integration)
create table if not exists public.email_outbox (
  id            uuid primary key default gen_random_uuid(),
  to_email      text not null,
  template      text not null,
  subject       text not null,
  body_text     text,
  payload_json  jsonb not null default '{}'::jsonb,
  status        text not null default 'queued' check (status in ('queued','sent','failed','canceled')),
  provider      text not null default 'resend' check (provider in ('resend','smtp','in_app_only')),
  error_message text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz
);

-- -----------------------------------------------------------------------------
-- 2. INDEXES
-- -----------------------------------------------------------------------------
create unique index if not exists subscriptions_one_live_per_user
  on public.subscriptions(user_id)
  where status in ('active','trialing','past_due');

create index if not exists subscriptions_user_idx on public.subscriptions(user_id);

create index if not exists billing_events_status_idx on public.billing_events(status);

create unique index if not exists signup_requests_one_pending_per_user
  on public.signup_requests(user_id) where status = 'pending';
create index if not exists signup_requests_status_idx on public.signup_requests(status, created_at desc);
create index if not exists signup_requests_ip_hash_idx on public.signup_requests(ip_hash);

create index if not exists posts_blog_status_idx on public.posts(blog_id, status, created_at desc);
create index if not exists posts_author_idx on public.posts(author_id, created_at desc);
create index if not exists posts_public_feed_idx on public.posts(status, visibility, published_at desc);
create index if not exists posts_category_language_idx on public.posts(category, language) where status = 'published';

create index if not exists media_uploads_user_active_idx on public.media_uploads(user_id) where not is_deleted;
create index if not exists media_uploads_post_idx on public.media_uploads(post_id);
create index if not exists media_uploads_global_active_idx on public.media_uploads(size_bytes) where not is_deleted;

create index if not exists comments_post_idx on public.comments(post_id, created_at);
create index if not exists comments_author_idx on public.comments(author_id);

create index if not exists likes_user_idx on public.likes(user_id);
create index if not exists bookmarks_user_idx on public.bookmarks(user_id);
create index if not exists follows_following_idx on public.follows(following_id);

create index if not exists notifications_user_idx on public.notifications(recipient_id, is_read, created_at desc);
create index if not exists notifications_admin_idx on public.notifications(recipient_role, is_read, created_at desc);

create index if not exists support_tickets_user_idx on public.support_tickets(user_id, created_at desc);
create index if not exists support_tickets_status_idx on public.support_tickets(status, created_at desc);

create index if not exists reports_status_idx on public.reports(status, created_at desc);
create index if not exists reports_target_idx on public.reports(target_type, target_id);

create index if not exists analytics_events_created_idx on public.analytics_events(created_at desc);
create index if not exists analytics_events_type_idx on public.analytics_events(event_type, created_at desc);

create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs(created_at desc);
create index if not exists admin_audit_logs_admin_idx on public.admin_audit_logs(admin_id);

create index if not exists email_outbox_status_idx on public.email_outbox(status, created_at);

-- -----------------------------------------------------------------------------
-- 3. HELPER FUNCTIONS
-- -----------------------------------------------------------------------------

-- True only for trusted server contexts (SQL editor / service_role / direct postgres).
-- Uses the session's `role` GUC (not current_user) so it stays reliable inside
-- SECURITY DEFINER functions and triggers.
create or replace function public.is_privileged_context()
returns boolean
language sql
stable
as $$
  select coalesce(current_setting('role', true), 'none') in ('service_role','postgres','supabase_admin')
      or (coalesce(current_setting('role', true), 'none') in ('none','off','')
          and session_user in ('postgres','supabase_admin','service_role'))
      or coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
      or coalesce(current_setting('app.internal_write', true), '') = 'on';
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.status = 'active'
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.status = 'active'
  );
$$;

create or replace function public.profile_is_active(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles p where p.id = p_user_id and p.status = 'active'
  );
$$;

create or replace function public.has_active_blog(p_user_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.blogs b
    join public.profiles p on p.id = b.owner_id
    where b.owner_id = coalesce(p_user_id, auth.uid())
      and p.status = 'active'
      and not b.is_suspended
  );
$$;

create or replace function public.owns_blog(p_blog_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.blogs b
    where b.id = p_blog_id
      and b.owner_id = auth.uid()
      and not b.is_suspended
  );
$$;

create or replace function public.is_post_author(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.posts p where p.id = p_post_id and p.author_id = auth.uid()
  );
$$;

create or replace function public.is_following(p_follower uuid, p_following uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_follower is not null and p_following is not null and exists (
    select 1 from public.follows f
    where f.follower_id = p_follower and f.following_id = p_following
  );
$$;

create or replace function public.blog_is_public(p_blog_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.blogs b
    join public.profiles p on p.id = b.owner_id
    where b.id = p_blog_id
      and b.is_public
      and not b.is_suspended
      and p.status = 'active'
  );
$$;

create or replace function public.post_is_public(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.posts po
    join public.blogs b on b.id = po.blog_id
    join public.profiles p on p.id = po.author_id
    where po.id = p_post_id
      and po.status = 'published'
      and po.visibility = 'public'
      and b.is_public
      and not b.is_suspended
      and p.status = 'active'
  );
$$;

create or replace function public.post_is_readable(p_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.posts po
    join public.blogs b on b.id = po.blog_id
    join public.profiles p on p.id = po.author_id
    where po.id = p_post_id
      and p.status = 'active'
      and not b.is_suspended
      and (
        (po.status = 'published' and po.visibility = 'public' and b.is_public)
        or po.author_id = auth.uid()
        or public.is_admin()
        or (po.status = 'published' and po.visibility = 'followers'
            and public.is_following(auth.uid(), po.author_id))
      )
  );
$$;

create or replace function public.get_beta_member_count()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer from public.profiles where status = 'active' and role = 'user';
$$;

create or replace function public.get_account_storage_bytes(p_user_id uuid default null)
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(m.size_bytes), 0)::bigint
  from public.media_uploads m
  where m.user_id = coalesce(p_user_id, auth.uid())
    and not m.is_deleted;
$$;

create or replace function public.get_global_storage_bytes()
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(m.size_bytes), 0)::bigint
  from public.media_uploads m
  where not m.is_deleted;
$$;

-- Resolve the effective plan code: live subscription first, else profile fallback.
create or replace function public.get_effective_plan_code(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select s.plan_code
       from public.subscriptions s
      where s.user_id = p_user_id
        and (
          (s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end > now()))
          or (s.status = 'past_due' and s.grace_period_ends_at is not null and s.grace_period_ends_at > now())
          or (s.status = 'canceled' and s.current_period_end is not null and s.current_period_end > now())
        )
      order by s.updated_at desc, s.created_at desc
      limit 1),
    (select p.plan_code from public.profiles p where p.id = p_user_id),
    'free'
  );
$$;

-- Full entitlements for a user (plan code + every plan flag/limit).
create or replace function public.get_effective_entitlements(p_user_id uuid default null)
returns table (
  user_id                    uuid,
  plan_code                  text,
  plan_display_name          text,
  monthly_price_usd_cents    integer,
  per_account_quota_bytes    bigint,
  max_video_bytes            bigint,
  max_images_per_post        integer,
  custom_themes_enabled      boolean,
  advanced_analytics_enabled boolean,
  ads_enabled                boolean,
  features_json              jsonb,
  plan_source                text,
  subscription_id            uuid,
  subscription_status        text,
  current_period_end         timestamptz,
  grace_period_ends_at       timestamptz,
  cancel_at_period_end       boolean
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with target as (
    select coalesce(p_user_id, auth.uid()) as uid
  ),
  live_sub as (
    select s.*
    from public.subscriptions s, target t
    where s.user_id = t.uid
      and (
        (s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end > now()))
        or (s.status = 'past_due' and s.grace_period_ends_at is not null and s.grace_period_ends_at > now())
        or (s.status = 'canceled' and s.current_period_end is not null and s.current_period_end > now())
      )
    order by s.updated_at desc, s.created_at desc
    limit 1
  ),
  chosen as (
    select t.uid,
           coalesce(
             (select ls.plan_code from live_sub ls),
             (select p.plan_code from public.profiles p where p.id = t.uid),
             'free'
           ) as plan_code,
           exists(select 1 from live_sub) as from_sub
    from target t
  )
  select c.uid,
         pl.code,
         pl.display_name,
         pl.monthly_price_usd_cents,
         pl.per_account_quota_bytes,
         pl.max_video_bytes,
         pl.max_images_per_post,
         pl.custom_themes_enabled,
         pl.advanced_analytics_enabled,
         pl.ads_enabled,
         pl.features_json,
         case when c.from_sub then 'subscription' else 'profile' end,
         (select ls.id from live_sub ls),
         (select ls.status from live_sub ls),
         (select ls.current_period_end from live_sub ls),
         (select ls.grace_period_ends_at from live_sub ls),
         coalesce((select ls.cancel_at_period_end from live_sub ls), false)
  from chosen c
  join public.plans pl on pl.code = c.plan_code;
$$;

-- -----------------------------------------------------------------------------
-- 4. UPLOAD GUARD (quota / video size / global 80% warn - 90% block)
-- -----------------------------------------------------------------------------
create or replace function public.check_upload_allowed(
  p_user_id uuid,
  p_bytes bigint,
  p_is_video boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_prof       public.profiles%rowtype;
  v_ps         public.platform_settings%rowtype;
  v_ent        record;
  v_used       bigint;
  v_global     bigint;
  v_quota      bigint;
  v_max_video  bigint;
  v_limit      bigint;
  v_block_at   bigint;
  v_warn_at    bigint;
  v_acc_ratio  numeric;
  v_glo_ratio  numeric;
  v_is_video   boolean := coalesce(p_is_video, false);
  v_allowed    boolean := true;
  v_reason     text := null;
  v_warning    text := null;
begin
  if p_user_id is null or p_bytes is null or p_bytes <= 0 then
    return jsonb_build_object('allowed', false, 'reason', 'invalid_size');
  end if;

  -- Non-admin users may only run this check for themselves.
  if not public.is_admin()
     and not public.is_privileged_context()
     and (auth.uid() is null or p_user_id <> auth.uid()) then
    return jsonb_build_object('allowed', false, 'reason', 'not_authorized');
  end if;

  select * into v_prof from public.profiles where id = p_user_id;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'profile_not_found');
  end if;

  select * into v_ps from public.platform_settings where id = 1;

  select * into v_ent from public.get_effective_entitlements(p_user_id);
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'plan_not_found');
  end if;

  v_quota     := coalesce(v_ent.per_account_quota_bytes, v_ps.per_account_quota_bytes);
  v_max_video := coalesce(v_ent.max_video_bytes, v_ps.max_video_bytes);
  v_used      := public.get_account_storage_bytes(p_user_id);
  v_global    := public.get_global_storage_bytes();
  v_limit     := v_ps.global_free_storage_bytes;
  v_block_at  := floor(v_limit * v_ps.storage_block_ratio);
  v_warn_at   := floor(v_limit * v_ps.storage_warn_ratio);
  v_acc_ratio := round((v_used + p_bytes)::numeric / nullif(v_quota, 0), 4);
  v_glo_ratio := round((v_global + p_bytes)::numeric / nullif(v_limit, 0), 4);

  if v_prof.status <> 'active' and v_prof.role <> 'admin' then
    v_allowed := false; v_reason := 'account_not_active';
  elsif v_is_video and p_bytes > v_max_video then
    v_allowed := false; v_reason := 'video_too_large';
  elsif v_ps.uploads_locked then
    v_allowed := false; v_reason := 'uploads_locked';
  elsif v_used + p_bytes > v_quota then
    v_allowed := false; v_reason := 'account_quota_exceeded';
  elsif v_global + p_bytes > v_block_at then
    v_allowed := false; v_reason := 'global_free_tier_blocked';
  end if;

  if v_allowed then
    if (v_used + p_bytes) >= v_quota * v_ps.storage_warn_ratio then
      v_warning := 'account_quota_near_limit';
    end if;
    if (v_global + p_bytes) >= v_warn_at then
      v_warning := case when v_warning is null then 'global_storage_near_limit'
                        else v_warning || ',global_storage_near_limit' end;
    end if;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'reason', v_reason,
    'warning', v_warning,
    'plan_code', v_ent.plan_code,
    'is_video', v_is_video,
    'requested_bytes', p_bytes,
    'quota_bytes', v_quota,
    'used_bytes', v_used,
    'projected_account_bytes', v_used + p_bytes,
    'account_ratio', v_acc_ratio,
    'max_video_bytes', v_max_video,
    'global_used_bytes', v_global,
    'global_limit_bytes', v_limit,
    'global_warn_threshold_bytes', v_warn_at,
    'global_block_threshold_bytes', v_block_at,
    'global_projected_ratio', v_glo_ratio,
    'storage_warn_ratio', v_ps.storage_warn_ratio,
    'storage_block_ratio', v_ps.storage_block_ratio,
    'uploads_locked', v_ps.uploads_locked,
    'ads_enabled', v_ent.ads_enabled,
    'billing_enabled', v_ps.billing_enabled
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. NOTIFICATION / EMAIL ADAPTER HOOKS
-- -----------------------------------------------------------------------------

-- Internal: insert an admin-inbox notification (+ queue email when enabled).
create or replace function public.notify_admins(
  p_type text,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ps record;
  v_admin record;
begin
  insert into public.notifications (recipient_role, recipient_id, type, title, body, link, payload_json)
  values ('admin', null, p_type, p_title, p_body, p_link, coalesce(p_payload, '{}'::jsonb));

  select * into v_ps from public.platform_settings where id = 1;
  if coalesce(v_ps.email_notifications_enabled, false) then
    for v_admin in
      select email from public.profiles where role = 'admin' and status = 'active' and email <> ''
    loop
      insert into public.email_outbox (to_email, template, subject, body_text, payload_json, status, provider)
      values (v_admin.email, p_type, p_title, p_body, coalesce(p_payload, '{}'::jsonb), 'queued', 'resend');
    end loop;
  end if;
end;
$$;

-- Internal: insert a user-inbox notification (+ queue email when enabled).
create or replace function public.notify_user(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ps record;
  v_email text;
begin
  if p_user_id is null then return; end if;

  insert into public.notifications (recipient_role, recipient_id, type, title, body, link, payload_json)
  values ('user', p_user_id, p_type, p_title, p_body, p_link, coalesce(p_payload, '{}'::jsonb));

  select * into v_ps from public.platform_settings where id = 1;
  if coalesce(v_ps.email_notifications_enabled, false) then
    select email into v_email from public.profiles where id = p_user_id;
    if v_email is not null and v_email <> '' then
      insert into public.email_outbox (to_email, template, subject, body_text, payload_json, status, provider)
      values (v_email, p_type, p_title, p_body, coalesce(p_payload, '{}'::jsonb), 'queued', 'resend');
    end if;
  end if;
end;
$$;

create or replace function public.write_admin_audit(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Recompute the profile's fallback plan_code from its subscriptions (called by triggers).
create or replace function public.refresh_user_plan(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_new text;
  v_old text;
begin
  if not exists (select 1 from public.subscriptions where user_id = p_user_id) then
    return;
  end if;

  select s.plan_code into v_new
    from public.subscriptions s
   where s.user_id = p_user_id
     and (
       (s.status in ('active','trialing') and (s.current_period_end is null or s.current_period_end > now()))
       or (s.status = 'past_due' and s.grace_period_ends_at is not null and s.grace_period_ends_at > now())
       or (s.status = 'canceled' and s.current_period_end is not null and s.current_period_end > now())
     )
   order by s.updated_at desc, s.created_at desc
   limit 1;
  v_new := coalesce(v_new, 'free');

  select plan_code into v_old from public.profiles where id = p_user_id;
  if v_old is distinct from v_new then
    perform set_config('app.internal_write', 'on', true);
    update public.profiles set plan_code = v_new where id = p_user_id;
    perform set_config('app.internal_write', 'off', true);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. TRIGGER FUNCTIONS & TRIGGERS
-- -----------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- 6.1 Auto-create a pending profile when a new auth user signs up (email/Google/GitHub).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
begin
  v_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    nullif(split_part(coalesce(new.email, 'user'), '@', 1), ''),
    'New member'
  );
  insert into public.profiles (id, email, display_name, status, role, plan_code)
  values (new.id, coalesce(new.email, ''), left(v_name, 80), 'pending', 'user', 'free')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- 6.2 Beta member cap (max_beta_members active non-admin members)
create or replace function public.enforce_beta_member_cap()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cap integer;
  v_count integer;
  v_becoming boolean := false;
begin
  if tg_op = 'INSERT' then
    v_becoming := (new.status = 'active' and new.role = 'user');
  else
    v_becoming := (new.status = 'active' and new.role = 'user' and old.status is distinct from 'active');
  end if;

  if v_becoming then
    select max_beta_members into v_cap from public.platform_settings where id = 1;
    select count(*) into v_count
      from public.profiles
     where status = 'active' and role = 'user' and id <> new.id;
    if v_count >= coalesce(v_cap, 0) then
      raise exception 'beta_member_cap_reached: % active beta members (limit %)', v_count, coalesce(v_cap, 0)
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- 6.3 Protect privileged profile columns from non-admin self-service edits.
create or replace function public.protect_profile_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.id is distinct from old.id
     or new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.plan_code is distinct from old.plan_code
     or new.email is distinct from old.email then
    raise exception 'profiles: only admins can change role, status, plan_code, or email'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 6.4 Blogs: only admins can toggle suspension / owner.
create or replace function public.protect_blog_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.owner_id is distinct from old.owner_id
     or new.is_suspended is distinct from old.is_suspended
     or new.created_at is distinct from old.created_at then
    raise exception 'blogs: only admins can change owner_id or is_suspended'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 6.5 Posts: server-managed columns (author, blog, counters) + published_at auto-set.
create or replace function public.posts_before_write()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' then
    if not (public.is_privileged_context() or public.is_admin()) then
      if new.author_id is distinct from old.author_id
         or new.blog_id is distinct from old.blog_id
         or new.view_count is distinct from old.view_count
         or new.like_count is distinct from old.like_count
         or new.comment_count is distinct from old.comment_count then
        raise exception 'posts: author_id, blog_id and counters are server-managed'
          using errcode = '42501';
      end if;
    end if;
  end if;

  if new.status = 'published' and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

-- 6.6 Comments: only admins can hide/unhide; author/post immutable.
create or replace function public.protect_comment_privileged_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.author_id is distinct from old.author_id
     or new.post_id is distinct from old.post_id
     or new.is_hidden is distinct from old.is_hidden
     or new.parent_id is distinct from old.parent_id then
    raise exception 'comments: only admins can change author_id, post_id, parent_id or is_hidden'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 6.7 Media uploads: enforce quotas on insert, protect ledger columns on update.
create or replace function public.enforce_upload_limits()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_check jsonb;
  v_ent record;
  v_img_count integer;
begin
  if not public.is_privileged_context()
     and not public.is_admin()
     and new.user_id is distinct from auth.uid() then
    raise exception 'media_uploads: user_id must match the authenticated user'
      using errcode = '42501';
  end if;

  if new.post_id is not null then
    if not exists (select 1 from public.posts po where po.id = new.post_id and po.author_id = new.user_id) then
      raise exception 'media_uploads: post does not belong to this user'
        using errcode = '42501';
    end if;
  end if;

  v_check := public.check_upload_allowed(new.user_id, new.size_bytes, new.kind = 'video');
  if not coalesce((v_check ->> 'allowed')::boolean, false) then
    raise exception 'upload_blocked:%', coalesce(v_check ->> 'reason', 'unknown')
      using errcode = 'P0001';
  end if;

  if new.kind = 'image' and new.post_id is not null then
    select * into v_ent from public.get_effective_entitlements(new.user_id);
    select count(*) into v_img_count
      from public.media_uploads
     where post_id = new.post_id and kind = 'image' and not is_deleted;
    if v_img_count + 1 > coalesce(v_ent.max_images_per_post, 0) then
      raise exception 'image_limit_exceeded:%', coalesce(v_ent.max_images_per_post, 0)
        using errcode = 'P0001';
    end if;
  end if;

  if new.blog_id is null then
    select b.id into new.blog_id from public.blogs b where b.owner_id = new.user_id;
  end if;

  return new;
end;
$$;

create or replace function public.protect_media_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.user_id is distinct from old.user_id
     or new.bucket is distinct from old.bucket
     or new.storage_path is distinct from old.storage_path
     or new.mime_type is distinct from old.mime_type
     or new.kind is distinct from old.kind
     or new.size_bytes is distinct from old.size_bytes
     or new.created_at is distinct from old.created_at then
    raise exception 'media_uploads: only post_id and is_deleted can be changed by the owner'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Warn admins when account or global storage reaches the warning ratio (once / 24h).
create or replace function public.on_media_uploaded_quota_warning()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ps record;
  v_ent record;
  v_global bigint;
  v_used bigint;
  v_warn_at bigint;
begin
  select * into v_ps from public.platform_settings where id = 1;
  v_global := public.get_global_storage_bytes();
  v_warn_at := floor(v_ps.global_free_storage_bytes * v_ps.storage_warn_ratio);

  if v_global >= v_warn_at then
    if not exists (
      select 1 from public.notifications
       where recipient_role = 'admin' and type = 'quota_warning'
         and created_at > now() - interval '24 hours'
         and coalesce(payload_json ->> 'scope', '') = 'global'
    ) then
      perform public.notify_admins(
        'quota_warning',
        'Global storage reached warning threshold',
        format('Global free-tier storage usage is %s of %s bytes (warn at %s%%, hard block at %s%%).',
               v_global, v_ps.global_free_storage_bytes,
               round(v_ps.storage_warn_ratio * 100), round(v_ps.storage_block_ratio * 100)),
        '/admin/storage',
        jsonb_build_object('scope', 'global', 'used_bytes', v_global,
                           'limit_bytes', v_ps.global_free_storage_bytes,
                           'warn_ratio', v_ps.storage_warn_ratio,
                           'block_ratio', v_ps.storage_block_ratio)
      );
    end if;
  end if;

  select * into v_ent from public.get_effective_entitlements(new.user_id);
  v_used := public.get_account_storage_bytes(new.user_id);
  if v_ent.user_id is not null and v_used >= v_ent.per_account_quota_bytes * v_ps.storage_warn_ratio then
    if not exists (
      select 1 from public.notifications
       where recipient_role = 'admin' and type = 'quota_warning'
         and created_at > now() - interval '24 hours'
         and coalesce(payload_json ->> 'scope', '') = 'account'
         and coalesce(payload_json ->> 'user_id', '') = new.user_id::text
    ) then
      perform public.notify_admins(
        'quota_warning',
        'Member storage reached warning threshold',
        format('Member %s used %s of %s bytes on plan %s.',
               new.user_id, v_used, v_ent.per_account_quota_bytes, v_ent.plan_code),
        '/admin/storage',
        jsonb_build_object('scope', 'account', 'user_id', new.user_id,
                           'used_bytes', v_used,
                           'quota_bytes', v_ent.per_account_quota_bytes,
                           'plan_code', v_ent.plan_code)
      );
    end if;
  end if;

  return null;
end;
$$;

-- 6.8 Notification protect (users may only toggle is_read/read_at).
create or replace function public.protect_notification_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if public.is_privileged_context() or public.is_admin() then
    return new;
  end if;
  if new.recipient_id is distinct from old.recipient_id
     or new.recipient_role is distinct from old.recipient_role
     or new.type is distinct from old.type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.link is distinct from old.link
     or new.payload_json is distinct from old.payload_json
     or new.created_at is distinct from old.created_at then
    raise exception 'notifications: only is_read can be changed by the recipient'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 6.9 Notify admins on new signup request / support ticket / report.
create or replace function public.on_signup_request_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.notify_admins(
    'signup_request',
    case when new.ip_duplicate_flag then 'New signup request (shared IP warning)'
         else 'New signup request' end,
    format('%s requested @%s. Same-IP-hash related accounts: %s%s',
           new.email, coalesce(new.requested_handle, '-'), new.ip_related_request_count,
           case when new.ip_over_account_limit then ' [OVER ACCOUNT LIMIT - admin exception required]' else '' end),
    '/admin/signup-requests',
    jsonb_build_object('request_id', new.id,
                       'user_id', new.user_id,
                       'email', new.email,
                       'requested_handle', new.requested_handle,
                       'ip_duplicate_flag', new.ip_duplicate_flag,
                       'ip_related_request_count', new.ip_related_request_count,
                       'ip_over_account_limit', new.ip_over_account_limit)
  );
  return null;
end;
$$;

create or replace function public.on_support_ticket_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.notify_admins(
    'support_ticket',
    'New support ticket: ' || left(new.subject, 140),
    new.message,
    '/admin/support-tickets',
    jsonb_build_object('ticket_id', new.id, 'user_id', new.user_id, 'category', new.category)
  );
  return null;
end;
$$;

create or replace function public.on_report_created()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.notify_admins(
    'report',
    format('New %s report (%s)', new.target_type, new.reason_category),
    coalesce(new.details, 'No details provided.'),
    '/admin/reports',
    jsonb_build_object('report_id', new.id, 'target_type', new.target_type,
                       'target_id', new.target_id, 'reporter_id', new.reporter_id,
                       'reason_category', new.reason_category)
  );
  return null;
end;
$$;

-- 6.10 Like / comment counters on posts (internal write flag lets them update posts).
create or replace function public.on_like_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('app.internal_write', 'on', true);
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set like_count = greatest(like_count - 1, 0) where id = old.post_id;
  end if;
  perform set_config('app.internal_write', 'off', true);
  return null;
end;
$$;

create or replace function public.on_comment_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform set_config('app.internal_write', 'on', true);
  if tg_op = 'INSERT' then
    update public.posts set comment_count = comment_count + 1 where id = new.post_id;
  elsif tg_op = 'DELETE' then
    update public.posts set comment_count = greatest(comment_count - 1, 0) where id = old.post_id;
  end if;
  perform set_config('app.internal_write', 'off', true);
  return null;
end;
$$;

-- 6.11 Subscription changes refresh the profile's fallback plan_code.
create or replace function public.on_subscription_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.refresh_user_plan(new.user_id);
  return null;
end;
$$;

-- 6.12 Audit admin edits to platform_settings and plans.
create or replace function public.audit_privileged_table_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_target text;
begin
  v_target := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'code');
  insert into public.admin_audit_logs (admin_id, action, target_type, target_id, details)
  values (auth.uid(), tg_table_name || '.' || lower(tg_op), tg_table_name, v_target,
          jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new)));
  return null;
end;
$$;

-- 6.13 Wire triggers (drop + create for idempotency)
do $$
begin
  -- auth.users -> profiles
  if exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    execute 'drop trigger if exists on_auth_user_created on auth.users';
    execute 'create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user()';
  end if;
exception when insufficient_privilege then
  raise notice 'Skipping auth.users trigger (insufficient privilege). Create it manually in the SQL editor.';
end $$;

drop trigger if exists platform_settings_set_updated_at on public.platform_settings;
create trigger platform_settings_set_updated_at before update on public.platform_settings
  for each row execute function public.set_updated_at();

drop trigger if exists platform_settings_audit on public.platform_settings;
create trigger platform_settings_audit after update on public.platform_settings
  for each row execute function public.audit_privileged_table_change();

drop trigger if exists plans_set_updated_at on public.plans;
create trigger plans_set_updated_at before update on public.plans
  for each row execute function public.set_updated_at();

drop trigger if exists plans_audit on public.plans;
create trigger plans_audit after update on public.plans
  for each row execute function public.audit_privileged_table_change();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists profiles_beta_cap on public.profiles;
create trigger profiles_beta_cap before insert or update of status on public.profiles
  for each row execute function public.enforce_beta_member_cap();

drop trigger if exists profiles_protect_privileged on public.profiles;
create trigger profiles_protect_privileged before update on public.profiles
  for each row execute function public.protect_profile_privileged_columns();

drop trigger if exists blogs_set_updated_at on public.blogs;
create trigger blogs_set_updated_at before update on public.blogs
  for each row execute function public.set_updated_at();

drop trigger if exists blogs_protect_privileged on public.blogs;
create trigger blogs_protect_privileged before update on public.blogs
  for each row execute function public.protect_blog_privileged_columns();

drop trigger if exists posts_before_write on public.posts;
create trigger posts_before_write before insert or update on public.posts
  for each row execute function public.posts_before_write();

drop trigger if exists posts_set_updated_at on public.posts;
create trigger posts_set_updated_at before update on public.posts
  for each row execute function public.set_updated_at();

drop trigger if exists comments_set_updated_at on public.comments;
create trigger comments_set_updated_at before update on public.comments
  for each row execute function public.set_updated_at();

drop trigger if exists comments_protect_privileged on public.comments;
create trigger comments_protect_privileged before update on public.comments
  for each row execute function public.protect_comment_privileged_columns();

drop trigger if exists media_uploads_enforce_limits on public.media_uploads;
create trigger media_uploads_enforce_limits before insert on public.media_uploads
  for each row execute function public.enforce_upload_limits();

drop trigger if exists media_uploads_protect_columns on public.media_uploads;
create trigger media_uploads_protect_columns before update on public.media_uploads
  for each row execute function public.protect_media_columns();

drop trigger if exists media_uploads_quota_warning on public.media_uploads;
create trigger media_uploads_quota_warning after insert on public.media_uploads
  for each row execute function public.on_media_uploaded_quota_warning();

drop trigger if exists notifications_protect_columns on public.notifications;
create trigger notifications_protect_columns before update on public.notifications
  for each row execute function public.protect_notification_columns();

drop trigger if exists signup_requests_set_updated_at on public.signup_requests;
create trigger signup_requests_set_updated_at before update on public.signup_requests
  for each row execute function public.set_updated_at();

drop trigger if exists signup_requests_notify_admin on public.signup_requests;
create trigger signup_requests_notify_admin after insert on public.signup_requests
  for each row execute function public.on_signup_request_created();

drop trigger if exists support_tickets_set_updated_at on public.support_tickets;
create trigger support_tickets_set_updated_at before update on public.support_tickets
  for each row execute function public.set_updated_at();

drop trigger if exists support_tickets_notify_admin on public.support_tickets;
create trigger support_tickets_notify_admin after insert on public.support_tickets
  for each row execute function public.on_support_ticket_created();

drop trigger if exists reports_set_updated_at on public.reports;
create trigger reports_set_updated_at before update on public.reports
  for each row execute function public.set_updated_at();

drop trigger if exists reports_notify_admin on public.reports;
create trigger reports_notify_admin after insert on public.reports
  for each row execute function public.on_report_created();

drop trigger if exists likes_counter on public.likes;
create trigger likes_counter after insert or delete on public.likes
  for each row execute function public.on_like_change();

drop trigger if exists comments_counter on public.comments;
create trigger comments_counter after insert or delete on public.comments
  for each row execute function public.on_comment_change();

drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

drop trigger if exists subscriptions_refresh_plan on public.subscriptions;
create trigger subscriptions_refresh_plan after insert or update on public.subscriptions
  for each row execute function public.on_subscription_changed();

-- -----------------------------------------------------------------------------
-- 7. RPC FUNCTIONS
-- -----------------------------------------------------------------------------

-- 7.1 Record a signup request (authenticated user, after email verification).
--     IP is a client/server-computed HMAC hash; this function NEVER sees a raw IP.
create or replace function public.submit_signup_request(
  p_requested_handle text,
  p_display_name text default null,
  p_reason text default null,
  p_ip_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_ps public.platform_settings%rowtype;
  v_handle text;
  v_related integer;
  v_dup boolean;
  v_over boolean;
  v_req_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;
  if v_prof.status in ('suspended','banned','deleted') then
    raise exception 'account_suspended' using errcode = '42501';
  end if;
  if exists (select 1 from public.blogs where owner_id = v_uid) then
    raise exception 'already_has_blog' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.signup_requests where user_id = v_uid and status = 'pending') then
    raise exception 'signup_request_already_pending' using errcode = 'P0001';
  end if;
  if p_ip_hash is null or char_length(p_ip_hash) < 16 then
    raise exception 'ip_hash_required' using errcode = 'P0001';
  end if;

  v_handle := lower(nullif(trim(coalesce(p_requested_handle, '')), ''));
  if v_handle is not null then
    if v_handle !~ '^[a-z0-9_]{3,24}$' then
      raise exception 'invalid_handle' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.profiles where handle = v_handle and id <> v_uid) then
      raise exception 'handle_taken' using errcode = 'P0001';
    end if;
  end if;

  select * into v_ps from public.platform_settings where id = 1;
  if not coalesce(v_ps.signup_open, true) then
    raise exception 'signup_closed' using errcode = 'P0001';
  end if;

  -- Same-IP-hash correlation is a WARNING signal only, never proof of same person.
  select count(distinct user_id) into v_related
    from public.signup_requests
   where ip_hash = p_ip_hash
     and user_id <> v_uid
     and status in ('pending','approved');

  v_dup := v_related > 0;
  v_over := (v_related + 1) > v_ps.max_accounts_per_person;

  insert into public.signup_requests (
    user_id, email, requested_handle, display_name, reason,
    ip_hash, ip_duplicate_flag, ip_related_request_count, ip_over_account_limit
  ) values (
    v_uid, v_prof.email, v_handle,
    coalesce(nullif(trim(coalesce(p_display_name, '')), ''), v_prof.display_name),
    nullif(left(trim(coalesce(p_reason, '')), 1000), ''),
    p_ip_hash, v_dup, v_related, v_over
  ) returning id into v_req_id;

  return jsonb_build_object(
    'request_id', v_req_id,
    'status', 'pending',
    'ip_duplicate_flag', v_dup,
    'ip_related_request_count', v_related,
    'ip_over_account_limit', v_over,
    'max_accounts_per_person', v_ps.max_accounts_per_person
  );
end;
$$;

-- 7.2 Approve a pending signup request (admin only). Creates the member's one blog.
create or replace function public.approve_signup_request(
  p_request_id uuid,
  p_allow_shared_ip boolean default false,
  p_admin_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.signup_requests%rowtype;
  v_ps public.platform_settings%rowtype;
  v_active integer;
  v_handle text;
  v_slug text;
  v_name text;
  v_blog_id uuid;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;

  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'signup_request_not_pending:%', v_req.status using errcode = 'P0001';
  end if;

  if v_req.ip_over_account_limit
     and not (v_req.ip_exception_approved or coalesce(p_allow_shared_ip, false)) then
    raise exception 'ip_account_limit_exceeded_requires_exception' using errcode = 'P0001';
  end if;

  select * into v_ps from public.platform_settings where id = 1;
  select count(*) into v_active from public.profiles where status = 'active' and role = 'user';
  if v_active >= v_ps.max_beta_members then
    raise exception 'beta_member_cap_reached: % active beta members (limit %)', v_active, v_ps.max_beta_members
      using errcode = 'P0001';
  end if;

  select coalesce(nullif(v_req.requested_handle, ''), p.handle, 'user_' || substr(replace(v_req.user_id::text, '-', ''), 1, 8))
    into v_handle
    from public.profiles p where p.id = v_req.user_id;

  -- Keep profile handles unique.
  if exists (select 1 from public.profiles where handle = v_handle and id <> v_req.user_id) then
    v_handle := v_handle || '_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  end if;

  perform set_config('app.internal_write', 'on', true);
  update public.profiles
     set status = 'active',
         handle = coalesce(handle, v_handle),
         display_name = coalesce(nullif(v_req.display_name, ''), nullif(display_name, ''), v_handle)
   where id = v_req.user_id;
  perform set_config('app.internal_write', 'off', true);

  v_name := coalesce(nullif(v_req.display_name, ''), nullif((select display_name from public.profiles where id = v_req.user_id), ''), '@' || v_handle);
  v_slug := regexp_replace(lower(coalesce(nullif(v_req.requested_handle, ''), v_handle)), '[^a-z0-9-]', '-', 'g');
  v_slug := trim(both '-' from v_slug);
  if char_length(v_slug) < 3 then
    v_slug := 'blog-' || substr(replace(v_req.user_id::text, '-', ''), 1, 8);
  end if;
  v_slug := left(v_slug, 26);
  while exists (select 1 from public.blogs where slug = v_slug) loop
    v_slug := left(v_slug, 26) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
  end loop;

  insert into public.blogs (owner_id, name, slug, tagline)
  values (v_req.user_id, left(v_name, 80), v_slug, 'My Crevia space')
  returning id into v_blog_id;

  update public.signup_requests
     set status = 'approved',
         admin_note = coalesce(p_admin_note, admin_note),
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         ip_exception_approved = ip_exception_approved or coalesce(p_allow_shared_ip, false),
         ip_exception_note = case when p_allow_shared_ip
                                  then coalesce(p_admin_note, ip_exception_note)
                                  else ip_exception_note end
   where id = p_request_id;

  perform public.write_admin_audit(
    'signup_request.approve', 'signup_request', p_request_id::text,
    jsonb_build_object('user_id', v_req.user_id, 'blog_id', v_blog_id,
                       'shared_ip_exception', coalesce(p_allow_shared_ip, false),
                       'ip_duplicate_flag', v_req.ip_duplicate_flag,
                       'ip_over_account_limit', v_req.ip_over_account_limit)
  );

  perform public.notify_user(
    v_req.user_id, 'signup_request',
    'Your Crevia 2.0 beta account was approved',
    'Your blog is ready. Welcome to Crevia 2.0!',
    '/my-blog',
    jsonb_build_object('request_id', p_request_id, 'blog_id', v_blog_id)
  );

  return v_blog_id;
end;
$$;

-- 7.3 Reject a pending signup request (admin only).
create or replace function public.reject_signup_request(
  p_request_id uuid,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_req public.signup_requests%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  select * into v_req from public.signup_requests where id = p_request_id for update;
  if not found then
    raise exception 'signup_request_not_found' using errcode = 'P0001';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'signup_request_not_pending:%', v_req.status using errcode = 'P0001';
  end if;

  update public.signup_requests
     set status = 'rejected', admin_note = p_admin_note,
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_request_id;

  perform public.write_admin_audit(
    'signup_request.reject', 'signup_request', p_request_id::text,
    jsonb_build_object('user_id', v_req.user_id, 'admin_note', p_admin_note)
  );

  perform public.notify_user(
    v_req.user_id, 'signup_request',
    'Your Crevia 2.0 beta request was not approved',
    coalesce(p_admin_note, 'Thank you for your interest.'),
    '/settings',
    jsonb_build_object('request_id', p_request_id)
  );
end;
$$;

-- 7.4 Manual admin plan assignment (beta / comped Plus). Billing stays OFF.
create or replace function public.admin_set_user_plan(
  p_user_id uuid,
  p_plan_code text,
  p_admin_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sub public.subscriptions%rowtype;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.plans where code = p_plan_code) then
    raise exception 'plan_not_found:%', p_plan_code using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'profile_not_found' using errcode = 'P0001';
  end if;

  -- An external provider subscription cannot be overridden manually.
  if exists (
    select 1 from public.subscriptions s
     where s.user_id = p_user_id
       and s.provider not in ('manual_admin','none')
       and s.status in ('active','trialing','past_due')
  ) then
    raise exception 'user_has_external_subscription' using errcode = 'P0001';
  end if;

  select * into v_sub
    from public.subscriptions s
   where s.user_id = p_user_id
     and s.provider = 'manual_admin'
     and s.status in ('active','trialing','past_due')
   order by s.updated_at desc
   limit 1;

  if found then
    update public.subscriptions
       set plan_code = p_plan_code, status = 'active',
           cancel_at_period_end = false, current_period_end = null,
           grace_period_ends_at = null
     where id = v_sub.id;
    v_id := v_sub.id;
  else
    insert into public.subscriptions (user_id, plan_code, provider, status, current_period_start)
    values (p_user_id, p_plan_code, 'manual_admin', 'active', now())
    returning id into v_id;
  end if;

  perform public.write_admin_audit(
    'user.plan_set', 'profile', p_user_id::text,
    jsonb_build_object('plan_code', p_plan_code, 'subscription_id', v_id, 'note', p_admin_note)
  );

  perform public.notify_user(
    p_user_id, 'plan_changed',
    'Your Crevia plan is now ' || (select display_name from public.plans where code = p_plan_code),
    'You can review your plan benefits in Settings.',
    '/settings',
    jsonb_build_object('plan_code', p_plan_code)
  );

  return v_id;
end;
$$;

-- 7.5 IP-based rate limiting (hashed IP; server-side).
create or replace function public.record_ip_rate_limit(
  p_ip_hash text,
  p_action text,
  p_limit integer,
  p_window_seconds integer default 3600
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_win integer := greatest(coalesce(p_window_seconds, 3600), 1);
  v_ws timestamptz;
  v_hits integer;
  v_blocked boolean;
begin
  if p_ip_hash is null or char_length(p_ip_hash) < 8 then
    raise exception 'invalid_ip_hash' using errcode = 'P0001';
  end if;
  if p_action is null or char_length(p_action) = 0 then
    raise exception 'invalid_action' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 0 then
    raise exception 'invalid_limit' using errcode = 'P0001';
  end if;

  v_ws := to_timestamp(floor(extract(epoch from now()) / v_win) * v_win);

  insert into public.ip_rate_limits (ip_hash, action, window_start, window_seconds, hit_count)
  values (p_ip_hash, p_action, v_ws, v_win, 1)
  on conflict (ip_hash, action, window_start)
  do update set hit_count = public.ip_rate_limits.hit_count + 1, last_seen_at = now()
  returning hit_count into v_hits;

  v_blocked := v_hits > p_limit;
  if v_blocked then
    update public.ip_rate_limits
       set blocked_until = v_ws + make_interval(secs => v_win)
     where ip_hash = p_ip_hash and action = p_action and window_start = v_ws;
  end if;

  return jsonb_build_object(
    'allowed', not v_blocked,
    'blocked', v_blocked,
    'hit_count', v_hits,
    'limit', p_limit,
    'window_start', v_ws,
    'window_seconds', v_win,
    'retry_after_seconds', greatest(0, floor(extract(epoch from (v_ws + make_interval(secs => v_win) - now())))::int)
  );
end;
$$;

-- 7.6 View counter + basic analytics (public).
create or replace function public.increment_post_view(p_post_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_blog_id uuid;
begin
  select po.blog_id into v_blog_id
    from public.posts po
   where po.id = p_post_id
     and po.status = 'published'
     and po.visibility = 'public'
     and public.blog_is_public(po.blog_id)
     and public.profile_is_active(po.author_id);
  if not found then
    return;
  end if;

  perform set_config('app.internal_write', 'on', true);
  update public.posts set view_count = view_count + 1 where id = p_post_id;
  perform set_config('app.internal_write', 'off', true);

  insert into public.analytics_events (user_id, blog_id, post_id, event_type, path)
  values (auth.uid(), v_blog_id, p_post_id, 'post_view', '/post/' || p_post_id);
end;
$$;

create or replace function public.track_analytics_event(
  p_event_type text,
  p_path text default null,
  p_post_id uuid default null,
  p_blog_id uuid default null,
  p_language text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_event_type is null or char_length(trim(p_event_type)) = 0 then
    raise exception 'event_type_required' using errcode = 'P0001';
  end if;
  insert into public.analytics_events (user_id, blog_id, post_id, event_type, path, language, metadata_json)
  values (auth.uid(), p_blog_id, p_post_id, left(trim(p_event_type), 64),
          left(p_path, 512), left(p_language, 16), coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. VIEWS
-- -----------------------------------------------------------------------------

-- 8.1 Effective entitlements per user (subscription first, else profile plan).
create or replace view public.effective_user_entitlements
with (security_invoker = true) as
select e.*
from public.profiles p
cross join lateral public.get_effective_entitlements(p.id) e
where p.id = auth.uid() or public.is_admin();

-- 8.2 Per-account storage usage summary (own row, or all rows for admins).
create or replace view public.media_usage_summary
with (security_invoker = true) as
with usage as (
  select m.user_id,
         sum(m.size_bytes)::bigint as used_bytes,
         count(*) filter (where m.kind = 'image')::integer as image_count,
         count(*) filter (where m.kind = 'video')::integer as video_count
    from public.media_uploads m
   where not m.is_deleted
   group by m.user_id
),
ps as (
  select * from public.platform_settings where id = 1
)
select
  p.id as user_id,
  p.handle,
  p.display_name,
  p.status as account_status,
  e.plan_code,
  e.per_account_quota_bytes as quota_bytes,
  e.max_video_bytes,
  e.max_images_per_post,
  coalesce(u.used_bytes, 0)::bigint as used_bytes,
  greatest(e.per_account_quota_bytes - coalesce(u.used_bytes, 0), 0)::bigint as remaining_bytes,
  round(coalesce(u.used_bytes, 0)::numeric / nullif(e.per_account_quota_bytes, 0), 4) as used_ratio,
  (coalesce(u.used_bytes, 0) > e.per_account_quota_bytes) as over_quota,
  (coalesce(u.used_bytes, 0) >= e.per_account_quota_bytes * ps.storage_warn_ratio) as near_quota,
  ps.uploads_locked,
  public.get_global_storage_bytes() as global_used_bytes,
  ps.global_free_storage_bytes as global_limit_bytes,
  round(public.get_global_storage_bytes()::numeric / nullif(ps.global_free_storage_bytes, 0), 4) as global_used_ratio,
  (public.get_global_storage_bytes() >= ps.global_free_storage_bytes * ps.storage_block_ratio) as global_blocked,
  coalesce(u.image_count, 0) as image_count,
  coalesce(u.video_count, 0) as video_count
from public.profiles p
cross join ps
cross join lateral public.get_effective_entitlements(p.id) e
left join usage u on u.user_id = p.id
where p.id = auth.uid() or public.is_admin();

-- 8.3 Platform-wide usage summary (admin only).
create or replace view public.platform_usage_summary
with (security_invoker = true) as
select
  ps.id,
  ps.max_beta_members,
  public.get_beta_member_count() as active_beta_members,
  ps.per_account_quota_bytes as default_account_quota_bytes,
  ps.max_video_bytes as default_max_video_bytes,
  public.get_global_storage_bytes() as global_used_bytes,
  ps.global_free_storage_bytes as global_limit_bytes,
  round(public.get_global_storage_bytes()::numeric / nullif(ps.global_free_storage_bytes, 0), 4) as global_used_ratio,
  ps.storage_warn_ratio,
  ps.storage_block_ratio,
  floor(ps.global_free_storage_bytes * ps.storage_warn_ratio) as global_warn_threshold_bytes,
  floor(ps.global_free_storage_bytes * ps.storage_block_ratio) as global_block_threshold_bytes,
  ps.uploads_locked,
  ps.email_notifications_enabled,
  ps.billing_enabled,
  (select count(*) from public.profiles where status = 'pending') as pending_profiles,
  (select count(*) from public.signup_requests where status = 'pending') as pending_signup_requests,
  (select count(*) from public.support_tickets where status = 'open') as open_support_tickets,
  (select count(*) from public.reports where status = 'open') as open_reports,
  (select count(*) from public.plans where is_active) as active_plans
from public.platform_settings ps
where ps.id = 1 and public.is_admin();

-- 8.4 Public-safe profile directory (no email or private fields).
create or replace view public.public_profiles as
select
  p.id,
  p.handle,
  p.display_name,
  p.avatar_url,
  p.bio,
  e.plan_code,
  p.created_at,
  b.slug as blog_slug,
  (b.id is not null) as has_public_blog
from public.profiles p
left join lateral public.get_effective_entitlements(p.id) e on true
left join public.blogs b on b.owner_id = p.id and b.is_public and not b.is_suspended
where p.status = 'active';

-- -----------------------------------------------------------------------------
-- 9. SEED DATA (admin-editable afterwards; re-run never overwrites edits)
-- -----------------------------------------------------------------------------
insert into public.platform_settings (id) values (1)
on conflict (id) do nothing;

insert into public.plans (
  code, display_name, description, is_active, sort_order,
  monthly_price_usd_cents, yearly_price_usd_cents,
  per_account_quota_bytes, max_video_bytes, max_images_per_post,
  custom_themes_enabled, advanced_analytics_enabled, ads_enabled, features_json
) values
  ('free', 'Free', 'Beta default plan. Ad-supported, 50 MB attachments, 20 MB videos.',
   true, 0, 0, 0, 52428800, 20971520, 5, false, false, true,
   '{"beta_default": true}'::jsonb),
  ('plus', 'Plus', 'Placeholder Plus plan (billing disabled during beta). 500 MB attachments, 50 MB videos.',
   true, 1, 500, null, 524288000, 52428800, 20, true, true, false,
   '{"placeholder_price": true, "billing_disabled_in_beta": true, "note": "Adjust price and limits in admin before paid launch"}'::jsonb)
on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- 10. ROW LEVEL SECURITY
-- -----------------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.plans enable row level security;
alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.billing_events enable row level security;
alter table public.signup_requests enable row level security;
alter table public.blogs enable row level security;
alter table public.posts enable row level security;
alter table public.media_uploads enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.bookmarks enable row level security;
alter table public.follows enable row level security;
alter table public.notifications enable row level security;
alter table public.support_tickets enable row level security;
alter table public.reports enable row level security;
alter table public.analytics_events enable row level security;
alter table public.admin_audit_logs enable row level security;
alter table public.ip_rate_limits enable row level security;
alter table public.email_outbox enable row level security;

-- 10.1 platform_settings
drop policy if exists platform_settings_select_auth on public.platform_settings;
create policy platform_settings_select_auth on public.platform_settings
  for select to authenticated using (true);
drop policy if exists platform_settings_insert_admin on public.platform_settings;
create policy platform_settings_insert_admin on public.platform_settings
  for insert to authenticated with check (public.is_admin());
drop policy if exists platform_settings_update_admin on public.platform_settings;
create policy platform_settings_update_admin on public.platform_settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists platform_settings_delete_admin on public.platform_settings;
create policy platform_settings_delete_admin on public.platform_settings
  for delete to authenticated using (public.is_admin());

-- 10.2 plans (public pricing readable; only admins edit)
drop policy if exists plans_select_public on public.plans;
create policy plans_select_public on public.plans
  for select to anon, authenticated using (true);
drop policy if exists plans_insert_admin on public.plans;
create policy plans_insert_admin on public.plans
  for insert to authenticated with check (public.is_admin());
drop policy if exists plans_update_admin on public.plans;
create policy plans_update_admin on public.plans
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists plans_delete_admin on public.plans;
create policy plans_delete_admin on public.plans
  for delete to authenticated using (public.is_admin());

-- 10.3 profiles (own row or admin; public info is exposed via public_profiles view)
drop policy if exists profiles_select_own_admin on public.profiles;
create policy profiles_select_own_admin on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_insert_self_admin on public.profiles;
create policy profiles_insert_self_admin on public.profiles
  for insert to authenticated with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update_own_admin on public.profiles;
create policy profiles_update_own_admin on public.profiles
  for update to authenticated using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_delete_admin on public.profiles;
create policy profiles_delete_admin on public.profiles
  for delete to authenticated using (public.is_admin());

-- 10.4 subscriptions / billing_events (own read; admin manage; webhooks use service_role)
drop policy if exists subscriptions_select_own_admin on public.subscriptions;
create policy subscriptions_select_own_admin on public.subscriptions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists subscriptions_insert_admin on public.subscriptions;
create policy subscriptions_insert_admin on public.subscriptions
  for insert to authenticated with check (public.is_admin());
drop policy if exists subscriptions_update_admin on public.subscriptions;
create policy subscriptions_update_admin on public.subscriptions
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists subscriptions_delete_admin on public.subscriptions;
create policy subscriptions_delete_admin on public.subscriptions
  for delete to authenticated using (public.is_admin());

drop policy if exists billing_events_admin_select on public.billing_events;
create policy billing_events_admin_select on public.billing_events
  for select to authenticated using (public.is_admin());
drop policy if exists billing_events_admin_insert on public.billing_events;
create policy billing_events_admin_insert on public.billing_events
  for insert to authenticated with check (public.is_admin());
drop policy if exists billing_events_admin_update on public.billing_events;
create policy billing_events_admin_update on public.billing_events
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists billing_events_admin_delete on public.billing_events;
create policy billing_events_admin_delete on public.billing_events
  for delete to authenticated using (public.is_admin());

-- 10.5 signup_requests (users see own; only admin writes; submit via RPC)
drop policy if exists signup_requests_select_own_admin on public.signup_requests;
create policy signup_requests_select_own_admin on public.signup_requests
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists signup_requests_insert_admin on public.signup_requests;
create policy signup_requests_insert_admin on public.signup_requests
  for insert to authenticated with check (public.is_admin());
drop policy if exists signup_requests_update_admin on public.signup_requests;
create policy signup_requests_update_admin on public.signup_requests
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists signup_requests_delete_admin on public.signup_requests;
create policy signup_requests_delete_admin on public.signup_requests
  for delete to authenticated using (public.is_admin());

-- 10.6 blogs
drop policy if exists blogs_select_public on public.blogs;
create policy blogs_select_public on public.blogs
  for select to anon, authenticated using (
    public.blog_is_public(id) or owner_id = auth.uid() or public.is_admin()
  );
drop policy if exists blogs_insert_own on public.blogs;
create policy blogs_insert_own on public.blogs
  for insert to authenticated with check (
    (owner_id = auth.uid() and public.profile_is_active(auth.uid())) or public.is_admin()
  );
drop policy if exists blogs_update_own_admin on public.blogs;
create policy blogs_update_own_admin on public.blogs
  for update to authenticated using (
    (owner_id = auth.uid() and public.profile_is_active(auth.uid())) or public.is_admin()
  ) with check (
    (owner_id = auth.uid() and public.profile_is_active(auth.uid())) or public.is_admin()
  );
drop policy if exists blogs_delete_admin on public.blogs;
create policy blogs_delete_admin on public.blogs
  for delete to authenticated using (public.is_admin());

-- 10.7 posts
drop policy if exists posts_select_readable on public.posts;
create policy posts_select_readable on public.posts
  for select to anon, authenticated using (
    public.is_admin()
    or author_id = auth.uid()
    or (status = 'published' and visibility = 'public'
        and public.blog_is_public(blog_id) and public.profile_is_active(author_id))
    or (status = 'published' and visibility = 'followers' and auth.uid() is not null
        and public.is_following(auth.uid(), author_id)
        and public.blog_is_public(blog_id) and public.profile_is_active(author_id))
  );
drop policy if exists posts_insert_own on public.posts;
create policy posts_insert_own on public.posts
  for insert to authenticated with check (
    author_id = auth.uid()
    and public.has_active_blog()
    and public.owns_blog(blog_id)
    and (status in ('draft','published'))
  );
drop policy if exists posts_update_own_admin on public.posts;
create policy posts_update_own_admin on public.posts
  for update to authenticated using (
    author_id = auth.uid() or public.is_admin()
  ) with check (
    public.is_admin()
    or (author_id = auth.uid() and public.has_active_blog() and public.owns_blog(blog_id))
  );
drop policy if exists posts_delete_own_admin on public.posts;
create policy posts_delete_own_admin on public.posts
  for delete to authenticated using (author_id = auth.uid() or public.is_admin());

-- 10.8 media_uploads
drop policy if exists media_uploads_select_own_admin on public.media_uploads;
create policy media_uploads_select_own_admin on public.media_uploads
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists media_uploads_insert_own on public.media_uploads;
create policy media_uploads_insert_own on public.media_uploads
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.profile_is_active(auth.uid())
    and public.has_active_blog()
    and (post_id is null or public.is_post_author(post_id))
    and storage_path like (auth.uid()::text || '/%')
  );
drop policy if exists media_uploads_update_own_admin on public.media_uploads;
create policy media_uploads_update_own_admin on public.media_uploads
  for update to authenticated using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());
drop policy if exists media_uploads_delete_own_admin on public.media_uploads;
create policy media_uploads_delete_own_admin on public.media_uploads
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- 10.9 comments
drop policy if exists comments_select_readable on public.comments;
create policy comments_select_readable on public.comments
  for select to anon, authenticated using (
    public.is_admin()
    or author_id = auth.uid()
    or (not is_hidden and public.post_is_public(post_id))
    or (auth.uid() is not null and public.is_post_author(post_id))
  );
drop policy if exists comments_insert_own on public.comments;
create policy comments_insert_own on public.comments
  for insert to authenticated with check (
    author_id = auth.uid()
    and public.profile_is_active(auth.uid())
    and not is_hidden
    and public.post_is_readable(post_id)
  );
drop policy if exists comments_update_own_admin on public.comments;
create policy comments_update_own_admin on public.comments
  for update to authenticated using (author_id = auth.uid() or public.is_admin())
  with check (author_id = auth.uid() or public.is_admin());
drop policy if exists comments_delete_own_admin on public.comments;
create policy comments_delete_own_admin on public.comments
  for delete to authenticated using (
    author_id = auth.uid() or public.is_admin() or public.is_post_author(post_id)
  );

-- 10.10 likes
drop policy if exists likes_select_public on public.likes;
create policy likes_select_public on public.likes
  for select to anon, authenticated using (
    public.post_is_public(post_id) or user_id = auth.uid() or public.is_admin()
  );
drop policy if exists likes_insert_own on public.likes;
create policy likes_insert_own on public.likes
  for insert to authenticated with check (
    user_id = auth.uid() and public.profile_is_active(auth.uid()) and public.post_is_readable(post_id)
  );
drop policy if exists likes_delete_own_admin on public.likes;
create policy likes_delete_own_admin on public.likes
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- 10.11 bookmarks (private)
drop policy if exists bookmarks_select_own_admin on public.bookmarks;
create policy bookmarks_select_own_admin on public.bookmarks
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists bookmarks_insert_own on public.bookmarks;
create policy bookmarks_insert_own on public.bookmarks
  for insert to authenticated with check (
    user_id = auth.uid() and public.profile_is_active(auth.uid()) and public.post_is_readable(post_id)
  );
drop policy if exists bookmarks_delete_own_admin on public.bookmarks;
create policy bookmarks_delete_own_admin on public.bookmarks
  for delete to authenticated using (user_id = auth.uid() or public.is_admin());

-- 10.12 follows
drop policy if exists follows_select_public on public.follows;
create policy follows_select_public on public.follows
  for select to anon, authenticated using (true);
drop policy if exists follows_insert_own on public.follows;
create policy follows_insert_own on public.follows
  for insert to authenticated with check (
    follower_id = auth.uid()
    and public.profile_is_active(auth.uid())
    and public.profile_is_active(following_id)
  );
drop policy if exists follows_delete_own_admin on public.follows;
create policy follows_delete_own_admin on public.follows
  for delete to authenticated using (follower_id = auth.uid() or public.is_admin());

-- 10.13 notifications (user inbox + admin inbox)
drop policy if exists notifications_select_own_admin on public.notifications;
create policy notifications_select_own_admin on public.notifications
  for select to authenticated using (public.is_admin() or recipient_id = auth.uid());
drop policy if exists notifications_insert_admin on public.notifications;
create policy notifications_insert_admin on public.notifications
  for insert to authenticated with check (public.is_admin());
drop policy if exists notifications_update_own_admin on public.notifications;
create policy notifications_update_own_admin on public.notifications
  for update to authenticated using (public.is_admin() or recipient_id = auth.uid())
  with check (public.is_admin() or recipient_id = auth.uid());
drop policy if exists notifications_delete_admin on public.notifications;
create policy notifications_delete_admin on public.notifications
  for delete to authenticated using (public.is_admin());

-- 10.14 support_tickets
drop policy if exists support_tickets_select_own_admin on public.support_tickets;
create policy support_tickets_select_own_admin on public.support_tickets
  for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists support_tickets_insert_own on public.support_tickets;
create policy support_tickets_insert_own on public.support_tickets
  for insert to authenticated with check (
    user_id = auth.uid()
    and public.profile_is_active(auth.uid())
    and status = 'open'
    and admin_reply is null
    and replied_by is null
  );
drop policy if exists support_tickets_update_admin on public.support_tickets;
create policy support_tickets_update_admin on public.support_tickets
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists support_tickets_delete_admin on public.support_tickets;
create policy support_tickets_delete_admin on public.support_tickets
  for delete to authenticated using (public.is_admin());

-- 10.15 reports
drop policy if exists reports_select_own_admin on public.reports;
create policy reports_select_own_admin on public.reports
  for select to authenticated using (reporter_id = auth.uid() or public.is_admin());
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
  for insert to authenticated with check (
    reporter_id = auth.uid()
    and public.profile_is_active(auth.uid())
    and status = 'open'
    and reviewed_by is null
  );
drop policy if exists reports_update_admin on public.reports;
create policy reports_update_admin on public.reports
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists reports_delete_admin on public.reports;
create policy reports_delete_admin on public.reports
  for delete to authenticated using (public.is_admin());

-- 10.16 analytics_events (admin read; writes via SECURITY DEFINER RPCs only)
drop policy if exists analytics_events_select_admin on public.analytics_events;
create policy analytics_events_select_admin on public.analytics_events
  for select to authenticated using (public.is_admin());
drop policy if exists analytics_events_insert_admin on public.analytics_events;
create policy analytics_events_insert_admin on public.analytics_events
  for insert to authenticated with check (public.is_admin());
drop policy if exists analytics_events_delete_admin on public.analytics_events;
create policy analytics_events_delete_admin on public.analytics_events
  for delete to authenticated using (public.is_admin());

-- 10.17 admin_audit_logs (append-only; admins read)
drop policy if exists admin_audit_logs_select_admin on public.admin_audit_logs;
create policy admin_audit_logs_select_admin on public.admin_audit_logs
  for select to authenticated using (public.is_admin());
drop policy if exists admin_audit_logs_insert_admin on public.admin_audit_logs;
create policy admin_audit_logs_insert_admin on public.admin_audit_logs
  for insert to authenticated with check (public.is_admin());

-- 10.18 ip_rate_limits (admin only; RPC is SECURITY DEFINER)
drop policy if exists ip_rate_limits_admin_all on public.ip_rate_limits;
create policy ip_rate_limits_admin_all on public.ip_rate_limits
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 10.19 email_outbox (admin only; adapter runner uses service_role)
drop policy if exists email_outbox_admin_all on public.email_outbox;
create policy email_outbox_admin_all on public.email_outbox
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- -----------------------------------------------------------------------------
-- 10+. GRANTS / REVOKES
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant usage on schema public to authenticated';
    execute 'grant select, insert, update, delete on all tables in schema public to authenticated';
    execute 'grant usage, select on all sequences in schema public to authenticated';
  end if;

  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant usage on schema public to anon';
    execute 'grant select on public.plans, public.blogs, public.posts, public.comments, public.likes, public.follows, public.public_profiles to anon';
  end if;
end $$;

-- Revoke default PUBLIC execute on every function, then grant sparingly.
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  loop
    execute 'revoke all on function ' || r.sig || ' from public';
  end loop;
end $$;

do $$
declare
  r record;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    for r in
      select p.oid::regprocedure as sig
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in (
           'is_admin','is_privileged_context','profile_is_active','blog_is_public',
           'post_is_public','post_is_readable','is_following','is_post_author',
           'get_effective_entitlements','get_effective_plan_code',
           'increment_post_view','track_analytics_event'
         )
    loop
      execute 'grant execute on function ' || r.sig || ' to anon';
    end loop;
  end if;

  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    for r in
      select p.oid::regprocedure as sig
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in (
           'is_admin','is_privileged_context','is_active_user','profile_is_active',
           'has_active_blog','owns_blog','is_post_author','is_following',
           'blog_is_public','post_is_public','post_is_readable',
           'get_beta_member_count','get_account_storage_bytes','get_global_storage_bytes',
           'get_effective_plan_code','get_effective_entitlements',
           'check_upload_allowed',
           'submit_signup_request','approve_signup_request','reject_signup_request',
           'admin_set_user_plan','record_ip_rate_limit',
           'increment_post_view','track_analytics_event'
         )
    loop
      execute 'grant execute on function ' || r.sig || ' to authenticated';
    end loop;
  end if;
end $$;
