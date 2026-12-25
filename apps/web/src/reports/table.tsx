import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Report } from '@axis/contracts';
import type { Currency } from '@axis/commerce-domain';
import { count, fullDay, money, percent } from '../format';
import { Change } from '../ui/figures';

type Column = Report['columns'][number];
type Cell = Report['rows'][number]['cells'][number];

function show(value: Cell, column: Column, currency: Currency): ReactNode {
  if (value === null) return <span className="text-muted">–</span>;
  if (typeof value === 'string') return /^\d{4}-\d\d-\d\d$/.test(value) ? fullDay(value) : value;
  if (column.kind === 'money') return money(value, currency);
  if (column.kind === 'count') return count(value);
  return column.label.startsWith('Change') ? <Change ratio={value} /> : percent(value);
}
/** The file needs the unit in its heading. On screen it stands beside the number. */
const heading = ({ label }: Column) => label.replace(' (%)', '');
const NET = 'Net sales';

interface Props {
  report: Report;
  name: string;
  /** Where the first cell leads, or null when there is nothing more to open. */
  linkFor: (ref: string, orders: number) => string | null;
  /** Totals cover every page and close the last one. */
  last: boolean;
}
export function ReportTable({ report, name, linkFor, last }: Props) {
  const { rows, totals } = report;
  // Amounts carry their symbol. Only stores side by side need the name as well.
  const single = new Set(rows.map((row) => row.currency)).size < 2;
  const columns = report.columns.filter(({ label }) => !single || label !== 'Currency');
  const numeric = (column: Column) => column.kind !== 'text';
  const orders = columns.findIndex((column) => column.label === 'Orders');
  const net = columns.findIndex((column) => column.label === NET);
  const first = (row: Report['rows'][number], className: string) => {
    const text = show(row.cells[0] ?? null, columns[0] as Column, row.currency);
    const link = linkFor(row.ref, Number(row.cells[orders] ?? 0));
    return link ? (
      <Link to={link} className={className}>
        {text}
      </Link>
    ) : (
      text
    );
  };
  return (
    <>
      <div
        className="overflow-x-auto max-sm:hidden"
        tabIndex={0}
        role="group"
        aria-label={`${name} table`}
      >
        <table className="grid-table tabular-nums [&_:is(th,td)]:whitespace-nowrap [&_thead_th]:align-bottom">
          <thead>
            <tr>
              {columns.map((column, i) => (
                <th
                  key={column.label}
                  scope="col"
                  className={`${numeric(column) ? 'num' : ''} ${i ? '' : 'sticky left-0 bg-panel'}`}
                >
                  {heading(column)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={`${row.ref}-${r}`}>
                {columns.map((column, i) =>
                  i ? (
                    <td key={column.label} className={numeric(column) ? 'num' : ''}>
                      {show(row.cells[i] ?? null, column, row.currency)}
                    </td>
                  ) : (
                    <th key={column.label} scope="row" className="sticky left-0 bg-panel">
                      {first(row, 'link')}
                    </th>
                  ),
                )}
              </tr>
            ))}
          </tbody>
          {totals && last && (
            <tfoot>
              <tr className="font-semibold [&>*]:h-11 [&>*]:border-t [&>*]:border-b-0 [&>*]:border-ink">
                {columns.map((column, i) =>
                  i ? (
                    <td key={column.label} className={numeric(column) ? 'text-right' : ''}>
                      {totals.cells[i] === null
                        ? ''
                        : show(totals.cells[i] ?? null, column, totals.currency)}
                    </td>
                  ) : (
                    <th key={column.label} scope="row" className="sticky left-0 bg-panel text-left">
                      Total
                    </th>
                  ),
                )}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <ul className="sm:hidden">
        {rows.map((row, r) => (
          <li key={`${row.ref}-${r}`} className="border-t border-line px-4 py-3">
            <Card
              title={first(row, 'link inline-flex min-h-11 items-center')}
              {...{ columns, net }}
              cells={row.cells}
              currency={row.currency}
            />
          </li>
        ))}
        {totals && last && (
          <li className="border-t border-ink px-4 py-3">
            <Card title="Total" {...{ columns, net }} {...totals} />
          </li>
        )}
      </ul>
    </>
  );
}

/** One row on a phone: what it is, its net sales, then the rest. */
function Card({
  title,
  columns,
  cells,
  currency,
  net,
}: {
  title: ReactNode;
  columns: Column[];
  cells: Cell[];
  currency: Currency;
  net: number;
}) {
  return (
    <>
      <p className="flex items-center justify-between gap-3 font-semibold">
        <span>{title}</span>
        <span className="tabular-nums">
          <span className="sr-only">{NET} </span>
          {show(cells[net] ?? null, columns[net] as Column, currency)}
        </span>
      </p>
      <dl className="mt-1 grid grid-cols-2 gap-x-5 gap-y-1 text-[13px]">
        {columns.map((column, i) =>
          i === 0 || i === net || cells[i] === null ? null : (
            <div
              key={column.label}
              className={`flex justify-between gap-2 ${column.kind === 'text' ? 'col-span-2' : ''}`}
            >
              <dt className="text-muted">{heading(column)}</dt>
              <dd className="text-right tabular-nums">
                {show(cells[i] ?? null, column, currency)}
              </dd>
            </div>
          ),
        )}
      </dl>
    </>
  );
}
