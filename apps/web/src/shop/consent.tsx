import { useState } from 'react';
import { Modal } from '../ui/modal';
import { useStoreSlug, Wide } from './ui';
import { currentConsent, decide, useConsent } from './tracking';

export function ConsentBar({ onChoose }: { onChoose: () => void }) {
  const slug = useStoreSlug();
  if (useConsent()) return null;
  return (
    <section
      aria-label="Privacy choice"
      className="sticky bottom-0 z-20 border-t border-rule bg-white py-3.5"
    >
      <Wide className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <p className="min-w-0 flex-1 basis-80 text-[15px] leading-snug">
          May this shop measure your visit? Nothing leaves this demo, and ordering works either way.
        </p>
        <div className="flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
          <button type="button" className="control" onClick={() => decide(slug, false, false)}>
            No
          </button>
          <button type="button" className="control" onClick={() => decide(slug, true, true)}>
            Yes
          </button>
          <button type="button" className="control max-sm:col-span-2" onClick={onChoose}>
            Choose what
          </button>
        </div>
      </Wide>
    </section>
  );
}

const PURPOSES = [
  [
    'analytics',
    'Visits',
    'Which pages and products are seen and what goes into the cart, without your name.',
  ],
  [
    'marketing',
    'Advertising',
    'Hands the same steps to a simulated advertising service inside this demo.',
  ],
] as const;

export function ConsentDialog({ onClose }: { onClose: () => void }) {
  const slug = useStoreSlug();
  const [choice, setChoice] = useState(() => {
    const { analytics = false, marketing = false } = currentConsent() ?? {};
    return { analytics, marketing };
  });
  return (
    <Modal title="Privacy choices" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          decide(slug, choice.analytics, choice.marketing);
          onClose();
        }}
      >
        <p className="text-muted">
          You can change this at any time. What is measured stays in your private demo copy and is
          deleted with it. No advertising company receives anything.
        </p>
        <ul className="my-4 divide-y divide-line border-y border-line">
          <li className="py-3">
            <p className="font-semibold">Necessary, always on</p>
            <p className="text-[15px] text-muted">
              Your cart, this choice and the demo session that holds your orders.
            </p>
          </li>
          {PURPOSES.map(([name, label, text]) => (
            <li key={name}>
              <label className="flex cursor-pointer items-start gap-4 py-3">
                <span className="flex-1">
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-[15px] text-muted">{text}</span>
                </span>
                <input
                  type="checkbox"
                  className="mt-1 size-6 accent-brand"
                  checked={choice[name]}
                  onChange={(event) => setChoice({ ...choice, [name]: event.target.checked })}
                />
              </label>
            </li>
          ))}
        </ul>
        <button type="submit" className="buy w-full">
          Save choices
        </button>
      </form>
    </Modal>
  );
}
