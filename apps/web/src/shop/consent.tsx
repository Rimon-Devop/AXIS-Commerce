import { useState } from 'react';
import { Modal } from '../ui/modal';
import { Wide } from './ui';
import { load, parse, useStored, write } from './storage';

const KEY = 'shop-consent';
/** Raise it when the purposes change, so everybody is asked again. */
export const CONSENT_VERSION = 1;

interface Consent {
  version: number;
  analytics: boolean;
  marketing: boolean;
  decidedAt: string;
}
function clean(value: unknown): Consent | null {
  const consent = value as Partial<Consent> | null;
  return consent?.version === CONSENT_VERSION &&
    typeof consent.analytics === 'boolean' &&
    typeof consent.marketing === 'boolean'
    ? (consent as Consent)
    : null;
}
/** Null until the visitor decides, which counts as no. */
export const currentConsent = () => clean(load(KEY));

const decide = (analytics: boolean, marketing: boolean) =>
  write(KEY, {
    version: CONSENT_VERSION,
    analytics,
    marketing,
    decidedAt: new Date().toISOString(),
  } satisfies Consent);

export function ConsentBar({ onChoose }: { onChoose: () => void }) {
  const decided = clean(parse(useStored(KEY)));
  if (decided) return null;
  return (
    <section
      aria-label="Privacy choice"
      className="sticky bottom-0 z-20 border-t border-rule bg-white py-3.5"
    >
      <Wide className="flex flex-wrap items-center gap-x-8 gap-y-3">
        <p className="min-w-0 flex-1 basis-80 text-[15px] leading-snug">
          May this shop measure visits? Nothing is measured yet, and ordering works either way.
        </p>
        <div className="flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
          <button type="button" className="control" onClick={() => decide(false, false)}>
            No
          </button>
          <button type="button" className="control" onClick={() => decide(true, true)}>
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
  ['analytics', 'Visits', 'Which products are seen and added to a cart, without your name.'],
  ['marketing', 'Advertising', 'Whether an advert led to a visit or an order.'],
] as const;

export function ConsentDialog({ onClose }: { onClose: () => void }) {
  const [choice, setChoice] = useState(() => {
    const { analytics = false, marketing = false } = currentConsent() ?? {};
    return { analytics, marketing };
  });
  return (
    <Modal title="Privacy choices" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          decide(choice.analytics, choice.marketing);
          onClose();
        }}
      >
        <p className="text-muted">
          Your choice stays on this device. No measurement is built yet, so nothing is sent today.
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
