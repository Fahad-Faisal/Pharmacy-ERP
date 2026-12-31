import { describe, expect, it } from 'vitest';
import { buildCsvContent, sanitizeCsvCell } from '@/lib/utilities/csv-export';

describe('csv-export utility', () => {
  it('neutralizes spreadsheet formula injection prefixes', () => {
    expect(sanitizeCsvCell('=CMD|calc')).toBe("'=CMD|calc");
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });

  it('quotes fields with commas, quotes, and newlines per RFC-4180', () => {
    expect(sanitizeCsvCell('Dhaka, "Central"')).toBe('"Dhaka, ""Central"""');
    expect(sanitizeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
  });

  it('builds UTF-8 BOM CSV with CRLF line endings', () => {
    const csv = buildCsvContent(['SKU', 'Price'], [['NAPA-500', '10.80'], ['=BAD', null]]);
    expect(csv).toBe("\uFEFFSKU,Price\r\nNAPA-500,10.80\r\n'=BAD,\r\n");
  });
});
