#!/usr/bin/env python3
"""Deterministic Company Anatomia v2.2 Pack & Release Compliance Validator.

Runs static hygiene, custom/ LOC accounting, regulatory provenance checks,
TypeScript & unit tests, Stage 1 A-13..A-18 math/fuzz gates (including target pack),
production Vite build, A-24 zero-credential scan, and optional isolated-port
4-suite Headless Chrome browser gates (protecting port 4173 by default).
"""

from __future__ import annotations

import argparse
import codecs
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

REQUIRED_SHARDS = (
    "meta.json",
    "scene.json",
    "model/drivers.json",
    "model/unit.json",
    "model/fleet.json",
    "model/segments.json",
    "model/scenarios.json",
    "model/accounting.json",
    "model/valuation.json",
)

PLACEHOLDER_RE = re.compile(r"\b(?:TODO|TBD|FIXME|PLACEHOLDER)\b")

# Emoji ranges excluding math/arrow/box-drawing symbols (∑, ⇄, →, —, ·, etc.)
EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001FAFF"
    "\U00002600-\U000026FF"
    "\U00002700-\U000027BF"
    "\U0000FE0F"
    "]"
)

SUSPECT_SECONDARY_LOCATOR_RE = re.compile(
    r"(?:FIN_API|FINDB|OMNIGRAPH|SUMMARY|SYNTHESIS|DIGEST|BROKER|RESEARCH|ANALYST|"
    r"FULL_FINANCIALS|BLOG|ARTICLE|NEWS|WECHAT|XUEQIU|SUBSTACK|WIKI|MASTER_SPEC)",
    re.IGNORECASE,
)

SUSPECT_SECONDARY_URL_DOMAIN_RE = re.compile(
    r"^https?://(?:[^/]*\.)?(?:seekingalpha\.com|substack\.com|medium\.com|xueqiu\.com|"
    r"mp\.weixin\.qq\.com|eastmoney\.com|sina\.com\.cn|163\.com|sohu\.com|yahoo\.com|"
    r"finance\.yahoo\.com|bloomberg\.com|reuters\.com|cnbc\.com|wsj\.com|ft\.com|"
    r"barrons\.com|fool\.com|gurufocus\.com|macrotrends\.net|stockanalysis\.com|"
    r"tradingview\.com|wikipedia\.org|zhihu\.com|bilibili\.com|xiaohongshu\.com|"
    r"reddit\.com|x\.com|twitter\.com|github\.com)(?:/|$)",
    re.IGNORECASE,
)

VALID_PRIMARY_LOCAL_LOCATOR_RE = re.compile(
    r"^(?:\./)?(?:docs/)?primary_filings/.+\.(?:md|pdf|txt|htm|html|xml|xbrl)$",
    re.IGNORECASE,
)

VALID_FILING_FORM_RE = re.compile(
    r"(?:10-[KQ]|20-F|40-F|S-1|424B|6-K|8-K|Annual\s+Report|Interim\s+Report|"
    r"Prospectus|Monthly\s+Return|FF301|年报|中期报告|招股书|公告)",
    re.IGNORECASE,
)

CREDENTIAL_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("openai_or_anthropic_key", re.compile(r"\bsk-[A-Za-z0-9_-]{20,}\b")),
    ("github_pat", re.compile(r"\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")),
    ("google_api_key", re.compile(r"\bAIzaSy[A-Za-z0-9_-]{20,}\b")),
    ("aws_access_key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("bearer_token", re.compile(r"Bearer\s+[A-Za-z0-9._-]{20,}")),
    ("inline_api_key", re.compile(r"api[_-]?key\s*[:=]\s*['\"][^'\"\s]{12,}['\"]", re.IGNORECASE)),
    (
        "env_secret_literal",
        re.compile(
            r"\b(?:FIN_API_KEY|TIINGO_API_KEY|FRED_API_KEY|GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY)"
            r"\s*[:=]\s*['\"][^'\"\s]{8,}['\"]"
        ),
    ),
    ("windows_user_path", re.compile(r"(?:file:///)?[A-Za-z]:[/\\]Users[/\\][^/\\\s'\"]+[/\\]", re.IGNORECASE)),
)

