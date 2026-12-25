import { Plus, X } from 'lucide-react';
import { useRef } from 'react';
import type { CustomerDetail } from '@axis/contracts';
import { fieldError, FormError, readForm, TextField, useCommand } from '../ui/form';
import { useWorkspace } from '../ui/page';
import { Panel } from '../ui/panel';
import { announce } from '../ui/toast';

const tagClass = 'inline-flex items-center rounded-[5px] bg-neutral-tint text-[12.5px]';

export function TagList({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return (
    <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <li key={tag} className={`${tagClass} px-2 py-0.5`}>
          {tag}
        </li>
      ))}
    </ul>
  );
}

/** Each change is saved at once and kept in the history. */
export function TagEditor({ customer }: { customer: CustomerDetail }) {
  const { api, can } = useWorkspace();
  const form = useRef<HTMLFormElement>(null);
  const save = useCommand<CustomerDetail>({
    method: 'PATCH',
    path: `${api}/customers/${customer.id}/tags`,
    onSuccess: () => {
      form.current?.reset();
      announce('Tags saved');
    },
  });
  const change = (tags: string[]) => save.mutate({ version: customer.version, tags });
  const canWrite = can('customers:write');
  const problem =
    fieldError(save.error, `tags.${customer.tags.length}`) ?? fieldError(save.error, 'tags');
  return (
    <Panel title="Tags">
      <div className="space-y-3 px-4 pb-4 sm:px-5">
        {!customer.tags.length && <p className="text-muted">No tags yet.</p>}
        {canWrite ? (
          <ul aria-label="Tags" className="flex flex-wrap gap-2 empty:hidden">
            {customer.tags.map((tag) => (
              <li key={tag} className={`${tagClass} pl-2.5`}>
                {tag}
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  disabled={save.isPending}
                  className="grid size-8 place-items-center rounded-[5px] hover:bg-rule max-sm:size-11"
                  onClick={() => change(customer.tags.filter((other) => other !== tag))}
                >
                  <X size={14} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <TagList tags={customer.tags} />
        )}
        {canWrite && (
          <form
            ref={form}
            noValidate
            onSubmit={(event) => {
              const { tag } = readForm(event);
              if (tag) change([...customer.tags, tag]);
            }}
          >
            <div className="flex items-end gap-2">
              <TextField
                label="Add a tag"
                name="tag"
                maxLength={24}
                className="min-w-0 flex-1"
                error={problem}
              />
              <button
                type="submit"
                className={`control ${problem ? 'mb-6' : ''}`}
                disabled={save.isPending}
              >
                <Plus size={15} aria-hidden />
                Add
              </button>
            </div>
            <div className="mt-2.5 empty:hidden">
              <FormError error={save.error} fields={['tags', `tags.${customer.tags.length}`]} />
            </div>
          </form>
        )}
      </div>
    </Panel>
  );
}
