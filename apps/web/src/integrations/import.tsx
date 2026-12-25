import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  IMPORT_FIELDS,
  REQUIRED_IMPORT_FIELDS,
  type ImportField,
  type ImportMapping,
} from '@axis/commerce-domain';
import type { Import } from '@axis/contracts';
import { get } from '../api';
import { count, dateTime, money, plural } from '../format';
import { NotFound } from '../pages/not-found';
import { FormError, useCommand } from '../ui/form';
import { Load } from '../ui/load';
import { isMissing } from '../ui/missing';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { FIELD_NAMES, ImportTag } from './import-fields';

export default function ImportPage() {
  const { can } = useWorkspace();
  const { id = '' } = useParams();
  return can('imports:write') ? (
    <ImportView key={id} id={id} />
  ) : (
    <NoAccess title="Order file" what="importing orders" />
  );
}

function ImportView({ id }: { id: string }) {
  const { workspace, api, app } = useWorkspace();
  const found = useQuery({
    queryKey: ['import', workspace.slug, id],
    queryFn: () => get<Import>(`${api}/imports/${encodeURIComponent(id)}`),
    refetchInterval: ({ state }) => (state.data?.state === 'running' ? 1500 : false),
  });
  if (isMissing(found.error)) return <NotFound />;
  const { data } = found;
  const store = workspace.stores.find((item) => item.slug === data?.store.slug);
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title={data?.file ?? 'Order file'}
        back={{
          to: `${app}/integrations/imports${data ? `?store=${data.store.slug}` : ''}`,
          label: 'Order files',
        }}
        {...(data
          ? {
              mark: <ImportTag state={data.state} />,
              detail: `${plural(data.rows, 'line')} for ${data.store.name}, added ${dateTime(data.at, store?.timezone ?? 'UTC')} by ${data.startedBy}`,
            }
          : {})}
      />
      <Load
        query={found}
        what="this file"
        skeleton={
          <div className="rounded-panel border border-line bg-panel">
            <SkeletonRows label="Loading the file" rows={6} />
          </div>
        }
      >
        {(file) => (
          <div className="space-y-4 sm:space-y-5">
            {file.state === 'uploaded' || file.state === 'checked' ? (
              <Preparation file={file} />
            ) : (
              <Outcome file={file} />
            )}
            {file.problemCount > 0 && <Problems file={file} />}
          </div>
        )}
      </Load>
    </div>
  );
}

