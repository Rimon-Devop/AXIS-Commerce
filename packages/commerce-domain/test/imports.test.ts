import { describe, expect, it } from 'vitest';
import type { CsvError } from '../src';
import { csvFile, csvText, parseCsv, readPaid, readQuantity, suggestMapping } from '../src';

const cells = (text: string) => parseCsv(text).map((row) => row.cells);

describe('reading a CSV file', () => {
  it('handles quotes, commas, line breaks and both kinds of line end', () => {
    expect(cells('a,b\r\n"x, y","say ""hi"""\n"two\nlines",z')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['two\nlines', 'z'],
    ]);
  });
  it('keeps the line of each row and skips empty ones', () => {
    expect(parseCsv('a,b\n\n"1\n2",x\n3,y\n')).toEqual([
      { line: 1, cells: ['a', 'b'] },
      { line: 3, cells: ['1\n2', 'x'] },
      { line: 5, cells: ['3', 'y'] },
    ]);
  });
  it('accepts a byte order mark, semicolons and empty cells', () => {
    expect(cells('\uFEFFa;b;c\n1;;3')).toEqual([
      ['a', 'b', 'c'],
      ['1', '', '3'],
    ]);
    expect(cells('a,b\n1,')).toEqual([
      ['a', 'b'],
      ['1', ''],
    ]);
    expect(cells('')).toEqual([]);
  });
  it('says where a broken file breaks', () => {
    const line = (text: string) => {
      try {
        parseCsv(text);
      } catch (error) {
        return (error as CsvError).line;
      }
      return null;
    };
    expect(line('a,b\n1,"never ends\n2,3')).toBe(2);
    expect(line('a,b\n"x"y,1')).toBe(2);
  });
  it('reads what AXIS writes', () => {
    const rows = [
      ['Order', 'Note'],
      ['AX-1', 'a "quoted", note\nin two lines'],
    ];
    expect(cells(csvFile(rows.map((row) => row.map(csvText))))).toEqual(rows);
  });
});

describe('understanding the columns', () => {
  it('recognises usual titles and leaves the rest open', () => {
    expect(suggestMapping(['Order No.', 'Customer e-mail', 'Item SKU', 'Qty', 'Colour'])).toEqual({
      order: 0,
      email: 1,
      sku: 2,
      quantity: 3,
    });
    expect(suggestMapping(['a', 'b'])).toEqual({});
  });
  it('reads quantities and payment strictly', () => {
    expect(['1', ' 12 ', '0', '-1', '1.5', '1e3', '=1', ''].map(readQuantity)).toEqual([
      1,
      12,
      ...Array<null>(6).fill(null),
    ]);
    expect(['Yes', 'PAID', 'no', '', 'maybe'].map(readPaid)).toEqual([
      true,
      true,
      false,
      false,
      null,
    ]);
  });
});
