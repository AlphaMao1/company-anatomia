import {
  GenericSerializableWorkbenchState,
  parseGenericWorkbenchQuery,
  serializeGenericWorkbenchQuery,
  StageViewMode,
} from '../../src/stage2/urlStateCodec.js';
import { BenchmarkCompanySlug, isRegisteredCompanySlug } from '../packs/registry.js';

export type { StageViewMode };
export type SerializableWorkbenchState = GenericSerializableWorkbenchState<BenchmarkCompanySlug>;

export function serializeWorkbenchToQueryString(
  state: SerializableWorkbenchState,
  defaultValves?: Readonly<Record<string, number>>,
): string {
  return serializeGenericWorkbenchQuery(state, defaultValves);
}

export function parseWorkbenchFromQueryString(
  queryString: string,
): Partial<SerializableWorkbenchState> {
  return parseGenericWorkbenchQuery<BenchmarkCompanySlug>(queryString, isRegisteredCompanySlug);
}
