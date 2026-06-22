import React, { useEffect, useMemo, useState } from 'react';
import { formatIsoDateToDDMMYYYY, parseDDMMYYYYToISO } from '@/utils/formatUtils';

interface DateInputDDMMYYYYProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

function toMaskedDate(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

const DateInputDDMMYYYY: React.FC<DateInputDDMMYYYYProps> = ({
  id,
  value,
  onChange,
  min,
  max,
  required = false,
  disabled = false,
  className,
  placeholder = 'dd/mm/yyyy',
}) => {
  const [displayValue, setDisplayValue] = useState<string>(() => formatIsoDateToDDMMYYYY(value));
  const [datePickerValue, setDatePickerValue] = useState<string>(value || '');
  const [pickerId] = useState(() => `date-picker-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    setDisplayValue(formatIsoDateToDDMMYYYY(value));
    setDatePickerValue(value || '');
  }, [value]);

  const minIso = useMemo(() => (min && /^\d{4}-\d{2}-\d{2}$/.test(min) ? min : null), [min]);
  const maxIso = useMemo(() => (max && /^\d{4}-\d{2}-\d{2}$/.test(max) ? max : null), [max]);

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const masked = toMaskedDate(event.target.value);
    setDisplayValue(masked);

    if (!masked) {
      onChange('');
      return;
    }

    if (masked.length !== 10) {
      onChange('');
      return;
    }

    const isoDate = parseDDMMYYYYToISO(masked);
    if (!isoDate) {
      onChange('');
      return;
    }

    if ((minIso && isoDate < minIso) || (maxIso && isoDate > maxIso)) {
      // Clear visible input as well so users don't think invalid date is accepted.
      setDisplayValue('');
      setDatePickerValue('');
      onChange('');
      return;
    }

    onChange(isoDate);
  };

  const handlePickerChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const isoDate = event.target.value || '';
    setDatePickerValue(isoDate);
    setDisplayValue(formatIsoDateToDDMMYYYY(isoDate));
    onChange(isoDate);
  };

  const openNativePicker = () => {
    const pickerElement = document.getElementById(pickerId) as HTMLInputElement | null;
    if (!pickerElement) return;

    if (typeof pickerElement.showPicker === 'function') {
      pickerElement.showPicker();
      return;
    }

    pickerElement.focus();
    pickerElement.click();
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={displayValue}
        onChange={handleChange}
        placeholder={placeholder}
        pattern="\d{2}/\d{2}/\d{4}"
        required={required}
        disabled={disabled}
        className={`${className ?? ''} pr-10`}
        aria-label="Tanggal format dd/mm/yyyy"
        title="Format tanggal: dd/mm/yyyy"
      />

      <input
        id={pickerId}
        type="date"
        value={datePickerValue}
        min={minIso ?? undefined}
        max={maxIso ?? undefined}
        onChange={handlePickerChange}
        tabIndex={-1}
        aria-hidden="true"
        className="absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 opacity-0"
      />

      <button
        type="button"
        onClick={openNativePicker}
        disabled={disabled}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 transition-colors hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
        aria-label="Pilih tanggal dari kalender"
        title="Buka kalender"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
      </button>
    </div>
  );
};

export default DateInputDDMMYYYY;
