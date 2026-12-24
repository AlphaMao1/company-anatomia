import { FormulaCompileError } from './quantity.js';
import { REASON_CODES, ReasonCode } from './types.js';

/**
 * Pure whitelisted recursive-descent lexer & AST parser.
 * Strictly zero eval() and zero new Function() anywhere in the codebase.
 */

export type BinaryOp = '+' | '-' | '*' | '/' | '**';
export type CompareOp = '==' | '!=' | '<' | '<=' | '>' | '>=';
export type LogicalOp = 'and' | 'or';
export type UnaryOp = '+' | '-' | 'not';

export type AstNode =
  | { readonly type: 'NumberLiteral'; readonly value: number }
  | { readonly type: 'StringLiteral'; readonly value: string }
  | { readonly type: 'BooleanLiteral'; readonly value: boolean }
  | { readonly type: 'Identifier'; readonly name: string }
  | { readonly type: 'UnaryExpr'; readonly op: UnaryOp; readonly operand: AstNode }
  | { readonly type: 'BinaryExpr'; readonly op: BinaryOp; readonly left: AstNode; readonly right: AstNode }
  | { readonly type: 'LogicalExpr'; readonly op: LogicalOp; readonly left: AstNode; readonly right: AstNode }
  | {
      readonly type: 'CompareExpr';
      readonly left: AstNode;
      readonly ops: readonly CompareOp[];
      readonly comparators: readonly AstNode[];
    }
  | {
      readonly type: 'CallExpr';
      readonly callee: WhitelistedFunctionName;
      readonly args: readonly AstNode[];
      readonly keywordInitial?: AstNode;
    };

export const WHITELISTED_FUNCTIONS = {
  where: [3, 3],
  min: [1, null],
  max: [1, null],
  abs: [1, 1],
  clamp: [3, 3],
  round: [1, 2],
  lag: [2, 3],
  diff: [2, 2],
  growth: [2, 2],
  cum_sum: [1, 1],
  sum: [1, null],
  mean: [1, null],
  fx: [3, 3],
  vintage: [3, 5],
  fail: [1, 1],
} as const satisfies Record<string, readonly [number, number | null]>;

export type WhitelistedFunctionName = keyof typeof WHITELISTED_FUNCTIONS;

type TokenKind =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'assign'
  | 'eof';

interface Token {
  readonly kind: TokenKind;
  readonly text: string;
  readonly pos: number;
}

const MAX_EXPRESSION_LENGTH = 4096;
const MAX_AST_NODES = 256;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = source.length;

  while (i < n) {
    const ch = source[i]!;
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Numbers: 123, 12.34, .5, 1e9, 1.5e-4
    if (
      (ch >= '0' && ch <= '9') ||
      (ch === '.' && i + 1 < n && source[i + 1]! >= '0' && source[i + 1]! <= '9')
    ) {
      const start = i;
      while (i < n && source[i]! >= '0' && source[i]! <= '9') i++;
      if (i < n && source[i] === '.') {
        i++;
        while (i < n && source[i]! >= '0' && source[i]! <= '9') i++;
      }
      if (i < n && (source[i] === 'e' || source[i] === 'E')) {
        i++;
        if (i < n && (source[i] === '+' || source[i] === '-')) i++;
        const expStart = i;
        while (i < n && source[i]! >= '0' && source[i]! <= '9') i++;
        if (i === expStart) {
          throw new FormulaCompileError('invalid_expression', `科学计数法指数缺失 (pos ${start})`);
        }
      }
      tokens.push({ kind: 'number', text: source.slice(start, i), pos: start });
      continue;
    }

    // Strings: 'USD' or "HKD"
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i++;
      let buf = '';
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          throw new FormulaCompileError('invalid_expression', `公式字符串不支持转义字符 (pos ${i})`);
        }
        buf += source[i]!;
        i++;
      }
      if (i >= n) {
        throw new FormulaCompileError('invalid_expression', `未闭合的字符串字面量 (pos ${start})`);
      }
      i++; // consume closing quote
      tokens.push({ kind: 'string', text: buf, pos: start });
      continue;
    }

    // Identifiers and keywords
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_') {
      const start = i;
      while (
        i < n &&
        ((source[i]! >= 'a' && source[i]! <= 'z') ||
          (source[i]! >= 'A' && source[i]! <= 'Z') ||
          (source[i]! >= '0' && source[i]! <= '9') ||
          source[i] === '_')
      ) {
        i++;
      }
      tokens.push({ kind: 'ident', text: source.slice(start, i), pos: start });
      continue;
    }

    // Multi-character operators
    const two = source.slice(i, i + 2);
    if (two === '**' || two === '==' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ kind: 'op', text: two, pos: i });
      i += 2;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '<' || ch === '>') {
      tokens.push({ kind: 'op', text: ch, pos: i });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', text: '(', pos: i });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', text: ')', pos: i });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', text: ',', pos: i });
      i++;
      continue;
    }
    if (ch === '=') {
      tokens.push({ kind: 'assign', text: '=', pos: i });
      i++;
      continue;
    }

    throw new FormulaCompileError('unsupported_expression', `非法字符 "${ch}" (pos ${i})`);
  }

  tokens.push({ kind: 'eof', text: '', pos: n });
  return tokens;
}

