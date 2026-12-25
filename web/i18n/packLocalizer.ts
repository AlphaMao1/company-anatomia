import type { CompiledCompanyPack } from '../../src/runtime/evaluatePack.js';
import {
  localizeCompiledPackWithSidecar,
  PackTranslationSidecar,
  PackTranslationSidecarSchema,
  STANDARD_LAYER_TITLES_EN,
  UiLang,
} from '../../src/i18n/packLocalizerCore.js';

import spacexEnRaw from '../../packs/spacex-spcx/i18n.en.json';
import mixueEnRaw from '../../packs/mixue-02097/i18n.en.json';
import alibabaEnRaw from '../../packs/alibaba-baba/i18n.en.json';

export type { PackTranslationSidecar, UiLang };
export { PackTranslationSidecarSchema, STANDARD_LAYER_TITLES_EN };

const SIDECAR_REGISTRY = new Map<string, PackTranslationSidecar>([
  ['spacex-spcx', PackTranslationSidecarSchema.parse(spacexEnRaw)],
  ['mixue-02097', PackTranslationSidecarSchema.parse(mixueEnRaw)],
  ['alibaba-baba', PackTranslationSidecarSchema.parse(alibabaEnRaw)],
]);

export function getPackEnglishSidecar(slug: string): PackTranslationSidecar | undefined {
  return SIDECAR_REGISTRY.get(slug);
}

export function registerPackEnglishSidecar(
  slug: string,
  rawSidecar: unknown,
): PackTranslationSidecar {
  const parsed = PackTranslationSidecarSchema.parse(rawSidecar);
  SIDECAR_REGISTRY.set(slug, parsed);
  return parsed;
}

/**
 * Non-invasive bilingual localizer for CompiledCompanyPack:
 * - When `lang === 'zh'`, returns `compiled` immediately (`===` identity, zero regression!).
 * - When `lang === 'en'`, returns a memoized localized view preserving every Float64Array,
 *   AST closure, scale, currency, and valuation number bit-for-bit.
 */
export function localizeCompiledPack(
  compiled: CompiledCompanyPack,
  lang: UiLang,
  overrideSidecar?: PackTranslationSidecar,
): CompiledCompanyPack {
  if (lang === 'zh') return compiled;
  const sidecar = overrideSidecar ?? SIDECAR_REGISTRY.get(compiled.pack.meta.slug);
  return localizeCompiledPackWithSidecar(compiled, lang, sidecar);
}

export function getLocalizedCompanyShortName(
  slug: string,
  defaultName: string,
  lang: UiLang,
): string {
  if (lang === 'zh') return defaultName;
  return SIDECAR_REGISTRY.get(slug)?.company_name ?? defaultName;
}
