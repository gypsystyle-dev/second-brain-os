#!/usr/bin/env python3
"""A big made-up workspace for screenshots and screen recordings — presentation data, not a template.

  python3 scripts/make_showcase.py            # writes demo/showcase/ (git-ignored), ~2000 files
  python3 scripts/make_showcase.py --live     # then keeps touching a file every 15–45 s: the ACTIVITY panel and pulses move

Then: python3 scripts/build_brain.py --config demo/showcase.config.json && python3 scripts/build_panels.py --config
demo/showcase.config.json && python3 server.py --config demo/showcase.config.json

Everything here is invented (studio, clients, people). Deterministic: the same seed gives the same files; mtimes are set
relative to now so the side columns (today, recent) are full. The folder is rebuilt from scratch on every run.
"""
import argparse
import os
import random
import shutil
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "demo" / "showcase"
SEED = 1984

APPS = {
    "atlas-landing": "marketing site for Brightfold", "orbit-kit": "design system", "pulse-app": "habit tracker app",
    "prism-lab": "photo retouching console", "harbor-crm": "CRM for a shipping broker", "kite-docs": "documentation portal",
    "mosaic-shop": "e-commerce storefront", "nimbus-ops": "ops dashboard", "quill-blog": "editorial blog engine",
    "tide-bank": "neobank onboarding", "vela-maps": "travel map app", "echo-voice": "voice notes transcriber",
    "forge-cli": "build tool for agents", "prism-analytics": "product analytics", "atrium-booking": "co-working booking",
    "sable-wallet": "self-custody wallet", "fern-garden": "plant care app", "cobalt-hr": "hiring pipeline",
}
APP_DOCS = ["README", "roadmap", "changelog", "screens", "api", "copy", "components", "tokens", "research", "metrics",
            "onboarding", "pricing", "release-plan", "qa-checklist", "accessibility", "analytics", "user-stories", "risks"]
WIKI = ["design-tokens", "atomic-design", "color-contrast", "naming-conventions", "grid-systems", "typography-scale",
        "motion-principles", "dark-theme", "icon-grid", "form-patterns", "empty-states", "error-messages", "onboarding-flows",
        "pricing-pages", "landing-structure", "hero-copy", "cta-writing", "a11y-checklist", "wcag-basics", "focus-states",
        "design-review", "handoff-checklist", "release-notes", "retro-format", "client-onboarding", "pricing", "estimates",
        "contracts-basics", "invoicing", "time-tracking", "async-updates", "weekly-report", "okr-basics", "jtbd",
        "user-interviews", "usability-tests", "survey-design", "heuristics", "card-sorting", "journey-maps", "personas",
        "metrics-north-star", "funnel-analysis", "retention", "cohorts", "ab-tests", "feature-flags", "semver",
        "git-flow", "code-review", "ci-basics", "static-hosting", "cdn", "dns", "ssl", "backups", "secrets", "logging",
        "monitoring", "incident-notes", "postmortems", "llm-prompts", "agent-memory", "agent-skills", "agent-hooks",
        "rag-basics", "embeddings", "eval-sets", "context-windows", "tool-calling", "mcp-servers", "spec-writing",
        "decision-records", "pairing", "estimation", "scope-cuts", "mvp", "pmf", "pricing-tests", "newsletter",
        "seo-basics", "content-calendar", "social-posts", "case-studies", "portfolio", "personal-brand", "rates",
        "negotiation", "proposals", "discovery-calls", "workshops", "facilitation", "brainstorms", "moodboards",
        "brand-voice", "logo-systems", "color-palettes", "illustration-style", "photo-direction", "video-scripts",
        "screen-recording", "thumbnails", "captions", "podcast-notes", "reading-list", "book-notes-dieter-rams",
        "book-notes-shape-up", "book-notes-refactoring-ui", "book-notes-the-mom-test", "book-notes-deep-work",
        "tools-figma", "tools-linear", "tools-raycast", "tools-obsidian", "tools-claude-code", "tools-tailscale",
        "tools-vercel", "tools-sentry", "tools-posthog", "tools-stripe", "glossary", "index"]
MEMORY_KINDS = {"feedback": ["brevity", "no-guessing", "tone", "one-question", "sources-first", "no-filler", "dates-absolute",
                             "check-before-adding", "small-commits", "ask-on-money", "plain-words", "show-diffs",
                             "screenshots-first", "verify-links", "no-emoji", "units-always", "short-lists", "no-surprises"],
                "project": list(APPS), "reference": ["clients", "sources", "fonts", "hosting", "accounts", "brand-assets",
                "price-list", "contacts", "style-guides", "datasets", "licenses", "api-keys-location"],
                "user": ["profile", "schedule", "devices", "languages", "goals-2026", "health-routine"]}
