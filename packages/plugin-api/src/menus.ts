/**
 * Minimal `when` clause evaluator for declarative menus.
 *
 * Supported grammar (VS Code-compatible subset):
 *   expr    := or
 *   or      := and ('||' and)*
 *   and     := unary ('&&' unary)*
 *   unary   := '!' unary | '(' expr ')' | comparison
 *   compare := key (('==' | '!=' | '=~') literal)?
 *   literal := 'text' | "text" | number | true | false | /regex/flags
 *
 * A bare key is truthy when it exists and is not `false`, `0`, `""` or null.
 * Unknown keys are falsy, so a missing context never throws.
 */
export type WhenContext = Record<string, string | number | boolean | undefined | null>;

interface Cursor {
  text: string;
  index: number;
}

const fail = (message: string): never => {
  throw new Error(`Invalid when clause: ${message}`);
};

const skipSpace = (cursor: Cursor): void => {
  while (cursor.index < cursor.text.length && /\s/.test(cursor.text[cursor.index]!)) {
    cursor.index += 1;
  }
};

const peek = (cursor: Cursor, token: string): boolean => {
  skipSpace(cursor);
  if (!cursor.text.startsWith(token, cursor.index)) return false;
  cursor.index += token.length;
  return true;
};

const readKey = (cursor: Cursor): string => {
  skipSpace(cursor);
  const match = /^[a-zA-Z_][\w.-]*/.exec(cursor.text.slice(cursor.index));
  if (!match) return fail(`expected a context key at ${cursor.index}`);
  cursor.index += match[0].length;
  return match[0];
};

const parseLiteral = (cursor: Cursor): string | number | boolean | RegExp => {
  skipSpace(cursor);
  const rest = cursor.text.slice(cursor.index);
  const quote = rest[0];
  if (quote === '"' || quote === "'") {
    const end = rest.indexOf(quote, 1);
    if (end < 0) return fail("unterminated string");
    cursor.index += end + 1;
    return rest.slice(1, end);
  }
  if (rest[0] === "/") {
    const end = rest.lastIndexOf("/");
    if (end <= 0) return fail("unterminated regex");
    const pattern = rest.slice(1, end);
    const flags = rest.slice(end + 1).match(/^[dgimsuvy]*/)?.[0] ?? "";
    cursor.index += end + 1 + flags.length;
    try {
      return new RegExp(pattern, flags);
    } catch (error) {
      return fail(String(error));
    }
  }
  const number = /^-?\d+(?:\.\d+)?/.exec(rest);
  if (number) {
    cursor.index += number[0].length;
    return Number(number[0]);
  }
  if (rest.startsWith("true")) {
    cursor.index += 4;
    return true;
  }
  if (rest.startsWith("false")) {
    cursor.index += 5;
    return false;
  }
  return fail(`unexpected token at ${cursor.index}`);
};

const truthy = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== false && value !== "" && value !== 0;

const parseUnary = (cursor: Cursor, context: WhenContext): boolean => {
  skipSpace(cursor);
  if (peek(cursor, "!")) return !parseUnary(cursor, context);
  if (peek(cursor, "(")) {
    const value = parseOr(cursor, context);
    if (!peek(cursor, ")")) fail("missing )");
    return value;
  }
  const key = readKey(cursor);
  const actual = context[key];
  skipSpace(cursor);
  const operator = ["==", "!=", "=~", ">=", "<=", ">", "<"].find((candidate) =>
    cursor.text.startsWith(candidate, cursor.index),
  );
  if (!operator) return truthy(actual);
  cursor.index += operator.length;
  const expected = parseLiteral(cursor);
  if (operator === "==") return String(actual) === String(expected) || actual === expected;
  if (operator === "!=") return !(String(actual) === String(expected) || actual === expected);
  if (operator === "=~") {
    if (!(expected instanceof RegExp)) return fail("=~ expects a /regex/");
    return expected.test(String(actual ?? ""));
  }
  const left = Number(actual);
  const right = Number(expected);
  if (Number.isNaN(left) || Number.isNaN(right)) {
    return fail(`${operator} expects numbers`);
  }
  if (operator === ">=") return left >= right;
  if (operator === "<=") return left <= right;
  if (operator === ">") return left > right;
  return left < right;
};

const parseAnd = (cursor: Cursor, context: WhenContext): boolean => {
  let value = parseUnary(cursor, context);
  while (peek(cursor, "&&")) {
    const next = parseUnary(cursor, context);
    value = value && next;
  }
  return value;
};

const parseOr = (cursor: Cursor, context: WhenContext): boolean => {
  let value = parseAnd(cursor, context);
  while (peek(cursor, "||")) {
    const next = parseAnd(cursor, context);
    value = value || next;
  }
  return value;
};

/** Returns `true` when the clause is empty or evaluates truthy. */
export function evaluateWhen(
  expression: string | undefined,
  context: WhenContext = {},
): boolean {
  if (!expression || !expression.trim()) return true;
  const cursor: Cursor = { text: expression, index: 0 };
  const value = parseOr(cursor, context);
  skipSpace(cursor);
  if (cursor.index < expression.length) {
    fail(`unexpected trailing input at ${cursor.index}`);
  }
  return value;
}

/** Throws when the clause cannot be parsed; used by manifest validation. */
export function assertWhenClause(expression: string): void {
  evaluateWhen(expression, {});
}
