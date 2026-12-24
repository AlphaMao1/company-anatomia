import { CellMetadata } from '../schema/cell.js';
import { CalendarSpec } from '../schema/meta.js';
import {
  AnyModelNode,
  ConstraintNode,
  DriverNode,
  FormulaNode,
  QualitativeNode,
} from '../schema/model.js';
import { ValveSpec } from '../schema/valves.js';
import {
  AstNode,
  CompareOp,
  extractDependencies,
  FormulaDependencies,
  getReasonCodeLiteral,
  parseExpression,
} from './parser.js';
import {
  checkCompatibleDimensions,
  checkFxConversion,
  dimsKey,
  FormulaCompileError,
  multiplyOrDivideDimensions,
  ParsedUnitInfo,
  powerDimensions,
  StaticQuantityType,
  unitInfo,
} from './quantity.js';
import {
  cellConstrained,
  cellNa,
  cellOk,
  CellStatusTag,
  cellUndefined,
  CONSTRAINT_BOUND_KINDS,
  ConstraintBoundKind,
  NA_REASON_CODES,
  NaReasonCode,
  REASON_CODES,
  ReasonCode,
  TaggedCell,
} from './types.js';
import { ResolvedDriverInputs, resolveDriverSeries } from './valves.js';

const REASON_TO_IDX: Readonly<Record<ReasonCode, number>> = Object.fromEntries(
  REASON_CODES.map((r, idx) => [r, idx]),
) as Record<ReasonCode, number>;

const NA_REASON_TO_IDX: Readonly<Record<NaReasonCode, number>> = Object.fromEntries(
  NA_REASON_CODES.map((r, idx) => [r, idx]),
) as Record<NaReasonCode, number>;

const BOUND_TO_IDX: Readonly<Record<ConstraintBoundKind, number>> = Object.fromEntries(
  CONSTRAINT_BOUND_KINDS.map((b, idx) => [b, idx]),
) as Record<ConstraintBoundKind, number>;

const IDX_ZERO_DENOM = REASON_TO_IDX.zero_denominator;
const IDX_PERIOD_GAP = REASON_TO_IDX.period_gap;
const IDX_NEG_FRAC_POW = REASON_TO_IDX.negative_fractional_power;
const IDX_NUM_OVERFLOW = REASON_TO_IDX.numeric_overflow;
const IDX_INVALID_CLAMP = REASON_TO_IDX.invalid_clamp_bounds;

/**
 * Reusable zero-allocation Float64Array & TypedArray evaluation workspace.
 */
export class EvalWorkspace {
  public readonly slotCount: number;
  public readonly periodCount: number;
  public readonly fiscalYearNumbers: Int32Array;

  /** Canonical base-unit values (displayValue * factor), length = slotCount * periodCount */
  public readonly baseAmounts: Float64Array;
  /** Display-unit values, length = slotCount * periodCount */
  public readonly displayValues: Float64Array;
  /** CellStatusTag (0=OK, 1=UNDEFINED, 2=NA, 3=CONSTRAINED) */
  public readonly statusTags: Uint8Array;
  /** ReasonCode index (when UNDEFINED) or NaReasonCode index (when NA) */
  public readonly reasonIndices: Uint8Array;
  /** ConstraintBoundKind index (when CONSTRAINED) */
  public readonly boundIndices: Uint8Array;
  /** Slot index of triggered constraint node */
  public readonly constraintSlots: Int16Array;
  /** Unclamped display value when CONSTRAINED */
  public readonly unclampedDisplay: Float64Array;

  /** Stub period breakdown buffers (length = slotCount, populated when calendar has stub_period) */
  public readonly hasStubSplit: Uint8Array;
  public readonly stubRealizedDisplay: Float64Array;
  public readonly stubRemainderDisplay: Float64Array;
  public readonly stubRemainderStatus: Uint8Array;
  public readonly stubRemainderReason: Uint8Array;

  /** Fast scratch registers for sub-expression status propagation (zero heap allocations) */
  public regStatus: CellStatusTag = CellStatusTag.OK;
  public regReason: number = 0;

  constructor(slotCount: number, periodCount: number, fiscalYearNumbers: readonly number[]) {
    this.slotCount = slotCount;
    this.periodCount = periodCount;
    this.fiscalYearNumbers = Int32Array.from(fiscalYearNumbers);
    const total = slotCount * periodCount;
    this.baseAmounts = new Float64Array(total);
    this.displayValues = new Float64Array(total);
    this.statusTags = new Uint8Array(total);
    this.reasonIndices = new Uint8Array(total);
    this.boundIndices = new Uint8Array(total);
    this.constraintSlots = new Int16Array(total).fill(-1);
    this.unclampedDisplay = new Float64Array(total);

    this.hasStubSplit = new Uint8Array(slotCount);
    this.stubRealizedDisplay = new Float64Array(slotCount);
    this.stubRemainderDisplay = new Float64Array(slotCount);
    this.stubRemainderStatus = new Uint8Array(slotCount);
    this.stubRemainderReason = new Uint8Array(slotCount);
  }

  public reset(): void {
    this.baseAmounts.fill(0);
    this.displayValues.fill(0);
    this.statusTags.fill(0);
    this.reasonIndices.fill(0);
    this.boundIndices.fill(0);
    this.constraintSlots.fill(-1);
    this.unclampedDisplay.fill(0);
    this.hasStubSplit.fill(0);
    this.stubRealizedDisplay.fill(0);
    this.stubRemainderDisplay.fill(0);
    this.stubRemainderStatus.fill(0);
    this.stubRemainderReason.fill(0);
    this.regStatus = CellStatusTag.OK;
    this.regReason = 0;
  }

  public readTaggedCell(slot: number, t: number, slotIdByIdx: readonly string[]): TaggedCell {
    const idx = slot * this.periodCount + t;
    const tag = this.statusTags[idx]! as CellStatusTag;
    if (tag === CellStatusTag.OK) {
      return cellOk(this.displayValues[idx]!);
    }
    if (tag === CellStatusTag.UNDEFINED) {
      const code = REASON_CODES[this.reasonIndices[idx]!] ?? 'numeric_overflow';
      return cellUndefined(code);
    }
    if (tag === CellStatusTag.NA) {
      const code = NA_REASON_CODES[this.reasonIndices[idx]!] ?? 'undisclosed';
      return cellNa(code);
    }
    const bound = CONSTRAINT_BOUND_KINDS[this.boundIndices[idx]!] ?? 'max';
    const cSlot = this.constraintSlots[idx]!;
    const cid = cSlot >= 0 ? (slotIdByIdx[cSlot] ?? 'constraint') : 'constraint';
    return cellConstrained(this.displayValues[idx]!, bound, cid, this.unclampedDisplay[idx]!);
  }
}

type ScalarClosure = (ws: EvalWorkspace, t: number) => number;
type BoolClosure = (ws: EvalWorkspace, t: number) => boolean;
type SlotPeriodRunner = (ws: EvalWorkspace, t: number) => void;

export interface CompiledEdge {
  readonly source: string;
  readonly target: string;
  readonly kind: 'direct' | 'lagged' | 'qualitative';
}

export interface CompiledNodeMeta {
  readonly slot: number;
  readonly id: string;
  readonly node: DriverNode | FormulaNode | ConstraintNode;
  readonly unitInfo: ParsedUnitInfo;
  readonly formulaSummary: string | null;
}

