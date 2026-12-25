import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { LocationRow, Locations } from '@axis/contracts';
import { get } from '../api';
import { count, plural } from '../format';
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
import { Empty, SkeletonRows } from '../ui/states';
import { announce } from '../ui/toast';
import { InventoryTabs } from './tabs';

export default function LocationsPage() {
  const { workspace, api, can } = useWorkspace();
  const { get: param } = useParamsState();
  const [open, setOpen] = useState<LocationRow | 'new' | null>(null);
  const locations = useQuery({
    queryKey: ['locations', workspace.slug],
    queryFn: () => get<Locations>(`${api}/locations`),
    enabled: can('inventory:read'),
  });
  if (!can('inventory:read')) return <NoAccess title="Locations" what="inventory" />;
  const canWrite = can('locations:write');
  const edit = (row: LocationRow) =>
    canWrite && (
      <button
        type="button"
        className="control control-small"
        aria-label={`Edit ${row.name}`}
        onClick={() => setOpen(row)}
      >
        Edit
      </button>
    );
  const status = (row: LocationRow) => (row.active ? 'Open' : 'Closed');

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeader
        title="Locations"
        detail="Shared by every store in this workspace. Orders take stock from the top of the list first."
      >
        {canWrite && (
          <button
            type="button"
            className="control control-primary max-sm:w-full"
            onClick={() => setOpen('new')}
          >
            <Plus size={16} aria-hidden />
            Add location
          </button>
        )}
      </PageHeader>
      <InventoryTabs store={pickStore(workspace, param('store'))?.slug ?? ''} />
      <section aria-label="Location list" className="rounded-panel border border-line bg-panel">
        <Load
          query={locations}
          what="locations"
          skeleton={<SkeletonRows label="Loading locations" />}
        >
          {({ items }) =>
            items.length ? (
              <>
                <table className="grid-table hidden sm:table">
                  <thead>
                    <tr>
                      <th scope="col">Location</th>
                      <th scope="col">Code</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="num">
                        Stock lines
                      </th>
                      <th scope="col" className="num">
                        Units on hand
                      </th>
                      {canWrite && (
                        <th scope="col">
                          <span className="sr-only">Change</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {items.map((row) => (
                      <tr key={row.id} className={row.active ? '' : 'text-muted'}>
                        <th scope="row" className="font-semibold">
                          {row.name}
                        </th>
                        <td className="text-muted">{row.code}</td>
                        <td>{status(row)}</td>
                        <td className="num">{count(row.skus)}</td>
                        <td className="num">{count(row.units)}</td>
                        {canWrite && <td className="num">{edit(row)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="sm:hidden">
                  {items.map((row) => (
                    <li
                      key={row.id}
                      className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{row.name}</p>
                        <p className="text-[13px] text-muted">
                          {row.code}, {status(row).toLowerCase()}, {plural(row.units, 'unit')}
                        </p>
                      </div>
                      {edit(row)}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <Empty title="No locations yet">Add the first place where you keep stock.</Empty>
            )
          }
        </Load>
      </section>
      {open && (
        <LocationDialog
          {...(open === 'new'
            ? {}
            : { row: locations.data?.items.find((item) => item.id === open.id) ?? open })}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

function LocationDialog({ row, onClose }: { row?: LocationRow; onClose: () => void }) {
  const { api } = useWorkspace();
  const save = useCommand({
    method: row ? 'PATCH' : 'POST',
    path: row ? `${api}/locations/${row.id}` : `${api}/locations`,
    onSuccess: () => {
      announce(row ? 'Location saved' : 'Location added');
      onClose();
    },
  });
  return (
    <Modal title={row ? `Edit ${row.name}` : 'Add location'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const { name, code, state } = readForm(event);
          save.mutate(
            row ? { version: row.version, name, active: state === 'open' } : { name, code },
          );
        }}
      >
        <TextField
          label="Name"
          name="name"
          maxLength={60}
          defaultValue={row?.name}
          error={fieldError(save.error, 'name')}
        />
        {row ? (
          <SelectField
            label="Status"
            name="state"
            defaultValue={row.active ? 'open' : 'closed'}
            hint="A location can be closed once its stock has moved out."
          >
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </SelectField>
        ) : (
          <TextField
            label="Code"
            name="code"
            maxLength={12}
            placeholder="POPUP"
            hint="Short and permanent, 2 to 12 letters or numbers."
            error={fieldError(save.error, 'code')}
          />
        )}
        <FormError error={save.error} fields={['name', 'code']} />
        <Actions
          submit={row ? 'Save location' : 'Add location'}
          busy={save.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
