/**
 * Exact monetary formatting and integer minor-unit (poisha) helpers for BDT.
 * Never converts arbitrary decimal strings through IEEE-754 floating-point arithmetic.
 *
 * NOTE: Client-side arithmetic is ONLY for non-authoritative estimated previews
 * (e.g., cart subtotal estimate). The CareGrid backend remains sole authority
 * for prices, discounts, taxes, commissions, payments, refunds, and accounting.
 */

const DECIMAL_PATTERN = /^(-)?(\d+)(?:\.(\d+))?$/;

export function isValidDecimalString(value: string | null | undefined): value is string {
  if (typeof value !== 'string') return false;
  return DECIMAL_PATTERN.test(value.trim());
}

/**
 * Formats an authoritative decimal monetary string (e.g. "1250.50") for BDT display
 * purely via string digit manipulation (zero floating-point conversion).
 */
export function formatBdtAmount(
  decimalString: string | null | undefined,
  options?: { currency?: string; showSymbol?: boolean; fractionDigits?: number },
): string {
  const showSymbol = options?.showSymbol ?? true;
  const currency = options?.currency ?? 'BDT';
  const fractionDigits = options?.fractionDigits ?? 2;

  if (!isValidDecimalString(decimalString)) {
    const zeroFrac = fractionDigits > 0 ? `.${'0'.repeat(fractionDigits)}` : '';
    if (!showSymbol) return `0${zeroFrac}`;
    const prefix = currency === 'BDT' ? '৳' : currency;
    return `${prefix} 0${zeroFrac}`;
  }

  const trimmed = decimalString.trim();
  const isNegative = trimmed.startsWith('-');
  const unsigned = isNegative ? trimmed.slice(1) : trimmed;
  const [rawInt = '0', rawFrac = ''] = unsigned.split('.');
  const normalizedInt = rawInt.replace(/^0+(?=\d)/, '') || '0';

  let fracPart = '';
  if (fractionDigits > 0) {
    // Round half-up purely in integer digits if input has more decimals than fractionDigits
    if (rawFrac.length <= fractionDigits) {
      fracPart = rawFrac.padEnd(fractionDigits, '0');
    } else {
      const kept = BigInt(normalizedInt + rawFrac.slice(0, fractionDigits));
      const nextDigit = Number(rawFrac[fractionDigits] ?? '0');
      const rounded = nextDigit >= 5 ? kept + 1n : kept;
      const roundedStr = rounded.toString().padStart(fractionDigits + 1, '0');
      const rInt = roundedStr.slice(0, roundedStr.length - fractionDigits);
      const rFrac = roundedStr.slice(roundedStr.length - fractionDigits);
      const groupedRounded = rInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      const sign = isNegative && rounded !== 0n ? '-' : '';
      if (!showSymbol) return `${sign}${groupedRounded}.${rFrac}`;
      const prefix = currency === 'BDT' ? '৳' : currency;
      return `${sign}${prefix} ${groupedRounded}.${rFrac}`;
    }
  }

  const groupedInt = normalizedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const isZero = normalizedInt === '0' && /^0*$/.test(fracPart);
  const sign = isNegative && !isZero ? '-' : '';
  const suffix = fractionDigits > 0 ? `.${fracPart}` : '';

  if (!showSymbol) {
    return `${sign}${groupedInt}${suffix}`;
  }
  const prefix = currency === 'BDT' ? '৳' : currency;
  return `${sign}${prefix} ${groupedInt}${suffix}`;
}

/**
 * Parses a BDT decimal string into exact integer minor units (poisha = BDT * 100) using BigInt.
 * Rejects invalid strings or strings with > 2 decimal places unless rounded explicitly.
 */
export function parseBdtToPoisha(decimalString: string): bigint {
  const match = DECIMAL_PATTERN.exec(decimalString.trim());
  if (!match) {
    throw new Error(`Invalid BDT monetary string: "${decimalString}"`);
  }
  const sign = match[1] ? -1n : 1n;
  const intPart = BigInt(match[2] ?? '0');
  const rawFrac = match[3] ?? '';
  if (rawFrac.length > 2) {
    // Round half-up in integer space to avoid floating-point drift
    const base = intPart * 100n + BigInt(rawFrac.slice(0, 2));
    const carry = Number(rawFrac[2] ?? '0') >= 5 ? 1n : 0n;
    return sign * (base + carry);
  }
  const fracPart = BigInt(rawFrac.padEnd(2, '0'));
  return sign * (intPart * 100n + fracPart);
}

/**
 * Formats integer poisha minor units back to an exact BDT decimal string (e.g., "1250.50").
 */
export function formatPoishaToDecimal(poisha: bigint): string {
  const isNegative = poisha < 0n;
  const abs = isNegative ? -poisha : poisha;
  const intPart = abs / 100n;
  const fracPart = (abs % 100n).toString().padStart(2, '0');
  return `${isNegative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

export function addPoisha(...values: readonly bigint[]): bigint {
  return values.reduce((acc, v) => acc + v, 0n);
}

export function multiplyPoishaByQuantity(unitPoisha: bigint, quantity: number): bigint {
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new Error(`Quantity must be a non-negative integer, received: ${quantity}`);
  }
  return unitPoisha * BigInt(quantity);
}

export function formatPoishaAsBdt(
  poisha: bigint,
  options?: { currency?: string; showSymbol?: boolean },
): string {
  return formatBdtAmount(formatPoishaToDecimal(poisha), options);
}