export interface ActiveConstraintTrigger {
  readonly constraintId: string;
  readonly periodId: string;
  readonly bound: ConstraintBoundKind;
  readonly clampedValue: number;
  readonly unclampedValue: number;
}

export interface ModelEvaluationResult {
  readonly workspace: EvalWorkspace;
  readonly nodeMetaById: ReadonlyMap<string, CompiledNodeMeta>;
  readonly driverInputs: ResolvedDriverInputs;
  readonly activeConstraints: readonly ActiveConstraintTrigger[];
  getCell(nodeId: string, periodId: string): TaggedCell;
  getNumberOrNull(nodeId: string, periodId: string): number | null;
  getStubRealized(nodeId: string): number | null;
  getStubRemainder(nodeId: string): TaggedCell | null;
}

export interface CompiledModelIR {
  readonly calendar: CalendarSpec;
  readonly periods: readonly string[];
  readonly actualIndex: number;
  readonly stubIndex: number | null;
  readonly drivers: readonly DriverNode[];
  readonly valves: readonly ValveSpec[];
  readonly qualitativeNodes: readonly QualitativeNode[];
  readonly nodeMetas: readonly CompiledNodeMeta[];
  readonly slotById: ReadonlyMap<string, number>;
  readonly slotIdByIdx: readonly string[];
  readonly edges: readonly CompiledEdge[];
  readonly comparisonThresholds: ReadonlyArray<readonly [string, number]>;
  readonly periodEvaluationOrders: ReadonlyArray<Int32Array>;
  createWorkspace(): EvalWorkspace;
  evaluate(
    valveOverrides?: Readonly<Record<string, number>>,
    tablePeriodOverrides?: Readonly<Record<string, Readonly<Record<string, number>>>>,
    reuseWorkspace?: EvalWorkspace,
  ): ModelEvaluationResult;
}

interface ExtendedStaticType extends StaticQuantityType {
  readonly isBottomFail?: boolean;
}

interface UnifiedPoolCohort {
  readonly amount: number;
  remAmount: number;
  consumedYears: number;
}

/**
 * Compile a Pack's modular nodes into a statically typechecked, topologically ordered,
 * zero-eval closure IR backed by Float64Array buffers.
 */
