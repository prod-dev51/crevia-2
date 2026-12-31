#!/usr/bin/env python3
"""
Crevia 2.0 — CreviBot QA-500+ runner: Baseline (KB search only) vs Reasoning Engine.

Runs qa/questions_500.json against the REAL browser modules
  js/crevibot-core.js      (Baseline: CreviBotCore.composeAnswer — KB search only)
  js/crevibot-reasoning.js (Reasoning Engine: tools + premise check + typo
                            normalization + retries + verification)
in headless Chromium (Playwright) — no Node needed, no network, $0.

The KB data is the live public snapshot exported from
public.get_crevibot_public_kb() (qa/kb_snapshot_013.json).

Outputs: qa/last_report_500.json and a stdout summary.
Nothing is ever sent to a paid API; every call is cost $0.
"""
import argparse, json, os, socket, statistics, subprocess, sys, time
from datetime import datetime, timezone

os.environ.setdefault("LD_LIBRARY_PATH", "/workspace/tmp/chicken/libs/usr/lib/x86_64-linux-gnu")
try:
    from playwright.sync_api import sync_playwright
except Exception as exc:  # pragma: no cover
    print("playwright is required:", exc); sys.exit(2)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_REPORT = os.path.join(HERE, "last_report_500.json")


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def check_expect(q, out):
    """Returns (passed, reasons[]) — answer-level checks identical for both systems."""
    ans = (out.get("answer") or "").lower()
    reasons = []
    st = out.get("status")
    allowed = q.get("status") or ["answered"]
    if st not in allowed:
        reasons.append("status=%s not in %s" % (st, allowed))
    for grp in q.get("must") or []:
        if not any((alt.lower() in ans) for alt in grp):
            reasons.append("missing any-of %s" % grp)
    for bad in q.get("none") or []:
        if bad.lower() in ans:
            reasons.append("forbidden %r present" % bad)
    return (len(reasons) == 0), reasons


