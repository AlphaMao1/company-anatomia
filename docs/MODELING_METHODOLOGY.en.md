# Company Anatomia Business Physicalization & Modeling Methodology

**[简体中文版本 →](MODELING_METHODOLOGY.md)** | **English** · **[Back to Repository README →](../README.en.md)**

> **Core Thesis**: Faced with wildly heterogeneous business species—orbital rockets, 60,000-store franchise chains, two-sided e-commerce marketplaces, enterprise SaaS, AI inference APIs, or payment clearing networks—a modeling engine must never lock itself into hard-coded industry templates. Instead, it must encode an **executable, auditable, composable methodology** that turns even intangible businesses into conserved physical-spatial engineering mechanisms.

---

## 1. Why Industry-Locked Templates Always Fail

Conventional visual research tools hit a wall the moment they leave their first sector: they build a custom rocket scene for aerospace, a custom storefront for retail, and then collapse into generic bar charts or naked single `BoxGeometry` toy blocks whenever confronted with an e-commerce platform, cloud provider, or B2B software vendor.

In reality, there is no metaphysical divide between "hardtech" and "pure software". Every business operates across one of three physical media (`BusinessMedium`):

1. **`atoms`**: Value is carried directly by physical mass, industrial throughput, or geographic footprints (aerospace launch, semiconductor fabs, energy grids, beverage supply chains).
2. **`bits`**: Value is delivered as software seats, inference tokens, or transaction clearing—yet still rests on conserved physical compute/power limits or contractual cohort stocks (enterprise SaaS, AI MaaS, clearing networks).
3. **`hybrid_atoms_bits`**: Value couples a software monetization engine with heavy physical infrastructure (Alibaba combining marketplace take rates with Cainiao logistics and liquid-cooled AI datacenters; SpaceX combining reusable boosters with Starlink recurring subscriptions).

---

## 2. The 4-Law Business Physicalization Engine (`src/methodology/physicalizationEngine.ts`)

Rather than living only in prose, Company Anatomia executes the methodology directly inside the TypeScript core. Calling `deriveCompanyMethodologyBlueprint(compiledPack, lang)` introspects any declarative `CompanyPack` to audit and expose its live physical abstraction.

### Law 1 · Conserved Physical Substrate & Hard Bottleneck Anchor

> **Rule**: No business is truly substrate-free. Without a conserved physical or contractual unit, there is no ceiling on growth and no closed three-statement conservation law.

The engine defines a canonical cross-industry substrate catalog (`PHYSICAL_SUBSTRATE_CATALOG`):

| Substrate ID | Business Archetype | Canonical Unit | Hard Physical / Contractual Bottleneck |
| :--- | :--- | :--- | :--- |
| `kg_orbital_payload` | Commercial Aerospace / Orbital Infra | `kg / flight`, `t / yr` | Pad cadence, booster refurbishment turnaround, LEO spectrum/slots |
| `sqm_retail_footprint` | Franchise Retail / F&B Supply Chain | `stores`, `cups / store-day` | Trade-area saturation, franchisee payback period, cold-chain radius |
| `mw_liquid_compute` | Cloud / AI Compute Infrastructure | `MW`, `cluster racks` | Substation utility power approvals, liquid cooling PUE, 6-year server depreciation |
| `million_inference_tokens` | AI Foundation APIs / MaaS | `1M tokens` | Cluster utilization, HBM bandwidth, per-token depreciation & power cost |
| `hundred_ccy_cleared_gmv` | Two-Sided E-Commerce / Marketplaces | `100 CCY GMV` | Cleared payment GMV pool, take-rate monetization gate, merchant ROI ceiling |
| `enterprise_seat_cohort` | B2B SaaS / Enterprise Software | `annual seat cohort` | New-logo CAC, Net Dollar Retention (NRR), expansion vs. logo churn |
| `fulfillment_parcel_flow` | Logistics / On-Demand Fulfillment | `parcels / day` | Sortation hub peak throughput, line-haul load factor, unit fulfillment cost |

### Law 2 · Powers-of-Ten Scale Ladder (`10⁰ → 10⁵ → 10⁸ → S4 → 10¹¹`)

Every company—tangible or intangible—must align mathematically and spatially across five nested scale rungs:

1. **`10⁰` Atomic Economic Unit (S6 Unit Model)**: The smallest indivisible revenue-and-cost slice.
   - *Tangible*: One orbital launch BOM, or one freshly brewed beverage cup.
   - *Intangible*: RMB 100 of cleared marketplace GMV passing through CMR take rate, merchant incentives, and compute allocation; 1 million AI inference tokens passing through power + server depreciation + gross margin; or one enterprise SaaS seat-month.