export function compileModelIR(
  calendar: CalendarSpec,
  allNodesList: readonly AnyModelNode[],
  valves: readonly ValveSpec[],
): CompiledModelIR {
  const periods = calendar.fiscal_years;
  const T = periods.length;
  const actualIndex = periods.indexOf(calendar.actual_through);
  const stubIndex = calendar.stub_period ? periods.indexOf(calendar.stub_period.period_id) : null;

  const drivers: DriverNode[] = [];
  const quantitativeNodes: Array<DriverNode | FormulaNode | ConstraintNode> = [];
  const qualitativeNodes: QualitativeNode[] = [];

  for (const n of allNodesList) {
    if (n.kind === 'qualitative') {
      qualitativeNodes.push(n);
    } else {
      if (n.kind === 'driver') drivers.push(n);
      quantitativeNodes.push(n);
    }
  }

  const slotCount = quantitativeNodes.length;
  const slotById = new Map<string, number>();
  const slotIdByIdx: string[] = [];
  const nodeMetas: CompiledNodeMeta[] = [];
  const nodeMetaById = new Map<string, CompiledNodeMeta>();

  quantitativeNodes.forEach((node, slot) => {
    slotById.set(node.id, slot);
    slotIdByIdx.push(node.id);
    const uInfo = unitInfo({ unit: node.unit, currency: node.currency, scale: node.scale });
    nodeMetas.push({
      slot,
      id: node.id,
      node,
      unitInfo: uInfo,
      formulaSummary: summarizeNodeFormula(node),
    });
    nodeMetaById.set(node.id, nodeMetas[nodeMetas.length - 1]!);
  });

  // Per-period runner closures and dependency tracking
  const runnersByPeriod: Array<Array<SlotPeriodRunner | null>> = Array.from({ length: T }, () =>
    new Array<SlotPeriodRunner | null>(slotCount).fill(null),
  );
  const directDepsByPeriod: Array<Map<number, Set<number>>> = Array.from(
    { length: T },
    () => new Map<number, Set<number>>(),
  );
  for (let t = 0; t < T; t++) {
    for (let s = 0; s < slotCount; s++) {
      directDepsByPeriod[t]!.set(s, new Set<number>());
    }
  }

  const edgeSet = new Map<string, CompiledEdge>();
  const addEdge = (source: string, target: string, kind: 'direct' | 'lagged' | 'qualitative') => {
    if (source === target && kind === 'direct') return;
    const key = `${source}->${target}:${kind}`;
    if (!edgeSet.has(key)) {
      edgeSet.set(key, { source, target, kind });
    }
  };

  const allThresholds: Array<readonly [string, number]> = [];

  // Static Quantity typechecker + closure builder for an AST
  function compileAstClosure(
    ast: AstNode,
    ownerMeta: CompiledNodeMeta,
  ): { closure: ScalarClosure; staticType: ExtendedStaticType; deps: FormulaDependencies } {
    const deps = extractDependencies(ast);
    for (const th of deps.comparisonThresholds) {
      allThresholds.push(th);
    }

    function buildNumeric(node: AstNode): { fn: ScalarClosure; qType: ExtendedStaticType } {
      switch (node.type) {
        case 'NumberLiteral': {
          const val = node.value;
          return {
            fn: () => val,
            qType: {
              dimensions: [],
              isBareZeroLiteral: val === 0,
              constantLiteralValue: val,
            },
          };
        }
        case 'BooleanLiteral': {
          const val = node.value ? 1 : 0;
          return {
            fn: () => val,
            qType: { dimensions: [] },
          };
        }
        case 'Identifier': {
          if (node.name === 'period_year') {
            return {
              fn: (ws, t) => ws.fiscalYearNumbers[t]!,
              qType: { dimensions: [] },
            };
          }
          if (node.name === 'period_index') {
            return {
              fn: (_ws, t) => t,
              qType: { dimensions: [] },
            };
          }
          const targetSlot = slotById.get(node.name);
          if (targetSlot === undefined) {
            if (qualitativeNodes.some((q) => q.id === node.name)) {
              throw new FormulaCompileError(
                'qualitative_node_referenced',
                `节点 "${ownerMeta.id}" 引用了定性节点 "${node.name}"`,
              );
            }
            throw new FormulaCompileError(
              'unknown_identifier',
              `节点 "${ownerMeta.id}" 引用了未知标识符 "${node.name}"`,
            );
          }
          const targetMeta = nodeMetas[targetSlot]!;
          return {
            fn: (ws, t) => {
              const idx = targetSlot * ws.periodCount + t;
              const st = ws.statusTags[idx]! as CellStatusTag;
              if (st === CellStatusTag.OK || st === CellStatusTag.CONSTRAINED) {
                return ws.baseAmounts[idx]!;
              }
              ws.regStatus = st;
              ws.regReason = ws.reasonIndices[idx]!;
              return 0;
            },
            qType: { dimensions: targetMeta.unitInfo.dimensions },
          };
        }
        case 'UnaryExpr': {
          if (node.op === 'not') {
            const bFn = buildBool(node.operand);
            return {
              fn: (ws, t) => {
                const b = bFn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                return b ? 0 : 1;
              },
              qType: { dimensions: [] },
            };
          }
          const sub = buildNumeric(node.operand);
          if (node.op === '+') return sub;
          return {
            fn: (ws, t) => {
              const v = sub.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              return -v;
            },
            qType: {
              dimensions: sub.qType.dimensions,
              isBareZeroLiteral: sub.qType.isBareZeroLiteral,
              constantLiteralValue:
                sub.qType.constantLiteralValue !== undefined
                  ? -sub.qType.constantLiteralValue
                  : undefined,
            },
          };
        }
        case 'LogicalExpr': {
          const bFn = buildBool(node);
          return {
            fn: (ws, t) => {
              const b = bFn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              return b ? 1 : 0;
            },
            qType: { dimensions: [] },
          };
        }
        case 'CompareExpr': {
          const bFn = buildBool(node);
          return {
            fn: (ws, t) => {
              const b = bFn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              return b ? 1 : 0;
            },
            qType: { dimensions: [] },
          };
        }
        case 'BinaryExpr': {
          const left = buildNumeric(node.left);
          const right = buildNumeric(node.right);
          if (node.op === '+' || node.op === '-') {
            const dims = checkCompatibleDimensions(left.qType, right.qType);
            const isAdd = node.op === '+';
            return {
              fn: (ws, t) => {
                const lv = left.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                const rv = right.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                const res = isAdd ? lv + rv : lv - rv;
                if (!Number.isFinite(res)) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_NUM_OVERFLOW;
                  return 0;
                }
                return res;
              },
              qType: { dimensions: dims },
            };
          }
          if (node.op === '*') {
            const dims = multiplyOrDivideDimensions(
              left.qType.dimensions,
              right.qType.dimensions,
              'mul',
            );
            return {
              fn: (ws, t) => {
                const lv = left.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                const rv = right.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                const res = lv * rv;
                if (!Number.isFinite(res)) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_NUM_OVERFLOW;
                  return 0;
                }
                return res;
              },
              qType: { dimensions: dims },
            };
          }
          if (node.op === '/') {
            const dims = multiplyOrDivideDimensions(
              left.qType.dimensions,
              right.qType.dimensions,
              'div',
            );
            return {
              fn: (ws, t) => {
                const lv = left.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                const rv = right.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                if (rv === 0) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_ZERO_DENOM;
                  return 0;
                }
                const res = lv / rv;
                if (!Number.isFinite(res)) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_NUM_OVERFLOW;
                  return 0;
                }
                return res;
              },
              qType: { dimensions: dims },
            };
          }
          // '**'
          const dims = powerDimensions(left.qType, right.qType);
          return {
            fn: (ws, t) => {
              const lv = left.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const rv = right.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              if (lv === 0 && rv < 0) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_ZERO_DENOM;
                return 0;
              }
              if (lv < 0 && !Number.isInteger(rv)) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_NEG_FRAC_POW;
                return 0;
              }
              const res = Math.pow(lv, rv);
              if (!Number.isFinite(res)) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_NUM_OVERFLOW;
                return 0;
              }
              return res;
            },
            qType: { dimensions: dims },
          };
        }
        case 'CallExpr':
          return buildCall(node);
        case 'StringLiteral':
          throw new FormulaCompileError('unsupported_expression', '非法游离字符串');
      }
    }

    function buildBool(node: AstNode): BoolClosure {
      if (node.type === 'BooleanLiteral') {
        const v = node.value;
        return () => v;
      }
      if (node.type === 'UnaryExpr' && node.op === 'not') {
        const inner = buildBool(node.operand);
        return (ws, t) => {
          const v = inner(ws, t);
          if (ws.regStatus !== CellStatusTag.OK) return false;
          return !v;
        };
      }
      if (node.type === 'LogicalExpr') {
        const lFn = buildBool(node.left);
        const rFn = buildBool(node.right);
        if (node.op === 'and') {
          return (ws, t) => {
            const lv = lFn(ws, t);
            if (ws.regStatus !== CellStatusTag.OK) return false;
            if (!lv) return false;
            return rFn(ws, t);
          };
        }
        return (ws, t) => {
          const lv = lFn(ws, t);
          if (ws.regStatus !== CellStatusTag.OK) return false;
          if (lv) return true;
          return rFn(ws, t);
        };
      }
      if (node.type === 'CompareExpr') {
        const left = buildNumeric(node.left);
        const rights = node.comparators.map((c) => buildNumeric(c));
        let prevType = left.qType;
        for (const r of rights) {
          checkCompatibleDimensions(prevType, r.qType);
          prevType = r.qType;
        }
        const ops = node.ops;
        return (ws, t) => {
          let curVal = left.fn(ws, t);
          if (ws.regStatus !== CellStatusTag.OK) return false;
          for (let i = 0; i < ops.length; i++) {
            const nextVal = rights[i]!.fn(ws, t);
            if (ws.regStatus !== CellStatusTag.OK) return false;
            if (!evalCompareOp(ops[i]!, curVal, nextVal)) return false;
            curVal = nextVal;
          }
          return true;
        };
      }
      const num = buildNumeric(node);
      return (ws, t) => {
        const v = num.fn(ws, t);
        if (ws.regStatus !== CellStatusTag.OK) return false;
        return v !== 0;
      };
    }

    function buildCall(
      node: Extract<AstNode, { type: 'CallExpr' }>,
    ): { fn: ScalarClosure; qType: ExtendedStaticType } {
      switch (node.callee) {
        case 'fail': {
          const reason = getReasonCodeLiteral(node.args[0]!);
          const rIdx = REASON_TO_IDX[reason];
          return {
            fn: (ws) => {
              ws.regStatus = CellStatusTag.UNDEFINED;
              ws.regReason = rIdx;
              return 0;
            },
            qType: { dimensions: [], isBottomFail: true },
          };
        }
        case 'where': {
          const condFn = buildBool(node.args[0]!);
          const thenBr = buildNumeric(node.args[1]!);
          const elseBr = buildNumeric(node.args[2]!);
          let outType: ExtendedStaticType;
          if (thenBr.qType.isBottomFail && elseBr.qType.isBottomFail) {
            outType = { dimensions: [], isBottomFail: true };
          } else if (thenBr.qType.isBottomFail) {
            outType = elseBr.qType;
          } else if (elseBr.qType.isBottomFail) {
            outType = thenBr.qType;
          } else {
            const dims = checkCompatibleDimensions(thenBr.qType, elseBr.qType);
            outType = { dimensions: dims };
          }
          return {
            fn: (ws, t) => {
              const c = condFn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              return c ? thenBr.fn(ws, t) : elseBr.fn(ws, t);
            },
            qType: outType,
          };
        }
        case 'abs': {
          const arg = buildNumeric(node.args[0]!);
          return {
            fn: (ws, t) => {
              const v = arg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              return Math.abs(v);
            },
            qType: { dimensions: arg.qType.dimensions },
          };
        }
        case 'round': {
          const valArg = buildNumeric(node.args[0]!);
          let digits = 0;
          if (node.args.length === 2) {
            const dArg = buildNumeric(node.args[1]!);
            if (
              dArg.qType.dimensions.length > 0 ||
              dArg.qType.constantLiteralValue === undefined ||
              !Number.isInteger(dArg.qType.constantLiteralValue) ||
              Math.abs(dArg.qType.constantLiteralValue) > 12
            ) {
              throw new FormulaCompileError('invalid_round_precision');
            }
            digits = dArg.qType.constantLiteralValue;
          }
          const factor = ownerMeta.unitInfo.factor;
          const mult = Math.pow(10, digits);
          return {
            fn: (ws, t) => {
              const v = valArg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const display = v / factor;
              return (Math.round(display * mult) / mult) * factor;
            },
            qType: { dimensions: valArg.qType.dimensions },
          };
        }
        case 'clamp': {
          const x = buildNumeric(node.args[0]!);
          const lo = buildNumeric(node.args[1]!);
          const hi = buildNumeric(node.args[2]!);
          const d1 = checkCompatibleDimensions(x.qType, lo.qType);
          const dims = checkCompatibleDimensions({ dimensions: d1 }, hi.qType);
          return {
            fn: (ws, t) => {
              const xv = x.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const lov = lo.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const hiv = hi.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              if (lov > hiv) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_INVALID_CLAMP;
                return 0;
              }
              return Math.min(Math.max(xv, lov), hiv);
            },
            qType: { dimensions: dims },
          };
        }
        case 'min':
        case 'max':
        case 'sum':
        case 'mean': {
          const compiledArgs = node.args.map((a) => buildNumeric(a));
          let curType: StaticQuantityType = compiledArgs[0]!.qType;
          for (let i = 1; i < compiledArgs.length; i++) {
            const dims = checkCompatibleDimensions(curType, compiledArgs[i]!.qType);
            curType = { dimensions: dims };
          }
          const fnName = node.callee;
          return {
            fn: (ws, t) => {
              let acc = compiledArgs[0]!.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              for (let i = 1; i < compiledArgs.length; i++) {
                const v = compiledArgs[i]!.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                if (fnName === 'min') acc = Math.min(acc, v);
                else if (fnName === 'max') acc = Math.max(acc, v);
                else acc += v;
              }
              return fnName === 'mean' ? acc / compiledArgs.length : acc;
            },
            qType: { dimensions: curType.dimensions },
          };
        }
        case 'fx': {
          const valArg = buildNumeric(node.args[0]!);
          const rateArg = buildNumeric(node.args[1]!);
          const targetCurr = (node.args[2] as { type: 'StringLiteral'; value: string }).value;
          const dims = checkFxConversion(valArg.qType, rateArg.qType, targetCurr);
          return {
            fn: (ws, t) => {
              const v = valArg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const r = rateArg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              if (r <= 0) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_ZERO_DENOM;
                return 0;
              }
              const res = v * r;
              if (!Number.isFinite(res)) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_NUM_OVERFLOW;
                return 0;
              }
              return res;
            },
            qType: { dimensions: dims },
          };
        }
        case 'lag': {
          const targetExpr = buildNumeric(node.args[0]!);
          const steps = (node.args[1] as { type: 'NumberLiteral'; value: number }).value;
          let initClosure: ScalarClosure | null = null;
          let outDims = targetExpr.qType.dimensions;

          if (node.keywordInitial) {
            const initExpr = buildNumeric(node.keywordInitial);
            const isBareNumLiteral =
              node.keywordInitial.type === 'NumberLiteral' ||
              (node.keywordInitial.type === 'UnaryExpr' &&
                node.keywordInitial.op === '-' &&
                node.keywordInitial.operand.type === 'NumberLiteral');
            if (isBareNumLiteral && outDims.length > 0 && !initExpr.qType.isBareZeroLiteral) {
              const factor = ownerMeta.unitInfo.factor;
              initClosure = (ws, t) => initExpr.fn(ws, t) * factor;
            } else {
              outDims = checkCompatibleDimensions({ dimensions: outDims }, initExpr.qType);
              initClosure = initExpr.fn;
            }
          }

          return {
            fn: (ws, t) => {
              const prev = t - steps;
              if (prev < 0) {
                if (initClosure) return initClosure(ws, t);
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_PERIOD_GAP;
                return 0;
              }
              return targetExpr.fn(ws, prev);
            },
            qType: { dimensions: outDims },
          };
        }
        case 'diff':
        case 'growth': {
          const targetExpr = buildNumeric(node.args[0]!);
          const steps = (node.args[1] as { type: 'NumberLiteral'; value: number }).value;
          const isGrowth = node.callee === 'growth';
          return {
            fn: (ws, t) => {
              const prev = t - steps;
              if (prev < 0) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_PERIOD_GAP;
                return 0;
              }
              const past = targetExpr.fn(ws, prev);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const curr = targetExpr.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const delta = curr - past;
              if (!isGrowth) return delta;
              if (past === 0) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_ZERO_DENOM;
                return 0;
              }
              const g = delta / past;
              if (!Number.isFinite(g)) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_NUM_OVERFLOW;
                return 0;
              }
              return g;
            },
            qType: { dimensions: isGrowth ? [] : targetExpr.qType.dimensions },
          };
        }
        case 'cum_sum': {
          const targetExpr = buildNumeric(node.args[0]!);
          return {
            fn: (ws, t) => {
              let sum = 0;
              for (let k = 0; k <= t; k++) {
                const v = targetExpr.fn(ws, k);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                sum += v;
              }
              return sum;
            },
            qType: { dimensions: targetExpr.qType.dimensions },
          };
        }
        case 'vintage': {
          // Mode A (3 args): vintage(capex_node, life_node, max_span) — standard cohort convolution
          // Mode B (5 args, B5 unified pool): vintage(capex_node, life_node, max_span, anchor_nbv_node, anchor_rem_life_factor_node)
          //   Unifies pre-anchor existing PP&E pool depreciation (responsive to life_node!) and post-anchor new CapEx cohorts
          //   into a single source of truth shared identically by S5 scene bindings and the 3-Statement Accounting Kernel!
          const capexArg = buildNumeric(node.args[0]!);
          const lifeArg = buildNumeric(node.args[1]!);
          const maxSpan = (node.args[2] as { type: 'NumberLiteral'; value: number }).value;

          const lifeDimsKey = dimsKey(lifeArg.qType.dimensions);
          if (lifeDimsKey !== '' && lifeDimsKey !== 'year^1') {
            throw new FormulaCompileError(
              'unit_mismatch',
              `vintage() 第 2 参数折旧寿命必须为无量纲或 year，实际为 "${lifeDimsKey}"`,
            );
          }

          if (node.args.length === 3) {
            return {
              fn: (ws, t) => {
                const lifeVal = lifeArg.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                if (lifeVal <= 0) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_ZERO_DENOM;
                  return 0;
                }
                let totalDa = 0;
                const maxAge = Math.min(t, maxSpan - 1);
                for (let age = 0; age <= maxAge; age++) {
                  const overlap = Math.min(1, Math.max(0, lifeVal - age));
                  if (overlap <= 0) continue;
                  const cohortCapex = capexArg.fn(ws, t - age);
                  if (ws.regStatus !== CellStatusTag.OK) {
                    return 0;
                  }
                  totalDa += cohortCapex * (overlap / lifeVal);
                }
                if (!Number.isFinite(totalDa)) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_NUM_OVERFLOW;
                  return 0;
                }
                return totalDa;
              },
              qType: { dimensions: capexArg.qType.dimensions },
            };
          }

          // 5-arg unified anchor pool + post-anchor cohort roll-forward
          const anchorNbvArg = buildNumeric(node.args[3]!);
          const remFactorArg = buildNumeric(node.args[4]!);
          const outDims = checkCompatibleDimensions(capexArg.qType, anchorNbvArg.qType);
          if (dimsKey(remFactorArg.qType.dimensions) !== '') {
            throw new FormulaCompileError(
              'unit_mismatch',
              'vintage() 第 5 参数 anchor_rem_life_factor 必须为无量纲比例因子',
            );
          }

          const capexIdentSlot =
            node.args[0]!.type === 'Identifier' ? (slotById.get(node.args[0]!.name) ?? null) : null;
          const capexIdentFactor =
            capexIdentSlot !== null ? nodeMetas[capexIdentSlot]!.unitInfo.factor : 1;
          const firstForecastIdx = actualIndex + 1;
          const stubRemFraction = calendar.stub_period?.remaining_fraction ?? 1.0;

          return {
            fn: (ws, t) => {
              const anchorNbv0 = anchorNbvArg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              const remFactor = remFactorArg.fn(ws, t);
              if (ws.regStatus !== CellStatusTag.OK) return 0;
              if (remFactor <= 0) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_ZERO_DENOM;
                return 0;
              }

              if (t < firstForecastIdx) {
                const lifeVal = lifeArg.fn(ws, t);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                if (lifeVal <= 0) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_ZERO_DENOM;
                  return 0;
                }
                let histDa = 0;
                const maxAge = Math.min(t, maxSpan - 1);
                for (let age = 0; age <= maxAge; age++) {
                  const overlap = Math.min(1, Math.max(0, lifeVal - age));
                  if (overlap <= 0) continue;
                  const cVal = capexArg.fn(ws, t - age);
                  if (ws.regStatus !== CellStatusTag.OK) return 0;
                  histDa += cVal * (overlap / lifeVal);
                }
                return histDa;
              }

              let remAnchorNbv = Math.max(0, anchorNbv0);
              const cohorts: UnifiedPoolCohort[] = [];
              let stepDa = 0;

              for (let u = firstForecastIdx; u <= t; u++) {
                const isStubStep = stubIndex !== null && u === stubIndex;
                const dt = isStubStep ? stubRemFraction : 1.0;

                const lifeU = lifeArg.fn(ws, u);
                if (ws.regStatus !== CellStatusTag.OK) return 0;
                if (lifeU <= 0) {
                  ws.regStatus = CellStatusTag.UNDEFINED;
                  ws.regReason = IDX_ZERO_DENOM;
                  return 0;
                }

                let capexStepBase = 0;
                if (isStubStep && capexIdentSlot !== null && ws.hasStubSplit[capexIdentSlot] === 1) {
                  const st = ws.stubRemainderStatus[capexIdentSlot]! as CellStatusTag;
                  if (st !== CellStatusTag.OK && st !== CellStatusTag.CONSTRAINED) {
                    ws.regStatus = st;
                    ws.regReason = ws.stubRemainderReason[capexIdentSlot]!;
                    return 0;
                  }
                  capexStepBase = Math.max(0, ws.stubRemainderDisplay[capexIdentSlot]! * capexIdentFactor);
                } else {
                  const rawCapex = capexArg.fn(ws, u);
                  if (ws.regStatus !== CellStatusTag.OK) return 0;
                  capexStepBase = Math.max(0, isStubStep ? rawCapex * dt : rawCapex);
                }

                // 1. Anchor existing PP&E pool depreciation responsive to lifeU!
                const effRemLife = lifeU * remFactor;
                const anchorStepDa = Math.min(
                  remAnchorNbv,
                  Math.max(0, anchorNbv0) * (dt / effRemLife),
                );
                remAnchorNbv = Math.max(0, remAnchorNbv - anchorStepDa);

                // 2. Post-anchor new CapEx cohort straight-line convolution within maxSpan
                if (capexStepBase > 0) {
                  cohorts.push({
                    amount: capexStepBase,
                    remAmount: capexStepBase,
                    consumedYears: 0,
                  });
                }
                const startCi = Math.max(0, cohorts.length - maxSpan);
                let cohortStepDa = 0;
                for (let ci = startCi; ci < cohorts.length; ci++) {
                  const c = cohorts[ci]!;
                  const remYears = Math.max(0, lifeU - c.consumedYears);
                  const usedDt = Math.min(dt, remYears);
                  if (usedDt > 0 && c.remAmount > 0) {
                    const piece = Math.min(c.remAmount, c.amount * (usedDt / lifeU));
                    cohortStepDa += piece;
                    c.remAmount = Math.max(0, c.remAmount - piece);
                    c.consumedYears += usedDt;
                  }
                }

                stepDa = anchorStepDa + cohortStepDa;
              }

              if (!Number.isFinite(stepDa)) {
                ws.regStatus = CellStatusTag.UNDEFINED;
                ws.regReason = IDX_NUM_OVERFLOW;
                return 0;
              }
              return stepDa;
            },
            qType: { dimensions: outDims },
          };
        }
      }
    }

    const built = buildNumeric(ast);
    if (!built.qType.isBottomFail && (ownerMeta.node.unit || ownerMeta.node.currency)) {
      checkCompatibleDimensions(built.qType, { dimensions: ownerMeta.unitInfo.dimensions });
    }
    return { closure: built.fn, staticType: built.qType, deps };
  }

  function registerDepsAtPeriod(
    ownerSlot: number,
    ownerId: string,
    deps: FormulaDependencies,
    t: number,
  ): void {
    for (const [depName, lim] of deps.directLimits.entries()) {
      if (lim === null || t < lim) {
        const depSlot = slotById.get(depName);
        if (depSlot !== undefined) {
          directDepsByPeriod[t]!.get(ownerSlot)!.add(depSlot);
          addEdge(depName, ownerId, 'direct');
        }
      }
    }
    for (const depName of deps.delayedDeps) {
      if (slotById.has(depName)) {
        addEdge(depName, ownerId, 'lagged');
      }
    }
  }

  function writeLockedCellRunner(meta: CompiledNodeMeta, cell: CellMetadata): SlotPeriodRunner {
    const slot = meta.slot;
    const factor = meta.unitInfo.factor;
    if (cell.value === null) {
      const naIdx = NA_REASON_TO_IDX[cell.na_reason ?? 'undisclosed'];
      return (ws, t) => {
        const idx = slot * ws.periodCount + t;
        ws.statusTags[idx] = CellStatusTag.NA;
        ws.reasonIndices[idx] = naIdx;
        ws.baseAmounts[idx] = 0;
        ws.displayValues[idx] = 0;
      };
    }
    const displayVal = cell.value;
    const baseVal = displayVal * factor;
    return (ws, t) => {
      const idx = slot * ws.periodCount + t;
      ws.statusTags[idx] = CellStatusTag.OK;
      ws.baseAmounts[idx] = baseVal;
      ws.displayValues[idx] = displayVal;
    };
  }

  function writeClosureRunner(meta: CompiledNodeMeta, closure: ScalarClosure): SlotPeriodRunner {
    const slot = meta.slot;
    const factor = meta.unitInfo.factor;
    return (ws, t) => {
      ws.regStatus = CellStatusTag.OK;
      ws.regReason = 0;
      const baseVal = closure(ws, t);
      const idx = slot * ws.periodCount + t;
      if (ws.regStatus !== CellStatusTag.OK) {
        ws.statusTags[idx] = ws.regStatus;
        ws.reasonIndices[idx] = ws.regReason;
        ws.baseAmounts[idx] = 0;
        ws.displayValues[idx] = 0;
        return;
      }
      const disp = baseVal / factor;
      if (!Number.isFinite(baseVal) || !Number.isFinite(disp)) {
        ws.statusTags[idx] = CellStatusTag.UNDEFINED;
        ws.reasonIndices[idx] = IDX_NUM_OVERFLOW;
        ws.baseAmounts[idx] = 0;
        ws.displayValues[idx] = 0;
        return;
      }
      ws.statusTags[idx] = CellStatusTag.OK;
      ws.baseAmounts[idx] = baseVal;
      ws.displayValues[idx] = disp;
    };
  }

  // Compile all quantitative nodes across periods 0 .. T-1
  for (const meta of nodeMetas) {
    const node = meta.node;
    if (node.kind === 'driver') {
      continue;
    }

    if (node.kind === 'constraint') {
      const targetBuilt = compileAstClosure(parseExpression(node.target_expr), meta);
      const minBuilt = node.min_expr ? compileAstClosure(parseExpression(node.min_expr), meta) : null;
      const maxBuilt = node.max_expr ? compileAstClosure(parseExpression(node.max_expr), meta) : null;
      const slot = meta.slot;
      const factor = meta.unitInfo.factor;
      const minBoundIdx = BOUND_TO_IDX[node.min_bound_kind ?? 'min'];
      const maxBoundIdx = BOUND_TO_IDX[node.max_bound_kind ?? 'max'];

      for (let t = 0; t < T; t++) {
        const periodId = periods[t]!;
        const histCell = node.historical_cells[periodId];
        if (t <= actualIndex && histCell) {
          runnersByPeriod[t]![slot] = writeLockedCellRunner(meta, histCell);
          continue;
        }
        registerDepsAtPeriod(slot, node.id, targetBuilt.deps, t);
        if (minBuilt) registerDepsAtPeriod(slot, node.id, minBuilt.deps, t);
        if (maxBuilt) registerDepsAtPeriod(slot, node.id, maxBuilt.deps, t);

        runnersByPeriod[t]![slot] = (ws, pIdx) => {
          const idx = slot * ws.periodCount + pIdx;
          ws.regStatus = CellStatusTag.OK;
          ws.regReason = 0;
          const rawBase = targetBuilt.closure(ws, pIdx);
          if (ws.regStatus !== CellStatusTag.OK) {
            ws.statusTags[idx] = ws.regStatus;
            ws.reasonIndices[idx] = ws.regReason;
            return;
          }
          let minBase = -Infinity;
          if (minBuilt) {
            minBase = minBuilt.closure(ws, pIdx);
            if (ws.regStatus !== CellStatusTag.OK) {
              ws.statusTags[idx] = ws.regStatus;
              ws.reasonIndices[idx] = ws.regReason;
              return;
            }
          }
          let maxBase = Infinity;
          if (maxBuilt) {
            maxBase = maxBuilt.closure(ws, pIdx);
            if (ws.regStatus !== CellStatusTag.OK) {
              ws.statusTags[idx] = ws.regStatus;
              ws.reasonIndices[idx] = ws.regReason;
              return;
            }
          }
          if (minBase > maxBase) {
            ws.statusTags[idx] = CellStatusTag.UNDEFINED;
            ws.reasonIndices[idx] = IDX_INVALID_CLAMP;
            return;
          }
          const rawDisp = rawBase / factor;
          if (rawBase < minBase - 1e-12) {
            ws.statusTags[idx] = CellStatusTag.CONSTRAINED;
            ws.boundIndices[idx] = minBoundIdx;
            ws.constraintSlots[idx] = slot;
            ws.baseAmounts[idx] = minBase;
            ws.displayValues[idx] = minBase / factor;
            ws.unclampedDisplay[idx] = rawDisp;
          } else if (rawBase > maxBase + 1e-12) {
            ws.statusTags[idx] = CellStatusTag.CONSTRAINED;
            ws.boundIndices[idx] = maxBoundIdx;
            ws.constraintSlots[idx] = slot;
            ws.baseAmounts[idx] = maxBase;
            ws.displayValues[idx] = maxBase / factor;
            ws.unclampedDisplay[idx] = rawDisp;
          } else {
            const clampedBase = Math.min(maxBase, Math.max(minBase, rawBase));
            ws.statusTags[idx] = CellStatusTag.OK;
            ws.baseAmounts[idx] = clampedBase;
            ws.displayValues[idx] = clampedBase / factor;
          }
        };
      }
      continue;
    }

    // FormulaNode ('series' | 'scalar')
    const forecastBuilt = compileAstClosure(parseExpression(node.forecast_expr), meta);
    const actualsBuilt = node.actuals_expr
      ? compileAstClosure(parseExpression(node.actuals_expr), meta)
      : null;
    const stubExprBuilt = node.stub_expr
      ? compileAstClosure(parseExpression(node.stub_expr), meta)
      : null;
    const stubRemBuilt = node.stub_remainder_expr
      ? compileAstClosure(parseExpression(node.stub_remainder_expr), meta)
      : null;

    const periodOverrideBuilts = new Map<string, ReturnType<typeof compileAstClosure>>();
    for (const [pId, exprStr] of Object.entries(node.period_expressions)) {
      periodOverrideBuilts.set(pId, compileAstClosure(parseExpression(exprStr), meta));
    }

    for (let t = 0; t < T; t++) {
      const periodId = periods[t]!;
      const slot = meta.slot;

      // 1. STRICT HISTORICAL LOCK PRIORITY (I3): locked historical_cells for t <= actualIndex
      //    take absolute precedence over period_expressions, actuals_expr, and forecast_expr!
      if (t <= actualIndex) {
        const histCell = node.historical_cells[periodId];
        if (histCell) {
          runnersByPeriod[t]![slot] = writeLockedCellRunner(meta, histCell);
          continue;
        }
        const pOvHist = periodOverrideBuilts.get(periodId);
        if (pOvHist) {
          registerDepsAtPeriod(slot, node.id, pOvHist.deps, t);
          runnersByPeriod[t]![slot] = writeClosureRunner(meta, pOvHist.closure);
          continue;
        }
        if (actualsBuilt) {
          registerDepsAtPeriod(slot, node.id, actualsBuilt.deps, t);
          runnersByPeriod[t]![slot] = writeClosureRunner(meta, actualsBuilt.closure);
        } else {
          registerDepsAtPeriod(slot, node.id, forecastBuilt.deps, t);
          runnersByPeriod[t]![slot] = writeClosureRunner(meta, forecastBuilt.closure);
        }
        continue;
      }

      // 2. Stub period (t === stubIndex): realized locked + remainder modeled!
      //    Note: locked stub_realized_cell also cannot be bypassed by period_expressions!
      if (stubIndex !== null && t === stubIndex) {
        if (node.stub_realized_cell && stubRemBuilt) {
          if (node.stub_realized_cell.value === null) {
            throw new FormulaCompileError(
              'empty_input',
              `残缺年节点 "${node.id}" 的 stub_realized_cell 值不能为 null`,
            );
          }
          const realizedDisp = node.stub_realized_cell.value;
          const factor = meta.unitInfo.factor;
          const realizedBase = realizedDisp * factor;
          registerDepsAtPeriod(slot, node.id, stubRemBuilt.deps, t);
          runnersByPeriod[t]![slot] = (ws, pIdx) => {
            const idx = slot * ws.periodCount + pIdx;
            ws.hasStubSplit[slot] = 1;
            ws.stubRealizedDisplay[slot] = realizedDisp;
            ws.regStatus = CellStatusTag.OK;
            ws.regReason = 0;
            const remBase = stubRemBuilt.closure(ws, pIdx);
            if (ws.regStatus !== CellStatusTag.OK) {
              ws.stubRemainderStatus[slot] = ws.regStatus;
              ws.stubRemainderReason[slot] = ws.regReason;
              ws.statusTags[idx] = ws.regStatus;
              ws.reasonIndices[idx] = ws.regReason;
              return;
            }
            const remDisp = remBase / factor;
            const totBase = realizedBase + remBase;
            const totDisp = totBase / factor;
            if (!Number.isFinite(totBase) || !Number.isFinite(totDisp)) {
              ws.stubRemainderStatus[slot] = CellStatusTag.UNDEFINED;
              ws.stubRemainderReason[slot] = IDX_NUM_OVERFLOW;
              ws.statusTags[idx] = CellStatusTag.UNDEFINED;
              ws.reasonIndices[idx] = IDX_NUM_OVERFLOW;
              return;
            }
            ws.stubRemainderStatus[slot] = CellStatusTag.OK;
            ws.stubRemainderDisplay[slot] = remDisp;
            ws.statusTags[idx] = CellStatusTag.OK;
            ws.baseAmounts[idx] = totBase;
            ws.displayValues[idx] = totDisp;
          };
          continue;
        }
        const pOvStub = periodOverrideBuilts.get(periodId);
        if (pOvStub) {
          registerDepsAtPeriod(slot, node.id, pOvStub.deps, t);
          runnersByPeriod[t]![slot] = writeClosureRunner(meta, pOvStub.closure);
          continue;
        }
        if (stubExprBuilt) {
          registerDepsAtPeriod(slot, node.id, stubExprBuilt.deps, t);
          runnersByPeriod[t]![slot] = writeClosureRunner(meta, stubExprBuilt.closure);
          continue;
        }
      }

      // 3. Explicit period_expressions override for forecast periods
      const pOv = periodOverrideBuilts.get(periodId);
      if (pOv) {
        registerDepsAtPeriod(slot, node.id, pOv.deps, t);
        runnersByPeriod[t]![slot] = writeClosureRunner(meta, pOv.closure);
        continue;
      }

      // 4. Standard forecast period
      registerDepsAtPeriod(slot, node.id, forecastBuilt.deps, t);
      runnersByPeriod[t]![slot] = writeClosureRunner(meta, forecastBuilt.closure);
    }
  }

  // Register qualitative edges for DAG completeness
  for (const q of qualitativeNodes) {
    for (const up of q.depends_on) {
      if (!slotById.has(up) && !qualitativeNodes.some((x) => x.id === up)) {
        throw new FormulaCompileError('unknown_graph_ref', `定性节点 "${q.id}" depends_on 未知节点 "${up}"`);
      }
      addEdge(up, q.id, 'qualitative');
    }
    for (const down of q.affects) {
      if (!slotById.has(down) && !qualitativeNodes.some((x) => x.id === down)) {
        throw new FormulaCompileError('unknown_graph_ref', `定性节点 "${q.id}" affects 未知节点 "${down}"`);
      }
      addEdge(q.id, down, 'qualitative');
    }
  }

  // Topological sort for each period t = 0 .. T-1 (with cycle detection)
  const periodEvaluationOrders: Int32Array[] = [];
  for (let t = 0; t < T; t++) {
    const order = computeTopologicalOrder(directDepsByPeriod[t]!, slotIdByIdx, periods[t]!);
    periodEvaluationOrders.push(order);
  }

  const periodIdxMap = new Map<string, number>();
  periods.forEach((p, idx) => periodIdxMap.set(p, idx));

  const driverSlotPairs = drivers.map((d) => {
    const slot = slotById.get(d.id)!;
    return { driver: d, slot, factor: nodeMetas[slot]!.unitInfo.factor };
  });

  function createWorkspace(): EvalWorkspace {
    return new EvalWorkspace(slotCount, T, calendar.fiscal_year_numbers);
  }

  function evaluate(
    valveOverrides: Readonly<Record<string, number>> = {},
    tablePeriodOverrides: Readonly<Record<string, Readonly<Record<string, number>>>> = {},
    reuseWorkspace?: EvalWorkspace,
  ): ModelEvaluationResult {
    const ws = reuseWorkspace ?? createWorkspace();
    ws.reset();

    const driverInputs = resolveDriverSeries(
      calendar,
      drivers,
      valves,
      valveOverrides,
      tablePeriodOverrides,
    );

    // Populate leaf driver buffers across all periods
    for (const { driver, slot, factor } of driverSlotPairs) {
      const series = driverInputs.seriesByDriver.get(driver.id)!;
      const naMask = driverInputs.naMaskByDriver.get(driver.id)!;
      const baseOffset = slot * T;
      for (let t = 0; t < T; t++) {
        const idx = baseOffset + t;
        if (naMask[t] === 1) {
          ws.statusTags[idx] = CellStatusTag.NA;
          ws.reasonIndices[idx] = NA_REASON_TO_IDX.undisclosed;
          ws.baseAmounts[idx] = 0;
          ws.displayValues[idx] = 0;
        } else {
          const disp = series[t]!;
          ws.statusTags[idx] = CellStatusTag.OK;
          ws.displayValues[idx] = disp;
          ws.baseAmounts[idx] = disp * factor;
        }
      }
    }

    const activeConstraints: ActiveConstraintTrigger[] = [];

    // Execute period-by-period in exact topological order
    for (let t = 0; t < T; t++) {
      const order = periodEvaluationOrders[t]!;
      const runners = runnersByPeriod[t]!;
      for (let i = 0; i < order.length; i++) {
        const slot = order[i]!;
        const fn = runners[slot];
        if (fn) {
          fn(ws, t);
          const cellIdx = slot * T + t;
          if (ws.statusTags[cellIdx] === CellStatusTag.CONSTRAINED) {
            activeConstraints.push({
              constraintId: slotIdByIdx[slot]!,
              periodId: periods[t]!,
              bound: CONSTRAINT_BOUND_KINDS[ws.boundIndices[cellIdx]!]!,
              clampedValue: ws.displayValues[cellIdx]!,
              unclampedValue: ws.unclampedDisplay[cellIdx]!,
            });
          }
        }
      }
    }

    return {
      workspace: ws,
      nodeMetaById,
      driverInputs,
      activeConstraints,
      getCell(nodeId: string, periodId: string): TaggedCell {
        const slot = slotById.get(nodeId);
        const t = periodIdxMap.get(periodId);
        if (slot === undefined || t === undefined) {
          throw new Error(`Unknown node "${nodeId}" or period "${periodId}"`);
        }
        return ws.readTaggedCell(slot, t, slotIdByIdx);
      },
      getNumberOrNull(nodeId: string, periodId: string): number | null {
        const slot = slotById.get(nodeId);
        const t = periodIdxMap.get(periodId);
        if (slot === undefined || t === undefined) return null;
        const idx = slot * T + t;
        const st = ws.statusTags[idx]! as CellStatusTag;
        if (st === CellStatusTag.OK || st === CellStatusTag.CONSTRAINED) {
          return ws.displayValues[idx]!;
        }
        return null;
      },
      getStubRealized(nodeId: string): number | null {
        const slot = slotById.get(nodeId);
        if (slot === undefined || ws.hasStubSplit[slot] === 0) return null;
        return ws.stubRealizedDisplay[slot]!;
      },
      getStubRemainder(nodeId: string): TaggedCell | null {
        const slot = slotById.get(nodeId);
        if (slot === undefined || ws.hasStubSplit[slot] === 0) return null;
        const st = ws.stubRemainderStatus[slot]! as CellStatusTag;
        if (st === CellStatusTag.OK) return cellOk(ws.stubRemainderDisplay[slot]!);
        if (st === CellStatusTag.UNDEFINED) {
          return cellUndefined(REASON_CODES[ws.stubRemainderReason[slot]!] ?? 'numeric_overflow');
        }
        return cellNa(NA_REASON_CODES[ws.stubRemainderReason[slot]!] ?? 'undisclosed');
      },
    };
  }

  return {
    calendar,
    periods,
    actualIndex,
    stubIndex,
    drivers,
    valves,
    qualitativeNodes,
    nodeMetas,
    slotById,
    slotIdByIdx,
    edges: Array.from(edgeSet.values()),
    comparisonThresholds: allThresholds,
    periodEvaluationOrders,
    createWorkspace,
    evaluate,
  };
}

