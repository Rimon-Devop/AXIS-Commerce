import { useState } from 'react';
import type { InventoryRow, LocationRow, Store, VariantOption } from '@axis/contracts';
import { count, plural } from '../format';
import { Combobox } from '../ui/combobox';
import {
  Actions,
  fieldError,
  FormError,
  readForm,
  SelectField,
  TextField,
  useCommand,
} from '../ui/form';
import { Modal } from '../ui/modal';
import { useWorkspace } from '../ui/page';
import { announce } from '../ui/toast';

function useStockCommand(path: string, done: string, onClose: () => void, method?: 'PATCH') {
  const { api } = useWorkspace();
  return useCommand({
    ...(method ? { method } : {}),
    path: `${api}/inventory/${path}`,
    onSuccess: () => {
      announce(done);
      onClose();
    },
  });
}

/** An empty field is a mistake, not zero. */
const whole = (text: string | undefined) => (text ? Number(text) : null);
const titleOf = (row: InventoryRow) =>
  row.variant ? `${row.product}, ${row.variant}` : row.product;

export function ReceiveDialog({
  store,
  locations,
  onClose,
}: {
  store: Store;
  locations: LocationRow[];
  onClose: () => void;
}) {
  const { api } = useWorkspace();
  const [item, setItem] = useState<VariantOption | null>(null);
  const [missing, setMissing] = useState(false);
  const receive = useStockCommand('receive', 'Stock received', onClose);
  return (
    <Modal title="Receive stock" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          setMissing(!item);
          if (!item) return;
          receive.mutate({
            store: store.slug,
            variantId: item.id,
            locationId: values.locationId,
            quantity: whole(values.quantity),
            reason: values.reason,
          });
        }}
      >
        <Combobox<VariantOption>
          label="Product"
          placeholder="Search by name or SKU"
          path={`${api}/variants`}
          params={{ store: store.slug }}
          selected={item ? `${item.title}, ${item.sku}` : ''}
          render={(option) => (
            <span className="flex w-full justify-between gap-3">
              <span>
                <span className="block font-medium">{option.title}</span>
                <span className="text-[12.5px] text-muted">{option.sku}</span>
              </span>
              <span className="text-[13px] text-muted">{count(option.available)} available</span>
            </span>
          )}
          onPick={(option) => {
            setItem(option);
            setMissing(false);
          }}
          error={missing ? 'Choose a product.' : undefined}
        />
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <SelectField label="Location" name="locationId">
            {locations
              .filter((location) => location.active)
              .map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
          </SelectField>
          <TextField
            label="Quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            error={fieldError(receive.error, 'quantity') && 'Enter a whole number from 1.'}
          />
        </div>
        <TextField
          label="Reason"
          name="reason"
          maxLength={200}
          placeholder="Supplier delivery"
          error={fieldError(receive.error, 'reason')}
        />
        <FormError error={receive.error} fields={['quantity', 'reason']} />
        <Actions submit="Receive stock" busy={receive.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function Levels({ row }: { row: InventoryRow }) {
  return (
    <p className="text-muted">
      {titleOf(row)} at {row.location.name}. {count(row.onHand)} on hand, {count(row.reserved)}{' '}
      reserved, <span className="font-semibold text-ink">{count(row.available)} available</span>.
    </p>
  );
}

export function AdjustDialog({ row, onClose }: { row: InventoryRow; onClose: () => void }) {
  const [text, setText] = useState('');
  const adjust = useStockCommand('adjust', 'Stock adjusted', onClose);
  const change = /^-?\d+$/.test(text) ? Number(text) : 0;
  return (
    <Modal title="Adjust stock" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const { reason } = readForm(event);
          adjust.mutate({
            balanceId: row.id,
            version: row.version,
            change: whole(text),
            reason,
          });
        }}
      >
        <Levels row={row} />
        <TextField
          label="Change"
          type="number"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="-2"
          hint={
            change
              ? `On hand becomes ${count(row.onHand + change)}.`
              : 'Use a minus sign to take stock out.'
          }
          error={fieldError(adjust.error, 'change')?.replace(
            /^Invalid input.*/,
            'Enter a whole number.',
          )}
        />
        <TextField
          label="Reason"
          name="reason"
          maxLength={200}
          placeholder="Damaged in storage"
          error={fieldError(adjust.error, 'reason')}
        />
        <FormError error={adjust.error} fields={['change', 'reason']} />
        <Actions submit="Adjust stock" busy={adjust.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function TransferDialog({
  row,
  locations,
  onClose,
}: {
  row: InventoryRow;
  locations: LocationRow[];
  onClose: () => void;
}) {
  const transfer = useStockCommand('transfer', 'Stock transferred', onClose);
  const targets = locations.filter((l) => l.active && l.id !== row.location.id);
  return (
    <Modal title="Transfer stock" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          transfer.mutate({
            balanceId: row.id,
            version: row.version,
            toLocationId: values.toLocationId,
            quantity: whole(values.quantity),
            reason: values.reason,
          });
        }}
      >
        <Levels row={row} />
        <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
          <SelectField
            label="To location"
            name="toLocationId"
            error={fieldError(transfer.error, 'toLocationId')}
          >
            {targets.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Quantity"
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={row.available}
            error={fieldError(transfer.error, 'quantity')?.replace(
              /^Invalid input.*/,
              'Enter a whole number from 1.',
            )}
          />
        </div>
        <TextField
          label="Reason"
          name="reason"
          maxLength={200}
          placeholder="Restock the studio"
          error={fieldError(transfer.error, 'reason')}
        />
        <FormError error={transfer.error} fields={['toLocationId', 'quantity', 'reason']} />
        <Actions submit="Transfer stock" busy={transfer.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function ReorderDialog({ row, onClose }: { row: InventoryRow; onClose: () => void }) {
  const save = useStockCommand(row.id, 'Reorder point saved', onClose, 'PATCH');
  return (
    <Modal title="Set reorder point" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          save.mutate({ version: row.version, reorderPoint: whole(values.reorderPoint) });
        }}
      >
        <Levels row={row} />
        <TextField
          label="Reorder point"
          name="reorderPoint"
          type="number"
          inputMode="numeric"
          min={0}
          defaultValue={row.reorderPoint}
          hint={`Stock is marked low at ${plural(row.reorderPoint, 'unit')} or fewer now.`}
          error={fieldError(save.error, 'reorderPoint') && 'Enter a whole number from 0.'}
        />
        <FormError error={save.error} fields={['reorderPoint']} />
        <Actions submit="Save reorder point" busy={save.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}
