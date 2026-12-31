import Decimal from 'decimal.js';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export class Money {
  private readonly value: Decimal;
  public readonly currency: string;

  private constructor(value: Decimal, currency = 'BDT') {
    this.value = value;
    this.currency = currency;
  }

  static of(amount: string | number | Decimal, currency = 'BDT'): Money {
    return new Money(new Decimal(amount), currency);
  }

  static zero(currency = 'BDT'): Money {
    return new Money(new Decimal(0), currency);
  }

  private assertSameCurrency(other: Money): void {
    if (this.currency !== other.currency) {
      throw new Error(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
  }

  add(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.value.plus(other.value), this.currency);
  }

  subtract(other: Money): Money {
    this.assertSameCurrency(other);
    return new Money(this.value.minus(other.value), this.currency);
  }

  multiply(factor: string | number | Decimal): Money {
    return new Money(this.value.times(new Decimal(factor)), this.currency);
  }

  percentage(pct: string | number | Decimal): Money {
    return new Money(this.value.times(new Decimal(pct)).dividedBy(100), this.currency);
  }

  roundMoney(): Money {
    return new Money(this.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP), this.currency);
  }

  roundRate(): Money {
    return new Money(this.value.toDecimalPlaces(4, Decimal.ROUND_HALF_UP), this.currency);
  }

  isZero(): boolean {
    return this.value.isZero();
  }

  isPositive(): boolean {
    return this.value.greaterThan(0);
  }

  isNegative(): boolean {
    return this.value.lessThan(0);
  }

  greaterThan(other: Money): boolean {
    this.assertSameCurrency(other);
    return this.value.greaterThan(other.value);
  }

  greaterThanOrEqual(other: Money): boolean {
    this.assertSameCurrency(other);
    return this.value.greaterThanOrEqualTo(other.value);
  }

  equals(other: Money): boolean {
    this.assertSameCurrency(other);
    return this.value.equals(other.value);
  }

  toFixed2(): string {
    return this.value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  }

  toFixed4(): string {
    return this.value.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toFixed(4);
  }

  toDecimal(): Decimal {
    return this.value;
  }
}

export function sumMoney(items: Money[], currency = 'BDT'): Money {
  return items.reduce((acc, item) => acc.add(item), Money.zero(currency));
}