SCAN_EXTENSIONS = {".json", ".js", ".mjs", ".cjs", ".html", ".css", ".txt", ".md", ".svg", ".ts", ".tsx"}

ALLOWED_REGISTRY_FILES = {
    "web/packs/registry.ts",
    "web/components/layout/LeftNavigationRail.tsx",
    "src/audit/verifiedBenchmarks.ts",
    "scripts/run-stage1-gate.mjs",
}


class GateRunner:
    def __init__(self) -> None:
        self.failures: list[str] = []
        self.warnings: list[str] = []
        self.passes: list[str] = []
        self.metrics: dict[str, Any] = {}

    def ok(self, msg: str) -> None:
        self.passes.append(msg)
        print(f"[PASS] {msg}")

    def warn(self, msg: str) -> None:
        self.warnings.append(msg)
        print(f"[WARN] {msg}")

    def fail(self, msg: str) -> None:
        self.failures.append(msg)
        print(f"[FAIL] {msg}")


def run_cmd(cmd: str | list[str], cwd: Path, *, shell: bool = False) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    return subprocess.run(
        cmd,
        cwd=str(cwd),
        shell=shell,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        env=env,
    )


def count_custom_loc(custom_dir: Path) -> int:
    if not custom_dir.is_dir():
        return 0
    total = 0
    for fpath in custom_dir.rglob("*"):
        if fpath.is_file() and fpath.suffix in {".ts", ".tsx"}:
            txt = fpath.read_text(encoding="utf-8").strip()
            if txt:
                total += len(txt.splitlines())
    return total


def scan_credentials(paths: list[Path], root_label: Path) -> list[str]:
    hits: list[str] = []
    for base in paths:
        if not base.exists():
            continue
        files = [base] if base.is_file() else [p for p in base.rglob("*") if p.is_file()]
        for fp in files:
            if fp.suffix.lower() not in SCAN_EXTENSIONS:
                continue
            try:
                text = fp.read_text(encoding="utf-8", errors="replace")
            except OSError as exc:
                hits.append(f"Unreadable file {fp}: {exc}")
                continue
            rel = str(fp.relative_to(root_label)).replace("\\", "/") if root_label in fp.parents else str(fp)
            for pat_name, regex in CREDENTIAL_PATTERNS:
                match = regex.search(text)
                if match:
                    line_no = text[: match.start()].count("\n") + 1
                    snippet = match.group(0)[:24] + ("..." if len(match.group(0)) > 24 else "")
                    hits.append(f"{rel}:{line_no} matched {pat_name} ({snippet})")
    return hits