2. **`10⁵` Cellular Profit Unit (S6/S5 Cell)**: The repeatable operating cell built from `10⁰` atoms (one 100MW liquid-cooled datacenter, one franchised storefront, one annual enterprise customer cohort), governed by upfront CapEx/CAC and cash payback period.
3. **`10⁸` Multi-Vintage Stock & Cohort Pools (S5 Scaling Engine)**: Scaling is never linear multiplication—it is the superposition of historical and newly added cohorts over time. Native `vintage()` operators model both:
   - *Physical Asset Vintages*: e.g. Alibaba's RMB 380B AI CapEx wave depreciating over 6-year server lifecycles, or Starlink satellites replacing on 5-year orbital lifetimes.
   - *Intangible Customer Cohorts*: e.g. annual SaaS ARR cohorts compounding or decaying via NRR curves, paired with `lag()` operators capturing delayed monetization of R&D or S&M spend.
4. **`S4` GAAP Consolidation Boundary & Off-Statement Quarantine**:
   - The single most common modeling error in e-commerce and fintech is mixing GMV or transaction volume into GAAP revenue. S4 mandates dashed off-statement isolation cards for non-GAAP operating volumes (e.g. RMB 8.15T ecosystem GMV, RPO/Backlog, Net New ARR), while the Sankey ledger strictly conserves recognized accounting flows and zeroes out inter-segment eliminations explicitly.
5. **`10¹¹` Five-Axis De-Watered Market Envelope (S1 Market Space)**:
   - Every top-down TAM/SAM/SOM estimate must de-water explicitly across five orthogonal axes (`geography × customer segment × willingness-to-pay × physical supply ceiling × regulatory boundary`), cross-checking S5 capacity expansion against S1 ceilings.

### Law 3 · Six Non-Locked Composable Spatial Mechanisms

To eliminate per-industry UI forks, the workbench maps every layer onto six universal engineering mechanisms (`SPATIAL_MECHANISM_TAXONOMY`):

1. **`capacity_envelope_gauge` (S1)**: 3D volumetric envelopes with vernier scale gantries contrasting live stock/penetration against hard physical or market ceilings.
2. **`flow_conduit_and_take_rate_gate` (S2)**: Directed upstream-to-downstream conduits paired with margin-capture step-down gates exposing value-chain pricing power.
3. **`proportional_apparatus_benchmark` (S3)**: 1:1 dual-axis scale arena comparing competitors along capacity/footprint vs. efficiency/self-ownership, with 45° red diagonal hatching reserved strictly for cash burn or structural waste.
4. **`balanced_conservation_ledger` (S4)**: Strictly `>= 0` Sankey links with dual-slot profit/deficit hubs (`balanceErrorPx <= 0.5px`), routing deficits via hatched upward injection so conservation never breaks.
5. **`vintage_cohort_flywheel_rig` (S5)**: Side-by-side multi-vintage stock stacking and cellular payback flywheel showing how aggressive CapEx or CAC translates into near-term depreciation/burn before unlocking mid-term FCF.
6. **`layered_cutaway_stack` (S6)**: Single-cut 100% exploded dissection. Hardware packs slice physical mechanical assemblies; software/e-commerce packs slice architectural value layers: **Compute/Power Substrate → Matching/Scheduling Kernel → Monetization Take-Rate / Seat Gate**.

### Law 4 · Leaf-Valve to Joint-Valuation Causal Closure

`deriveCompanyMethodologyBlueprint()` continuously audits four invariants:
- `100%` of interactive sliders bind exclusively to leaf physical drivers (never overriding derived accounting totals);
- Active operational ceilings surface as named constraint badges rather than silent clamps;
- Cash acts as the unique balance-sheet plug across every forecast period (`bsBalanceError = 0`);
- Segment SOTP, EV-to-Equity bridge (including cross-currency FX translation), and Cartesian joint-scenario expectation close end-to-end.

---

## 3. Twelve Composable Parametric CAD Primitives (`src/methodology/composableCadSpec.ts`)

In the orthographic 3D technical-drafting renderer, unseen industries must neither depend on hard-coded scenes nor fall back to single primitive `BoxGeometry` cubes. The engine ships a Zod-validated `ComposableCadAssemblySchema` and `buildComposableCadAssembly()` compiler producing material-bucketed merged `BufferGeometry` plus crisp architectural `SeamCollector` line segments across **12 multi-part parametric mechanical primitives**:

