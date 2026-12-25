import { Check, CirclePause, FlaskConical } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Integration, ShopAnswer } from '@axis/contracts';
import { Tag } from '../ui/status';

export const INTERVAL_NAMES: Record<Integration['everyMinutes'], string> = {
  0: 'Off',
  15: 'Every 15 minutes',
  60: 'Every hour',
  360: 'Every 6 hours',
};
export const ANSWER_NAMES: Record<ShopAnswer, string> = {
  accept: 'Answers normally',
  timeoutOnce: 'Times out once, then answers',
  limitOnce: 'Refuses once for too many requests',
  fail: 'Never answers',
};

export const StateTag = ({ state }: { state: Integration['state'] }) =>
  state === 'paused' ? (
    <Tag tone="caution" icon={CirclePause}>
      Paused
    </Tag>
  ) : (
    <Tag tone="positive" icon={Check}>
      Active
    </Tag>
  );

export function SimulatedNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 rounded-control border border-info/25 bg-info-tint px-4 py-2.5 text-info">
      <FlaskConical size={17} className="mt-0.5 shrink-0" aria-hidden />
      <span>
        <b className="font-semibold">Simulated.</b> {children}
      </span>
    </p>
  );
}
