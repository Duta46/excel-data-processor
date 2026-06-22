import React, { useEffect, useMemo, useRef, useState } from 'react';

interface Option {
  value: string | number;
  label: string;
  className?: string;
}

interface SearchableSelectProps {
  options: Option[];
  value: string | number | null;
  onChange: (value: string | number | null) => void;
  placeholder?: string;
  className?: string;
  dropdownClassName?: string;
}

const SearchableSelect: React.FC<SearchableSelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select...',
  className = '',
  dropdownClassName = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  const filteredOptions = useMemo(() => {
    if (!searchQuery.trim()) return options;

    const lowerQuery = searchQuery.toLowerCase();
    return options.filter(opt => opt.label.toLowerCase().includes(lowerQuery));
  }, [options, searchQuery]);

  const selectedOption = options.find(opt => opt.value === value);

  return (
    <div className="relative min-w-[200px]" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          setIsOpen(prev => !prev);
          setSearchQuery('');
        }}
        className={`app-input flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm shadow-sm ${className}`}
      >
        <span
          className={`block truncate ${
            !selectedOption
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <span className="ml-2 flex items-center pointer-events-none">
          <svg
            className="h-4 w-4 text-slate-400 dark:text-slate-500"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              fillRule="evenodd"
              d="M10 3a1 1 0 01.707.293l3 3a1 1 0 01-1.414 1.414L10 5.414 7.707 7.707a1 1 0 01-1.414-1.414l3-3A1 1 0 0110 3zm-3.707 9.293a1 1 0 011.414 0L10 14.586l2.293-2.293a1 1 0 011.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </span>
      </button>

      {isOpen && (
        <div
          className={`app-modal absolute left-0 z-50 mt-2 max-h-80 w-max min-w-full max-w-[90vw] sm:max-w-[480px] overflow-auto rounded-xl shadow-xl focus:outline-none sm:text-sm ${dropdownClassName}`}
        >
          <div className="app-surface-subtle sticky top-0 z-10 rounded-t-xl border-b px-2.5 py-2">
            <input
              ref={searchInputRef}
              type="text"
              className="app-input block w-full rounded-md px-2.5 py-1.5 text-sm"
              placeholder="Cari..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>

          {filteredOptions.length === 0 ? (
            <div className="px-4 py-3 text-xs font-medium text-slate-500 dark:text-slate-400">
              Tidak ditemukan
            </div>
          ) : (
            filteredOptions.map(option => (
              <div
                key={option.value}
                className={`relative cursor-pointer select-none py-2.5 pl-3 pr-9 transition-colors ${
                  option.value === value
                    ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200'
                    : 'text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800/80'
                } ${option.className || ''}`}
                onClick={() => {
                  onChange(option.value);
                  setIsOpen(false);
                }}
              >
                <div className="flex items-center">
                  <span
                    className={`block whitespace-normal break-words ${option.value === value ? 'font-semibold' : 'font-normal'}`}
                  >
                    {option.label}
                  </span>
                </div>
                {option.value === value && (
                  <span className="absolute inset-y-0 right-0 flex items-center pr-4 text-indigo-600 dark:text-indigo-300">
                    <svg
                      className="h-4 w-4"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path
                        fillRule="evenodd"
                        d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default SearchableSelect;