SKILLS = ["audit-tokens", "brief", "deploy", "handoff", "ingest", "release", "research", "retro", "tidy", "write-post",
          "estimate", "invoice", "proposal", "standup", "weekly", "triage", "spec", "review", "screenshot", "a11y-pass",
          "seo-pass", "translate", "summarize", "backup", "rotate-keys", "inbox-zero", "plan-week", "record-video"]
TOOLS = ["build_index.py", "check_links.py", "export_tokens.py", "lint_wiki.py", "new_spec.py", "nightly_backup.sh",
         "report_week.py", "rotate_logs.sh", "sync_icons.mjs", "watch_inbox.py", "render_og.mjs", "resize_images.py",
         "fetch_metrics.py", "ping_sites.sh", "mail_digest.py", "invoice_pdf.py", "csv_to_md.py", "ocr_scans.py",
         "transcribe.sh", "deploy_static.sh", "check_dns.py", "cert_expiry.sh", "git_stats.py", "tag_release.sh",
         "make_thumbs.mjs", "audit_deps.mjs", "clean_tmp.sh", "export_figma.mjs", "post_queue.py", "sitemap.py",
         "lighthouse.mjs", "diff_tokens.py", "rename_files.py", "dedupe.py", "stamp_dates.py", "budget.py", "time_report.py",
         "calendar_sync.py", "contacts_export.py", "backup_verify.sh"]
SYSTEM = ["backup", "conventions", "env", "hooks", "naming", "review", "routines", "secrets-policy", "permissions",
          "models", "budgets", "schedule", "sync", "devices", "release-process", "incident-process", "privacy", "logging",
          "retention", "access", "onboarding-agent", "harness", "pipelines", "checks"]
SPEC_VERBS = ["add", "fix", "refactor", "speed up", "split", "document", "test", "redesign", "migrate", "audit"]
SPEC_NOUNS = ["hero section", "token export", "today screen", "search", "dark theme", "onboarding", "pricing table",
              "nightly backup", "weekly report", "icon sync", "login", "settings", "empty states", "error toasts",
              "invoice pdf", "map tiles", "voice upload", "checkout", "release notes", "sitemap", "image pipeline",
              "analytics events", "feature flags", "a11y labels", "keyboard nav", "offline mode", "share sheet",
              "notifications", "exports", "audit log"]
PEOPLE = ["Theo Marsh", "Ana Ruiz", "Kenji Sato", "Mira Novak", "Leo Grant", "Sofia Berg", "Omar Haddad", "Ivy Chen"]
CLIENTS = ["Brightfold", "Quillberry", "Harbor & Co", "Tidewell", "Velaro", "Nimbus Labs", "Kitehouse", "Mosaic Goods"]
PRIVATE = {"contracts": [f"{c.lower().replace(' & ', '-').replace(' ', '-')}-{k}.pdf" for c in CLIENTS for k in ("msa", "nda")],
           "invoices": [f"invoice-{i:04d}.pdf" for i in range(1, 31)] + [f"expenses-2026-q{q}.csv" for q in (1, 2, 3)],
           "ids": ["company-registration.pdf", "tax-number.pdf", "bank-letter.pdf", "insurance.pdf"],
           "health": ["checkup-2026.pdf", "vaccines.pdf"], "family": ["birth-certificate.pdf", "marriage-certificate.pdf"]}
SENT = ["Decision: {a} over {b}, because it is smaller.", "Owner: {p}. Next check on {d}.", "Client {c} asked for a second option.",
        "Measured: {n} ms on a mid phone.", "Cut from v1: {x}.", "See also {l}.", "Draft is ready, review by {d}.",
        "Numbers come from the last export, not from memory.", "Open question: who signs off — {p} or {c}?",
        "Shipped behind a flag; turn it on after {d}.", "Two variants tested, {n} people each.", "Rule: one screen, one job."]


def words(r, n):
    return " ".join(r.choice(["layout", "grid", "token", "copy", "flow", "screen", "client", "release", "budget", "agent",
                              "note", "draft", "review", "metric", "sprint", "brief", "deck", "asset"]) for _ in range(n))


def sentence(r, links):
    s = r.choice(SENT).format(a=words(r, 1), b=words(r, 1), p=r.choice(PEOPLE), c=r.choice(CLIENTS), x=words(r, 2),
                              d=f"2026-{r.randint(11, 12)}-{r.randint(1, 28):02d}", n=r.randint(3, 900),
                              l=f"[[{r.choice(links)}]]" if links else "the index")
    return s


