/** A token count as people quote it: `128k`, `1m`, `256k`, or the raw digits. */
export declare function formatTokenCount(value: number | string | null | undefined): string;

/** Base-ten abbreviation for money and other quantities. */
export declare function formatQuantity(
  value: number | string | null | undefined,
  options?: { unit?: number },
): string;