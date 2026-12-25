import { AstNode, CompareOp, parseExpression } from '../engine/parser.js';
import { ModelEvaluationResult } from '../engine/compiler.js';
import {
  cellNumericValue,
  cellOk,
  cellUndefined,
  REASON_CODES,
  ReasonCode,
  TaggedCell,
} from '../engine/types.js';
import { CalendarSpec } from '../schema/meta.js';

/**
 * Pure whitelisted AST evaluator for `scene.json` `dsl_expression` bindings (A-01, A-14):
 * - Shares the exact same `parseExpression` AST parser as the core engine (zero eval / zero second DSL!);
 * - Properly handles unit scale factors (`%` -> 0.01, `万元` -> 1e4, `$M` -> 1e6, `亿元` -> 1e8, `$B` -> 1e9)
 *   so compound expressions like `(d_ceiling_stores...) * store_annual_gmv_w * d_purchase_ratio_pct`
 *   and `1 * d_ai_utilization_pct * d_ai_rev_per_gw_b` resolve to exact target display units!
 */

const astCache = new Map<string, AstNode>();

function getCachedAst(expr: string): AstNode {
  const hit = astCache.get(expr);
  if (hit) return hit;
  const parsed = parseExpression(expr);
  astCache.set(expr, parsed);
  return parsed;
}

interface BaseEvalValue {
  readonly cell: TaggedCell;
  /** Value in canonical base units (e.g., raw USD/CNY/ratio, where 40.5% = 0.405, $15M = 15e6) */
  readonly baseValue: number;
  /** Display scale factor of primary referenced node (e.g. 1e6 for $M, 1e4 for 万元, 0.01 for %) */
  readonly primaryFactor: number;
  readonly hasCurrencyDim: boolean;
}

