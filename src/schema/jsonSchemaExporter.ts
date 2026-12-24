import { z } from 'zod';
import { MetaJsonSchema } from './meta.js';
import {
  AccountingShardSchema,
  DriversShardSchema,
  FleetShardSchema,
  MergedModelSchema,
  ScenariosShardSchema,
  SegmentsShardSchema,
  UnitShardSchema,
  ValuationShardSchema,
} from './model.js';
import { SceneJsonSchema } from './scene.js';

/**
 * Pure TypeScript zero-dependency Zod v3 -> JSON Schema (Draft 2020-12) converter.
 * Exports canonical JSON Schemas for upstream Skills (@company-anatomia, market-sizing,
 * technology-mapping) to validate generated CompanyPack files offline.
 */

export interface JsonSchemaNode {
  $schema?: string;
  $id?: string;
  title?: string;
  description?: string;
  type?: string | string[];
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchemaNode | JsonSchemaNode[];
  prefixItems?: JsonSchemaNode[];
  properties?: Record<string, JsonSchemaNode>;
  required?: string[];
  additionalProperties?: boolean | JsonSchemaNode;
  anyOf?: JsonSchemaNode[];
  oneOf?: JsonSchemaNode[];
  $defs?: Record<string, JsonSchemaNode>;
}

interface InternalZodDef {
  typeName?: string;
  description?: string;
  innerType?: z.ZodTypeAny;
  schema?: z.ZodTypeAny;
  defaultValue?: () => unknown;
  shape?: () => Record<string, z.ZodTypeAny>;
  unknownKeys?: 'strict' | 'passthrough' | 'strip';
  type?: z.ZodTypeAny;
  valueType?: z.ZodTypeAny;
  values?: readonly string[];
  value?: unknown;
  options?: readonly z.ZodTypeAny[];
  optionsMap?: Map<string, z.ZodTypeAny>;
  items?: readonly z.ZodTypeAny[];
  checks?: ReadonlyArray<{
    kind: string;
    value?: unknown;
    inclusive?: boolean;
    regex?: RegExp;
  }>;
  minLength?: { value: number } | null;
  maxLength?: { value: number } | null;
}

function unwrapEffects(schema: z.ZodTypeAny): { core: z.ZodTypeAny; description?: string } {
  let current: z.ZodTypeAny = schema;
  let description = (current._def as InternalZodDef).description;
  while ((current._def as InternalZodDef).typeName === 'ZodEffects') {
    const def = current._def as InternalZodDef;
    if (!description && def.description) description = def.description;
    if (!def.schema) break;
    current = def.schema;
    if (!description && (current._def as InternalZodDef).description) {
      description = (current._def as InternalZodDef).description;
    }
  }
  return { core: current, description };
}