/**
 * Compiles a standalone cross-currency fx() expression (such as valuation.fx_conversion.formula_expression)
 * through the exact whitelisted AST parser & Quantity dimensional typechecker into a reusable zero-eval runner (I6).
 */
export interface CompiledValuationFxEvaluator {
  readonly inputReportingVarName: string;
  readonly rateNodeId: string;
  readonly sourceCurrency: string;
  readonly targetCurrency: string;
  evaluate(perShareReportingValue: number, fxRateValue: number): TaggedCell;
}

const SYNTHETIC_SCALAR_CALENDAR: CalendarSpec = {
  fiscal_years: ['FY25A', 'FY26E', 'FY27E'],
  fiscal_year_numbers: [2025, 2026, 2027],
  actual_through: 'FY25A',
  fiscal_year_end_mmdd: '12-31',
  snapshots: [],
};

export function compileValuationFxFormula(
  formulaExpression: string,
  rateNodeId: string,
  sourceCurrency: string,
  targetCurrency: string,
  rateUnitString?: string,
): CompiledValuationFxEvaluator {
  const ast = parseExpression(formulaExpression);
  const deps = extractDependencies(ast);
  const referenced = new Set<string>([...deps.directLimits.keys(), ...deps.delayedDeps]);
  if (!referenced.has(rateNodeId)) {
    throw new FormulaCompileError(
      'invalid_fx_expression',
      `valuation.fx_conversion.formula_expression ("${formulaExpression}") 必须显式引用汇率节点 "${rateNodeId}"`,
    );
  }
  const otherVars = [...referenced].filter((id) => id !== rateNodeId);
  if (otherVars.length !== 1) {
    throw new FormulaCompileError(
      'invalid_fx_expression',
      `valuation.fx_conversion.formula_expression ("${formulaExpression}") 必须且只能包含 1 个每股报表币种价值输入变量与汇率节点 "${rateNodeId}"`,
    );
  }
  const inputVarName = otherVars[0]!;

  const inputDriver: DriverNode = {
    id: inputVarName,
    kind: 'driver',
    label: inputVarName,
    layer: 'VALUATION',
    unit: `${sourceCurrency}/share`,
    scale: 1,
    currency: null,
    measure_kind: 'stock',
    default_value: 1,
    tag: 'modeled',
    historical_cells: {},
    mechanism: 'per-share fair value in reporting currency',
    source_id: 'SRC-FX',
  };
  const rateDriver: DriverNode = {
    id: rateNodeId,
    kind: 'driver',
    label: rateNodeId,
    layer: 'VALUATION',
    unit: rateUnitString ?? `${targetCurrency}/${sourceCurrency}`,
    scale: 1,
    currency: null,
    measure_kind: 'stock',
    default_value: 1,
    tag: 'modeled',
    historical_cells: {},
    mechanism: 'cross-currency exchange rate',
    source_id: 'SRC-FX',
  };
  const outputFormula: FormulaNode = {
    id: 'out_per_share_trading',
    kind: 'scalar',
    label: 'out_per_share_trading',
    layer: 'VALUATION',
    unit: `${targetCurrency}/share`,
    scale: 1,
    currency: null,
    measure_kind: 'stock',
    historical_cells: {},
    period_expressions: {},
    forecast_expr: formulaExpression,
    mechanism: 'AST-compiled cross-currency fx() per-share conversion',
    source_id: 'SRC-FX',
  };

  const miniIr = compileModelIR(
    SYNTHETIC_SCALAR_CALENDAR,
    [inputDriver, rateDriver, outputFormula],
    [],
  );
  const scratchWs = miniIr.createWorkspace();

  return {
    inputReportingVarName: inputVarName,
    rateNodeId,
    sourceCurrency,
    targetCurrency,
    evaluate(perShareReportingValue: number, fxRateValue: number): TaggedCell {
      const res = miniIr.evaluate(
        {},
        {
          [inputVarName]: { FY26E: perShareReportingValue },
          [rateNodeId]: { FY26E: fxRateValue },
        },
        scratchWs,
      );
      return res.getCell('out_per_share_trading', 'FY26E');
    },
  };
}

