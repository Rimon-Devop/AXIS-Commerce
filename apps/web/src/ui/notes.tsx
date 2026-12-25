import { useRef } from 'react';
import { dateTime } from '../format';
import { fieldError, FormError, readForm, TextArea, useCommand } from './form';
import { Panel } from './panel';
import { announce } from './toast';

/** Internal notes on an order or a customer. */
export function Notes({
  notes,
  path,
  timezone,
  canWrite,
}: {
  notes: { id: string; body: string; author: string; at: string }[];
  /** Where a new note is saved. */
  path: string;
  timezone: string;
  canWrite: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const add = useCommand({
    path,
    onSuccess: () => {
      form.current?.reset();
      announce('Note added');
    },
  });
  return (
    <Panel title="Internal notes">
      {notes.length > 0 && (
        <ul>
          {notes.map((note) => (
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
        !notes.length && <p className="px-4 pb-4 text-muted sm:px-5">No notes yet.</p>
      )}
    </Panel>
  );
}
