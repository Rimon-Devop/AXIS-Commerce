import { Check, CirclePause, Minus, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { CONSENT_CHOICES, EVENT_NAMES, type Behaviour, type Provider } from '@axis/commerce-domain';
import type { Source, Store } from '@axis/contracts';
import { dateTime } from '../format';
import { pickStore, useParamsState } from '../ui/filters';
import {
  Actions,
  fieldError,
  FormError,
  readForm,
  SelectField,
  TextField,
  useCommand,
} from '../ui/form';
import { Load } from '../ui/load';
import { Modal } from '../ui/modal';
import { NoAccess, PageHeader, useWorkspace } from '../ui/page';
import { SkeletonRows } from '../ui/states';
import { Tag } from '../ui/status';
import { announce } from '../ui/toast';
import {
  CONSENT_NAMES,
  MarketingTabs,
  NoSources,
  NoStore,
  PROVIDER_NAMES,
  Simulated,
  StoreChoice,
  useSources,
} from './common';

const BEHAVIOUR_NAMES: Record<Behaviour, string> = {
  accept: 'Accepts every event',
  failOnce: 'Fails the first try, then accepts',
  fail: 'Fails every try',
};

export default function SourcesPage() {
  const { workspace, can } = useWorkspace();
  const { get: param } = useParamsState();
  const store = pickStore(workspace, param('store'));
  if (!can('pixels:read')) return <NoAccess title="Tracking sources" what="pixels and events" />;
  return store ? <SourceList key={store.slug} store={store} /> : <NoStore />;
}

type Open = { kind: 'new' } | { kind: 'edit' | 'test'; source: Source };

function SourceList({ store }: { store: Store }) {
  const { can } = useWorkspace();
  const sources = useSources(store.slug);
  const [open, setOpen] = useState<Open | null>(null);
  const canWrite = can('pixels:write');
  const close = () => setOpen(null);
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Tracking sources" detail="Who gets which events, and with what consent.">
        <StoreChoice store={store} />
        {canWrite && store.type === 'native' && (
          <button
            type="button"
            className="control control-primary max-sm:flex-1"
            onClick={() => setOpen({ kind: 'new' })}
          >
            <Plus size={16} aria-hidden />
            Add source
          </button>
        )}
      </PageHeader>
      <MarketingTabs store={store.slug} />
      <Simulated provider={null} />
      <Load
        query={sources}
        what="sources"
        skeleton={
          <div className="rounded-panel border border-line bg-panel">
            <SkeletonRows label="Loading sources" />
          </div>
        }
      >
        {({ origin, items }) =>
          items.length ? (
            <div className="space-y-4 sm:space-y-5">
              <ul className="grid items-start gap-4 sm:gap-5 lg:grid-cols-2">
                {items.map((source) => (
                  <SourceCard key={source.id} {...{ source, store, canWrite }} onOpen={setOpen} />
                ))}
              </ul>
              <section
                aria-labelledby="arrive"
                className="rounded-panel border border-line bg-panel px-4 py-4 sm:px-5"
              >
                <h2 id="arrive" className="text-base">
                  Where events come from
                </h2>
                <p className="mt-1 max-w-prose text-muted">
                  Only the demo shop at <b className="font-medium text-ink">{origin}</b> can report
                  events, from a fixed list of five. No source can hold a script, an address to call
                  or an access token.
                </p>
              </section>
            </div>
          ) : (
            <div className="rounded-panel border border-line bg-panel">
              <NoSources store={store} />
            </div>
          )
        }
      </Load>
      {open?.kind === 'new' && <SourceDialog store={store} onClose={close} />}
      {open?.kind === 'edit' && (
        <SourceDialog
          store={store}
          source={sources.data?.items.find(({ id }) => id === open.source.id) ?? open.source}
          onClose={close}
        />
      )}
      {open?.kind === 'test' && <TestDialog store={store} source={open.source} onClose={close} />}
    </div>
  );
}

const editable = ({ version, name, events, consent, behaviour, state }: Source) => ({
  ...{ version, name, events, consent, behaviour, state },
});

