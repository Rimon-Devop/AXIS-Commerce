import type { SalesChannels } from '@axis/contracts';
import { money, percent, plural } from '../format';
import { Change } from '../ui/figures';

interface Props {
  data: SalesChannels;
  selected: string | undefined;
  onSelect: (id: string | undefined) => void;
}
/** Compares every channel and narrows the page to one. */
export function ChannelList({ data, selected, onSelect }: Props) {
  const largest = Math.max(...data.channels.map((channel) => channel.netMinor), 1);
  return (
    <ul className="pb-2">
      {data.channels.map((channel) => {
        const active = channel.id === selected;
        return (
          <li key={channel.id} className="border-t border-line">
            <button
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(active ? undefined : channel.id)}
              className="eases block w-full px-4 py-3 text-left hover:bg-canvas aria-pressed:bg-brand-tint sm:px-5"
            >
              <span className="flex justify-between gap-3">
                <span className="font-semibold">{channel.name}</span>
                <span className="tabular-nums">{money(channel.netMinor, data.currency)}</span>
              </span>
              <span
                aria-hidden
                className={`mt-1.5 block h-2 rounded-r ${selected && !active ? 'bg-series-prior' : 'bg-series'}`}
                style={{ width: `${(channel.netMinor / largest) * 100}%` }}
              />
              <span className="mt-1.5 flex justify-between gap-3 text-[12.5px] text-muted">
                <span>
                  {plural(channel.orderCount, 'order')}
                  {channel.share !== null && `, ${percent(channel.share)} of net sales`}
                </span>
                {channel.change !== null && <Change ratio={channel.change} />}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
