import { Money, sumMoney } from '../../src/common/money/money';

describe('Money (BDT Decimal-Safe Arithmetic)', () => {
  it('avoids IEEE-754 floating point errors', () => {
    const a = Money.of('0.10');
    const b = Money.of('0.20');
    expect(a.add(b).toFixed2()).toBe('0.30');
  });

  it('rounds percentages with HALF_UP to 2 decimal places for BDT totals', () => {
    const gross = Money.of('125.55');
    const commission = gross.percentage('8.5').roundMoney();
    expect(commission.toFixed2()).toBe('10.67');
  });

  it('sums money collections deterministically', () => {
    const total = sumMoney([Money.of('100.25'), Money.of('249.75'), Money.of('0.50')]);
    expect(total.toFixed2()).toBe('350.50');
  });

  it('rejects cross-currency arithmetic', () => {
    expect(() => Money.of('10', 'BDT').add(Money.of('10', 'USD'))).toThrow('Currency mismatch');
  });
});
