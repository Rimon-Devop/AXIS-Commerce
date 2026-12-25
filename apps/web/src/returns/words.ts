import type { ReturnRow } from '@axis/contracts';

export const REASONS: Record<ReturnRow['reason'], string> = {
  changedMind: 'Changed their mind',
  damaged: 'Arrived damaged',
  wrongItem: 'Wrong item sent',
  notAsDescribed: 'Not as described',
  other: 'Other',
};
