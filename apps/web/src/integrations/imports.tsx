import { useMutation, useQuery } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { MAX_IMPORT_AGE_DAYS, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS } from '@axis/commerce-domain';
import type { Import, Imports, Store } from '@axis/contracts';
import { command, get } from '../api';
import { count, dateTime, plural } from '../format';
import { StorePicker, useParamsState } from '../ui/filters';
import { FormError } from '../ui/form';
import { Load } from '../ui/load';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { Empty, SkeletonRows } from '../ui/states';
import { FIELD_NAMES, FIELD_RULES, ImportTag } from './import-fields';

export default function ImportsPage() {
  const { workspace, app, can } = useWorkspace();
  const { get: param, update } = useParamsState();
  const stores = workspace.stores.filter((store) => store.type === 'native');
  const store = stores.find((item) => item.slug === param('store')) ?? stores[0];
  if (!can('imports:write')) return <NoAccess title="Order files" what="importing orders" />;
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Order files"
        back={{ to: `${app}/integrations`, label: 'Integrations' }}
        detail="Orders from a CSV file. You see what will happen before anything is saved."
      >
        {store && stores.length > 1 && (
          <StorePicker
            stores={stores}
            value={store.slug}
            onChange={(slug) => update({ store: slug })}
          />
        )}
      </PageHeader>
      {store ? (
        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[3fr_2fr]">
          <div className="min-w-0 space-y-4 sm:space-y-5">
            <Upload key={store.slug} store={store} />
            <Earlier store={store} />
          </div>
          <Panel title="What a file needs">
            <p className="px-4 pb-3 text-muted sm:px-5">
              One line per product. Lines with the same order number make one order.
            </p>
            <dl>
              {FIELD_RULES.map(([field, required, rule]) => (
                <div key={field} className="border-t border-line px-4 py-2 sm:px-5">
                  <dt className="font-medium">
                    {FIELD_NAMES[field]}
                    <span className="ml-2 text-[13px] font-normal text-muted">
                      {required ? 'Required' : 'Optional'}
                    </span>
                  </dt>
                  <dd className="text-muted">{rule}</dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      ) : (
        <div className="rounded-panel border border-line bg-panel">
          <Empty title="No store for files">
            Every store of this workspace gets its orders from another shop.
          </Empty>
        </div>
      )}
    </div>
  );
}

function Upload({ store }: { store: Store }) {
  const { api, app, workspace } = useWorkspace();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState('');
  const send = useMutation({
    // One key per choice, so a repeated request cannot upload the file twice.
    mutationFn: ({ file, key }: { file: File; key: string }) => {
      const query = new URLSearchParams({ store: store.slug, name: file.name.slice(-120) });
      return command<Import>('POST', `${api}/imports?${query}`, file.slice(), key);
    },
    onSuccess: ({ id }) => navigate(`${app}/integrations/imports/${id}`),
  });
  const choose = (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    send.reset();
    const large = file.size > MAX_IMPORT_BYTES;
    setProblem(large ? `The file is larger than ${MAX_IMPORT_BYTES / 1024} KB.` : '');
    if (!large) send.mutate({ file, key: crypto.randomUUID() });
  };
  return (
    <Panel title={`New file for ${store.name}`}>
      <div className="space-y-3 px-4 pb-4 sm:px-5 sm:pb-5">
        <p className="text-muted">
          CSV in UTF-8, up to {count(MAX_IMPORT_ROWS)} lines and {MAX_IMPORT_BYTES / 1024} KB, with
          orders from the last {MAX_IMPORT_AGE_DAYS} days.
          {workspace.demo &&
            ' This is a demo, so use invented people with addresses that end in .test or .example.'}
        </p>
        <input
          ref={input}
          type="file"
          accept=".csv,text/csv"
          aria-label="Order file"
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => choose(event.target.files?.[0])}
        />
        <button
          type="button"
          className="control control-primary max-sm:w-full"
          disabled={send.isPending}
          onClick={() => input.current?.click()}
        >
          <FileUp size={16} aria-hidden />
          {send.isPending ? 'Reading the file…' : 'Choose a file'}
        </button>
        <FormError error={problem ? new Error(problem) : send.error} />
      </div>
    </Panel>
  );
}

function Earlier({ store }: { store: Store }) {
  const { workspace, api, app } = useWorkspace();
  const imports = useQuery({
    queryKey: ['imports', workspace.slug, store.slug],
    queryFn: () => get<Imports>(`${api}/imports`, { store: store.slug }),
  });
  return (
    <Panel title="Earlier files">
      <Load
        query={imports}
        what="earlier files"
        skeleton={<SkeletonRows label="Loading earlier files" rows={2} />}
      >
        {({ items }) =>
          items.length ? (
            <ul>
              {items.map((item) => (
                <li key={item.id} className="border-t border-line px-4 py-3 sm:px-5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <Link
                      className="link min-w-0 break-words"
                      to={`${app}/integrations/imports/${item.id}`}
                    >
                      {item.file}
                    </Link>
                    <ImportTag state={item.state} />
                  </div>
                  <p className="text-[13px] text-muted">
                    {plural(item.rows, 'line')}, {dateTime(item.at, store.timezone)},{' '}
                    {item.startedBy}
                    {item.state === 'done' && `. ${plural(item.created, 'new order')}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No file yet">
              Files that nobody confirms are deleted after a day. Imported files leave only this
              record.
            </Empty>
          )
        }
      </Load>
    </Panel>
  );
}
