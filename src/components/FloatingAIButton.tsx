import React from 'react';

interface FloatingAIButtonProps {
  onOpenAiPanel: () => void;
  isOpen?: boolean;
}

const FloatingAIButton: React.FC<FloatingAIButtonProps> = ({ onOpenAiPanel, isOpen = false }) => {
  const [showTooltip, setShowTooltip] = React.useState(true);

  React.useEffect(() => {
    // Hide tooltip after delay
    const timer = setTimeout(() => {
      setShowTooltip(false);
    }, 10000);

    return () => clearTimeout(timer);
  }, []);

  // Hide tooltip immediately if panel opens
  React.useEffect(() => {
    if (isOpen) {
      setShowTooltip(false);
    }
  }, [isOpen]);

  const handleClick = () => {
    onOpenAiPanel();
    setShowTooltip(false);
  };

  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-4 pointer-events-none">
      {/* Tooltip Popup - only show if not open */}
      {!isOpen && (
        <div
          className={`transition-all duration-500 ease-in-out transform ${
            showTooltip
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 translate-y-4 pointer-events-none'
          }`}
        >
          <div className="relative mb-1 max-w-xs rounded-xl border border-slate-200/80 bg-white/95 px-4 py-2 text-sm font-medium text-slate-800 shadow-lg backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
            <span className="relative z-10 whitespace-nowrap">
              Tanya apa saja terkait data di sini! 👇
            </span>
            {/* Arrow pointing down */}
            <div className="absolute right-6 -bottom-[6px] h-4 w-4 rotate-45 border-b border-r border-slate-200/80 bg-white/95 dark:border-slate-700 dark:bg-slate-900/95"></div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleClick}
        className={`relative flex h-14 w-14 items-center justify-center rounded-full text-white shadow-xl transition-all duration-300 hover:scale-110 focus:outline-none focus:ring-4 focus:ring-blue-300 dark:focus:ring-blue-500/40 pointer-events-auto ${
          isOpen ? 'bg-red-500 hover:bg-red-600 rotate-90' : 'bg-blue-600 hover:bg-blue-700'
        }`}
        title={isOpen ? 'Tutup Asisten AI' : 'Buka Asisten AI'}
      >
        {isOpen ? (
          <svg
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        ) : (
          <svg
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
            />
          </svg>
        )}
      </button>
    </div>
  );
};

export default FloatingAIButton;
