/**
 * Common data processing utilities for data viewers
 */

/**
 * Safely stringify a value, handling special types like BigInt
 */
export function safeStringify(value: unknown, space?: number): string {
  try {
    return JSON.stringify(
      value,
      (_key, val) => (typeof val === 'bigint' ? val.toString() : val),
      space
    );
  } catch {
    return String(value);
  }
}

/**
 * Format a cell value for display in table
 */
export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    return safeStringify(value);
  }
  return String(value);
}

/**
 * Format a value for preview panel
 */
export function formatPreviewValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    return safeStringify(value, 2);
  }
  return String(value);
}