const VALID_REASON_SET = new Set<string>(REASON_CODES);

export function parseExpression(expression: string): AstNode {
  if (typeof expression !== 'string' || expression.trim().length === 0) {
    throw new FormulaCompileError('expression_missing');
  }
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw new FormulaCompileError('expression_too_complex', 'length > 4096');
  }

  const tokens = tokenize(expression.trim());
  let cursor = 0;
  let nodeCount = 0;

  const bumpCount = <T extends AstNode>(node: T): T => {
    nodeCount++;
    if (nodeCount > MAX_AST_NODES) {
      throw new FormulaCompileError('expression_too_complex', `AST nodes > ${MAX_AST_NODES}`);
    }
    return node;
  };

  const peek = (): Token => tokens[cursor]!;
  const consume = (): Token => tokens[cursor++]!;

  const expect = (kind: TokenKind, detail?: string): Token => {
    const tok = peek();
    if (tok.kind !== kind) {
      throw new FormulaCompileError(
        'invalid_expression',
        detail ?? `期望 ${kind}，实际遇到 "${tok.text || tok.kind}" (pos ${tok.pos})`,
      );
    }
    return consume();
  };

  function parseOr(): AstNode {
    let left = parseAnd();
    while (peek().kind === 'ident' && peek().text === 'or') {
      consume();
      const right = parseAnd();
      left = bumpCount({ type: 'LogicalExpr', op: 'or', left, right });
    }
    return left;
  }

  function parseAnd(): AstNode {
    let left = parseNot();
    while (peek().kind === 'ident' && peek().text === 'and') {
      consume();
      const right = parseNot();
      left = bumpCount({ type: 'LogicalExpr', op: 'and', left, right });
    }
    return left;
  }

  function parseNot(): AstNode {
    if (peek().kind === 'ident' && peek().text === 'not') {
      consume();
      return bumpCount({ type: 'UnaryExpr', op: 'not', operand: parseNot() });
    }
    return parseComparison();
  }

  const COMPARE_OPS = new Set<string>(['==', '!=', '<', '<=', '>', '>=']);

  function parseComparison(): AstNode {
    const left = parseAdditive();
    const ops: CompareOp[] = [];
    const comparators: AstNode[] = [];
    while (peek().kind === 'op' && COMPARE_OPS.has(peek().text)) {
      ops.push(consume().text as CompareOp);
      comparators.push(parseAdditive());
    }
    if (ops.length === 0) return left;
    return bumpCount({ type: 'CompareExpr', left, ops, comparators });
  }

  function parseAdditive(): AstNode {
    let left = parseMultiplicative();
    while (peek().kind === 'op' && (peek().text === '+' || peek().text === '-')) {
      const op = consume().text as '+' | '-';
      const right = parseMultiplicative();
      left = bumpCount({ type: 'BinaryExpr', op, left, right });
    }
    return left;
  }

  function parseMultiplicative(): AstNode {
    let left = parseUnary();
    while (peek().kind === 'op' && (peek().text === '*' || peek().text === '/')) {
      const op = consume().text as '*' | '/';
      const right = parseUnary();
      left = bumpCount({ type: 'BinaryExpr', op, left, right });
    }
    return left;
  }

  function parseUnary(): AstNode {
    if (peek().kind === 'op' && (peek().text === '+' || peek().text === '-')) {
      const op = consume().text as '+' | '-';
      return bumpCount({ type: 'UnaryExpr', op, operand: parseUnary() });
    }
    return parsePower();
  }

  function parsePower(): AstNode {
    const base = parsePrimary();
    if (peek().kind === 'op' && peek().text === '**') {
      consume();
      const exponent = parseUnary(); // right-associative, matches Python -2 ** 2 == -(2**2)
      return bumpCount({ type: 'BinaryExpr', op: '**', left: base, right: exponent });
    }
    return base;
  }

  function parsePrimary(): AstNode {
    const tok = peek();

    if (tok.kind === 'number') {
      consume();
      const num = Number(tok.text);
      if (!Number.isFinite(num)) {
        throw new FormulaCompileError('invalid_expression', `数值超出有限范围: ${tok.text}`);
      }
      return bumpCount({ type: 'NumberLiteral', value: num });
    }

    if (tok.kind === 'string') {
      consume();
      return bumpCount({ type: 'StringLiteral', value: tok.text });
    }

    if (tok.kind === 'lparen') {
      consume();
      const inner = parseOr();
      expect('rparen', `括号未闭合 (pos ${tok.pos})`);
      return inner;
    }

    if (tok.kind === 'ident') {
      consume();
      if (tok.text === 'true' || tok.text === 'True') {
        return bumpCount({ type: 'BooleanLiteral', value: true });
      }
      if (tok.text === 'false' || tok.text === 'False') {
        return bumpCount({ type: 'BooleanLiteral', value: false });
      }
      if (tok.text === 'and' || tok.text === 'or' || tok.text === 'not') {
        throw new FormulaCompileError('invalid_expression', `逻辑关键字 "${tok.text}" 位置非法`);
      }

      // Function call
      if (peek().kind === 'lparen') {
        if (!(tok.text in WHITELISTED_FUNCTIONS)) {
          throw new FormulaCompileError('unsupported_expression', `非白名单函数 "${tok.text}"`);
        }
        const fnName = tok.text as WhitelistedFunctionName;
        consume(); // '('
        const args: AstNode[] = [];
        let keywordInitial: AstNode | undefined;

        if (peek().kind !== 'rparen') {
          while (true) {
            if (peek().kind === 'ident' && tokens[cursor + 1]?.kind === 'assign') {
              const kwName = consume().text;
              consume(); // '='
              if (fnName !== 'lag' || kwName !== 'initial' || keywordInitial !== undefined) {
                throw new FormulaCompileError('invalid_function_keyword', `${fnName}(${kwName}=...)`);
              }
              keywordInitial = parseOr();
            } else {
              if (keywordInitial !== undefined) {
                throw new FormulaCompileError('invalid_expression', '位置参数不可出现在关键字参数之后');
              }
              args.push(parseOr());
            }
            if (peek().kind === 'comma') {
              consume();
            } else {
              break;
            }
          }
        }
        expect('rparen', `函数 ${fnName}(...) 缺少右括号`);

        const [minArity, maxArity] = WHITELISTED_FUNCTIONS[fnName];
        if (args.length < minArity || (maxArity !== null && args.length > maxArity)) {
          throw new FormulaCompileError('invalid_function_arity', fnName);
        }
        if (fnName === 'vintage' && args.length !== 3 && args.length !== 5) {
          throw new FormulaCompileError(
            'invalid_function_arity',
            'vintage() 参数必须为 3 个 (capex, life, max_span) 或 5 个统一池参数 (capex, life, max_span, anchor_nbv, anchor_rem_factor)',
          );
        }
        if (fnName === 'lag' && args.length === 3) {
          if (keywordInitial !== undefined) {
            throw new FormulaCompileError('invalid_function_arity', 'lag');
          }
          keywordInitial = args.pop();
        }
        validateSpecialCallSyntax(fnName, args);

        return bumpCount({
          type: 'CallExpr',
          callee: fnName,
          args,
          keywordInitial,
        });
      }

      return bumpCount({ type: 'Identifier', name: tok.text });
    }

    throw new FormulaCompileError(
      'invalid_expression',
      `意外符号 "${tok.text || tok.kind}" (pos ${tok.pos})`,
    );
  }

  const root = parseOr();
  if (peek().kind !== 'eof') {
    throw new FormulaCompileError(
      'invalid_expression',
      `表达式尾部存在多余符号 "${peek().text}" (pos ${peek().pos})`,
    );
  }

  assertStringLiteralsRestricted(root);
  return root;
}

