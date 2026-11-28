/**
 * How this app abbreviates numbers, in one place.
 *
 * Why it exists: token counts were formatted in eight different implementations
 * across the workbench, and they disagreed about the same number. A 1 MiB context
 * window (1048576) rendered as `1m` in the model panel, `1.05M` in the overview
 * and `1.0M` in settings — three answers to one question, none of them wrong on
 * its own terms.
 *
 * Both conventions have to be honoured, because providers genuinely mix them:
 *
 *   context windows   powers of two   262144 = 256×1024, 1048576 = 1024×1024
 *   output limits     round decimals  1000000 = 1×10⁶, 64000 = 64×10³
 *
 * Dividing 262144 by 1000 leaves a remainder, so a decimal-only formatter falls
 * through to the raw integer and the chip reads `kimi-k2.5 262144` beside
 * `qwen3.5-plus 1m`. That is the bug this module replaces.
 */

/** A positive, finite integer, or undefined. Strings are accepted for JSON input. */
function asPositiveInt(value) {
  const number = typeof value === "number" ? value : Number.parseFloat(String(value ?? ""));
  if (!Number.isFinite(number) || number < 0) return undefined;
  return Math.round(number);
}

/**
 * `Math.round(scaled)` only when scaled is already an integer.
 *
 * Every real context window is a whole number of KiB: 262144/1024 = 256,
 * 202752/1024 = 198, 1048576/1024/1024 = 1. A tolerance was tried first — 0.5%
 * — and it turned 123457 into `121k`, because 123457/1024 = 120.56 is within
 * 0.36% of 121. That is not a shorthand for anything; it is a made-up number.
 *
 * Exact division only, then. A count that is not a round number of KiB stays as
 * digits, which is honest and what the model name beside it already implies.
 */
function exactWhole(scaled) {
  const nearest = Math.round(scaled);
  if (nearest < 1) return undefined;
  return Number.isInteger(scaled) ? nearest : undefined;
}

/**
 * Picks whichever scale lands on a round number, preferring the exact division.
 *
 * `128000 / 1000` is exactly 128 while `128000 / 1024` is 125; the same count
 * quoted two ways, and only one is what the provider meant. The tolerance check
 * then catches powers of two that no integer division produces
 * (262144 / 1000 is 262.144).
 */
function roundAt(tokens, decimalScale, binaryScale) {
  if (tokens % decimalScale === 0 && tokens / decimalScale >= 1) {
    return tokens / decimalScale;
  }
  return exactWhole(tokens / binaryScale);
}

/**
 * A token count as people quote it: `128k`, `1m`, `256k`, `202752`.
 *
 * Returns "" for a missing value so a template can drop it without a conditional.
 * Lowercase units, matching how the providers themselves write them.
 */
export function formatTokenCount(value) {
  const tokens = asPositiveInt(value);
  if (!tokens) return "";

  // Million first, including fractions: `1.5m` reads as a size while `1500k`
  // reads as a count, and the k branch would otherwise swallow it because
  // 1500000 divides by 1000 evenly.
  const millions = roundAt(tokens, 1_000_000, 1024 * 1024);
  if (millions !== undefined) return `${millions}m`;
  if (tokens >= 1_000_000) {
    const fractional = Math.round((tokens / 1_000_000) * 10) / 10;
    if (fractional >= 1) return `${fractional}m`;
  }

  const thousands = roundAt(tokens, 1000, 1024);
  if (thousands !== undefined) return `${thousands}k`;

  return String(tokens);
}

/**
 * The same idea for a budget or a balance, which is always base ten.
 *
 * A token window can be 1024-shaped; a dollar amount cannot. Sharing one
 * formatter between them forced a choice that was wrong for one side, so this is
 * a separate function rather than a flag on the first.
 *
 * Keeps at most two significant decimals and drops a trailing `.0`:
 *
 *   1_048_576 → `1.05m`     (a real dollar figure, not a window)
 *   1_000_000 → `1m`
 *   12_500    → `12.5k`
 *   999       → `999`
 *
 * Lowercase units, matching formatTokenCount and how the providers write them.
 */
export function formatQuantity(value, { unit = 1 } = {}) {
  const number = Math.abs(Number(value));
  if (!Number.isFinite(number) || number === 0) return "";
  const scaled = number / unit;

  // `1.50` and `1.00` both need their trailing zeros gone, not just a bare `.0`.
  const trim = (text) => text.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  // Above a hundred the decimals stop carrying information and the column width
  // starts jumping, so those read as whole numbers.
  const pick = (amount, digits) => trim(amount >= 100 ? String(Math.round(amount)) : amount.toFixed(digits));

  if (scaled >= 1_000_000_000) return `${pick(scaled / 1_000_000_000, 2)}b`;
  if (scaled >= 1_000_000) return `${pick(scaled / 1_000_000, 2)}m`;
  if (scaled >= 1000) return `${pick(scaled / 1000, 1)}k`;
  return trim(scaled.toFixed(scaled >= 10 ? 0 : 1));
}