export function zodToJsonSchema(schema: z.ZodTypeAny): JsonSchemaNode {
  const { core, description: outerDesc } = unwrapEffects(schema);
  const def = core._def as InternalZodDef;
  const desc = outerDesc ?? def.description;
  const withDesc = (node: JsonSchemaNode): JsonSchemaNode =>
    desc ? { ...node, description: desc } : node;

  switch (def.typeName) {
    case 'ZodOptional': {
      return withDesc(zodToJsonSchema(def.innerType!));
    }
    case 'ZodDefault': {
      const inner = zodToJsonSchema(def.innerType!);
      return withDesc({
        ...inner,
        default: def.defaultValue ? def.defaultValue() : undefined,
      });
    }
    case 'ZodNullable': {
      const inner = zodToJsonSchema(def.innerType!);
      if (typeof inner.type === 'string') {
        return withDesc({ ...inner, type: [inner.type, 'null'] });
      }
      return withDesc({ anyOf: [inner, { type: 'null' }] });
    }
    case 'ZodString': {
      const node: JsonSchemaNode = { type: 'string' };
      for (const chk of def.checks ?? []) {
        if (chk.kind === 'min' && typeof chk.value === 'number') node.minLength = chk.value;
        if (chk.kind === 'max' && typeof chk.value === 'number') node.maxLength = chk.value;
        if (chk.kind === 'regex' && chk.regex instanceof RegExp) node.pattern = chk.regex.source;
      }
      return withDesc(node);
    }
    case 'ZodNumber': {
      let isInt = false;
      const node: JsonSchemaNode = {};
      for (const chk of def.checks ?? []) {
        if (chk.kind === 'int') isInt = true;
        if (chk.kind === 'min' && typeof chk.value === 'number') {
          if (chk.inclusive === false) node.exclusiveMinimum = chk.value;
          else node.minimum = chk.value;
        }
        if (chk.kind === 'max' && typeof chk.value === 'number') {
          if (chk.inclusive === false) node.exclusiveMaximum = chk.value;
          else node.maximum = chk.value;
        }
      }
      node.type = isInt ? 'integer' : 'number';
      return withDesc(node);
    }
    case 'ZodBoolean': {
      return withDesc({ type: 'boolean' });
    }
    case 'ZodLiteral': {
      const val = def.value;
      const litType =
        typeof val === 'string'
          ? 'string'
          : typeof val === 'number'
            ? 'number'
            : typeof val === 'boolean'
              ? 'boolean'
              : undefined;
      return withDesc({ ...(litType ? { type: litType } : {}), const: val });
    }
    case 'ZodEnum': {
      return withDesc({
        type: 'string',
        enum: [...(def.values ?? [])],
      });
    }
    case 'ZodArray': {
      const node: JsonSchemaNode = {
        type: 'array',
        items: def.type ? zodToJsonSchema(def.type) : {},
      };
      if (def.minLength && typeof def.minLength.value === 'number') {
        node.minItems = def.minLength.value;
      }
      if (def.maxLength && typeof def.maxLength.value === 'number') {
        node.maxItems = def.maxLength.value;
      }
      return withDesc(node);
    }
    case 'ZodTuple': {
      const items = (def.items ?? []).map((it) => zodToJsonSchema(it));
      return withDesc({
        type: 'array',
        prefixItems: items,
        minItems: items.length,
        maxItems: items.length,
      });
    }
    case 'ZodRecord': {
      return withDesc({
        type: 'object',
        additionalProperties: def.valueType ? zodToJsonSchema(def.valueType) : true,
      });
    }
    case 'ZodUnion':
    case 'ZodDiscriminatedUnion': {
      const opts = def.options ?? (def.optionsMap ? Array.from(def.optionsMap.values()) : []);
      return withDesc({
        oneOf: opts.map((opt) => zodToJsonSchema(opt)),
      });
    }
    case 'ZodObject': {
      const shape = def.shape ? def.shape() : {};
      const properties: Record<string, JsonSchemaNode> = {};
      const required: string[] = [];
      for (const [key, fieldSchema] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(fieldSchema);
        if (!isOptionalField(fieldSchema)) {
          required.push(key);
        }
      }
      const node: JsonSchemaNode = {
        type: 'object',
        properties,
        additionalProperties: def.unknownKeys === 'strict' ? false : true,
      };
      if (required.length > 0) node.required = required;
      return withDesc(node);
    }
    default:
      return withDesc({});
  }
}

function isOptionalField(schema: z.ZodTypeAny): boolean {
  const { core } = unwrapEffects(schema);
  const typeName = (core._def as InternalZodDef).typeName;
  return typeName === 'ZodOptional' || typeName === 'ZodDefault';
}

export interface ExportedPackJsonSchemas {
  readonly $schema: string;
  readonly version: '2.2.0';
  readonly $defs: {
    readonly meta: JsonSchemaNode;
    readonly scene: JsonSchemaNode;
    readonly model_merged: JsonSchemaNode;
    readonly shard_unit: JsonSchemaNode;
    readonly shard_fleet: JsonSchemaNode;
    readonly shard_segments: JsonSchemaNode;
    readonly shard_drivers: JsonSchemaNode;
    readonly shard_scenarios: JsonSchemaNode;
    readonly shard_accounting: JsonSchemaNode;
    readonly shard_valuation: JsonSchemaNode;
  };
}

export function exportPackJsonSchema(): ExportedPackJsonSchemas {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    version: '2.2.0',
    $defs: {
      meta: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        $id: 'https://anatomia.dev/schemas/v2.2/meta.json',
        title: 'CompanyAnatomiaMetaJson',
        ...zodToJsonSchema(MetaJsonSchema),
      },
      scene: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        $id: 'https://anatomia.dev/schemas/v2.2/scene.json',
        title: 'CompanyAnatomiaSceneJson',
        ...zodToJsonSchema(SceneJsonSchema),
      },
      model_merged: {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        $id: 'https://anatomia.dev/schemas/v2.2/model.merged.json',
        title: 'CompanyAnatomiaMergedModel',
        ...zodToJsonSchema(MergedModelSchema),
      },
      shard_unit: zodToJsonSchema(UnitShardSchema),
      shard_fleet: zodToJsonSchema(FleetShardSchema),
      shard_segments: zodToJsonSchema(SegmentsShardSchema),
      shard_drivers: zodToJsonSchema(DriversShardSchema),
      shard_scenarios: zodToJsonSchema(ScenariosShardSchema),
      shard_accounting: zodToJsonSchema(AccountingShardSchema),
      shard_valuation: zodToJsonSchema(ValuationShardSchema),
    },
  };
}
