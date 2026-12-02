import { describe, expect, it } from 'vitest';
import { normalizeNumericText } from '../utils/numericText';

describe('number field input', () => {
  it('accepts Arabic-Indic and Eastern Arabic-Indic digits', () => {
    expect(normalizeNumericText('٣٢٠٠')).toBe('3200');
    expect(normalizeNumericText('۱۲۵')).toBe('125');
  });
  it('accepts the Arabic decimal separator and keeps one decimal point', () => {
    expect(normalizeNumericText('٤٢٫٧٥')).toBe('42.75');
    expect(normalizeNumericText('1.2.3')).toBe('1.23');
  });
  it('keeps a trailing point while typing and allows an empty field', () => {
    expect(normalizeNumericText('12.')).toBe('12.');
    expect(normalizeNumericText('')).toBe('');
  });
  it('drops thousands separators, spaces and letters', () => {
    expect(normalizeNumericText('1,150,000')).toBe('1150000');
    expect(normalizeNumericText('١٬١٥٠ ريال')).toBe('1150');
  });
});
