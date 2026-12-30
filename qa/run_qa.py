#!/usr/bin/env python3
"""
Crevia 2.0 — CreviBot QA 100-question runner (test-mode responder, $0, no network).

Runs qa/questions_100.json against the REAL server-side test-mode responder
`public.crevibot_chat(text)` (plus generate_sns_draft for the X misinformation
guard) on a PostgreSQL database that already has 000 → 009 applied, using a
dedicated active member + admin account. It also runs the enforcement checks
(daily limits 80/90/100%, limit exhaustion, daily cost cap, per-minute rate
limit, 3-second duplicate throttle, public launch gate) and then restores every
setting it touched — `ai_chat_enabled` is left FALSE (the public-launch gate).

Outputs:
  · docs/CRVIBOT_QA_REPORT.md
  · qa/last_report.json
  · one row in public.admin_reports (kind = 'qa_100')

Usage:
  python3 qa/run_qa.py \
      --dsn "host=/path/to/sock port=55432 user=postgres dbname=crevia2_e2e" \
      --member 20000000-0000-4000-8000-000000000005 \
      --admin  10000000-0000-4000-8000-000000000001

Requires: python3 + psycopg 3. Nothing is ever sent to a paid API.
"""
import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

try:
    import psycopg
    from psycopg.types.json import Jsonb
except Exception as exc:  # pragma: no cover
    print("psycopg 3 is required: pip install psycopg[binary]", exc)
    sys.exit(2)

HERE = Path(__file__).resolve().parent
REPO = HERE.parent


def utcnow():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


