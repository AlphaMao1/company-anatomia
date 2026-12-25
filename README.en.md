# Company Anatomia

**[简体中文 README →](README.md)** | **English** · **[Live Interactive Workbench →](https://alphamao1.github.io/company-anatomia/)** · **[Modeling Methodology →](docs/MODELING_METHODOLOGY.en.md)**

<p align="center">
  <img src="./assets/hero_three_benchmarks.png" alt="Company Anatomia — SpaceX × Mixue × Alibaba" width="100%" />
</p>

> A cross-industry commercial anatomy and deterministic valuation engine inspired by Leonardo da Vinci's anatomical plates (**dissect, rather than explain**) and Charles & Ray Eames's *Powers of Ten* (**`01 Market Space → 06 Unit Model + ∑ Valuation & 3-Statement`**). Pure client-side 60fps execution with zero backend dependencies, shipped with three heterogeneous flagship packs (**SpaceX**, **Mixue Group**, and **Alibaba Group**), dual visual themes (**Studio Light ⇄ Codex Manuscript**), and non-invasive **Chinese ⇄ English** switching.

---

## Why Company Anatomia Exists

Conventional equity research splits business intuition from financial mechanics into two disconnected artifacts: static slide diagrams and brittle multi-tab spreadsheets. Change a single physical operating assumption—booster refurbishment cost, daily cups per store, liquid-cooled AI rack utilization, or marketplace take rate—and the narrative slides immediately drift out of sync with the three-statement model.

**Zoom vertically across six spatial layers (`01 Market Space → 06 Unit Model + ∑ Valuation & 3-Statements`), and span horizontally across time—locking audited actuals on the left while dialing physical leaf valves to project the next five years on the right. Hundreds of fragmented filing pages collapse into one zoomable, reconcilable spatial map: hand the grunt work of data extraction to AI, and keep judgment firmly in human hands.**

- **Six-Layer Powers-of-Ten Spatial Scale**: Move continuously from `01 Market Space` (5-axis de-watered TAM/SAM/SOM envelope), `02 Value Chain` (directed material/bit flows and margin capture), `03 Peer Arena` (1:1 proportional architectural comparison), `04 Company Ledger` (zero-break conservation Sankey with off-statement isolation), and `05 Scaling Engine` (`vintage()` cohort depreciation/retention pools and payback flywheel), down into `06 Unit Model` (single-cut 100% exploded BOM dissection) and `∑ Valuation & 3-Statement`.
- **Leaf-Only Physical Valve Sandbox**: Every slider in the right-hand sandbox binds strictly to an exogenous **leaf physical driver**—never directly overwriting derived accounting outputs such as gross margin or net income. Adjust any valve and all six spatial layers, the 3-statement consolidation, segment SOTP, and joint-scenario expectation recompute within **16ms**.
- **1:1 Flip to Ledger & Formulas**: Every anatomical plate flips directly to its underlying numerical table and AST expression formulas, with primary-filing cell citations (`SEC 424B4 / 20-F / 6-K`, `HKEX Annual Reports`).

---

## Three Cross-Industry Flagship Packs (Same Core Engine, Zero Custom Branches)

The core engine (`src/`) and workbench (`web/`) contain zero company-specific code branches. The exact same declarative Pack contract drives three structurally distinct business models:

| Company | Business Medium | Primary Filings | Core Anatomical Mechanics | Base SOTP / Joint E[V] |
| :--- | :--- | :--- | :--- | :--- |
| **SpaceX** (`spacex-spcx`) | Heavy hardtech aerospace × satellite broadband × orbital/terrestrial AI compute | SEC 424B4 / 10-Q & public filings | Reusable booster launch BOM, Starlink satellite/terminal `vintage()` depreciation cohorts, xAI carve-out toggle | `$129.73` / `$184.97` (USD) |
| **Mixue Group** (`mixue-02097`) | 60,000-store franchise retail × vertically integrated supply chain | HKEX 02097.HK FY25 Annual Report | Tier-1/2, lower-tier & overseas geographic penetration terrain, per-cup ingredient BOM, 12–15 month franchisee payback flywheel, IFRS 16 lease accounting | `HK$415.31` / `HK$416.72` (HKD) |
| **Alibaba Group** (`alibaba-baba`) | Two-sided e-commerce marketplace × logistics × AI cloud infrastructure | SEC 20-F / 6-K & HKEX FF301 | RMB 8.15T ecosystem GMV strictly quarantined off-statement, per-RMB-100 GMV monetization funnel, 100MW liquid-cooled AI cluster per-1M-token ledger, RMB 380B CapEx 6-year server `vintage()` pool, CNY→HKD FX bridge | `HK$126.63` / `HK$132.09` (HKD) |

---

## Core Breakthrough: Physicalizing Intangible Businesses (E-Commerce, SaaS, AI)

Tangible hardtech businesses—rockets, central kitchens, retail stores—map naturally onto physical drawings. By contrast, **e-commerce marketplaces, enterprise SaaS, AI inference APIs, and clearing networks** appear intangible. Hard-coding industry templates would lock the engine into a handful of cases.

Instead, Company Anatomia embeds an executable **4-Law Business Physicalization Engine** (`src/methodology/`) and a **12-Primitive Composable Parametric CAD Grammar**:

1. **Law 1 · Conserved Physical Substrate & Hard Bottleneck Anchor**: Every "pure-bits" business still runs on conserved physical or contractual substrates—e-commerce is bound by `CNY 100 cleared GMV × take-rate gate × parcel fulfillment throughput`; AI cloud is bound by `MW liquid-cooled power ceiling × per-1M-token inference economics`; enterprise SaaS is bound by `annual seat cohorts × net dollar retention (NRR) × CAC payback`.
2. **Law 2 · Powers-of-Ten Scale Ladder (`10⁰ → 10⁵ → 10⁸ → S4 → 10¹¹`)**: Running `deriveCompanyMethodologyBlueprint()` on any compiled `CompanyPack` introspects its live `10⁰` atomic economic unit, `10⁵` cellular payback loop, `10⁸` `vintage()` asset/cohort pools and `lag()` feedback loops, `S4` GAAP consolidation boundary vs. off-statement metrics, and `10¹¹` 5-axis market ceiling.
3. **Law 3 · Six Non-Locked Composable Spatial Mechanisms**: Rather than fixed industry skins, mechanics map onto six universal spatial engineering rigs:

| Layer | Composable Spatial Mechanism | Tangible Hardtech / Retail Example | Intangible E-Commerce / SaaS / AI Example |
| :--- | :--- | :--- | :--- |
| `01 Market Space` | **Capacity Envelope & Penetration Vernier** (`capacity_envelope_gauge`) | Orbital payload ceiling / beverage store density cap | Liquid-cooled AI datacenter MW cap × online retail penetration |
| `02 Value Chain` | **Directed Flow Conduit & Take-Rate Gate** (`flow_conduit_and_take_rate_gate`) | Raw materials → central plant → franchise storefronts | GPUs/optics/green power → matching/cloud kernel → merchants & API users |
| `03 Peer Arena` | **1:1 Dual-Axis Proportional Apparatus** (`proportional_apparatus_benchmark`) | Payload mass × launch cost / store footprint × self-supply | AI compute MW × fulfillment ownership (45° red hatch marks burn/waste) |
| `04 Company Ledger` | **Dual-Slot Conservation Sankey** (`balanced_conservation_ledger`) | Strictly `>=0` flows + profit/loss balance hubs | Inter-segment eliminations + dashed off-statement GMV / Backlog isolation |
| `05 Scaling Engine` | **Multi-Vintage Cohort & Lag Flywheel** (`vintage_cohort_flywheel_rig`) | Satellite launch vintages / store opening cohorts | 6-year AI server `vintage()` depreciation / annual SaaS NRR retention cohorts |
| `06 Unit Model` | **Single-Cut Layered Value Dissection** (`layered_cutaway_stack`) | Multi-stage rocket BOM / store buildout & per-cup BOM | Compute/Power Substrate → Matching/Kernel Engine → Monetization Take-Rate Gate |

4. **Law 4 · Leaf-Valve to Joint-Valuation Causal Closure**: Click **`[Method]`** in the workbench top bar at any time to inspect the live 4-Law blueprint for the active company alongside composable CAD recipes for unseen archetypes (B2B SaaS, E-Commerce Marketplace, Semiconductor Fab, Hardtech Manufacturer). See [docs/MODELING_METHODOLOGY.en.md](docs/MODELING_METHODOLOGY.en.md) for the full specification.

---

## Mathematical & Visual Craft Guardrails

- **Deterministic Evaluation Core**: Whitelisted recursive-descent AST parser (zero `eval` / `new Function`), topologically sorted onto contiguous `Float64Array` buffers with native `vintage()` cohort aging and `lag()` feedback operators—sustaining `< 16ms` interactive slider recalculation at 60fps.
- **Minimal Complete 3-Statement Kernel**: Supports both `US_GAAP` and `IFRS_HKFRS16` profiles with cash as the unique balance-sheet plug (`bsBalanceError = 0`) and strict single-count SBC discipline (never double-counted across FCF and diluted share count).
- **Segment SOTP + Cartesian Joint-Scenario Valuation**: Joint scenario probability tables explicitly isolate the **cross-factor interaction term**, preventing nonlinear multiplicative effects from hiding inside linear additivity.
- **Technical-Drafting 3D / 2.5D Rendering**: Single global WebGL context with inverted-hull averaged-normal ink outlines and crisp architectural seam lines (zero naked primitive boxes); dual skins (`Studio` ⇄ `Codex`) and non-invasive bilingual switching (`lang === 'zh'` returns the untouched canonical pack by strict identity, while `lang === 'en'` overlays memoized institutional English sidecars with bit-exact valuation parity).

---

## For AI Agents & Developers

### Install the Bundled Agent Skill

This repository bundles a portable, zero-machine-path Agent Skill under [`skills/company-anatomia/`](skills/company-anatomia/SKILL.md) covering dual-mode primary-filing extraction, the 4-Law intangible physicalization methodology, `scaffold_pack.py`, and the `validate_pack.py` verification pipeline:

```bash
npx skills add AlphaMao1/company-anatomia
```

### Architecture: Engine vs. Declarative Pack Boundary

```text
company-anatomia/
├── src/
│   ├── schema/          # Zod contracts (meta / scene / unit / fleet / drivers / accounting / valuation)
│   ├── engine/          # Whitelisted AST, Float64Array evaluator, vintage/lag, 3-statement, SOTP & scenarios
│   ├── methodology/     # 4-Law Physicalization Engine + 12 Composable Parametric CAD Primitives
│   ├── i18n/            # Non-invasive Pack Sidecar Localizer (strict === identity for default 'zh')
│   ├── stage2/          # Scene DSL evaluator, URL state codec, exploded sheet slicing & match-cut pose
│   └── audit/           # Automated A-13 .. A-18 mathematical, 2,000-LHS fuzz & anti-washout auditors
├── web/                 # React 19 + Three.js + Zustand single-canvas workbench, dual themes & i18n UI
├── packs/
│   ├── spacex-spcx/     # SpaceX declarative pack + i18n.en.json
│   ├── mixue-02097/     # Mixue Group declarative pack + i18n.en.json
│   └── alibaba-baba/    # Alibaba Group declarative pack + i18n.en.json
├── skills/
│   └── company-anatomia/ # Portable Agent Skill (SKILL.md / references / scaffold & validate scripts)
├── tests/               # Node test suites (math, 3-statement, valuation, methodology, i18n parity, gates)
├── scripts/             # Stage 1 benchmark gate + 4 headless Chrome visual/spatial verification suites
└── docs/                # Master architecture constitution & bilingual modeling methodology docs
```

### Local Setup & Build

Requires Node.js `>= 20`.

```bash
# 1. Install dependencies
npm ci

# 2. Launch local dev workbench
npm run dev

# 3. Run typecheck, unit test suite, and Stage 1 mathematical & LHS fuzz gate
npm run typecheck
npm test
npm run gate:stage1

# 4. Build static bundle with relative ./assets/ paths for GitHub Pages or subpath hosting
npm run build:pages
```

Shareable URL query parameters preserve exact workbench state, e.g.:
- `?c=alibaba-baba` (default Simplified Chinese workbench on Alibaba)
- `?c=alibaba-baba&lang=en&theme=codex` (English workbench in Codex manuscript skin)

### `@company-anatomia` v2.2 Five-Step Pack Production Pipeline

To model any new company without modifying core engine logic:

1. **Primary-Filing Extraction & Substrate Anchoring**: Extract audited filing figures and anchor the Law-1 physical/contractual substrates plus Law-2 scale ladder (`10⁰ → 10¹¹`).
2. **Declarative Pack Authoring**: Populate `meta.json`, `scene.json`, and `model/{unit,fleet,segments,drivers,scenarios,accounting,valuation}.json` under `packs/<slug>/`, plus optional `i18n.en.json`.
3. **Stage 1 Mathematical & LHS Gate (`npm run gate:stage1`)**: Validate 3-statement balance, zero `eval`/slug leakage, and 2,000-sample Latin Hypercube fuzzing.
4. **Unit & Bilingual Parity Suite (`npm test`)**: Verify AST evaluation, zero-NaN composable CAD assemblies, strict `'zh'` identity, and bit-exact `'en'` valuation parity.
5. **Headless Browser Verification (`npm run gate:browser`)**: Verify single WebGL context, zero label overlap/truncation, S4 Sankey legibility, and S6 8-connected exploded pixel counts across `1280×800 / 1440×900 / 1920×1080` and both visual themes.

---

## Documentation, Licensing & Disclaimer

- Master Architecture Specification: [docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md](docs/MASTER_SPEC_AND_AUDIT_CHECKLIST.md)
- Modeling Methodology Reference: [中文版](docs/MODELING_METHODOLOGY.md) | [English](docs/MODELING_METHODOLOGY.en.md)
- Bundled Agent Skill: [skills/company-anatomia/SKILL.md](skills/company-anatomia/SKILL.md)
- Open-Source License & Attribution: Released under **[Apache License 2.0](LICENSE)**. Any redistribution, fork, or derivative work must preserve the root **[NOTICE](NOTICE)** file and credit `Company Anatomia by AlphaMao1` pursuant to Section 4(d).
- Financial Disclaimer: All bundled company packs (including SpaceX, Mixue Group, and Alibaba Group), primary-filing extracts, physical driver calibrations, and SOTP / DCF valuation scenarios are provided strictly for commercial-model research and educational demonstration, and do not constitute investment advice.
