import fs from 'node:fs';
import path from 'node:path';

/**
 * Dynamically discovers every Company Pack slug registered in `web/packs/registry.ts`
 * whose `packs/<slug>/meta.json` exists on disk (preserving registry order).
 */
export function discoverRegisteredPackSlugs(repoRoot) {
  const registryPath = path.join(repoRoot, 'web', 'packs', 'registry.ts');
  const discovered = [];

  if (fs.existsSync(registryPath)) {
    const src = fs.readFileSync(registryPath, 'utf8');
    const blockMatch = /BENCHMARK_COMPANY_SLUGS[\s\S]*?=\s*\[([\s\S]*?)\]/m.exec(src);
    if (blockMatch) {
      const slugMatches = blockMatch[1].matchAll(/['"]([a-z0-9-]+)['"]/g);
      for (const m of slugMatches) {
        const slug = m[1];
        if (
          !discovered.includes(slug) &&
          fs.existsSync(path.join(repoRoot, 'packs', slug, 'meta.json'))
        ) {
          discovered.push(slug);
        }
      }
    }
  }

  if (discovered.length > 0) {
    return discovered;
  }

  // Fallback: scan packs/*/meta.json
  const packsDir = path.join(repoRoot, 'packs');
  if (fs.existsSync(packsDir)) {
    for (const entry of fs.readdirSync(packsDir).sort()) {
      if (fs.existsSync(path.join(packsDir, entry, 'meta.json'))) {
        discovered.push(entry);
      }
    }
  }
  return discovered;
}

/**
 * Resolves target pack slugs from `--pack <slug>` / `--pack=<slug>` / `ANATOMIA_TARGET_PACK`.
 * When omitted (or `all`), returns ALL registered packs dynamically.
 */
export function resolveTargetPacks(argv, env, repoRoot) {
  const registered = discoverRegisteredPackSlugs(repoRoot);
  let rawPack = (env.ANATOMIA_TARGET_PACK || '').trim();

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--pack' && i + 1 < argv.length) {
      rawPack = String(argv[i + 1]).trim();
      i++;
    } else if (arg.startsWith('--pack=')) {
      rawPack = arg.slice('--pack='.length).trim();
    }
  }

  if (!rawPack || rawPack.toLowerCase() === 'all' || rawPack === '*') {
    return { registered, targetPacks: registered, explicitPack: null };
  }

  const requested = rawPack
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const slug of requested) {
    if (!registered.includes(slug)) {
      throw new Error(
        `Unknown or unregistered --pack "${slug}". Registered packs in web/packs/registry.ts: ${registered.join(', ')}`,
      );
    }
  }

  return { registered, targetPacks: requested, explicitPack: requested.join(',') };
}

/**
 * Extracts non-flag positional CLI arguments while skipping `--pack` and `--port` flag pairs.
 */
export function extractPositionalArgs(argv) {
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--pack' || arg === '--port') {
      i++;
      continue;
    }
    if (arg.startsWith('--pack=') || arg.startsWith('--port=') || arg.startsWith('--')) {
      continue;
    }
    positional.push(arg);
  }
  return positional;
}

/**
 * Resolves `--port <N>` / `--port=<N>` / env vars with strict integer bounds validation.
 */
export function resolveCliPort(argv, env, envKeys, defaultPort) {
  let raw = '';
  for (const key of envKeys) {
    if (env[key]) {
      raw = String(env[key]).trim();
      break;
    }
  }
  if (!raw) raw = String(defaultPort);

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && i + 1 < argv.length) {
      raw = String(argv[i + 1]).trim();
      i++;
    } else if (arg.startsWith('--port=')) {
      raw = arg.slice('--port='.length).trim();
    }
  }

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Invalid port value "${raw}" (must be an integer in 1024..65535).`);
  }
  return port;
}

/**
 * Loads audited historical fiscal periods (`fiscal_years[0..actual_through]`) for a pack.
 */
export function getHistoricalPeriodsForPack(repoRoot, slug) {
  const metaPath = path.join(repoRoot, 'packs', slug, 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const fys = meta.calendar?.fiscal_years || [];
  const actualIdx = fys.indexOf(meta.calendar?.actual_through);
  if (actualIdx >= 0) {
    return fys.slice(0, actualIdx + 1);
  }
  return fys.filter((p) => /A$/i.test(p));
}

/**
 * Mirrors `src/accounting/kernel.ts` `segmentEbitDisclosed` logic to check whether a pack
 * explicitly discloses historical segment operating profit / product-line gross profit for `periodId`.
 */
export function isHistoricalSegmentProfitDisclosed(repoRoot, slug, periodId) {
  const accPath = path.join(repoRoot, 'packs', slug, 'model', 'accounting.json');
  if (!fs.existsSync(accPath)) return false;
  const acc = JSON.parse(fs.readFileSync(accPath, 'utf8'));
  if (acc.profit_waterfall_mode === 'product_line_gross_profit_bridge') {
    const gpMap = acc.historical_product_line_gross_profits?.[periodId];
    return Boolean(gpMap && Object.keys(gpMap).length > 0);
  }
  const disclosedPeriods = Array.isArray(acc.historical_segment_ebit_disclosed_periods)
    ? acc.historical_segment_ebit_disclosed_periods
    : [];
  const opMap = acc.historical_segment_operating_income?.[periodId];
  return disclosedPeriods.includes(periodId) && Boolean(opMap && Object.keys(opMap).length > 0);
}