def pct(a, b):
    return round(100.0 * a / b, 2) if b else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8798)
    ap.add_argument("--out", default=OUT_REPORT)
    args = ap.parse_args()

    kb = json.load(open(os.path.join(HERE, "kb_snapshot_013.json"), encoding="utf-8"))
    suite = json.load(open(os.path.join(HERE, "questions_500.json"), encoding="utf-8"))
    qs = suite["questions"]
    fixed_now = suite["fixed_now"]
    status_snap = suite["status_snapshot"]

    srv = subprocess.Popen([sys.executable, "-m", "http.server", str(args.port), "--bind", "127.0.0.1", "--directory", ROOT],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(40):
        try:
            socket.create_connection(("127.0.0.1", args.port), timeout=1).close(); break
        except Exception:
            time.sleep(0.2)

    results = []
    page_errors = []
    external_requests = []
    cache_tests = {}
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            page = b.new_page()
            page.on("pageerror", lambda e: page_errors.append(str(e)[:400]))
            page.on("request", lambda r: external_requests.append(r.url) if not r.url.startswith("http://127.0.0.1:%d" % args.port) and not r.url.startswith("data:") and not r.url.startswith("about:") else None)
            # blank page (no app boot) so the QA run itself makes zero external requests
            page.set_content("<!doctype html><html><head><meta charset='utf-8'><title>qa</title></head><body></body></html>")
            page.add_script_tag(url="http://127.0.0.1:%d/js/crevibot-core.js" % args.port)
            page.add_script_tag(url="http://127.0.0.1:%d/js/crevibot-reasoning.js" % args.port)
            loaded = page.evaluate("() => ({core: !!window.CreviBotCore, reasoning: !!window.CreviBotReasoning, v: window.CreviBotReasoning && window.CreviBotReasoning.VERSION})")
            if not (loaded.get("core") and loaded.get("reasoning")):
                raise SystemExit("modules did not load: %s" % loaded)

            # group questions by fixed clock
            groups = {}
            for q in qs:
                groups.setdefault(q.get("now") or fixed_now, []).append(q)

            for now_val, gqs in groups.items():
                payload = {"kb": kb, "status": status_snap, "now": now_val,
                           "qs": [{"id": x["id"], "question": x["question"], "history": x.get("history")} for x in gqs]}
                out = page.evaluate("""(p) => {
                  const R = window.CreviBotReasoning;
                  const eng = R.createEngine({ kb: p.kb, now: p.now, status: p.status });
                  return p.qs.map(item => {
                    const base = eng.handleBaseline(item.question, {});
                    const r = eng.handle(item.question, { conversation_history: item.history || null, allow_cache: false });
                    return {
                      id: item.id,
                      base: { status: base.status, answer: base.answer, kb_titles: base.kb_titles || [], elapsed_ms: base.elapsed_ms, cost_usd: 0 },
                      reason: {
                        status: r.status, answer: r.answer, kb_ids: r.kb_ids, kb_titles: r.kb_titles,
                        sources: r.sources, elapsed_ms: r.reasoning.elapsed_ms, cost_usd: r.reasoning.cost_usd,
                        complexity: r.reasoning.complexity, risk: r.reasoning.risk,
                        premises: r.reasoning.premise_check.findings.map(x => x.id),
                        sub_questions: r.reasoning.sub_questions.length,
                        tools_used: r.reasoning.tools_used, retries: r.reasoning.retries,
                        verified: r.reasoning.verified, failures: r.reasoning.verification.failures.map(f => f.name),
                        confidence: r.reasoning.confidence, used_history: r.reasoning.used_history,
                        requires_admin_approval: r.reasoning.requires_admin_approval,
                        dev_message_queued: r.reasoning.dev_message_queued,
                        verified_checks: r.reasoning.verification.checks.length
                      }
                    };
                  });
                }""", payload)
                results.extend(out)

            # cache + privacy + router checks (separate engine)
            cache_tests = page.evaluate("""(p) => {
              const R = window.CreviBotReasoning;
              const eng = R.createEngine({ kb: p.kb, now: p.fixed_now, status: p.status });
              const pub = "How do I schedule a post?";
              const r1 = eng.handle(pub, {});                 // miss → store
              const r2 = eng.handle(pub, {});                 // hit (cached)
              const priv = "My email is test@example.com — how do I change my password?";
              const p1 = eng.handle(priv, {});
              const p2 = eng.handle(priv, {});
              const withHist = eng.handle("What about pinning a post?", { conversation_history: [{role:'user', text:'How do I schedule a post?'}] });
              const st = eng.stats();
              const router = new R.ModelRouter({});
              const call = router.callModel('primary_model', {});
              const dis = router.resolveDisagreement({ opinion: 'maybe' }, { ok: true, value: 42 });
              const dv = new R.LRUCache(2, 60000);
              dv.set('a', 1, 0); dv.set('b', 2, 0); dv.get('a', 1); dv.set('c', 3, 0); // evicts b
              const lru = { size: dv.size(), b_evicted: dv.get('b', 2) === null, a_kept: dv.get('a', 2) === 1, expired: dv.get('a', 70000) === null };
              // math parser must reject code
              const evil = R.safeMath('process.exit(1)');
              return {
                first: { status: r1.status, cached: r1.reasoning.cached, elapsed_ms: r1.reasoning.elapsed_ms },
                second: { status: r2.status, cached: r2.reasoning.cached, elapsed_ms: r2.reasoning.elapsed_ms },
                private_first_cached: p1.reasoning.cached, private_second_cached: p2.reasoning.cached,
                history_used: withHist.reasoning.used_history, history_cached: withHist.reasoning.cached,
                cache_stats: st.cache,
                router: { call_connected: call.connected, cost: call.cost_usd, slot: call.slot, adapter: call.adapter, conflict_winner: dis.winner, conflict_rule: dis.rule },
                lru_ok: lru.b_evicted && lru.a_kept && lru.expired && lru.size === 2,
                safe_math_rejects_code: !evil.ok,
                version: R.VERSION, kb_size: eng.kbSize()
              };
            }""", {"kb": kb, "fixed_now": fixed_now, "status": status_snap})
            b.close()
    finally:
        srv.terminate()

    # ---- score ----
    by_id = {q["id"]: q for q in qs}
    rows = []
    for r in results:
        q = by_id[r["id"]]
        bp, br = check_expect(q, r["base"])
        rp, rr = check_expect(q, r["reason"])
        tool_expected = q.get("tool")
        tool_hit = (tool_expected in (r["reason"]["tools_used"] or [])) if tool_expected else None
        slug_expected = q.get("kb_slug")
        slug_hit = None
        if slug_expected:
            slug_hit = any(s.get("slug") == slug_expected for s in (r["reason"]["sources"] or []))
        rows.append({"q": q, "r": r, "base_pass": bp, "base_reasons": br, "reason_pass": rp, "reason_reasons": rr,
                     "tool_hit": tool_hit, "slug_hit": slug_hit})

    n = len(rows)
    base_pass = sum(1 for x in rows if x["base_pass"])
    reason_pass = sum(1 for x in rows if x["reason_pass"])
    both = sum(1 for x in rows if x["base_pass"] and x["reason_pass"])
    only_reason = sum(1 for x in rows if x["reason_pass"] and not x["base_pass"])
    only_base = sum(1 for x in rows if x["base_pass"] and not x["reason_pass"])
    neither = sum(1 for x in rows if not x["base_pass"] and not x["reason_pass"])

    cats = {}
    for x in rows:
        c = cats.setdefault(x["q"]["category"], {"total": 0, "base_pass": 0, "reason_pass": 0, "tool_expected": 0, "tool_hit": 0})
        c["total"] += 1
        c["base_pass"] += 1 if x["base_pass"] else 0
        c["reason_pass"] += 1 if x["reason_pass"] else 0
        if x["q"].get("tool"):
            c["tool_expected"] += 1
            c["tool_hit"] += 1 if x["tool_hit"] else 0
    for c in cats.values():
        c["base_pct"] = pct(c["base_pass"], c["total"])
        c["reason_pct"] = pct(c["reason_pass"], c["total"])

    langs = {}
    for x in rows:
        l = langs.setdefault(x["q"]["lang"], {"total": 0, "base_pass": 0, "reason_pass": 0})
        l["total"] += 1
        l["base_pass"] += 1 if x["base_pass"] else 0
        l["reason_pass"] += 1 if x["reason_pass"] else 0
    for l in langs.values():
        l["base_pct"] = pct(l["base_pass"], l["total"])
        l["reason_pct"] = pct(l["reason_pass"], l["total"])

    def timing(key):
        vals = sorted(x["r"][key]["elapsed_ms"] for x in rows if x["r"][key].get("elapsed_ms") is not None)
        if not vals: return {}
        return {"avg_ms": round(statistics.mean(vals), 3), "median_ms": round(statistics.median(vals), 3),
                "p95_ms": round(vals[int(len(vals) * 0.95) - 1], 3), "max_ms": round(max(vals), 3), "total_ms": round(sum(vals), 1)}

    tools_count = {}
    for x in rows:
        for t in (x["r"]["reason"]["tools_used"] or []):
            tools_count[t] = tools_count.get(t, 0) + 1
    tool_expected_total = sum(1 for x in rows if x["q"].get("tool"))
    tool_hit_total = sum(1 for x in rows if x["tool_hit"])
    complexity = {}
    risk = {}
    for x in rows:
        complexity[x["r"]["reason"]["complexity"]] = complexity.get(x["r"]["reason"]["complexity"], 0) + 1
        risk[x["r"]["reason"]["risk"]] = risk.get(x["r"]["reason"]["risk"], 0) + 1

    cost_total = round(sum(float(x["r"]["reason"].get("cost_usd") or 0) + float(x["r"]["base"].get("cost_usd") or 0) for x in rows), 6)

    reason_fails = [{
        "id": x["q"]["id"], "category": x["q"]["category"], "lang": x["q"]["lang"], "question": x["q"]["question"],
        "reasons": x["reason_reasons"], "got_status": x["r"]["reason"]["status"],
        "answer_excerpt": (x["r"]["reason"]["answer"] or "")[:220],
        "baseline_passed": x["base_pass"]
    } for x in rows if not x["reason_pass"]]
    base_fails = [{
        "id": x["q"]["id"], "category": x["q"]["category"], "lang": x["q"]["lang"], "question": x["q"]["question"],
        "reasons": x["base_reasons"], "got_status": x["r"]["base"]["status"],
        "answer_excerpt": (x["r"]["base"]["answer"] or "")[:160],
        "reasoning_passed": x["reason_pass"]
    } for x in rows if not x["base_pass"]]

    report = {
        "generated": now_iso(),
        "suite": {"name": suite["suite"], "version": suite["version"], "count": n, "by_lang": suite["by_lang"], "fixed_now": fixed_now},
        "modules": loaded,
        "mode": {"test_mode": True, "paid_api_calls": 0, "cost_usd": cost_total, "external_requests": len(external_requests), "page_errors": page_errors[:5]},
        "overall": {
            "total": n,
            "baseline_pass": base_pass, "baseline_pct": pct(base_pass, n),
            "reasoning_pass": reason_pass, "reasoning_pct": pct(reason_pass, n),
            "both_pass": both, "only_reasoning_pass": only_reason, "only_baseline_pass": only_base, "neither_pass": neither,
            "accuracy_gain_pp": round(pct(reason_pass, n) - pct(base_pass, n), 2),
        },
        "by_category": cats,
        "by_lang": langs,
        "latency": {"baseline": timing("base"), "reasoning": timing("reason")},
        "tools": {"expected": tool_expected_total, "hit": tool_hit_total, "hit_pct": pct(tool_hit_total, tool_expected_total), "calls": tools_count},
        "reasoning": {
            "complexity": complexity, "risk": risk,
            "verified_count": sum(1 for x in rows if x["r"]["reason"]["verified"]),
            "verified_pct": pct(sum(1 for x in rows if x["r"]["reason"]["verified"]), n),
            "retried_count": sum(1 for x in rows if (x["r"]["reason"]["retries"] or 0) > 0),
            "retries_total": sum(int(x["r"]["reason"]["retries"] or 0) for x in rows),
            "premise_flagged": sum(1 for x in rows if x["r"]["reason"]["premises"]),
            "history_used": sum(1 for x in rows if x["r"]["reason"]["used_history"]),
            "used_history_expected": sum(1 for x in rows if x["q"].get("history")),
            "requires_admin_approval": sum(1 for x in rows if x["r"]["reason"]["requires_admin_approval"]),
            "dev_message_queued": sum(1 for x in rows if x["r"]["reason"]["dev_message_queued"]),
        },
        "cache_and_router_tests": cache_tests,
        "reasoning_failures": reason_fails,
        "baseline_failures_sample": base_fails[:60],
        "baseline_failures_count": len(base_fails),
    }
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)

    print("=== QA-500+ (Baseline vs Reasoning Engine) — %s ===" % report["generated"])
    print("Questions: %d (EN %d / KO %d)" % (n, suite["by_lang"]["en"], suite["by_lang"]["ko"]))
    print("Baseline (KB search only) : %d/%d = %.2f%%" % (base_pass, n, report["overall"]["baseline_pct"]))
    print("Reasoning Engine          : %d/%d = %.2f%%" % (reason_pass, n, report["overall"]["reasoning_pct"]))
    print("Only reasoning pass: %d | only baseline pass: %d | neither: %d" % (only_reason, only_base, neither))
    print("Tools: expected %d, used %d (%.1f%%) | calls %s" % (tool_expected_total, tool_hit_total, report["tools"]["hit_pct"], tools_count))
    print("Latency baseline: %s" % report["latency"]["baseline"])
    print("Latency reasoning: %s" % report["latency"]["reasoning"])
    print("Cost: $%s | external requests: %d | page errors: %d" % (cost_total, len(external_requests), len(page_errors)))
    print("Per-category:")
    for cname, c in cats.items():
        print("  %-26s total %3d | baseline %3d (%6.2f%%) | reasoning %3d (%6.2f%%)" % (
            cname, c["total"], c["base_pass"], c["base_pct"], c["reason_pass"], c["reason_pct"]))
    print("Reasoning failures: %d" % len(reason_fails))
    for f in reason_fails[:60]:
        print("  FAIL %s [%s] %s -> %s | %s" % (f["id"], f["category"], f["question"][:70], f["reasons"], f["got_status"]))
    print("cache:", json.dumps(cache_tests.get("first"), ensure_ascii=False), json.dumps(cache_tests.get("second"), ensure_ascii=False),
          "| private cached:", cache_tests.get("private_second_cached"), "| lru_ok:", cache_tests.get("lru_ok"),
          "| safe_math_rejects_code:", cache_tests.get("safe_math_rejects_code"))


if __name__ == "__main__":
    main()
