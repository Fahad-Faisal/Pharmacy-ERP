/**
 * Deterministic recursive key normalizer converting PostgreSQL snake_case column names
 * (e.g. `brand_name`, `address_line1`, `prescription_classification`, `total_amount`)
 * into canonical frontend camelCase DTO keys while preserving already-camelCase keys
 * and leaving all primitive values (decimal money strings, UUIDs, ISO timestamps) intact.
 */

export function snakeToCamelKey(key: string): string {
  if (!key.includes('_')) return key;
  return key.replace(/_([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

export function camelizeKeys<T>(input: T): T {
  if (input === null || input === undefined || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => camelizeKeys(item)) as unknown as T;
  }
  const source = input as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(source)) {
    const camelKey = snakeToCamelKey(k);
    // Preserve explicit camelCase key if both exist; otherwise assign normalized key
    if (!(camelKey in result)) {
      result[camelKey] = camelizeKeys(v);
    }
  }
  return result as T;
}