function validateSpecialCallSyntax(fnName: WhitelistedFunctionName, args: readonly AstNode[]): void {
  if (fnName === 'lag' || fnName === 'diff' || fnName === 'growth') {
    const stepNode = args[1]!;
    if (
      stepNode.type !== 'NumberLiteral' ||
      !Number.isInteger(stepNode.value) ||
      stepNode.value <= 0
    ) {
      throw new FormulaCompileError('invalid_period_offset', `${fnName} 步长必须为正整数字面量`);
    }
  }
  if (fnName === 'fx') {
    const currNode = args[2]!;
    if (currNode.type !== 'StringLiteral' || !/^[A-Z]{3}$/.test(currNode.value)) {
      throw new FormulaCompileError('invalid_currency', 'fx() 第 3 参数必须为 3 位大写币种字符串');
    }
  }
  if (fnName === 'vintage') {
    const maxSpanNode = args[2]!;
    if (
      maxSpanNode.type !== 'NumberLiteral' ||
      !Number.isInteger(maxSpanNode.value) ||
      maxSpanNode.value < 2 ||
      maxSpanNode.value > 30
    ) {
      throw new FormulaCompileError(
        'invalid_vintage_span',
        'vintage(capex, life, max_span, ...) 第 3 参数必须为 2..30 之间的固定整数字面量',
      );
    }
  }
  if (fnName === 'fail') {
    const reasonNode = args[0]!;
    if (reasonNode.type !== 'StringLiteral' || !VALID_REASON_SET.has(reasonNode.value)) {
      throw new FormulaCompileError(
        'invalid_reason_code',
        `fail() 参数必须为已注册的标准原因码 (${REASON_CODES.join(', ')})`,
      );
    }
  }
}

