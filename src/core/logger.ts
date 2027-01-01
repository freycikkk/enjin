/** Centralized scoped error logger for Enjin runtime diagnostics. */
export function logError(scope: string, err: unknown): void {
  console.error(`[ Enjin:${scope} ]`, err);
}
