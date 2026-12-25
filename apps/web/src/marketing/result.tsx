import { Ban, Check, CirclePause, Clock, RotateCw, ShieldOff, ToggleLeft, X } from 'lucide-react';
import type { BlockReason, DeliveryState, Provider } from '@axis/commerce-domain';
import { Tag } from '../ui/status';

export const BLOCKED: Record<BlockReason, string> = {
  consent: 'Blocked, no consent',
  paused: 'Blocked, source paused',
  eventOff: 'Blocked, event is off',
};
const BLOCK_ICONS = { consent: ShieldOff, paused: CirclePause, eventOff: ToggleLeft };

interface Result {
  state: DeliveryState;
  reason: BlockReason | null;
  attempts: number;
}
export function resultText({ state, reason, attempts }: Result, provider: Provider): string {
  if (state === 'blocked') return reason ? BLOCKED[reason] : 'Blocked';
  if (state === 'failed') return `Failed after ${attempts} tries`;
  if (state === 'queued') return attempts ? 'Failed, will retry' : 'Waiting';
  return provider === 'firstParty' ? 'Stored in AXIS' : 'Simulated delivery';
}

/** Always a word and an icon beside the colour. */
export function ResultTag({ result, provider }: { result: Result; provider: Provider }) {
  const { state, reason, attempts } = result;
  const look =
    state === 'delivered'
      ? ({ tone: 'positive', icon: Check } as const)
      : state === 'failed'
        ? ({ tone: 'negative', icon: X } as const)
        : state === 'queued'
          ? ({ tone: 'caution', icon: attempts ? RotateCw : Clock } as const)
          : ({ tone: 'neutral', icon: reason ? BLOCK_ICONS[reason] : Ban } as const);
  return <Tag {...look}>{resultText(result, provider)}</Tag>;
}

/** Shape and colour both tell the result. */
export function Mark({
  state,
  x,
  y,
  r = 5,
}: {
  state: DeliveryState;
  x: number;
  y: number;
  r?: number;
}) {
  if (state === 'failed') {
    return (
      <rect x={x - r} y={y - r} width={r * 2} height={r * 2} rx="1" fill="var(--color-negative)" />
    );
  }
  if (state === 'queued') {
    return (
      <path
        d={`M${x} ${y - r - 1}l${r + 1} ${2 * r}h${-2 * r - 2}z`}
        fill="var(--color-panel)"
        stroke="var(--color-caution)"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    );
  }
  return state === 'blocked' ? (
    <circle
      cx={x}
      cy={y}
      r={r - 1}
      fill="var(--color-panel)"
      stroke="var(--color-muted)"
      strokeWidth="2"
    />
  ) : (
    <circle cx={x} cy={y} r={r} fill="var(--color-series)" />
  );
}
