export class CsvError extends Error {
  constructor(
    message: string,
    /** Line in the file, counted from 1. */
    readonly line: number,
  ) {
    super(message);
  }
}

/**
 * Reads a CSV file as RFC 4180 describes it: quoted cells may hold commas,
 * quotes and line breaks. The delimiter is a comma, or a semicolon when the
 * first line has no comma. Empty lines are skipped. Every row keeps its line.
 */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const text = input.replace(/^\uFEFF/, '');
  const first = text.slice(0, /\r|\n|$/.exec(text)?.index);
  const comma = !first.includes(',') && first.includes(';') ? ';' : ',';
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let line = 1;
  let startedAt = 1;
  let i = 0;
  const endRow = () => {
    if (cells.length > 1 || cells[0]?.trim()) rows.push({ line: startedAt, cells });
    cells = [];
  };
  while (i <= text.length) {
    let cell = '';
    if (text[i] === '"') {
      const openedAt = line;
      i += 1;
      for (;;) {
        const char = text[i];
        if (char === undefined) throw new CsvError('A quoted cell never ends.', openedAt);
        if (char === '"' && text[i + 1] !== '"') break;
        if (char === '"') i += 1;
        if (char === '\n') line += 1;
        cell += char;
        i += 1;
      }
      i += 1;
      const next = text[i];
      if (next !== undefined && next !== comma && next !== '\r' && next !== '\n') {
        throw new CsvError('There is text after a closing quote.', line);
      }
    } else {
      while (i < text.length && text[i] !== comma && text[i] !== '\r' && text[i] !== '\n') {
        cell += text[i];
        i += 1;
      }
    }
    cells.push(cell);
    if (text[i] === comma) {
      i += 1;
      continue;
    }
    endRow();
    if (i >= text.length) break;
    i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
    line += 1;
    startedAt = line;
  }
  return rows;
}