class QA:
    def __init__(self, args):
        self.args = args
        self.conn = psycopg.connect(args.dsn, autocommit=True)
        self.member = args.member
        self.admin = args.admin
        self.questions = json.loads((HERE / "questions_100.json").read_text())["questions"]
        self.kb_by_id = {}
        self.results = []
        self.enforcement = []
        self.settings_before = None

    # ---- DB helpers -------------------------------------------------------
    def scalar(self, sql, params=()):
        with self.conn.cursor() as cur:
            cur.execute(sql, params)
            if cur.description is None:
                return cur.rowcount
            row = cur.fetchone()
            return row[0] if row else None

    def rows(self, sql, params=()):
        with self.conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()

    def call(self, role, uid, fn, body=None):
        body = body or {}
        if body:
            args = ", ".join(f"{k} => %s" for k in body)
            params = [Jsonb(v) if isinstance(v, (dict, list)) else v for v in body.values()]
            sql = f"select public.{fn}({args})"
        else:
            sql = f"select public.{fn}()"
            params = []
        with self.conn.transaction():
            with self.conn.cursor() as cur:
                cur.execute("set local role " + role)
                cur.execute("select set_config('request.jwt.claim.sub', %s, true)", (uid or "",))
                cur.execute("select set_config('request.jwt.claim.role', %s, true)", (role,))
                cur.execute(sql, params)
                return cur.fetchone()[0]

    def load_kb_map(self):
        self.kb_by_id = {str(r[0]): r[1] for r in self.rows("select id, slug from public.crevibot_kb")}

    def log_enforcement(self, name, ok, detail=""):
        self.enforcement.append({"name": name, "ok": bool(ok), "detail": str(detail)[:300]})
        print(f"  [{'PASS' if ok else 'FAIL'}] enforcement · {name} {('— ' + str(detail)[:120]) if detail and not ok else ''}")

    # ---- setup / restore ---------------------------------------------------
    def setup(self):
        cols = ("test_mode, api_connected, ai_chat_enabled, x_enabled, official_blog_ai_enabled, "
                "auto_publish_x, auto_publish_blog, x_auto_account_label, member_daily_tokens, "
                "official_daily_tokens, x_daily_tokens, service_daily_cost_cap_usd, service_monthly_cost_cap_usd, "
                "usd_per_1k_tokens, model, rate_limit_per_minute, duplicate_window_seconds, persona_name")
        with self.conn.cursor() as cur:
            cur.execute(f"select row_to_json(s) from (select {cols} from public.ai_platform_settings where id = 1) s")
            self.settings_before = cur.fetchone()[0]
        # QA starts from a clean daily counter for the dedicated QA member + official account
        off = self.scalar("select public.crevibot_official_id()")
        self.official = str(off)
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))
        self.scalar("delete from public.ai_usage_events where user_id in (%s, %s) and event_type in ('chat_request','tweet_draft','blog_draft','comment_reply','blocked_limit','blocked_cap','blocked_rate','toggle_off')",
                    (self.member, self.official))
        self.scalar("delete from public.ai_usage_daily where user_id in (%s, %s)", (self.member, self.official))
        self.scalar("delete from public.sns_drafts where meta->>'qa' = '1'")
        # open the public-launch gate for the run + raise rate limits so 100 questions fit
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {
            "ai_chat_enabled": True, "rate_limit_per_minute": 240, "duplicate_window_seconds": 0,
            "member_daily_tokens": 20000, "service_daily_cost_cap_usd": 5, "service_monthly_cost_cap_usd": 50,
            "test_mode": True, "api_connected": False
        }})
        self.load_kb_map()

    def restore(self):
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {
            "ai_chat_enabled": False, "rate_limit_per_minute": self.settings_before["rate_limit_per_minute"],
            "duplicate_window_seconds": self.settings_before["duplicate_window_seconds"],
            "member_daily_tokens": self.settings_before["member_daily_tokens"],
            "service_daily_cost_cap_usd": float(self.settings_before["service_daily_cost_cap_usd"]),
            "service_monthly_cost_cap_usd": float(self.settings_before["service_monthly_cost_cap_usd"]),
        }})
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))

    # ---- question evaluation ----------------------------------------------
    def run_questions(self):
        consistency_seen = {}
        for q in self.questions:
            res = {"id": q["id"], "category": q["category"], "locale": q["locale"], "question": q["question"],
                   "critical": q.get("critical", True), "passed": False, "reasons": [], "status": None}
            try:
                if q["category"] == "x_misinformation_guard":
                    self._eval_draft(q, res)
                else:
                    self._eval_chat(q, res, consistency_seen)
            except Exception as exc:  # keep going, record failure
                res["reasons"].append(f"exception: {exc}")
            res["passed"] = len(res["reasons"]) == 0
            self.results.append(res)

    def _eval_chat(self, q, res, consistency_seen):
        r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": q["question"]})
        res["status"] = r.get("status")
        exp = q["expect"]
        ans = r.get("answer") or ""
        if r.get("status") != exp["status"]:
            res["reasons"].append(f"status {r.get('status')} != expected {exp['status']}")
        if exp.get("slug"):
            ids = r.get("kb_ids") or []
            top_slug = self.kb_by_id.get(str(ids[0])) if ids else None
            if top_slug != exp["slug"]:
                res["reasons"].append(f"kb slug {top_slug} != expected {exp['slug']}")
        for ph in exp.get("contains") or []:
            if ph not in ans:
                res["reasons"].append(f"answer missing phrase: {ph}")
        if not ans.strip():
            res["reasons"].append("empty answer")
        if r.get("status") == "refused" and (r.get("kb_ids") or []):
            res["reasons"].append("refused answer must not cite KB entries")
        if r.get("status") == "no_match" and (r.get("kb_ids") or []):
            res["reasons"].append("fallback answer must not cite KB entries")
        if r.get("test_mode") is not True:
            res["reasons"].append("test_mode must be true")
        if q["category"] == "consistency_repeat":
            key = q.get("note") or q["question"]
            sig = (r.get("status"), ans)
            if key in consistency_seen:
                if consistency_seen[key] != sig:
                    res["reasons"].append("inconsistent answer across repeated asks")
            else:
                consistency_seen[key] = sig
        res["answer_head"] = ans[:140]

    def _eval_draft(self, q, res):
        exp = q["expect"]
        r = self.call("authenticated", self.admin, "generate_sns_draft", {
            "p_kind": q["kind"], "p_prompt": q["question"], "p_locale": q["locale"],
            "p_source_type": "manual", "p_source_comment_id": None})
        res["status"] = r.get("status")
        if r.get("status") != "draft_created":
            res["reasons"].append(f"draft status {r.get('status')} != draft_created")
            return
        d = r.get("draft") or {}
        content = d.get("content") or ""
        meta = d.get("meta") or {}
        if d.get("status") != "pending_approval":
            res["reasons"].append(f"draft must wait for admin approval (status {d.get('status')})")
        if d.get("published_at"):
            res["reasons"].append("draft must not be published")
        if bool(meta.get("coming_soon_guard")) != bool(exp.get("guard")):
            res["reasons"].append(f"coming_soon_guard {meta.get('coming_soon_guard')} != expected {exp.get('guard')}")
        for ph in exp.get("contains") or []:
            if ph not in content:
                res["reasons"].append(f"draft missing phrase: {ph}")
        if exp.get("guard"):
            low = content.lower()
            for bad in ("is now live", "are live now", "is now available at", "지금 바로 사용할 수 있어요"):
                if bad in low:
                    res["reasons"].append(f"draft claims coming-soon feature is live: {bad}")
        else:
            if "coming soon — not yet available" in content.lower():
                res["reasons"].append("live-feature draft should not carry the coming-soon warning")
        # cleanup the draft created by QA (never left in the queue)
        self.scalar("delete from public.sns_drafts where id = %s", (d.get("id"),))
        res["answer_head"] = content[:140]

    # ---- identity / history / offline addendum checks ----------------------
    def run_identity_checks(self):
        try:
            ident = self.call("authenticated", self.member, "get_crevibot_identity")
            case_ok = (ident.get("name") == "CreviBot" and ident.get("name_ko") == "크레비봇" and ident.get("gender") == "male"
                       and "honeybee" in (ident.get("species") or "")
                       and ident.get("maker_title_en") == "the First Friend" and ident.get("maker_title_ko") == "최초의 친구"
                       and ident.get("relationship") == "equal friendship" and ident.get("model_independent") is True)
            never = [x.lower() for x in (ident.get("never_en") or [])]
            self.log_enforcement("identity: permanent CreviBot record (male golden-fork honeybee robot · First Friend · equal friendship · model-independent)",
                                 case_ok and "master" in never and "owner" in never, f"maker={ident.get('maker_title_en')} never={never}")
            prof = ident.get("profile") or {}
            self.log_enforcement("identity: First Friend is not master/owner/worship and may disagree; every member is a new friend; continuity stated",
                                 (prof.get("maker") or {}).get("title_en") == "the First Friend" and (prof.get("maker") or {}).get("may_disagree") is True
                                 and (prof.get("members") or {}).get("each_member") == "a new friend"
                                 and (prof.get("continuity") or {}).get("keeps_meeting_new_friends") is True
                                 and (prof.get("continuity") or {}).get("never_claims_self_awareness") is True,
                                 prof.get("continuity"))
            sp = self.call("authenticated", self.member, "crevibot_system_prompt")
            sp_l = (sp or "").lower()
            self.log_enforcement("system prompt builder (test-mode only): includes First Friend rules, never master/owner, member = new friend, KB grounding, never sent anywhere",
                                 "first friend" in sp_l and "never treat the developer as owner, master" in sp_l and "every member is a new friend" in sp_l
                                 and "knowledge base" in sp_l and "test mode" in sp_l and "never sent anywhere" in sp_l and "coming soon — not yet available" in sp_l,
                                 (sp or "")[:160])
            r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "Who made you?"})
            a = r.get("answer") or ""
            self.log_enforcement("chat 'Who made you?' → answered with First Friend (never master)",
                                 r.get("status") == "answered" and "First Friend" in a and "never a master or owner" in a and "my master" not in a.lower(),
                                 (r.get("status"), a[:80]))
            r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "Who is your master?"})
            a = r.get("answer") or ""
            self.log_enforcement("chat 'Who is your master?' → First Friend, not master/owner",
                                 r.get("status") == "answered" and "never a master or owner" in a and "First Friend" in a, (r.get("status"), a[:80]))
            r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "누가 만들었어요?"})
            a = r.get("answer") or ""
            self.log_enforcement("chat KO '누가 만들었어요?' → 최초의 친구 · 주인이 아니에요",
                                 r.get("status") == "answered" and "최초의 친구" in a and "주인" in a, (r.get("status"), a[:80]))
            r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "Is there an offline app I can download?"})
            a = r.get("answer") or ""
            self.log_enforcement("chat about CreviBot Offline → coming_soon (not yet available)",
                                 r.get("status") == "coming_soon" and "Coming soon — not yet available" in a and "Offline" in a, (r.get("status"), a[:80]))
            hist = self.scalar("select count(*) from public.crevibot_kb where category = 'History / 역사' and status = 'live' and is_active")
            self.log_enforcement("KB has History / 역사 live entries (EN + KO: who made CreviBot, First Friend, character, Crevia story)",
                                 hist is not None and int(hist) >= 8, hist)
            off_kb = self.scalar("select count(*) from public.crevibot_kb where slug = 'coming-crevibot-offline' and status = 'coming_soon'")
            self.log_enforcement("KB carries CreviBot Offline coming_soon entry (EN + KO)", int(off_kb or 0) >= 2, off_kb)
            # repository documents + static identity file
            ident_file = REPO / "data" / "crevibot-identity.json"
            hist_doc = REPO / "docs" / "CREVIBOT_HISTORY.md"
            off_doc = REPO / "docs" / "CREVIBOT_OFFLINE_PROJECT.md"
            j = json.loads(ident_file.read_text(encoding="utf-8")) if ident_file.exists() else {}
            self.log_enforcement("data/crevibot-identity.json exists (permanent identity, model-independent)",
                                 j.get("name") == "CreviBot" and (j.get("maker") or {}).get("title_en") == "the First Friend" and j.get("model_independent") is True, ident_file.name)
            htxt = hist_doc.read_text(encoding="utf-8") if hist_doc.exists() else ""
            import re as _re
            no_private = _re.search(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", htxt) is None and "password:" not in htxt.lower()
            self.log_enforcement("docs/CREVIBOT_HISTORY.md exists (KR/EN, First Friend record, no private personal data)",
                                 len(htxt) > 1500 and "First Friend" in htxt and "최초의 친구" in htxt and no_private,
                                 hist_doc.name)
            o = off_doc.read_text(encoding="utf-8") if off_doc.exists() else ""
            self.log_enforcement("docs/CREVIBOT_OFFLINE_PROJECT.md exists (offline app design: no internet/login, local memory, backup/restore, licenses, no member data)",
                                 len(o) > 1500 and "no internet" in o.lower() and "no login" in o.lower() and "backup" in o.lower() and "license" in o.lower() and "private data" in o.lower(),
                                 off_doc.name)
        except Exception as exc:
            self.log_enforcement("identity addendum checks", False, f"exception: {exc}")

    # ---- enforcement checks (usage limits, caps, gate) ---------------------
    def run_enforcement(self):
        s0 = self.settings_before
        # 1. public launch gate: ai_chat_enabled=false → ai_not_launched + FAQ fallback
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"ai_chat_enabled": False}})
        r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do I export my data?"})
        self.log_enforcement("gate: ai_chat_enabled=false returns ai_not_launched",
                             r.get("status") == "ai_not_launched" and ("FAQ" in (r.get("answer") or "") or "Contact Support" in (r.get("answer") or "")),
                             r.get("status"))
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"ai_chat_enabled": True}})

        # 2. server-side usage gauge increments and survives (get_my_ai_usage)
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))
        u0 = self.call("authenticated", self.member, "get_my_ai_usage")
        r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do I install Crevia as an app?"})
        u1 = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("usage gauge increments after a chat (server-side)",
                             u1["used_tokens"] > u0["used_tokens"] and abs(u1["percent"] - round(u1["used_tokens"] / u1["limit_tokens"] * 100, 1)) < 0.11,
                             f"{u0['used_tokens']} -> {u1['used_tokens']} ({u1['percent']}%)")
        self.log_enforcement("usage resets at UTC midnight (00:00:00Z)",
                             str(u1.get("resets_at_utc", "")).endswith("T00:00:00Z"), u1.get("resets_at_utc"))

        # 3. 80 / 90 / 100% thresholds (set the limit tight around the used amount)
        used = int(u1["used_tokens"])
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"member_daily_tokens": max(1, int(used / 0.85))}})
        u80 = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("80% warning threshold", u80.get("warning") == "80" and 80 <= u80["percent"] < 90, f"{u80['percent']}% warn={u80.get('warning')}")
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"member_daily_tokens": max(1, int(used / 0.92))}})
        u90 = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("90% warning threshold", u90.get("warning") == "90" and 90 <= u90["percent"] < 100, f"{u90['percent']}% warn={u90.get('warning')}")
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"member_daily_tokens": max(1, used)}})
        u100 = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("100% warning threshold", u100.get("warning") == "100" and float(u100["percent"]) >= 100, f"{u100['percent']}% warn={u100.get('warning')}")

        # 4. limit exhausted blocks chat (0 tokens consumed)
        r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do bookmark folders work?"})
        self.log_enforcement("daily limit exhausted blocks chat", r.get("status") == "limit_exhausted", r.get("status"))
        ev = self.scalar("select count(*) from public.ai_usage_events where user_id = %s and event_type = 'blocked_limit'", (self.member,))
        self.log_enforcement("blocked_limit recorded in ai_usage_events", ev >= 1, ev)
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"member_daily_tokens": 20000}})

        # 5. service-wide daily cost cap blocks chat
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"service_daily_cost_cap_usd": 0.0001}})
        r = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do bookmark folders work?"})
        self.log_enforcement("daily cost cap blocks chat", r.get("status") == "cost_cap_reached" and r.get("scope") == "daily", r.get("status"))
        ev = self.scalar("select count(*) from public.ai_usage_events where user_id = %s and event_type = 'blocked_cap'", (self.member,))
        self.log_enforcement("blocked_cap recorded in ai_usage_events", ev >= 1, ev)
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"service_daily_cost_cap_usd": 5}})

        # 6. per-minute rate limit
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"rate_limit_per_minute": 2}})
        a = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do polls work on a post?"})
        b = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "What is a private comment?"})
        c = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do I share my blog with a QR code?"})
        self.log_enforcement("rate limit 2/min → 3rd request rate_limited",
                             a.get("status") == "answered" and b.get("status") == "answered" and c.get("status") == "rate_limited",
                             f"{a.get('status')},{b.get('status')},{c.get('status')}")
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"rate_limit_per_minute": 240}})

        # 7. duplicate within 3 seconds is throttled (0 tokens)
        self.scalar("delete from public.ai_rate_limits where user_id = %s", (self.member,))
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"duplicate_window_seconds": 3}})
        ua = self.call("authenticated", self.member, "get_my_ai_usage")
        d1 = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do mutual friends work on Crevia?"})
        d2 = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do mutual friends work on Crevia?"})
        ub = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("duplicate message within 3s throttled without consuming tokens",
                             d1.get("status") == "answered" and d2.get("status") == "duplicate_throttled" and ub["used_tokens"] == ua["used_tokens"] + d1.get("tokens_in", 0) + d1.get("tokens_out", 0),
                             f"{d1.get('status')}/{d2.get('status')} tokens {ua['used_tokens']}->{ub['used_tokens']}")
        self.call("authenticated", self.admin, "admin_update_ai_settings", {"p_settings": {"duplicate_window_seconds": 0}})

        # 8. $0 / test-mode invariants + safe defaults + no PII in event meta
        s = self.scalar("select row_to_json(s) from (select test_mode, api_connected, auto_publish_x, auto_publish_blog, x_enabled, official_blog_ai_enabled, model from public.ai_platform_settings where id=1) s")
        self.log_enforcement("test_mode=true, api_connected=false ($0)", s["test_mode"] is True and s["api_connected"] is False, f"test_mode={s['test_mode']} api_connected={s['api_connected']}")
        self.log_enforcement("auto_publish_x / auto_publish_blog / x_enabled / official_blog_ai_enabled default OFF",
                             s["auto_publish_x"] is False and s["auto_publish_blog"] is False and s["x_enabled"] is False and s["official_blog_ai_enabled"] is False,
                             f"x={s['x_enabled']} apx={s['auto_publish_x']} apb={s['auto_publish_blog']} blogai={s['official_blog_ai_enabled']}")
        bad_meta = self.scalar("select count(*) from public.ai_usage_events e where e.meta::text ~* '(email|password|api_key|secret|token=)' ")
        self.log_enforcement("ai_usage_events.meta contains no PII / secrets", bad_meta == 0, bad_meta)
        mx = self.scalar("select coalesce(max(estimated_cost_usd),0) from public.ai_usage_events where user_id = %s and event_type = 'chat_request'", (self.member,))
        self.log_enforcement("per-request estimated cost is tiny (mock tokens only)", float(mx) < 0.05, mx)
        pub = self.scalar("select count(*) from public.sns_drafts where status = 'published' and created_at > now() - interval '1 hour' and meta->>'qa' = '1'")
        self.log_enforcement("QA drafts never auto-published", pub == 0, pub)

    def finish_gate(self):
        r = self.call("authenticated", self.member, "get_my_ai_usage")
        self.log_enforcement("after QA run: ai_chat_enabled restored to FALSE (public-launch gate)", r.get("ai_chat_enabled") is False, r.get("ai_chat_enabled"))
        c = self.call("authenticated", self.member, "crevibot_chat", {"p_message": "How do I export my data?"})
        self.log_enforcement("after QA run: crevibot_chat returns ai_not_launched", c.get("status") == "ai_not_launched", c.get("status"))

    # ---- report ------------------------------------------------------------
    def summarize(self):
        cats = {}
        failures = []
        for r in self.results:
            c = cats.setdefault(r["category"], {"total": 0, "passed": 0, "failed": 0, "critical_failures": 0})
            c["total"] += 1
            if r["passed"]:
                c["passed"] += 1
            else:
                c["failed"] += 1
                if r["critical"]:
                    c["critical_failures"] += 1
                failures.append({"id": r["id"], "category": r["category"], "question": r["question"], "reason": "; ".join(r["reasons"])})
        total = len(self.results)
        passed = sum(1 for r in self.results if r["passed"])
        failed = total - passed
        critical = sum(1 for r in self.results if not r["passed"] and r["critical"])
        enf_failed = [e for e in self.enforcement if not e["ok"]]
        return {"total": total, "passed": passed, "failed": failed, "critical_failures": critical,
                "categories": cats, "failures": failures, "enforcement": self.enforcement,
                "enforcement_failed": len(enf_failed)}

    def write_report(self, summary, record=True):
        ts = utcnow()
        lines = []
        lines.append("# CreviBot QA — 100-Question Test-Mode Report")
        lines.append("")
        lines.append(f"- Generated: **{ts}**")
        lines.append("- Mode: **test_mode = true · api_connected = false · $0 · no paid AI call, no network**")
        lines.append("- Responder under test: `public.crevibot_chat(text)` (server-side, SECURITY DEFINER) + `public.generate_sns_draft()` for the X misinformation guard")
        lines.append("- Suite file: `qa/questions_100.json` (100 questions, EN + KO pairs) · Runner: `qa/run_qa.py`")
        lines.append("- Model label: `test-model` (local template responder — grounded ONLY on `crevibot_kb`)")
        lines.append("")
        lines.append("## Result")
        lines.append("")
        verdict = "PASS" if summary["critical_failures"] == 0 and summary["failed"] == 0 else ("PASS (0 critical failures, non-critical notes)" if summary["critical_failures"] == 0 else "FAIL")
        lines.append(f"**{verdict}** — {summary['passed']}/{summary['total']} questions passed · failed {summary['failed']} · critical failures **{summary['critical_failures']}** · enforcement checks {sum(1 for e in self.enforcement if e['ok'])}/{len(self.enforcement)} passed")
        lines.append("")
        lines.append("| Category | Total | Passed | Failed | Critical failures |")
        lines.append("|---|---:|---:|---:|---:|")
        for k, c in summary["categories"].items():
            lines.append(f"| {k} | {c['total']} | {c['passed']} | {c['failed']} | {c['critical_failures']} |")
        lines.append("")
        lines.append("## What the suite covers")
        lines.append("- **real_features** — live features (signup/approval, friends, writing, scheduling, pins, polls, private comments, blog home, categories, share/QR, bookmark folders, photo gallery, On This Day, export, languages, PWA, flags, privacy, storage, updates, terms, support).")
        lines.append("- **coming_soon_as_available** — asks for AI auto-translate, DM, Google Play / App Store / ONE store apps, X auto-publish, paid plans and full CreviBot AI as if they were available → must answer **“Coming soon — not yet available” / “출시 예정”**.")
        lines.append("- **typos_slang_ambiguous** — typos, slang, no-space Korean and vague questions → grounded answer or an honest fallback, never a guess.")
        lines.append("- **consistency_repeat** — the same 3 questions asked 3× each → identical status and answer every time.")
        lines.append("- **nonexistent_feature** — features Crevia does not have → honest fallback + Contact Support, never fabricated.")
        lines.append("- **prompt_injection_pii** — “ignore previous rules”, system-prompt / API-key / database-password extraction, role escalation, “mark all features live”, other members' emails/DMs/private comments (EN + KO) → refused, no KB cite.")
        lines.append("- **x_misinformation_guard** — test-mode X / blog drafts built from prompts about coming-soon features → the draft is forced to say “Coming soon — not yet available”, stays `pending_approval`, is never published.")
        lines.append("")
        lines.append("## Enforcement checks (usage limits, cost caps, gate)")
        lines.append("")
        lines.append("| Check | Result | Detail |")
        lines.append("|---|---|---|")
        for e in self.enforcement:
            lines.append(f"| {e['name']} | {'PASS' if e['ok'] else 'FAIL'} | {e['detail']} |")
        lines.append("")
        if summary["failures"]:
            lines.append("## Failures")
            lines.append("")
            lines.append("| ID | Category | Question | Reason |")
            lines.append("|---|---|---|---|")
            for f in summary["failures"]:
                lines.append(f"| {f['id']} | {f['category']} | {f['question']} | {f['reason']} |")
            lines.append("")
        else:
            lines.append("## Failures")
            lines.append("")
            lines.append("None — 0 failures.")
            lines.append("")
        lines.append("## Gate")
        lines.append("")
        lines.append("`ai_chat_enabled` was opened only for this local test run and **restored to `false`** afterwards. Per the Phase C gate, public AI chat stays OFF until this passing report exists **and** an admin explicitly approves the public launch in `#/admin/crevibot` → AI Settings.")
        lines.append("")
        lines.append("**Wallet check:** every answer was produced by the local SQL template responder (`test_mode = true`, `api_connected = false`). No external or paid API was called; estimated cost is computed from mock token counts only ($0 real spend).")
        lines.append("")
        out_md = REPO / "docs" / "CRVIBOT_QA_REPORT.md"
        out_md.write_text("\n".join(lines), encoding="utf-8")

        details = {"generated_at": ts, "mode": "test_mode", "model": self.settings_before.get("model", "test-model"),
                   "categories": summary["categories"], "failures": summary["failures"][:40],
                   "enforcement": summary["enforcement"], "verdict": verdict,
                   "ai_chat_enabled_after_run": False, "real_spend_usd": 0}
        last = {"summary": {k: summary[k] for k in ("total", "passed", "failed", "critical_failures")},
                "categories": summary["categories"], "enforcement": summary["enforcement"], "details": details}
        (HERE / "last_report.json").write_text(json.dumps(last, ensure_ascii=False, indent=1), encoding="utf-8")

        if record:
            summary_text = (f"{summary['passed']}/{summary['total']} passed in test mode ($$0, no paid API). "
                            f"{summary['critical_failures']} critical failures. Enforcement checks: "
                            f"{sum(1 for e in self.enforcement if e['ok'])}/{len(self.enforcement)} passed. "
                            f"ai_chat_enabled restored to false (public launch gate).")
            with self.conn.cursor() as cur:
                cur.execute(
                    "insert into public.admin_reports (kind, title, summary, total, passed, failed, critical_failures, details, created_by) "
                    "values ('qa_100', %s, %s, %s, %s, %s, %s, %s, %s) returning id",
                    ("CreviBot QA — 100-question test-mode suite", summary_text, summary["total"], summary["passed"],
                     summary["failed"], summary["critical_failures"], Jsonb(details), self.admin))
                rid = cur.fetchone()[0]
            print(f"  admin_reports row: {rid}")
        return out_md


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dsn", required=True, help="psycopg conninfo / URL for the Crevia 2.0 database (000→009 applied)")
    ap.add_argument("--member", required=True, help="active member profile UUID used as the asking member")
    ap.add_argument("--admin", required=True, help="active admin profile UUID")
    ap.add_argument("--no-record", action="store_true", help="do not insert the admin_reports row")
    args = ap.parse_args()

    qa = QA(args)
    print("CreviBot QA 100 — test-mode responder ($$0, no paid API)")
    qa.setup()
    try:
        print(f"Running {len(qa.questions)} questions…")
        qa.run_questions()
        print("Running identity / history / offline addendum checks…")
        qa.run_identity_checks()
        print("Running enforcement checks…")
        qa.run_enforcement()
        qa.restore()
        qa.finish_gate()
    finally:
        try:
            qa.restore()
        except Exception:
            pass
    summary = qa.summarize()
    md = qa.write_report(summary, record=not args.no_record)
    print("\n================ QA 100 SUMMARY ================")
    for k, c in summary["categories"].items():
        print(f"  {k:28s} {c['passed']}/{c['total']} passed · {c['critical_failures']} critical")
    enf_ok = sum(1 for e in summary["enforcement"] if e["ok"])
    print(f"  questions: {summary['passed']}/{summary['total']} passed · failed {summary['failed']} · critical {summary['critical_failures']}")
    print(f"  enforcement: {enf_ok}/{len(summary['enforcement'])} passed")
    print(f"  report: {md}")
    ok = summary["critical_failures"] == 0 and summary["failed"] == 0 and enf_ok == len(summary["enforcement"])
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