function SourceCard(props: {
  source: Source;
  store: Store;
  canWrite: boolean;
  onOpen: (open: Open) => void;
}) {
  const { source, store, canWrite, onOpen } = props;
  const { api } = useWorkspace();
  const paused = source.state === 'paused';
  const toggle = useCommand({
    method: 'PATCH',
    path: `${api}/pixel-configs/${source.id}`,
    onSuccess: () => announce(paused ? 'Source resumed' : 'Source paused'),
  });
  const facts = [
    ['Kind', PROVIDER_NAMES[source.provider]],
    ['Public ID', source.publicId],
    ['Needs a yes to', CONSENT_NAMES[source.consent]],
    ...(source.provider === 'metaSimulator'
      ? [['Simulator', BEHAVIOUR_NAMES[source.behaviour]]]
      : []),
    ['Last event', source.lastEventAt ? dateTime(source.lastEventAt, store.timezone) : 'None yet'],
  ] as const;
  return (
    <li className="min-w-0 rounded-panel border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3.5 sm:px-5">
        <h2 className="text-base break-words">{source.name}</h2>
        {paused ? (
          <Tag tone="caution" icon={CirclePause}>
            Paused
          </Tag>
        ) : (
          <Tag tone="positive" icon={Check}>
            Active
          </Tag>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 px-4 sm:px-5">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="mt-4 px-4 font-semibold sm:px-5">Event rules</h3>
      <ul className="mt-1.5 grid border-t border-line sm:grid-cols-2">
        {EVENT_NAMES.map((name) => {
          const on = source.events.includes(name);
          return (
            <li
              key={name}
              className={`flex items-center gap-2 border-b border-line px-4 py-2 sm:px-5 sm:last:col-span-2 ${on ? '' : 'text-muted'}`}
            >
              {on ? (
                <Check size={15} className="text-positive" aria-hidden />
              ) : (
                <Minus size={15} aria-hidden />
              )}
              {name}
              <span className="ml-auto text-[13px] text-muted">{on ? 'Sent' : 'Off'}</span>
            </li>
          );
        })}
      </ul>
      {canWrite && (
        <div className="px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="control"
              aria-label={`Send a test to ${source.name}`}
              onClick={() => onOpen({ kind: 'test', source })}
            >
              Send a test
            </button>
            <button
              type="button"
              className="control"
              aria-label={`Edit ${source.name}`}
              onClick={() => onOpen({ kind: 'edit', source })}
            >
              Edit
            </button>
            <button
              type="button"
              className="control"
              disabled={toggle.isPending}
              aria-label={`${paused ? 'Resume' : 'Pause'} ${source.name}`}
              onClick={() =>
                toggle.mutate({ ...editable(source), state: paused ? 'active' : 'paused' })
              }
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>
          {toggle.error && (
            <div className="mt-3">
              <FormError error={toggle.error} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function SourceDialog(props: { store: Store; source?: Source; onClose: () => void }) {
  const { store, source, onClose } = props;
  const { api } = useWorkspace();
  const [provider, setProvider] = useState<Provider>(source?.provider ?? 'metaSimulator');
  const save = useCommand({
    method: source ? 'PATCH' : 'POST',
    path: source ? `${api}/pixel-configs/${source.id}` : `${api}/pixel-configs`,
    onSuccess: () => {
      announce(source ? 'Source saved' : 'Source added');
      onClose();
    },
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    const events = new FormData(event.currentTarget).getAll('events');
    const { name, consent, behaviour = 'accept' } = readForm(event);
    const fields = { name, events, consent, behaviour };
    save.mutate(
      source
        ? { ...fields, version: source.version, state: source.state }
        : { ...fields, store: store.slug, provider },
    );
  };
  return (
    <Modal title={source ? `Edit ${source.name}` : 'Add source'} onClose={onClose}>
      <form noValidate className="space-y-4" onSubmit={submit}>
        {!source && (
          <SelectField
            label="Kind"
            value={provider}
            onChange={(event) => setProvider(event.target.value as Provider)}
            hint="Both work inside AXIS only. A real pixel would need a separate, approved adapter."
          >
            <option value="metaSimulator">{PROVIDER_NAMES.metaSimulator}</option>
            <option value="firstParty">{PROVIDER_NAMES.firstParty}</option>
          </SelectField>
        )}
        <TextField
          label="Name"
          name="name"
          maxLength={40}
          defaultValue={source?.name}
          error={fieldError(save.error, 'name')}
        />
        <fieldset>
          <legend className="mb-1 font-medium">Events to send</legend>
          <div className="grid sm:grid-cols-2">
            {EVENT_NAMES.map((name) => (
              <label key={name} className="flex min-h-10 items-center gap-2.5 max-sm:min-h-11">
                <input
                  type="checkbox"
                  name="events"
                  value={name}
                  className="size-5 accent-brand"
                  defaultChecked={source ? source.events.includes(name) : true}
                />
                {name}
              </label>
            ))}
          </div>
          {fieldError(save.error, 'events') && (
            <p className="text-[13px] text-negative">{fieldError(save.error, 'events')}</p>
          )}
        </fieldset>
        <SelectField
          key={provider}
          label="Needs a yes to"
          name="consent"
          defaultValue={source?.consent}
          hint="Without it the event is blocked. The rule can be made stricter, never weaker."
          error={fieldError(save.error, 'consent')}
        >
          {CONSENT_CHOICES[provider].map((rule) => (
            <option key={rule} value={rule}>
              {CONSENT_NAMES[rule]}
            </option>
          ))}
        </SelectField>
        {provider === 'metaSimulator' && (
          <SelectField
            label="Simulator"
            name="behaviour"
            defaultValue={source?.behaviour}
            hint="Shows what happens to an event when a service is down."
          >
            {Object.entries(BEHAVIOUR_NAMES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        )}
        <FormError error={save.error} fields={['name', 'events', 'consent']} />
        <Actions
          submit={source ? 'Save source' : 'Add source'}
          busy={save.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}

function TestDialog(props: { store: Store; source: Source; onClose: () => void }) {
  const { store, source, onClose } = props;
  const { api, app } = useWorkspace();
  const navigate = useNavigate();
  const send = useCommand<{ eventId: string }>({
    path: `${api}/pixel-configs/${source.id}/test`,
    onSuccess: ({ eventId }) => {
      announce('Test sent');
      const query = { store: store.slug, source: source.id, open: eventId };
      void navigate(`${app}/marketing/events?${new URLSearchParams(query)}`);
    },
  });
  return (
    <Modal title={`Send a test to ${source.name}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          const { name, consent, arrivals } = readForm(event);
          send.mutate({ event: name, consent: consent === 'yes', arrivals });
        }}
      >
        <p className="text-muted">
          An invented event that follows the same path as a real one. It is marked as a test and
          never counted.
        </p>
        <SelectField label="Event" name="name">
          {EVENT_NAMES.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </SelectField>
        <SelectField label="The visitor said" name="consent">
          <option value="yes">Yes to everything</option>
          <option value="no">No</option>
        </SelectField>
        <SelectField label="Arrives from" name="arrivals">
          <option value="browser">Browser</option>
          <option value="server">Server</option>
          <option value="both">Server and browser, one event</option>
          <option value="twice">Browser twice, as after a reload</option>
        </SelectField>
        <FormError error={send.error} />
        <Actions submit="Send test" busy={send.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}