function assertStringLiteralsRestricted(node: AstNode): void {
  switch (node.type) {
    case 'StringLiteral':
      throw new FormulaCompileError(
        'unsupported_expression',
        '字符串字面量仅允许用于 fx() 币种或 fail() 原因码',
      );
    case 'UnaryExpr':
      assertStringLiteralsRestricted(node.operand);
      return;
    case 'BinaryExpr':
    case 'LogicalExpr':
      assertStringLiteralsRestricted(node.left);
      assertStringLiteralsRestricted(node.right);
      return;
    case 'CompareExpr':
      assertStringLiteralsRestricted(node.left);
      for (const c of node.comparators) assertStringLiteralsRestricted(c);
      return;
    case 'CallExpr':
      node.args.forEach((arg, idx) => {
        if (node.callee === 'fx' && idx === 2) return;
        if (node.callee === 'fail' && idx === 0) return;
        assertStringLiteralsRestricted(arg);
      });
      if (node.keywordInitial) assertStringLiteralsRestricted(node.keywordInitial);
      return;
    default:
      return;
  }
}

export interface FormulaDependencies {
  /** Direct contemporaneous dependencies at period t (limit === null means all t; number means only t < limit) */
  readonly directLimits: ReadonlyMap<string, number | null>;
  /** Lagged/convolved dependencies referencing strictly prior periods (< t) */
  readonly delayedDeps: ReadonlySet<string>;
  /** Numeric comparison thresholds on identifiers (varName, thresholdValue) for A-14 +-eps cliff testing */
  readonly comparisonThresholds: ReadonlyArray<readonly [string, number]>;
}

