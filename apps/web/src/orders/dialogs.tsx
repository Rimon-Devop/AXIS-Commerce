import type { OrderDetail } from '@axis/contracts';
import { money, plural } from '../format';
import { Actions, fieldError, FormError, readForm, TextField, useCommand } from '../ui/form';
import { Modal } from '../ui/modal';
import { useWorkspace } from '../ui/page';
import { announce } from '../ui/toast';

interface Props {
  order: OrderDetail;
  onClose: () => void;
}

interface Sendable {
  id: string;
  version: number;
  items: { variantId: string; title: string; remaining: number; location: string | null }[];
}

function useOrderCommand(
  { order, onClose }: { order: { id: string }; onClose: () => void },
  action: string,
  done: string,
) {
  const { api } = useWorkspace();
  return useCommand<OrderDetail>({
    path: `${api}/orders/${order.id}/${action}`,
    onSuccess: () => {
      announce(done);
      onClose();
    },
  });
}

export function ConfirmDialog(props: Props) {
  const { order, onClose } = props;
  const place = useOrderCommand(props, 'confirm', 'Order placed');
  return (
    <Modal title={`Place ${order.orderNo}?`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          place.mutate({ version: order.version });
        }}
      >
        <p>
          This reserves{' '}
          {plural(
            order.items.reduce((n, i) => n + i.quantity, 0),
            'unit',
          )}{' '}
          for {order.customer.name}. The total is {money(order.totalMinor, order.currency)}.
        </p>
        <FormError error={place.error} />
        <Actions submit="Place order" busy={place.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function PaymentDialog(props: Props) {
  const { order, onClose } = props;
  const pay = useOrderCommand(props, 'payment', 'Payment recorded');
  return (
    <Modal title="Record payment" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          pay.mutate({ version: order.version });
        }}
      >
        <p>
          This marks {money(order.totalMinor, order.currency)} as paid for {order.orderNo}. The
          payment is simulated and no money moves.
        </p>
        <FormError error={pay.error} />
        <Actions submit="Record payment" busy={pay.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

/** Works from an order page and from the queue. */
export function FulfillDialog(props: { order: Sendable; onClose: () => void }) {
  const { order, onClose } = props;
  const send = useOrderCommand(props, 'fulfill', 'Items sent');
  const open = order.items
    .map((item, index) => ({ ...item, index }))
    .filter((item) => item.remaining > 0);
  return (
    <Modal title="Send items" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          const values = readForm(event);
          const items = open
            .map((item) => ({
              variantId: item.variantId,
              quantity: values[item.variantId] === '' ? 0 : Number(values[item.variantId]),
            }))
            .filter((item) => item.quantity !== 0);
          send.mutate({ version: order.version, items });
        }}
      >
        <p className="text-muted">Lower a quantity to send the rest later.</p>
        <ul className="divide-y divide-line border-y border-line">
          {open.map((item) => (
            <li key={item.variantId} className="py-3">
              <TextField
                label={item.title}
                name={item.variantId}
                type="number"
                inputMode="numeric"
                min={0}
                max={item.remaining}
                defaultValue={item.remaining}
                hint={`${item.remaining} to send from ${item.location ?? 'stock'}`}
                error={fieldError(send.error, `items.${item.index}`)}
              />
            </li>
          ))}
        </ul>
        <FormError error={send.error} fields={open.map((item) => `items.${item.index}`)} />
        <Actions submit="Send items" busy={send.isPending} onCancel={onClose} />
      </form>
    </Modal>
  );
}

export function CancelDialog(props: Props) {
  const { order, onClose } = props;
  const partly = order.fulfillment === 'partiallyFulfilled';
  const label = partly ? 'Cancel remaining' : 'Cancel order';
  const cancel = useOrderCommand(
    props,
    'cancel',
    partly ? 'Remaining items cancelled' : 'Order cancelled',
  );
  const remaining = order.items.reduce((sum, item) => sum + item.remaining, 0);
  return (
    <Modal title={partly ? 'Cancel what is left?' : `Cancel ${order.orderNo}?`} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => cancel.mutate({ ...readForm(event), version: order.version })}
      >
        <p>
          {partly
            ? `${plural(remaining, 'unit')} ${remaining === 1 ? 'goes' : 'go'} back to available stock. What was already sent stays in the order, and the order is completed at a lower total.`
            : order.status === 'draft'
              ? 'The draft is closed. It holds no stock.'
              : `${plural(remaining, 'unit')} ${remaining === 1 ? 'goes' : 'go'} back to available stock and the payment is voided. This cannot be undone.`}
        </p>
        <TextField
          label="Reason"
          name="reason"
          maxLength={200}
          hint="Kept in the order history."
          error={fieldError(cancel.error, 'reason')}
        />
        <FormError error={cancel.error} fields={['reason']} />
        <Actions
          danger
          submit={label}
          busy={cancel.isPending}
          onCancel={onClose}
          back="Keep order"
        />
      </form>
    </Modal>
  );
}