def tree(r, docs, pool, fan=(2, 3), cross=0.12):
    """Links of a folder as a tree: every doc links to its parent (docs[0] is the hub), sometimes to the previous sibling,
    rarely across the workspace — the planet grows continents from a spanning tree, random links would flatten it."""
    out, b = {}, r.randint(*fan)
    for i, d in enumerate(docs):
        links = [docs[(i - 1) // b]] if i else []
        if i > 1 and r.random() < 0.3:
            links.append(docs[i - 1])
        if r.random() < cross:
            links.append(r.choice(pool))
        out[d] = links
    return out


def doc_text(r, title, links, head=""):
    lines = [head + f"# {title}", "", sentence(r, links)]
    lines += [f"- {sentence(r, links)} [[{l}]]" for l in links]
    lines += ["", sentence(r, links)]
    return "\n".join(lines) + "\n"


def make(out=OUT, seed=SEED, now=None):
    r = random.Random(seed)
    now = now or time.time()
    if out.exists():
        shutil.rmtree(out)
    files, links = {}, {}  # relpath -> text; doc -> its links

    # apps: README hub -> three sections (design, research, build) -> 6–10 docs each
    apps = {}
    for a in APPS:
        docs = [f"apps/{a}/README"]
        for sec in ("design", "research", "build"):
            docs.append(f"apps/{a}/{sec}/index")
            docs += [f"apps/{a}/{sec}/{d}" for d in r.sample(APP_DOCS, r.randint(6, 10))]
        apps[a] = docs
    # wiki: index -> topic hubs -> notes
    topics = ["design", "research", "business", "engineering", "agents", "brand", "books", "tools"]
    wiki = ["wiki/index"]
    wtopic = {t: [f"wiki/{t}/index"] for t in topics}
    for i, w in enumerate(WIKI[:-1]):
        wtopic[topics[i % len(topics)]].append(f"wiki/{topics[i % len(topics)]}/{w}")
    for t in topics:
        wtopic[t] += [f"wiki/{t}/{t}-note-{k:02d}" for k in range(1, r.randint(10, 16))]
        wiki += wtopic[t]
    mem = {k: [f"memory/{k}_{n.replace('-', '_')}" for n in ns] for k, ns in MEMORY_KINDS.items()}
    mem["project"] += [f"memory/project_{a.replace('-', '_')}_{x}" for a in APPS for x in ("status", "decisions", "people")]
    mem["feedback"] += [f"memory/feedback_round_{k:02d}" for k in range(1, 31)]
    skills = [f"skills/{x}/SKILL" for x in SKILLS]
    system = [f"system/{x}" for x in SYSTEM]
    specs = [f"specs/{i:03d}-{r.choice(SPEC_VERBS).replace(' ', '-')}-{r.choice(SPEC_NOUNS).replace(' ', '-')}" for i in range(1, 421)]
    pool = sum(apps.values(), []) + wiki + sum(mem.values(), []) + skills + system

    for a, docs in apps.items():
        for sec in ("design", "research", "build"):
            part = [docs[0]] + [d for d in docs if f"/{sec}/" in d]
            links.update({d: l for d, l in tree(r, part, pool).items() if d != docs[0]})
        links[docs[0]] = [r.choice(wiki)]
    for t in topics:
        links.update(tree(r, ["wiki/index"] + wtopic[t], pool, (2, 4)))
    links["wiki/index"] = [wtopic[t][0] for t in topics]
    for k, docs in mem.items():
        hub = {"project": "apps/{}/README", "feedback": "system/review", "reference": "wiki/tools/index",
               "user": "memory/user_profile"}[k]
        for i, d in enumerate(docs):
            if k == "project" and "_status" in d or (k == "project" and i < len(APPS)):
                app = next((a for a in APPS if a.replace("-", "_") in d), r.choice(list(APPS)))
                links[d] = [hub.format(app)]
            else:
                links[d] = [docs[(i - 1) // 3] if i else hub.format(r.choice(list(APPS)))]
    links.update(tree(r, ["system/conventions"] + [x for x in system if x != "system/conventions"], pool))
    links.update(tree(r, ["system/routines"] + skills, pool, (3, 5), 0.3))
    last = {}
    for i, sp in enumerate(specs):  # chains: each spec follows the previous spec of the same app
        a = r.choice(list(APPS))
        links[sp] = [last.get(a, r.choice(apps[a]))] + ([r.choice(apps[a])] if r.random() < 0.5 else [])
        last[a] = sp

    for d, l in links.items():
        name = d.rsplit("/", 1)[1].replace("-", " ").replace("_", " ")
        if d.startswith("memory/"):
            kind = d.split("/")[1].split("_", 1)[0]
            head = f"---\nname: {d.split('/')[1]}\ndescription: {kind} — {name}\ntype: {kind}\n---\n\n"
        elif d.startswith("skills/"):
            n = d.split("/")[1]
            head = f"---\nname: {n}\ndescription: {n.replace('-', ' ').capitalize()} — the studio way.\n---\n\n"
            name = n
        elif d.startswith("specs/"):
            i = int(d[6:9])
            head = "---\nstatus: " + ("done" if i < 300 else r.choice(["queued", "in-progress", "blocked", "queued"])) + "\n---\n\n"
            name = d[10:].replace("-", " ")
        else:
            head = ""
        files[d + ".md"] = doc_text(r, name.capitalize(), l, head)
    for t in TOOLS:
        ref = r.choice(system)
        files[f"tools/{t}"] = (("#!/bin/sh\n# " if t.endswith(".sh") else "#!/usr/bin/env python3\n\"\"\"" if t.endswith(".py") else "// ")
                              + f"{t.split('.')[0].replace('_', ' ')} — see {ref}.md" + ("\"\"\"\n" if t.endswith(".py") else "\n"))
    tasks = ["# Tasks", "", "## Open", ""]
    for i in range(44):
        tasks.append(f"- [ ] **{r.choice(SPEC_VERBS).capitalize()} {r.choice(SPEC_NOUNS)}** — {r.choice(PEOPLE)}, by "
                     f"2026-{r.randint(11, 12)}-{r.randint(1, 28):02d}, [[{r.choice(pool)}]] ^t{i:03d}")
    tasks += ["", "## Done", ""] + [f"- [x] **{r.choice(SPEC_NOUNS).capitalize()}** — [[{r.choice(specs)}]] ^d{i:03d}" for i in range(20)]
    files["TASKS.md"] = "\n".join(tasks) + "\n"
    files["AGENTS.md"] = ("# Meridian Works — rules for agents\n\nA made-up design studio for the Second Brain OS showcase.\n\n"
                          + "\n".join(f"- [[{x}]]" for x in system[:8] + ["wiki/index"]) + "\n")
    files["README.md"] = "# Meridian Works\n\nShowcase workspace — invented data, generated by scripts/make_showcase.py.\n"
    # private: a deep folder tree, shown by structure only — clients / year / kind / files
    for c in CLIENTS:
        cid = c.lower().replace(" & ", "-").replace(" ", "-")
        for y in (2024, 2025, 2026):
            for kind, ext in (("contracts", "pdf"), ("invoices", "pdf"), ("briefs", "docx")):
                for k in range(1, r.randint(4, 9)):
                    files[f"private/clients/{cid}/{y}/{kind}/{cid}-{y}-{kind[:-1]}-{k:02d}.{ext}"] = "placeholder\n"
    for folder, names in PRIVATE.items():
        if folder in ("contracts", "invoices"):
            continue
        for n in names:
            files[f"private/{folder}/{n}"] = "placeholder\n"
    for q in range(1, 13):
        files[f"private/finance/2026/statements/bank-2026-{q:02d}.pdf"] = "placeholder\n"
        files[f"private/finance/2026/receipts/receipts-2026-{q:02d}.csv"] = "placeholder\n"

    for rel, text in files.items():
        p = out / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    for folder, names in PRIVATE.items():
        for n in names:
            p = out / "private" / folder / n
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(b"placeholder\n")

    # mtimes: ~30 today (from 08:00 until now), ~250 over the last two weeks, the rest older — the side columns fill up
    allp = sorted(p for p in out.rglob("*") if p.is_file())
    r.shuffle(allp)
    lt = time.localtime(now)
    morning = time.mktime((lt.tm_year, lt.tm_mon, lt.tm_mday, 8, 0, 0, 0, 0, -1))
    for i, p in enumerate(allp):
        if i < 30:
            t = r.uniform(min(morning, now - 3600), now - 60)
        elif i < 280:
            t = now - r.uniform(1, 14) * 86400
        else:
            t = now - r.uniform(14, 200) * 86400
        os.utime(p, (t, t))
    return len(allp)


def live(out=OUT, seed=SEED):
    """Touch one non-private file every 15–45 s, forever: /api/activity sees work in progress."""
    r = random.Random(seed + 1)
    pool = [p for p in out.rglob("*.md") if "private" not in p.parts]
    print("live: touching files, Ctrl+C to stop", flush=True)
    while True:
        p = r.choice(pool)
        t = time.time()
        os.utime(p, (t, t))
        print(time.strftime("%H:%M:%S"), p.relative_to(out), flush=True)
        time.sleep(r.uniform(15, 45))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", default=str(OUT))
    ap.add_argument("--seed", type=int, default=SEED)
    ap.add_argument("--live", action="store_true", help="after writing, keep touching files (ACTIVITY panel)")
    a = ap.parse_args(argv)
    out = Path(a.out).resolve()
    n = make(out, a.seed)
    print(f"showcase: {n} files in {out}")
    if a.live:
        try:
            live(out, a.seed)
        except KeyboardInterrupt:
            return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
