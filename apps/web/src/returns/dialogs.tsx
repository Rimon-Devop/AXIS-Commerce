import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Locations, OrderDetail, ReturnDetail } from '@axis/contracts';
import { get } from '../api';
import { money, plural } from '../format';
import {
  Actions,
  fieldError,
  FormError,
  readForm,
  SelectField,
  TextArea,
  TextField,
  useCommand,
} from '../ui/form';
import { Modal } from '../ui/modal';
import { useWorkspace } from '../ui/page';
import { announce } from '../ui/toast';
import { REASONS } from './words';

/** From the page of a completed order. Opens the new return. */
export function StartReturnDialog({ order, onClose }: { order: OrderDetail; onClose: () => void }) {
  const { api, app } = useWorkspace();
  const navigate = useNavigate();
  const [empty, setEmpty] = useState(false);
  const request = useCommand<ReturnDetail>({
    path: `${api}/orders/${order.id}/returns`,
    onSuccess: (result) => {
      announce('Return requested');
      onClose();
      void navigate(`${app}/returns/${result.id}`);
    },
  });
  const lines = order.items
    .map((item, index) => ({ ...item, index }))
    .filter((item) => item.returnable > 0);
  const only = lines.length === 1 && lines[0]?.returnable === 1;
  return (
    <Modal title={`Return from ${order.orderNo}`} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          const items = lines
            .map((line) => ({
              variantId: line.variantId,
              quantity: Number(values[line.variantId] || 0),
            }))
            .filter((item) => item.quantity !== 0);
          setEmpty(!items.length);
          if (!items.length) return;
          request.mutate({
            version: order.version,
            items,
            reason: values.reason,
            note: values.note,
          });
        }}
      >
        <ul className="divide-y divide-line border-y border-line">
          {lines.map((line) => (
            <li key={line.variantId} className="py-3">
              <TextField
                label={line.title}
                name={line.variantId}
                type="number"
                inputMode="numeric"
                min={0}
                max={line.returnable}
                defaultValue={only ? 1 : 0}
                hint={`${plural(line.returnable, 'unit')} can be returned`}
                error={fieldError(request.error, `items.${line.index}`)}
              />
            </li>
          ))}
        </ul>
        {empty && (
          <p role="alert" className="text-negative">
            Enter how many units come back.
          </p>
        )}
        <SelectField
          label="Reason"
          name="reason"
          defaultValue=""
          error={fieldError(request.error, 'reason')}
        >
          <option value="" disabled>
            Choose a reason
          </option>
          {Object.entries(REASONS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextArea label="Note (optional)" name="note" maxLength={500} />
        <FormError
          error={request.error}
          fields={['reason', ...lines.map((line) => `items.${line.index}`)]}
        />
        <Actions submit="Request return" busy={request.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

interface Props {
  entry: ReturnDetail;
  onClose: () => void;
}
function useReturnCommand({ entry, onClose }: Props, action: string, done: string) {
  const { api } = useWorkspace();
  return useCommand<ReturnDetail>({
    path: `${api}/returns/${entry.id}/${action}`,
    onSuccess: () => {
      announce(done);
      onClose();
    },
  });
}

export function ApproveDialog(props: Props) {
  const { entry, onClose } = props;
  const approve = useReturnCommand(props, 'approve', 'Return approved');
  return (
    <Modal title={`Approve ${entry.returnNo}?`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          approve.mutate({ version: entry.version });
        }}
      >
        <p>
          {entry.customer.name} may send {plural(entry.units, 'unit')} back. Stock and money change
          later, when the goods arrive and the return is completed.
        </p>
        <FormError error={approve.error} />
        <Actions submit="Approve return" busy={approve.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function RejectDialog(props: Props) {
  const { entry, onClose } = props;
  const reject = useReturnCommand(props, 'reject', 'Return rejected');
  return (
    <Modal title={`Reject ${entry.returnNo}?`} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => reject.mutate({ ...readForm(event), version: entry.version })}
      >
        <p>Nothing is refunded. The same units can be requested again later.</p>
        <TextField
          label="Reason"
          name="reason"
          maxLength={200}
          hint="Kept in the history of the return."
          error={fieldError(reject.error, 'reason')}
        />
        <FormError error={reject.error} fields={['reason']} />
        <Actions
          danger
          submit="Reject return"
          busy={reject.isPending}
          onCancel={onClose}
          back="Keep return"
        />
      </form>
    </Modal>
  );
}

export function ReceiveReturnDialog(props: Props) {
  const { entry, onClose } = props;
  const { workspace, api } = useWorkspace();
  const receive = useReturnCommand(props, 'receive', 'Goods received');
  const locations = useQuery({
    queryKey: ['locations', workspace.slug],
    queryFn: () => get<Locations>(`${api}/locations`),
  });
  const active = (locations.data?.items ?? []).filter((location) => location.active);
  return (
    <Modal title="Receive goods" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          receive.mutate({
            version: entry.version,
            ...(values.locationId ? { locationId: values.locationId } : {}),
            items: entry.items.map((item) => ({
              variantId: item.variantId,
              restocked: Number(values[item.variantId] || 0),
            })),
          });
        }}
      >
        <p>
          Enter how many units can be sold again. The rest is written down as damaged and never
          enters stock.
        </p>
        <ul className="divide-y divide-line border-y border-line">
          {entry.items.map((item, index) => (
            <li key={item.variantId} className="py-3">
              <TextField
                label={item.title}
                name={item.variantId}
                type="number"
                inputMode="numeric"
                min={0}
                max={item.quantity}
                defaultValue={item.quantity}
                hint={`Back to stock, of ${plural(item.quantity, 'unit')} returned`}
                error={fieldError(receive.error, `items.${index}`)}
              />
            </li>
          ))}
        </ul>
        <SelectField
          label="Location"
          name="locationId"
          error={fieldError(receive.error, 'locationId')}
        >
          {active.map((location) => (
            <option key={location.id} value={location.id}>
              {location.name}
            </option>
          ))}
        </SelectField>
        <FormError
          error={receive.error}
          fields={['locationId', ...entry.items.map((_, index) => `items.${index}`)]}
        />
        <Actions
          submit="Receive goods"
          busy={receive.isPending || locations.isPending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}

export function RefundDialog(props: Props) {
  const { entry, onClose } = props;
  const complete = useReturnCommand(props, 'complete', 'Refund recorded');
  return (
    <Modal title="Record refund" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          complete.mutate({ version: entry.version, refundMinor: entry.refundMinor });
        }}
      >
        <p>
          This marks {money(entry.refundMinor, entry.currency)} as given back to{' '}
          {entry.customer.name} and completes the return. The refund is simulated and no money
          moves. It cannot be undone.
        </p>
        <FormError error={complete.error} />
        <Actions submit="Record refund" busy={complete.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}