const BUILTIN_SCALARS = new Set(['period_year', 'period_index']);

export function extractDependencies(ast: AstNode): FormulaDependencies {
  const direct = new Set<string>();
  const limited = new Map<string, number>();
  const delayed = new Set<string>();
  const thresholds: Array<readonly [string, number]> = [];

  function visit(node: AstNode, isDelayed: boolean, limit: number | null): void {
    switch (node.type) {
      case 'Identifier': {
        if (BUILTIN_SCALARS.has(node.name)) return;
        if (isDelayed) {
          delayed.add(node.name);
        } else if (limit === null) {
          direct.add(node.name);
        } else {
          limited.set(node.name, Math.max(limit, limited.get(node.name) ?? 0));
        }
        return;
      }
      case 'UnaryExpr':
        visit(node.operand, isDelayed, limit);
        return;
      case 'BinaryExpr':
      case 'LogicalExpr':
        visit(node.left, isDelayed, limit);
        visit(node.right, isDelayed, limit);
        return;
      case 'CompareExpr': {
        if (node.comparators.length === 1) {
          const l = node.left;
          const r = node.comparators[0]!;
          if (l.type === 'Identifier' && r.type === 'NumberLiteral' && !BUILTIN_SCALARS.has(l.name)) {
            thresholds.push([l.name, r.value]);
          } else if (
            r.type === 'Identifier' &&
            l.type === 'NumberLiteral' &&
            !BUILTIN_SCALARS.has(r.name)
          ) {
            thresholds.push([r.name, l.value]);
          }
        }
        visit(node.left, isDelayed, limit);
        for (const c of node.comparators) visit(c, isDelayed, limit);
        return;
      }
      case 'CallExpr': {
        if (node.callee === 'lag') {
          const offset = (node.args[1] as { type: 'NumberLiteral'; value: number }).value;
          visit(node.args[0]!, true, limit);
          if (node.keywordInitial) {
            const nextLimit = limit === null ? offset : Math.min(limit, offset);
            visit(node.keywordInitial, isDelayed, nextLimit);
          }
          return;
        }
        if (node.callee === 'vintage') {
          // vintage(capex, life, max_span[, anchor_nbv, anchor_rem_factor])
          visit(node.args[0]!, isDelayed, limit);
          visit(node.args[0]!, true, limit);
          visit(node.args[1]!, isDelayed, limit);
          visit(node.args[1]!, true, limit);
          if (node.args[3]) visit(node.args[3], isDelayed, limit);
          if (node.args[4]) visit(node.args[4], isDelayed, limit);
          return;
        }
        node.args.forEach((arg, idx) => {
          if (node.callee === 'fx' && idx === 2) return;
          if (node.callee === 'fail' && idx === 0) return;
          visit(arg, isDelayed, limit);
        });
        return;
      }
      default:
        return;
    }
  }

  visit(ast, false, null);
  const directLimits = new Map<string, number | null>();
  for (const [k, lim] of limited) directLimits.set(k, lim);
  for (const k of direct) directLimits.set(k, null);

  return {
    directLimits,
    delayedDeps: delayed,
    comparisonThresholds: thresholds,
  };
}

export function getReasonCodeLiteral(node: AstNode): ReasonCode {
  return (node as { type: 'StringLiteral'; value: ReasonCode }).value;
}