function evalCompareOp(op: CompareOp, a: number, b: number): boolean {
  switch (op) {
    case '==':
      return Math.abs(a - b) <= 1e-12;
    case '!=':
      return Math.abs(a - b) > 1e-12;
    case '<':
      return a < b;
    case '<=':
      return a <= b + 1e-12;
    case '>':
      return a > b;
    case '>=':
      return a >= b - 1e-12;
  }
}

function computeTopologicalOrder(
  depsMap: ReadonlyMap<number, ReadonlySet<number>>,
  slotNames: readonly string[],
  periodId: string,
): Int32Array {
  const n = depsMap.size;
  const inDegree = new Int32Array(n);
  const dependents: number[][] = Array.from({ length: n }, () => []);

  for (const [node, deps] of depsMap.entries()) {
    inDegree[node] = deps.size;
    for (const dep of deps) {
      dependents[dep]!.push(node);
    }
  }

  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (inDegree[i] === 0) queue.push(i);
  }

  const order = new Int32Array(n);
  let head = 0;
  let outIdx = 0;
  while (head < queue.length) {
    const cur = queue[head++]!;
    order[outIdx++] = cur;
    for (const nxt of dependents[cur]!) {
      inDegree[nxt]!--;
      if (inDegree[nxt] === 0) queue.push(nxt);
    }
  }

  if (outIdx !== n) {
    const cycleNodes: string[] = [];
    for (let i = 0; i < n; i++) {
      if (inDegree[i]! > 0) cycleNodes.push(slotNames[i]!);
    }
    throw new FormulaCompileError(
      'cycle_detected',
      `期间 ${periodId} 存在同期循环依赖（反馈环必须使用 lag() 显式滞后）: ${cycleNodes.join(' -> ')}`,
    );
  }
  return order;
}

function summarizeNodeFormula(node: DriverNode | FormulaNode | ConstraintNode): string | null {
  if (node.kind === 'driver') return `leaf_driver(default=${node.default_value})`;
  if (node.kind === 'constraint') {
    const bounds = [
      node.min_expr ? `min=${node.min_expr}` : null,
      node.max_expr ? `max=${node.max_expr}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    return `constraint(${node.target_expr}; ${bounds})`;
  }
  const parts: string[] = [];
  if (node.stub_remainder_expr) {
    parts.push(`stub: locked_realized + (${node.stub_remainder_expr})`);
  } else if (node.stub_expr) {
    parts.push(`stub: ${node.stub_expr}`);
  }
  parts.push(`forecast: ${node.forecast_expr}`);
  return parts.join(' | ');
}