def check_pack_static(engine_dir: Path, pack_slug: str, strict_zero_diff: bool, runner: GateRunner) -> None:
    pack_dir = engine_dir / "packs" / pack_slug
    if not pack_dir.is_dir():
        runner.fail(f"Pack directory not found: {pack_dir}")
        return

    parsed_shards: dict[str, Any] = {}
    placeholder_hits: list[str] = []
    emoji_hits: list[str] = []

    for rel in REQUIRED_SHARDS:
        fp = pack_dir / rel
        if not fp.is_file():
            runner.fail(f"Missing required shard: packs/{pack_slug}/{rel}")
            continue
        raw = fp.read_bytes()
        if raw.startswith(codecs.BOM_UTF8):
            runner.fail(f"UTF-8 BOM detected in packs/{pack_slug}/{rel} (must be UTF-8 without BOM)")
            continue
        try:
            text = raw.decode("utf-8")
            parsed_shards[rel] = json.loads(text)
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            runner.fail(f"Invalid UTF-8/JSON in packs/{pack_slug}/{rel}: {exc}")
            continue

        if PLACEHOLDER_RE.search(text):
            placeholder_hits.append(rel)
        m_emoji = EMOJI_RE.search(text)
        if m_emoji:
            line_no = text[: m_emoji.start()].count("\n") + 1
            emoji_hits.append(f"{rel}:{line_no} ({repr(m_emoji.group(0))})")

    if len(parsed_shards) == len(REQUIRED_SHARDS):
        runner.ok(f"All {len(REQUIRED_SHARDS)} JSON shards exist and parse as clean UTF-8 ({pack_slug})")

    if placeholder_hits:
        runner.fail(f"Placeholder markers (TODO/TBD/FIXME/PLACEHOLDER) found in: {', '.join(placeholder_hits)}")
    else:
        runner.ok("Zero placeholder markers in pack JSON shards")

    if emoji_hits:
        runner.fail(f"Emoji characters forbidden in pack JSON (A-23): {', '.join(emoji_hits[:5])}")
    else:
        runner.ok("Zero Emoji characters in pack labels/titles")

    # Custom/ LOC check (A-01)
    custom_loc = count_custom_loc(pack_dir / "custom")
    runner.metrics["custom_ts_loc"] = custom_loc
    if custom_loc == 0:
        runner.ok("A-01 custom/ TS/TSX LOC = 0")
    else:
        runner.warn(f"A-01 custom/ TS/TSX LOC = {custom_loc} (target 0 for covered archetypes)")

    # Regulatory filing locator hygiene check (A-02 / N23)
    meta = parsed_shards.get("meta.json")
    if isinstance(meta, dict):
        reg_errors: list[str] = []
        reg_count = 0
        for src in meta.get("sources", []):
            if not isinstance(src, dict) or src.get("authority_tier") != "regulatory_filing":
                continue
            reg_count += 1
            sid = src.get("source_id", "<unknown>")
            loc = str(src.get("url_or_locator", "")).strip()
            form = str(src.get("filing_form", "")).strip()
            if not loc:
                reg_errors.append(f"{sid}: empty url_or_locator")
                continue
            if re.match(r"^https?://", loc, re.IGNORECASE):
                if SUSPECT_SECONDARY_URL_DOMAIN_RE.search(loc):
                    reg_errors.append(f"{sid}: third-party blog/media URL '{loc}'")
                elif SUSPECT_SECONDARY_LOCATOR_RE.search(loc):
                    reg_errors.append(f"{sid}: secondary summary/API marker in URL '{loc}'")
            else:
                norm_loc = loc.split("#", 1)[0].replace("\\", "/")
                if SUSPECT_SECONDARY_LOCATOR_RE.search(norm_loc):
                    reg_errors.append(f"{sid}: secondary summary/API marker in local locator '{loc}'")
                elif not VALID_PRIMARY_LOCAL_LOCATOR_RE.match(norm_loc):
                    reg_errors.append(f"{sid}: local regulatory_filing must live under docs/primary_filings/ ('{loc}')")
                else:
                    disk_path = engine_dir / norm_loc
                    if not disk_path.is_file():
                        reg_errors.append(f"{sid}: primary filing extract missing on disk ({norm_loc})")
            if not VALID_FILING_FORM_RE.search(form):
                reg_errors.append(f"{sid}: invalid or missing filing_form ('{form}')")

        if reg_errors:
            for err in reg_errors:
                runner.fail(f"A-02 regulatory_filing violation: {err}")
        elif reg_count == 0:
            runner.warn("No regulatory_filing source card found in meta.json")
        else:
            runner.ok(f"A-02 regulatory_filing provenance verified ({reg_count} primary filing cards)")

    # Optional strict zero-engine-diff check
    if strict_zero_diff:
        res = run_cmd(["git", "status", "--porcelain"], engine_dir)
        if res.returncode != 0:
            runner.warn(f"Could not inspect git status in {engine_dir}: {res.stderr.strip()}")
        else:
            outside: list[str] = []
            pack_prefix = f"packs/{pack_slug}/"
            for line in res.stdout.splitlines():
                if len(line) < 4:
                    continue
                rel_p = line[3:].strip().strip('"').replace("\\", "/")
                if " -> " in rel_p:
                    rel_p = rel_p.split(" -> ", 1)[1].strip('"')
                if (
                    rel_p.startswith(pack_prefix)
                    or rel_p.startswith("docs/primary_filings/")
                    or rel_p in ALLOWED_REGISTRY_FILES
                ):
                    continue
                outside.append(rel_p)
            if outside:
                runner.fail(
                    f"A-01 --strict-zero-engine-diff violation; unexpected engine edits: {', '.join(outside[:8])}"
                )
            else:
                runner.ok("A-01 --strict-zero-engine-diff passed (0 core engine edits)")


