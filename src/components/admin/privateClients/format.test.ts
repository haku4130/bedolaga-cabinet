import { describe, expect, it } from 'vitest';
import { formatBytes, formatRub, kopeksToRubInput, rubToKopeks } from './format';

const norm = (s: string) => s.replace(/\s/g, ' ');
const U = { gb: 'ГБ', mb: 'МБ' };

describe('privateClients format', () => {
  it('рубли без пересчёта валюты', () => {
    expect(norm(formatRub(300_000))).toBe('3 000 ₽');
    expect(norm(formatRub(96_367))).toBe('963,67 ₽');
    expect(norm(formatRub(0))).toBe('0 ₽');
  });

  it('байты', () => {
    expect(norm(formatBytes(4_509_715_661, U))).toBe('4,2 ГБ');
    expect(norm(formatBytes(10 * 1024 * 1024, U))).toBe('10 МБ');
    expect(norm(formatBytes(0, U))).toBe('0 МБ');
  });

  it.each([
    ['3000', 300_000],
    ['3 000,50', 300_050],
    ['3000.5', 300_050],
    ['0', 0],
    ['', null],
    ['abc', null],
    ['-5', null],
    ['1,234', null],
  ])('rubToKopeks(%s)', (input, expected) => {
    expect(rubToKopeks(input)).toBe(expected);
  });

  it('обратное преобразование', () => {
    expect(kopeksToRubInput(300_050)).toBe('3000,5');
    expect(rubToKopeks(kopeksToRubInput(123_456))).toBe(123_456);
  });
});
