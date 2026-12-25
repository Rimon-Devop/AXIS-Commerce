import { CalendarDays, ChevronDown } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { addDays, countDays, isDayKey } from '@axis/commerce-domain';
import { dayRange } from '../format';
import { Popup } from './popup';

interface Props {
  from?: string | undefined;
  to?: string | undefined;
  today: string;
  onChange: (from?: string, to?: string) => void;
  /** Offers "Any date". Lists have it, figures always need a period. */
  optional?: boolean;
}

function PeriodForm({ from, to, today, onChange, optional }: Props) {
  const [error, setError] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [start, end] = [String(form.get('from')), String(form.get('to'))];
    if (!isDayKey(start) || !isDayKey(end)) return setError('Choose both dates.');
    if (countDays(start, end) < 1) return setError('The end date must not be before the start.');
    if (countDays(start, end) > 366) return setError('Choose 366 days or fewer.');
    onChange(start, end);
  };
  const field = 'mt-1 h-10 w-full rounded-control border border-field px-2.5';
  return (
    <form onSubmit={submit} noValidate>
      <div className="flex flex-wrap gap-1.5">
        {[7, 30, 60].map((days) => (
          <button
            key={days}
            type="button"
            className="control control-small"
            onClick={() => onChange(addDays(today, 1 - days), today)}
          >
            Last {days} days
          </button>
        ))}
        {optional && (
          <button type="button" className="control control-small" onClick={() => onChange()}>
            Any date
          </button>
        )}
      </div>
      <div className="mt-3.5 grid grid-cols-2 gap-2.5">
        <label className="text-[13px] font-medium">
          From
          <input type="date" name="from" defaultValue={from} max={today} className={field} />
        </label>
        <label className="text-[13px] font-medium">
          To
          <input type="date" name="to" defaultValue={to} max={today} className={field} />
        </label>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-negative">
          {error}
        </p>
      )}
      <button type="submit" className="control control-primary mt-3 w-full">
        Show these dates
      </button>
    </form>
  );
}

export function PeriodPicker(props: Props) {
  const range = props.from && props.to ? dayRange(props.from, props.to) : 'Any date';
  return (
    <Popup
      label="Dates"
      triggerLabel={`Dates: ${range}`}
      triggerClass={`control ${props.optional && props.from ? 'control-set' : ''}`}
      panelClass={`${props.optional ? 'left-0' : 'right-0'} w-[min(340px,calc(100vw-32px))] p-3.5`}
      trigger={
        <>
          <CalendarDays size={15} aria-hidden />
          {range}
          <ChevronDown size={15} aria-hidden />
        </>
      }
    >
      {(close) => (
        <PeriodForm
          {...props}
          onChange={(from, to) => {
            props.onChange(from, to);
            close();
          }}
        />
      )}
    </Popup>
  );
}
