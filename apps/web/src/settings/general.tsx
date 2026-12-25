import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CURRENCIES, parseMinor } from '@axis/commerce-domain';
import type { Settings, StoreSettings } from '@axis/contracts';
import { get, queryClient, SESSION_KEY } from '../api';
import { money } from '../format';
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
import { PageHeader, useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { SettingsTabs } from './tabs';

/** Names of workspaces and stores are also part of the shell around every page. */
export const refreshShell = () => {
  void queryClient.invalidateQueries({ queryKey: ['workspace'] });
  void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
};
const percent = (basisPoints: number) => `${basisPoints / 100}%`;

export default function SettingsPage() {
  const { workspace, api, can } = useWorkspace();
  const settings = useQuery({
    queryKey: ['settings', workspace.slug],
    queryFn: () => get<Settings>(`${api}/settings`),
  });
  const [editing, setEditing] = useState<'name' | StoreSettings | null>(null);
  const canWrite = can('settings:write');
  const close = () => setEditing(null);
  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader title="Settings" />
      <SettingsTabs />
      <Load
        query={settings}
        what="settings"
        skeleton={<SkeletonRows label="Loading settings" rows={6} />}
      >
        {(data) => (
          <div className="space-y-4 sm:space-y-5">
            <Panel
              title="Workspace"
              aside={
                canWrite && (
                  <button
                    type="button"
                    className="control control-small"
                    onClick={() => setEditing('name')}
                  >
                    Rename
                  </button>
                )
              }
            >
              <dl className="grid gap-x-10 gap-y-3 border-t border-line px-4 py-4 sm:grid-cols-[auto_1fr] sm:px-5">
                <dt className="text-muted">Name</dt>
                <dd className="font-medium break-words max-sm:-mt-3">{data.name}</dd>
                <dt className="text-muted">Address</dt>
                <dd className="break-all max-sm:-mt-3">/app/{data.slug}</dd>
              </dl>
            </Panel>
            <Panel title="Stores">
              <ul>
                {data.stores.map((store) => (
                  <li key={store.id} className="border-t border-line px-4 py-4 sm:px-5">
                    <div className="flex items-start gap-4">
                      <div className="mr-auto min-w-0">
                        <h3 className="font-semibold break-words">{store.name}</h3>
                        <p className="text-muted">
                          {store.type === 'native'
                            ? 'AXIS runs this store.'
                            : 'Imported. Its prices, tax and shipping are set in the shop it comes from.'}
                        </p>
                      </div>
                      {canWrite && (
                        <button
                          type="button"
                          className="control control-small"
                          aria-label={`Edit ${store.name}`}
                          onClick={() => setEditing(store)}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-5">
                      <Fact label="Currency">{store.currency}</Fact>
                      <Fact label="Time zone">{store.timezone.replaceAll('_', ' ')}</Fact>
                      {store.type === 'native' && (
                        <>
                          <Fact label="Shipping">{money(store.shippingMinor, store.currency)}</Fact>
                          <Fact label="Tax">{percent(store.taxBasisPoints)}</Fact>
                          <Fact label="Online shop">{store.shopOpen ? 'Open' : 'Closed'}</Fact>
                        </>
                      )}
                    </dl>
                  </li>
                ))}
              </ul>
            </Panel>
            {editing === 'name' && <NameDialog settings={data} onClose={close} />}
            {editing && editing !== 'name' && (
              <StoreDialog
                store={data.stores.find((store) => store.id === editing.id) ?? editing}
                onClose={close}
              />
            )}
          </div>
        )}
      </Load>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="break-words tabular-nums">{children}</dd>
    </div>
  );
}

function NameDialog({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const { api } = useWorkspace();
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/settings`,
    onSuccess: () => {
      refreshShell();
      announce('Workspace renamed');
      onClose();
    },
  });
  return (
    <Modal title="Rename workspace" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => save.mutate({ name: readForm(event).name, version: settings.version })}
      >
        <TextField
          label="Name"
          name="name"
          maxLength={60}
          defaultValue={settings.name}
          hint="The address stays the same, so links keep working."
          error={fieldError(save.error, 'name')}
        />
        <FormError error={save.error} fields={['name']} />
        <Actions submit="Save name" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function StoreDialog({ store, onClose }: { store: StoreSettings; onClose: () => void }) {
  const { api } = useWorkspace();
  const native = store.type === 'native';
  const { exponent } = CURRENCIES[store.currency];
  const [wrong, setWrong] = useState<{ shipping?: string; tax?: string }>({});
  const save = useCommand({
    method: 'PATCH',
    path: `${api}/stores/${store.id}`,
    onSuccess: () => {
      refreshShell();
      announce('Store saved');
      onClose();
    },
  });
  return (
    <Modal title={`Edit ${store.name}`} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const { name, shipping = '', tax = '', shop } = readForm(event);
          const body = { version: store.version, name };
          if (!native) return save.mutate(body);
          const shippingMinor = parseMinor(shipping, store.currency);
          const taxBasisPoints = parsePercent(tax);
          setWrong({
            ...(shippingMinor === null ? { shipping: 'Enter an amount such as 6 or 6.50.' } : {}),
            ...(taxBasisPoints === null ? { tax: 'Enter a percentage such as 20 or 7.25.' } : {}),
          });
          if (shippingMinor === null || taxBasisPoints === null) return;
          save.mutate({
            ...body,
            rates: { shippingMinor, taxBasisPoints, shopOpen: shop === 'open' },
          });
        }}
      >
        <TextField
          label="Name"
          name="name"
          maxLength={60}
          defaultValue={store.name}
          error={fieldError(save.error, 'name')}
        />
        {native && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <TextField
                label={`Shipping (${store.currency})`}
                name="shipping"
                inputMode="decimal"
                maxLength={12}
                defaultValue={(store.shippingMinor / 10 ** exponent).toFixed(exponent)}
                error={wrong.shipping ?? fieldError(save.error, 'rates.shippingMinor')}
              />
              <TextField
                label="Tax (%)"
                name="tax"
                inputMode="decimal"
                maxLength={6}
                defaultValue={store.taxBasisPoints / 100}
                error={wrong.tax ?? fieldError(save.error, 'rates.taxBasisPoints')}
              />
            </div>
            <p className="text-[13px] text-muted">
              Used for new orders. Orders already placed keep their amounts.
            </p>
            <SelectField
              label="Online shop"
              name="shop"
              defaultValue={store.shopOpen ? 'open' : 'closed'}
              hint="While it is closed, visitors cannot see products or order."
            >
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </SelectField>
          </>
        )}
        <FormError
          error={save.error}
          fields={['name', 'rates.shippingMinor', 'rates.taxBasisPoints']}
        />
        <Actions submit="Save store" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

/** "7.25" becomes 725 basis points, without rounding. */
function parsePercent(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.replace(',', '.'));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