/** Step one and two: what each column means, and what would happen. */
function Preparation({ file }: { file: Import }) {
  const { api } = useWorkspace();
  const [mapping, setMapping] = useState<ImportMapping>(file.mapping);
  const path = `${api}/imports/${file.id}`;
  const check = useCommand({
    path: `${path}/check`,
    onSuccess: () => announce('File checked, nothing saved yet'),
  });
  const commit = useCommand({
    path: `${path}/commit`,
    onSuccess: () => announce('Import started'),
  });
  const missing = REQUIRED_IMPORT_FIELDS.filter((field) => mapping[field] === undefined);
  const choose = (column: number, field: string) =>
    setMapping((now) => {
      // A column means one thing, and a meaning has one column.
      const rest = Object.entries(now).filter(([name, at]) => at !== column && name !== field);
      return Object.fromEntries(field ? [...rest, [field, column]] : rest) as ImportMapping;
    });
  const same = IMPORT_FIELDS.every((field) => mapping[field] === file.mapping[field]);
  const result = same ? file.check : null;
  return (
    <>
      <Panel title="1. What each column means">
        <div
          tabIndex={0}
          role="region"
          aria-label="Columns and first lines of the file"
          className="overflow-x-auto border-t border-line"
        >
          <table className="grid-table">
            <thead>
              <tr>
                {file.headers.map((header, column) => {
                  const field = IMPORT_FIELDS.find((name) => mapping[name] === column) ?? '';
                  return (
                    <th key={column} scope="col" className="min-w-33 align-top max-sm:min-w-48">
                      <span className="block max-w-48 truncate pb-1.5">
                        {header || `Column ${column + 1}`}
                      </span>
                      <select
                        aria-label={`Meaning of ${header || `column ${column + 1}`}`}
                        className={`field ${field ? '' : 'text-muted'}`}
                        value={field}
                        onChange={(event) => choose(column, event.target.value)}
                      >
                        <option value="">Not used</option>
                        {IMPORT_FIELDS.map((name) => (
                          <option key={name} value={name}>
                            {FIELD_NAMES[name]}
                          </option>
                        ))}
                      </select>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {file.sample.map((cells, line) => (
                <tr key={line}>
                  {file.headers.map((_, column) => (
                    <td key={column} className="max-w-48 truncate">
                      {cells[column]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3 sm:px-5">
          <p className="mr-auto text-[13px] text-muted">
            {missing.length
              ? `Still to choose: ${missing.map((field: ImportField) => FIELD_NAMES[field].toLowerCase()).join(', ')}.`
              : file.rows > file.sample.length
                ? `The first ${file.sample.length} of ${count(file.rows)} lines.`
                : 'All lines are shown.'}
          </p>
          <button
            type="button"
            className={`control max-sm:w-full ${result ? '' : 'control-primary'}`}
            disabled={missing.length > 0 || check.isPending}
            onClick={() => check.mutate({ version: file.version, mapping })}
          >
            {check.isPending ? 'Checking…' : result ? 'Check again' : 'Check the file'}
          </button>
        </div>
        {check.error && (
          <div className="px-4 pb-4 sm:px-5">
            <FormError error={check.error} />
          </div>
        )}
      </Panel>
      {result && (
        <Panel title="2. What will happen">
          <div className="space-y-3 px-4 pb-4 sm:px-5 sm:pb-5">
            <p className="text-[17px]">
              {result.ready ? (
                <>
                  <b className="font-semibold">{plural(result.ready, 'new order')}</b> worth{' '}
                  <b className="font-semibold">{money(result.totalMinor, result.currency)}</b> with
                  shipping and tax. Stock is reserved for each.
                </>
              ) : (
                'No order in this file can be imported.'
              )}
            </p>
            {(result.known > 0 || result.refused > 0) && (
              <p className="text-muted">
                {[
                  result.known > 0 &&
                    `${plural(result.known, 'order')} already imported, left alone`,
                  result.refused > 0 && `${plural(result.refused, 'order')} refused, see below`,
                ]
                  .filter(Boolean)
                  .join('. ')}
                .
              </p>
            )}
            <FormError error={commit.error} />
            {result.ready > 0 && (
              <button
                type="button"
                className="control control-primary max-sm:w-full"
                disabled={commit.isPending}
                onClick={() => commit.mutate({ version: file.version })}
              >
                {commit.isPending ? 'Starting…' : `Import ${plural(result.ready, 'order')}`}
              </button>
            )}
          </div>
        </Panel>
      )}
    </>
  );
}

function Outcome({ file }: { file: Import }) {
  const { app, can } = useWorkspace();
  const done = file.created + file.skipped + file.failed;
  return (
    <Panel title={file.state === 'done' ? 'Imported' : 'Import'}>
      <div role="status" className="space-y-1.5 px-4 pb-4 sm:px-5 sm:pb-5">
        <p className="text-[17px]">
          {file.state === 'running' && `Importing. ${plural(done, 'order')} so far.`}
          {file.state === 'done' && `${plural(file.created, 'new order')}.`}
          {file.state === 'failed' &&
            `Stopped after ${plural(done, 'order')}. Try again from the job to go on from there.`}
        </p>
        <p className="text-muted">
          {file.skipped > 0 && `${plural(file.skipped, 'order')} already imported. `}
          {file.failed > 0 && `${plural(file.failed, 'order')} refused while importing. `}
          The lines of the file have been deleted.
        </p>
        <p className="flex flex-wrap gap-x-5">
          {file.created > 0 && (
            <Link className="link" to={`${app}/orders?store=${file.store.slug}`}>
              Open orders
            </Link>
          )}
          {file.jobId && can('activity:read') && (
            <Link className="link" to={`${app}/activity/${file.jobId}`}>
              Open the job
            </Link>
          )}
        </p>
      </div>
    </Panel>
  );
}

function Problems({ file }: { file: Import }) {
  return (
    <Panel
      title="Problems"
      aside={
        file.problemCount > file.problems.length && (
          <span className="text-[13px] text-muted">
            First {file.problems.length} of {count(file.problemCount)}
          </span>
        )
      }
    >
      <ul>
        {file.problems.map((problem, i) => (
          <li
            key={i}
            className="grid grid-cols-[4.5rem_1fr] gap-x-3 border-t border-line px-4 py-2.5 sm:grid-cols-[4.5rem_9rem_1fr] sm:px-5"
          >
            <span className="text-muted tabular-nums">Line {problem.line}</span>
            <span className="min-w-0 font-medium break-words">{problem.order || 'No number'}</span>
            <span className="min-w-0 break-words max-sm:col-start-2">{problem.message}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