| Primitive `kind` | Multi-Part Engineering Geometry | Primary Domain Mapping |
| :--- | :--- | :--- |
| `stepped_survey_plinth` | Three-tier survey foundation + registration corner lugs | Universal diorama & benchmark plinth |
| `vernier_capacity_gantry` | Bridge gantry + graduated vernier slider collar | S1 market ceiling & penetration gauge |
| `liquid_compute_rack_pod` | Liquid-cooled compute rack bay + overhead busway + coolant manifolds | AI compute clusters & cloud capacity |
| `rooftop_chiller_array` | Rooftop chiller bank + heat-exchanger fins + fan shrouds | Datacenter thermal load & industrial cooling |
| `substation_transformer_yard` | Finned substation transformers + insulator banks + HV portal | Grid utility power ceiling & green energy feed |
| `pressurized_vessel_column` | Pressurized vertical vessel + stiffening rings + domed cap + skirt | Launch propellant tanks, reactors, beverage silos |
| `truss_gantry_tower` | Open space-frame truss tower + X-bracing + cantilevered arm | Launch towers, port cranes, heavy gantry rigs |
| `sawtooth_factory_bay` | Sawtooth daylight factory bay + column ribs + loading canopy | Central kitchens, wafer fabs, assembly plants |
| `fulfillment_dock_shed` | Multi-bay fulfillment hub + dock apron + sortation chutes | Logistics hubs & e-commerce parcel depots |
| `bilateral_clearing_switchboard` | Dual-bus clearing switchboard + upstream/downstream rails + central take-rate gate | **E-commerce marketplaces, payment clearing, exchanges** |
| `saas_cohort_layer_cake` | Stacked annual cohort tiers + central spine + NRR expansion collars | **Enterprise SaaS ARR/NRR cohort architecture** |
| `conduit_busway_bridge` | Elevated enclosed busway bridge + portal piers + flange joints | Cross-station power, data, or material conduits |

### Four Built-In Unseen Archetype Recipes (`COMPOSABLE_CAD_PRESET_RECIPES`)

The core exports four ready-to-render declarative CAD compositions demonstrating zero-template generalization:
1. **`b2b_saas`**: `stepped_survey_plinth` + `saas_cohort_layer_cake` + `bilateral_clearing_switchboard` + `liquid_compute_rack_pod` + `conduit_busway_bridge`.
2. **`ecommerce_marketplace`**: `stepped_survey_plinth` + `bilateral_clearing_switchboard` + `fulfillment_dock_shed` + `vernier_capacity_gantry` + `conduit_busway_bridge`.
3. **`semiconductor_fab`**: `stepped_survey_plinth` + `sawtooth_factory_bay` + `substation_transformer_yard` + `rooftop_chiller_array` + `conduit_busway_bridge`.
4. **`hardtech_manufacturer`**: `stepped_survey_plinth` + `truss_gantry_tower` + `pressurized_vessel_column` + `sawtooth_factory_bay` + `vernier_capacity_gantry`.

---

## 4. Six-Question Onboarding Checklist for Any New Company Pack

Before authoring `packs/<slug>/`, answer these six structural questions to lock the entire model skeleton cleanly:

1. **Medium**: Is the business `atoms`, `bits`, or `hybrid_atoms_bits`?
2. **Atomic Unit (`10⁰`)**: Dissected to a single unit of work or transaction, what are its exact revenue and variable-cost components (e.g., RMB 100 GMV, 1M inference tokens, 1 SaaS seat-month, 1 beverage cup, 1 launch)?
3. **Cohorts & Lags (`10⁸`)**: Which stocks roll forward across fiscal years via `vintage()` (CapEx depreciation pools or customer NRR cohorts) and which spend-to-revenue loops require `lag()`?
4. **Off-Statement Quarantine (`S4`)**: Which headline operational metrics (GMV, GTV, Backlog, ARR, store-level GMV) must stay quarantined outside the GAAP income-statement Sankey?
5. **Five-Axis Ceiling (`10¹¹`)**: Beyond hand-wavy market-share targets, what physical, power, geographic, or regulatory boundary caps 5–10 year expansion?
6. **Leaf Valve Set**: Which 6–12 contentious operating assumptions drive valuation dispersion? Confirm every single one is an exogenous leaf driver backed by an explicit historical or peer `reasonable_band`.
