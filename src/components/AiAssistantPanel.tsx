import React, { useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ActiveAiProvider } from '@/services/aiService';

export interface AiMessage {
  id: string;
  sender: 'user' | 'assistant';
  content: string;
  timestamp: string;
  source?: 'ai' | 'direct';
  model?: string;
  responseTime?: number; // Response time in milliseconds
}

interface AiAssistantPanelProps {
  messages: AiMessage[];
  input: string;
  isProcessing: boolean;
  error: string | null;
  onInputChange: (value: string) => void;
  onSendMessage: (e: React.FormEvent) => void;
  onQuickPrompt: (prompt: string) => void;
  onClearChat?: () => void;
  quickPrompts: readonly string[];
  activeProviders?: ActiveAiProvider[];
  selectedProviderId?: number | null;
  onProviderChange?: (id: number | null) => void;
}

const hasMarkdownTable = (content: string): boolean => /^\|.+\|$/m.test(content);

const markdownComponents = {
  table: ({ children }: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="my-3 overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <table className="min-w-full border-collapse text-xs leading-5">{children}</table>
    </div>
  ),
  thead: ({ children }: React.HTMLAttributes<HTMLTableSectionElement>) => (
    <thead className="bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      {children}
    </thead>
  ),
  th: ({ children }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold whitespace-nowrap dark:border-slate-700">
      {children}
    </th>
  ),
  td: ({ children }: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td className="border-b border-slate-100 px-3 py-2 align-top text-slate-700 dark:border-slate-800 dark:text-slate-200">
      {children}
    </td>
  ),
  p: ({ children }: React.HTMLAttributes<HTMLParagraphElement>) => (
    <p className="my-1.5 leading-6">{children}</p>
  ),
  ul: ({ children }: React.HTMLAttributes<HTMLUListElement>) => (
    <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }: React.OlHTMLAttributes<HTMLOListElement>) => (
    <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
  ),
  code: ({ children }: React.HTMLAttributes<HTMLElement>) => (
    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.9em] text-slate-700 dark:bg-slate-700 dark:text-slate-100">
      {children}
    </code>
  ),
};

