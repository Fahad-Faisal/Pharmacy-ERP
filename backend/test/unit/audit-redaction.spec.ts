import { redactSensitiveMetadata } from '../../src/modules/audit/audit.service';

describe('Audit Metadata Redaction', () => {
  it('redacts passwords, tokens, card numbers, and prescription documents recursively', () => {
    const input = {
      userId: 'u-1',
      password: 'secret-password',
      nested: {
        accessToken: 'jwt-abc',
        card_number: '4111111111111111',
        prescription_document: 'base64-pdf-data',
        safeField: 'Dhaka',
      },
    };

    const result = redactSensitiveMetadata(input) as Record<string, unknown>;
    expect(result.password).toBe('[REDACTED]');
    const nested = result.nested as Record<string, unknown>;
    expect(nested.accessToken).toBe('[REDACTED]');
    expect(nested.card_number).toBe('[REDACTED]');
    expect(nested.prescription_document).toBe('[REDACTED]');
    expect(nested.safeField).toBe('Dhaka');
  });
});
