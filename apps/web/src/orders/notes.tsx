import { useRef } from 'react';
import type { OrderDetail } from '@axis/contracts';
import { dateTime } from '../format';
import { fieldError, FormError, readForm, TextArea, useCommand } from '../ui/form';
import { useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { announce } from '../ui/toast';

export function Notes({
  order,
  timezone,
  canWrite,
}: {
  order: OrderDetail;
  timezone: string;
  canWrite: boolean;
}) {
  const { api } = useWorkspace();
  const form = useRef<HTMLFormElement>(null);
  const add = useCommand({
    path: `${api}/orders/${order.id}/notes`,
    onSuccess: () => {
      form.current?.reset();
      announce('Note added');
    },
  });
  return (
    <Panel title="Internal notes">
      {order.notes.length > 0 && (
        <ul>
          {order.notes.map((note) => (
            <li key={note.id} className="border-t border-line px-4 py-3 sm:px-5">
              <p className="break-words whitespace-pre-wrap">{note.body}</p>
              <p className="mt-0.5 text-[12.5px] text-muted">
                {note.author}, {dateTime(note.at, timezone)}
              </p>
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <form
          ref={form}
          noValidate
          className="space-y-2.5 border-t border-line px-4 py-3.5 sm:px-5"
          onSubmit={(event) => add.mutate(readForm(event))}
        >
          <TextArea
            label="Add a note"
            name="body"
            maxLength={1000}
            hint="Only your team sees notes."
            error={fieldError(add.error, 'body')}
          />
          <FormError error={add.error} fields={['body']} />
          <button type="submit" className="control" disabled={add.isPending}>
            {add.isPending ? 'Saving…' : 'Add note'}
          </button>
        </form>
      ) : (
        !order.notes.length && <p className="px-4 pb-4 text-muted sm:px-5">No notes yet.</p>
      )}
    </Panel>
  );
}