const AiAssistantPanel = React.forwardRef<HTMLDivElement, AiAssistantPanelProps>(
  (
    {
      messages,
      input,
      isProcessing,
      error,
      onInputChange,
      onSendMessage,
      onQuickPrompt,
      onClearChat,
      quickPrompts,
      activeProviders,
      selectedProviderId,
      onProviderChange,
    },
    ref
  ) => {
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    return (
      <div
        ref={ref}
        className="app-surface flex h-full flex-col overflow-hidden rounded-xl shadow-sm"
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-blue-50 via-indigo-50 to-slate-100 p-4 pr-12 dark:border-slate-700 dark:from-slate-800 dark:via-slate-900 dark:to-slate-950">
          <div className="flex items-center space-x-2">
            <div className="p-2 bg-blue-100 dark:bg-blue-900/50 rounded-lg">
              <svg
                className="w-5 h-5 text-blue-600 dark:text-blue-400"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                />
              </svg>
            </div>
            <div>
              <h2 className="font-semibold text-slate-800 dark:text-slate-100">
                Asisten Analisis AI
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tanyakan apa saja tentang data anggaran Anda
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2 ml-auto mr-1">
            {activeProviders && activeProviders.length > 0 && (
              <select
                value={selectedProviderId || ''}
                onChange={e => onProviderChange?.(e.target.value ? Number(e.target.value) : null)}
                className="text-xs bg-white/90 border border-slate-200 rounded-lg px-2.5 py-1.5 outline-none text-slate-700 dark:bg-slate-800/90 dark:border-slate-700 dark:text-slate-200 shadow-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent max-w-[150px] sm:max-w-[220px]"
                title="Pilih model AI khusus untuk chat ini (atau kosongkan untuk menggunakan default berdasarkan prioritas)"
              >
                <option value="">Default (Prioritas)</option>
                {activeProviders.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.provider_type === 'openrouter' ? 'OpenRouter' : (p.provider_type ? p.provider_type.charAt(0).toUpperCase() + p.provider_type.slice(1) : '')} / {p.model}
                  </option>
                ))}
              </select>
            )}
            {onClearChat && messages.length > 0 && (
              <button
                onClick={onClearChat}
                className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500 dark:text-slate-500 dark:hover:bg-red-900/20 dark:hover:text-red-400 animate-fade-in"
                title="Hapus percakapan"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>
            )}
          </div>
        </div>

        <div className="app-surface-subtle flex-1 overflow-y-auto p-4 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-4 p-8">
              <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/50 rounded-full flex items-center justify-center mb-2">
                <svg
                  className="w-8 h-8 text-blue-600 dark:text-blue-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
                  />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100">
                  Halo! Ada yang bisa saya bantu?
                </h3>
                <p className="mt-1 mx-auto max-w-xs text-slate-500 dark:text-slate-400">
                  Saya dapat menganalisis data anggaran, membuat ringkasan, atau menjawab pertanyaan
                  spesifik.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 w-full max-w-md mt-4">
                {quickPrompts.map((prompt, idx) => (
                  <button
                    key={idx}
                    onClick={() => onQuickPrompt(prompt)}
                    className="app-surface group flex items-center justify-between rounded-xl px-4 py-3 text-left text-sm text-slate-600 transition-all hover:border-blue-300 hover:text-blue-600 hover:shadow-sm dark:text-slate-300 dark:hover:border-blue-600 dark:hover:text-blue-400"
                  >
                    <span>{prompt}</span>
                    <svg
                      className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 5l7 7-7 7"
                      />
                    </svg>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`${msg.sender === 'assistant' && hasMarkdownTable(msg.content) ? 'max-w-[96%]' : 'max-w-[85%]'} rounded-2xl px-5 py-3.5 shadow-sm ${
                      msg.sender === 'user'
                        ? 'bg-blue-600 dark:bg-blue-700 text-white rounded-br-none'
                        : 'app-surface text-slate-800 dark:text-slate-100 rounded-bl-none'
                    }`}
                  >
                    <div className="max-w-none text-sm [&_a]:text-blue-500 [&_a]:underline [&_a]:cursor-pointer">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                    <div
                      className={`text-[10px] mt-2 flex items-center gap-1.5 ${
                        msg.sender === 'user'
                          ? 'text-blue-100 dark:text-blue-200 justify-end'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {msg.sender === 'assistant' && msg.source && (
                        <>
                          <span className="opacity-50">•</span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                              msg.source === 'direct'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                            }`}
                          >
                            {msg.source === 'direct' ? 'Data langsung' : 'AI'}
                          </span>
                        </>
                      )}
                      {msg.sender === 'assistant' && msg.model && (
                        <>
                          <span className="opacity-50">•</span>
                          <span className="font-mono">{msg.model}</span>
                        </>
                      )}
                      {msg.sender === 'assistant' && msg.responseTime !== undefined && (
                        <>
                          <span className="opacity-50">•</span>
                          <span className="font-mono">{(msg.responseTime / 1000).toFixed(1)}s</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {isProcessing && (
                <div className="flex justify-start">
                  <div className="app-surface flex items-center space-x-2 rounded-2xl rounded-bl-none px-5 py-4 shadow-sm">
                    <div className="w-2 h-2 bg-blue-400 dark:bg-blue-500 rounded-full animate-bounce" />
                    <div
                      className="w-2 h-2 bg-blue-400 dark:bg-blue-500 rounded-full animate-bounce"
                      style={{ animationDelay: '0.2s' }}
                    />
                    <div
                      className="w-2 h-2 bg-blue-400 dark:bg-blue-500 rounded-full animate-bounce"
                      style={{ animationDelay: '0.4s' }}
                    />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </>
          )}
        </div>

        <div className="border-t border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900/90">
          {error && (
            <div className="mb-3 px-4 py-2 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-sm rounded-lg flex items-start border border-red-100 dark:border-red-800">
              <svg
                className="w-4 h-4 mr-2 mt-0.5 flex-shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <span
                dangerouslySetInnerHTML={{
                  __html: error.replace(
                    /\[([^\]]+)\]\(([^)]+)\)/g,
                    '<a href="$2" style="text-decoration:underline;font-weight:600">$1</a>'
                  ),
                }}
              />
            </div>
          )}
          <form onSubmit={onSendMessage} className="relative">
            <input
              type="text"
              value={input}
              onChange={e => onInputChange(e.target.value)}
              placeholder="Ketik pesan Anda..."
              className="app-input w-full rounded-xl py-3.5 pl-4 pr-12 text-slate-700 outline-none transition-all placeholder:text-slate-400 focus:border-transparent focus:ring-2 focus:ring-blue-500 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-blue-600"
              disabled={isProcessing}
            />
            <button
              type="submit"
              disabled={!input.trim() || isProcessing}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-blue-600 dark:bg-blue-700 text-white rounded-lg hover:bg-blue-700 dark:hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                />
              </svg>
            </button>
          </form>
          <p className="mt-3 text-center text-xs text-slate-400 dark:text-slate-500">
            AI dapat membuat kesalahan. Mohon verifikasi informasi penting.
          </p>
        </div>
      </div>
    );
  }
);

AiAssistantPanel.displayName = 'AiAssistantPanel';

export default AiAssistantPanel;
