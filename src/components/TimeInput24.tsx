import React from 'react';

interface TimeInput24Props {
  id: string;
  value?: string | null;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

const parseTime = (value?: string | null) => {
  if (!value) return { hour: '', minute: '' };
  const match = String(value).match(/^(\d{2}):(\d{2})/);
  if (!match) return { hour: '', minute: '' };
  return { hour: match[1], minute: match[2] };
};

const TimeInput24: React.FC<TimeInput24Props> = ({
  id,
  value,
  onChange,
  disabled = false,
  className = '',
}) => {
  const { hour, minute } = parseTime(value);

  const handleHourChange = (nextHour: string) => {
    if (!nextHour) {
      onChange('');
      return;
    }
    const nextMinute = minute || '00';
    onChange(`${nextHour}:${nextMinute}`);
  };

  const handleMinuteChange = (nextMinute: string) => {
    if (!nextMinute) {
      onChange('');
      return;
    }
    const nextHour = hour || '00';
    onChange(`${nextHour}:${nextMinute}`);
  };

  return (
    <div id={id} className={`flex items-center gap-2 ${className}`}>
      <select
        aria-label="Jam (24 jam)"
        value={hour}
        onChange={e => handleHourChange(e.target.value)}
        disabled={disabled}
        className="app-input w-1/2 rounded-md p-2.5 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:text-sm"
      >
        <option value="">Jam</option>
        {HOURS.map(option => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <span className="text-sm text-slate-500 dark:text-slate-400">:</span>
      <select
        aria-label="Menit"
        value={minute}
        onChange={e => handleMinuteChange(e.target.value)}
        disabled={disabled}
        className="app-input w-1/2 rounded-md p-2.5 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:text-sm"
      >
        <option value="">Menit</option>
        {MINUTES.map(option => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
};

export default TimeInput24;