def check_target_pack_via_engine_api(engine_dir: Path, pack_slug: str, runner: GateRunner) -> None:
    """Runs loadCompanyPack + compileCompanyPack + runGateA13..A18 directly on the target pack."""
    dist_index = engine_dir / "dist-test" / "src" / "index.js"
    if not dist_index.is_file():
        runner.fail(f"Compiled engine test bundle missing: {dist_index}")
        return

    node_script = r"""
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
const [engineDir, slug] = process.argv.slice(1);
const mod = await import(pathToFileURL(join(engineDir, 'dist-test', 'src', 'index.js')).href);
const pack = mod.loadCompanyPack(join(engineDir, 'packs', slug));
const cp = mod.compileCompanyPack(pack);
const outcomes = [
  mod.runGateA13([cp]),
  mod.runGateA14([cp], 2000),
  mod.runGateA15([cp]),
  mod.runGateA16([cp]),
  mod.runGateA17([cp]),
  mod.runGateA18([cp]),
];
const summary = {
  slug,
  customTsLines: pack.customTsLines,
  gates: outcomes.map((o) => ({
    gateId: o.gateId,
    passed: o.passed,
    totalAssertions: o.totalAssertions,
    elapsedMs: Number(o.elapsedMs.toFixed(1)),
    errors: o.errors.slice(0, 5),
  })),
  allPassed: outcomes.every((o) => o.passed),
};
console.log(JSON.stringify(summary));
process.exit(summary.allPassed ? 0 : 1);
"""
    res = run_cmd(["node", "--input-type=module", "-e", node_script, str(engine_dir), pack_slug], engine_dir)
    if res.returncode != 0:
        runner.fail(
            f"Target pack A-13..A-18 audit failed for '{pack_slug}':\n{res.stdout.strip()}\n{res.stderr.strip()}"
        )
        return
    try:
        data = json.loads(res.stdout.strip().splitlines()[-1])
        total_assertions = sum(g["totalAssertions"] for g in data["gates"])
        runner.metrics["target_pack_gate_assertions"] = total_assertions
        runner.ok(f"Target pack '{pack_slug}' standalone A-13..A-18 audit passed ({total_assertions} assertions)")
    except (ValueError, KeyError, IndexError):
        runner.ok(f"Target pack '{pack_slug}' standalone A-13..A-18 audit passed")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run full-chain static, math, build, A-24 compliance, and Chrome gates on a Company Anatomia v2.2 Pack."
    )
    parser.add_argument("--engine", required=True, help="Path to the Company Anatomia v2.2 engine repo")
    parser.add_argument("--pack", required=True, help="Target pack slug under <engine>/packs/<slug>")
    parser.add_argument("--port", type=int, default=4196, help="Isolated preview port for Chrome gates (default: 4196)")
    parser.add_argument("--allow-4173", action="store_true", help="Explicitly allow port 4173 (refused by default to protect live recording)")
    parser.add_argument("--all-packs", action="store_true", help="Run Headless Chrome gates across all registered packs instead of only --pack")
    parser.add_argument("--skip-browser", action="store_true", help="Skip 4-suite headless Chrome browser gates")
    parser.add_argument("--strict-zero-engine-diff", action="store_true", help="Fail if git status shows edits outside pack, primary_filings, and registry")
    parser.add_argument("--receipt", default=None, help="Optional JSON receipt output path")
    args = parser.parse_args(argv)

    engine_dir = Path(args.engine).resolve()
    runner = GateRunner()

    if not (engine_dir / "package.json").is_file():
        runner.fail(f"Engine package.json not found in {engine_dir}")
        return 1

    # Port 4173 safety guard BEFORE doing anything else when browser gate is enabled
    if not args.skip_browser and args.port == 4173 and not args.allow_4173:
        runner.fail(
            "Refusing --port 4173 by default to protect active live recording server (pass an isolated port like --port 4196 or --allow-4173)."
        )
        return 1

    # 1. Static pack structure, custom/ LOC & hygiene
    check_pack_static(engine_dir, args.pack, args.strict_zero_engine_diff, runner)

    # 2. Typecheck, Unit Tests, Stage 1 Gates + Target Pack Standalone Gate
    for label, cmd in (
        ("npm run typecheck", "npm run typecheck"),
        ("npm test", "npm test"),
        ("npm run gate:stage1", "npm run gate:stage1"),
    ):
        res = run_cmd(cmd, engine_dir, shell=True)
        if res.returncode != 0:
            runner.fail(f"{label} failed (exit={res.returncode}):\n{(res.stdout + res.stderr)[-1200:]}")
        else:
            runner.ok(f"{label} passed")

    check_target_pack_via_engine_api(engine_dir, args.pack, runner)

    # 3. Production build + A-24 zero-credential / compliance scan
    build_res = run_cmd("npm run build", engine_dir, shell=True)
    if build_res.returncode != 0:
        runner.fail(f"npm run build failed (exit={build_res.returncode}):\n{(build_res.stdout + build_res.stderr)[-1200:]}")
    else:
        dist_dir = engine_dir / "dist"
        if not (dist_dir / "index.html").is_file():
            runner.fail("npm run build succeeded but dist/index.html is missing")
        else:
            runner.ok("npm run build passed (dist/index.html verified)")

        cred_hits = scan_credentials([engine_dir / "packs" / args.pack, dist_dir], engine_dir)
        runner.metrics["a24_credential_hits"] = len(cred_hits)
        if cred_hits:
            for h in cred_hits[:10]:
                runner.fail(f"A-24 credential/path leak: {h}")
        else:
            runner.ok(f"A-24 zero-credential & compliance scan passed across packs/{args.pack}/ and dist/")

    # 4. Isolated-port 4-suite Headless Chrome Browser Gate
    if args.skip_browser:
        runner.warn("Headless Chrome 4-suite browser gate skipped (--skip-browser)")
    else:
        browser_cmd = ["node", "scripts/run-browser-gates.mjs", "--port", str(args.port)]
        if not args.all_packs:
            browser_cmd.extend(["--pack", args.pack])
        browser_res = run_cmd(browser_cmd, engine_dir)
        scope_label = "all registered packs" if args.all_packs else f"pack '{args.pack}'"
        if browser_res.returncode != 0:
            runner.fail(
                f"4-suite Headless Chrome gate ({scope_label}) failed on port {args.port}:\n{(browser_res.stdout + browser_res.stderr)[-1500:]}"
            )
        else:
            runner.ok(f"4-suite Headless Chrome browser gate ({scope_label}) passed on isolated port {args.port}")

    verdict = "PASS" if not runner.failures else "FAIL"
    print("--------------------------------------------------------------------------------")
    print(
        f"VALIDATE_PACK VERDICT [{args.pack}]: {verdict} "
        f"(pass={len(runner.passes)}, warn={len(runner.warnings)}, fail={len(runner.failures)})"
    )

    if args.receipt:
        receipt_path = Path(args.receipt).resolve()
        receipt_path.parent.mkdir(parents=True, exist_ok=True)
        receipt_path.write_text(
            json.dumps(
                {
                    "pack": args.pack,
                    "engine": str(engine_dir),
                    "verdict": verdict,
                    "passes": runner.passes,
                    "warnings": runner.warnings,
                    "failures": runner.failures,
                    "metrics": runner.metrics,
                },
                ensure_ascii=False,
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )

    return 0 if not runner.failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
