import { describe, expect, it } from 'vitest';
import { csvFile, csvMoney, csvText } from '../src';

describe('CSV', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvText('Mug, Sand')).toBe('"Mug, Sand"');
    expect(csvText('12" plate')).toBe('"12"" plate"');
    expect(csvText('two\r\nlines')).toBe('"two\r\nlines"');
    expect(csvText('plain')).toBe('plain');
    expect(csvText('')).toBe('');
  });

  it.each([
    '=1+1',
    '+1',
    '-1',
    '@SUM(A1)',
    ' =1+1',
    '\t=1+1',
    '\r=1+1',
    '\u00a0=1+1',
    '\u200b=1+1',
    '\u0000=1+1',
    '\ttext',
    '＝1+1',
    '=HYPERLINK("http://example.test","x")',
  ])('never lets %j start a formula', (value) => {
    expect(csvText(value).replace(/^"/, '')[0]).toBe("'");
  });

  it('writes amounts exactly', () => {
    expect(csvMoney(1_066_970, 'USD')).toBe('10669.70');
    expect(csvMoney(5, 'USD')).toBe('0.05');
    expect(csvMoney(0, 'BDT')).toBe('0.00');
    expect(csvMoney(-150, 'USD')).toBe('-1.50');
    expect(csvMoney(Number.MAX_SAFE_INTEGER, 'USD')).toBe('90071992547409.91');
    expect(() => csvMoney(1.5, 'USD')).toThrow(RangeError);
  });

  it('ends every line and marks the encoding', () => {
    expect(
      csvFile([
        ['A', 'B'],
        ['1', '2'],
      ]),
    ).toBe('\uFEFFA,B\r\n1,2\r\n');
  });
});