function evalCmp(op: CompareOp, a: number, b: number): boolean {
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

function inferTargetOutputScale(
  unitDisplay: string | undefined,
  fallbackFactor: number,
  hasCurrencyDim: boolean,
  packMonetaryScale: number,
): number {
  if (unitDisplay) {
    if (unitDisplay.includes('$B') || unitDisplay.includes('十亿')) return 1e9;
    if (unitDisplay.includes('$M') || unitDisplay.includes('百万')) return 1e6;
    if (unitDisplay.includes('万亿') || unitDisplay.includes('T CNY') || unitDisplay.includes('CNY T')) return 1e12;
    if (unitDisplay.includes('千亿') || unitDisplay.includes('100B')) return 1e11;
    if (unitDisplay.includes('百亿') || unitDisplay.includes('10B')) return 1e10;
    if (unitDisplay.includes('亿元') || unitDisplay.includes('亿') || unitDisplay.includes('100M')) return 1e8;
    if (unitDisplay.includes('万元') || unitDisplay.includes('万') || unitDisplay.includes('10K')) return 1e4;
    if (
      unitDisplay.includes('元/杯') ||
      unitDisplay.includes('元') ||
      unitDisplay.includes('CNY/cup') ||
      unitDisplay.includes('CNY/100') ||
      unitDisplay.includes('CNY/1M') ||
      unitDisplay.trim() === 'CNY'
    ) {
      return 1;
    }
    if (unitDisplay.trim() === '%') return 0.01;
  }
  if (hasCurrencyDim) {
    return fallbackFactor > 1 ? fallbackFactor : packMonetaryScale;
  }
  return 1;
}

export interface SceneBindingEvalOutput {
  readonly cell: TaggedCell;
  readonly value: number | null;
}

export function evaluateSceneDslExpression(
  expr: string,
  modelEval: ModelEvaluationResult,
  calendar: CalendarSpec,
  periodId: string,
  options?: {
    unitDisplay?: string;
    packMonetaryScale?: number;
  },
): SceneBindingEvalOutput {
  const periods = calendar.fiscal_years;
  let tIdx = periods.indexOf(periodId);
  if (tIdx < 0) {
    // Snapshot fallback: evaluate at stub period or first forecast period
    tIdx = calendar.stub_period
      ? periods.indexOf(calendar.stub_period.period_id)
      : Math.min(periods.length - 1, periods.indexOf(calendar.actual_through) + 1);
    if (tIdx < 0) tIdx = periods.length - 1;
  }
  const effectivePeriod = periods[tIdx]!;
  const periodYear = calendar.fiscal_year_numbers[tIdx] ?? 2026;

  const ast = getCachedAst(expr);

  // Fast path 1: pure numeric literal in scene.json (already authored in display scale, e.g. "28500" $B or "9200" 亿元)
  if (ast.type === 'NumberLiteral') {
    const c = cellOk(ast.value);
    return { cell: c, value: ast.value };
  }

  // Fast path 2: single node identifier -> return exact pre-evaluated TaggedCell from Float64Array workspace!
  if (ast.type === 'Identifier' && ast.name !== 'period_year' && ast.name !== 'period_index') {
    const c = modelEval.getCell(ast.name, effectivePeriod);
    return { cell: c, value: cellNumericValue(c) };
  }

  function evalBool(node: AstNode, pIdx: number): { ok: boolean; err?: TaggedCell; val: boolean } {
    if (node.type === 'BooleanLiteral') return { ok: true, val: node.value };
    if (node.type === 'UnaryExpr' && node.op === 'not') {
      const inner = evalBool(node.operand, pIdx);
      return inner.ok ? { ok: true, val: !inner.val } : inner;
    }
    if (node.type === 'LogicalExpr') {
      const l = evalBool(node.left, pIdx);
      if (!l.ok) return l;
      const r = evalBool(node.right, pIdx);
      if (!r.ok) return r;
      return { ok: true, val: node.op === 'and' ? l.val && r.val : l.val || r.val };
    }
    if (node.type === 'CompareExpr') {
      let prev = evalNum(node.left, pIdx);
      if (prev.cell.status === 'na' || prev.cell.status === 'undefined') {
        return { ok: false, err: prev.cell, val: false };
      }
      for (let i = 0; i < node.ops.length; i++) {
        const cur = evalNum(node.comparators[i]!, pIdx);
        if (cur.cell.status === 'na' || cur.cell.status === 'undefined') {
          return { ok: false, err: cur.cell, val: false };
        }
        if (!evalCmp(node.ops[i]!, prev.baseValue, cur.baseValue)) {
          return { ok: true, val: false };
        }
        prev = cur;
      }
      return { ok: true, val: true };
    }
    const asNum = evalNum(node, pIdx);
    if (asNum.cell.status === 'na' || asNum.cell.status === 'undefined') {
      return { ok: false, err: asNum.cell, val: false };
    }
    return { ok: true, val: asNum.baseValue !== 0 };
  }

  function evalNum(node: AstNode, pIdx: number): BaseEvalValue {
    const pId = periods[pIdx]!;
    const pYear = calendar.fiscal_year_numbers[pIdx] ?? periodYear;

    if (node.type === 'NumberLiteral') {
      return {
        cell: cellOk(node.value),
        baseValue: node.value,
        primaryFactor: 1,
        hasCurrencyDim: false,
      };
    }

    if (node.type === 'Identifier') {
      if (node.name === 'period_year') {
        return { cell: cellOk(pYear), baseValue: pYear, primaryFactor: 1, hasCurrencyDim: false };
      }
      if (node.name === 'period_index') {
        return { cell: cellOk(pIdx), baseValue: pIdx, primaryFactor: 1, hasCurrencyDim: false };
      }
      const meta = modelEval.nodeMetaById.get(node.name);
      const c = modelEval.getCell(node.name, pId);
      const num = cellNumericValue(c);
      if (!meta || num === null) {
        return { cell: c, baseValue: 0, primaryFactor: 1, hasCurrencyDim: false };
      }
      const factor = meta.unitInfo.factor;
      const hasCurrency = meta.unitInfo.key.includes('currency:');
      return {
        cell: c,
        baseValue: num * factor,
        primaryFactor: hasCurrency ? meta.node.scale : factor,
        hasCurrencyDim: hasCurrency,
      };
    }

    if (node.type === 'UnaryExpr') {
      const inner = evalNum(node.operand, pIdx);
      if (inner.cell.status === 'na' || inner.cell.status === 'undefined') return inner;
      const v = node.op === '-' ? -inner.baseValue : inner.baseValue;
      return {
        cell: cellOk(v),
        baseValue: v,
        primaryFactor: inner.primaryFactor,
        hasCurrencyDim: inner.hasCurrencyDim,
      };
    }

    if (node.type === 'BinaryExpr') {
      const l = evalNum(node.left, pIdx);
      if (l.cell.status === 'na' || l.cell.status === 'undefined') return l;
      const r = evalNum(node.right, pIdx);
      if (r.cell.status === 'na' || r.cell.status === 'undefined') return r;

      let v = 0;
      let hasCurr = l.hasCurrencyDim || r.hasCurrencyDim;
      let factor = l.hasCurrencyDim
        ? l.primaryFactor
        : r.hasCurrencyDim
          ? r.primaryFactor
          : Math.max(l.primaryFactor, r.primaryFactor);

      switch (node.op) {
        case '+':
          v = l.baseValue + r.baseValue;
          break;
        case '-':
          v = l.baseValue - r.baseValue;
          break;
        case '*':
          v = l.baseValue * r.baseValue;
          break;
        case '/':
          if (Math.abs(r.baseValue) <= 1e-15) {
            return {
              cell: cellUndefined('zero_denominator'),
              baseValue: 0,
              primaryFactor: 1,
              hasCurrencyDim: false,
            };
          }
          v = l.baseValue / r.baseValue;
          if (l.hasCurrencyDim && r.hasCurrencyDim) {
            hasCurr = false;
            factor = 1;
          }
          break;
        case '**':
          if (l.baseValue < 0 && !Number.isInteger(r.baseValue)) {
            return {
              cell: cellUndefined('negative_fractional_power'),
              baseValue: 0,
              primaryFactor: 1,
              hasCurrencyDim: false,
            };
          }
          v = Math.pow(l.baseValue, r.baseValue);
          break;
      }

      if (!Number.isFinite(v)) {
        return {
          cell: cellUndefined('numeric_overflow'),
          baseValue: 0,
          primaryFactor: 1,
          hasCurrencyDim: false,
        };
      }
      return {
        cell: cellOk(v),
        baseValue: v,
        primaryFactor: factor,
        hasCurrencyDim: hasCurr,
      };
    }

    if (node.type === 'CallExpr') {
      if (node.callee === 'fail') {
        const arg0 = node.args[0];
        const code: ReasonCode =
          arg0?.type === 'StringLiteral' && (REASON_CODES as readonly string[]).includes(arg0.value)
            ? (arg0.value as ReasonCode)
            : 'numeric_overflow';
        return {
          cell: cellUndefined(code),
          baseValue: 0,
          primaryFactor: 1,
          hasCurrencyDim: false,
        };
      }
      if (node.callee === 'where') {
        const cond = evalBool(node.args[0]!, pIdx);
        if (!cond.ok && cond.err) {
          return { cell: cond.err, baseValue: 0, primaryFactor: 1, hasCurrencyDim: false };
        }
        return cond.val ? evalNum(node.args[1]!, pIdx) : evalNum(node.args[2]!, pIdx);
      }
      if (node.callee === 'min' || node.callee === 'max') {
        const vals = node.args.map((a) => evalNum(a, pIdx));
        for (const item of vals) {
          if (item.cell.status === 'na' || item.cell.status === 'undefined') return item;
        }
        const chosen =
          node.callee === 'min'
            ? vals.reduce((best, cur) => (cur.baseValue < best.baseValue ? cur : best))
            : vals.reduce((best, cur) => (cur.baseValue > best.baseValue ? cur : best));
        return chosen;
      }
      if (node.callee === 'abs') {
        const inner = evalNum(node.args[0]!, pIdx);
        if (inner.cell.status === 'na' || inner.cell.status === 'undefined') return inner;
        const v = Math.abs(inner.baseValue);
        return { ...inner, cell: cellOk(v), baseValue: v };
      }
      if (node.callee === 'clamp') {
        const x = evalNum(node.args[0]!, pIdx);
        const lo = evalNum(node.args[1]!, pIdx);
        const hi = evalNum(node.args[2]!, pIdx);
        for (const item of [x, lo, hi]) {
          if (item.cell.status === 'na' || item.cell.status === 'undefined') return item;
        }
        if (lo.baseValue > hi.baseValue) {
          return {
            cell: cellUndefined('invalid_clamp_bounds'),
            baseValue: 0,
            primaryFactor: 1,
            hasCurrencyDim: false,
          };
        }
        const v = Math.min(hi.baseValue, Math.max(lo.baseValue, x.baseValue));
        return { ...x, cell: cellOk(v), baseValue: v };
      }
      if (node.callee === 'lag') {
        const stepNode = node.args[1];
        const step = stepNode?.type === 'NumberLiteral' ? Math.round(stepNode.value) : 1;
        const prevIdx = pIdx - step;
        if (prevIdx < 0) {
          if (node.args[2]) return evalNum(node.args[2], pIdx);
          return {
            cell: cellUndefined('period_gap'),
            baseValue: 0,
            primaryFactor: 1,
            hasCurrencyDim: false,
          };
        }
        return evalNum(node.args[0]!, prevIdx);
      }
    }

    return {
      cell: cellUndefined('numeric_overflow'),
      baseValue: 0,
      primaryFactor: 1,
      hasCurrencyDim: false,
    };
  }

  const res = evalNum(ast, tIdx);
  if (res.cell.status === 'na' || res.cell.status === 'undefined') {
    return { cell: res.cell, value: null };
  }

  const targetScale = inferTargetOutputScale(
    options?.unitDisplay,
    res.primaryFactor,
    res.hasCurrencyDim,
    options?.packMonetaryScale ?? 1e8,
  );
  const displayVal = res.baseValue / targetScale;
  const outCell = cellOk(displayVal);
  return { cell: outCell, value: cellNumericValue(outCell) };
}
