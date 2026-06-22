import React, { useRef, useCallback } from 'react';

interface SimpleMarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  height?: number;
}

// Minimal markdown-to-HTML renderer for preview
function renderMarkdown(md: string): string {
  if (!md) return '';
  let html = md
    // Escape HTML
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    // Headings
    .replace(/^### (.+)$/gm, '<h3 class="text-base font-semibold mt-5 mb-1 text-slate-800 dark:text-slate-100">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 class="text-lg font-bold mt-6 mb-2 text-slate-800 dark:text-slate-100">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 class="text-xl font-bold mt-6 mb-3 text-slate-900 dark:text-slate-50">$1</h1>')
    // Bold, italic, code
    .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em class="italic">$1</em>')
    .replace(/`(.+?)`/g, '<code class="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-sm font-mono text-indigo-600 dark:text-indigo-300">$1</code>')
    // Blockquote
    .replace(/^&gt; (.+)$/gm, '<blockquote class="border-l-4 border-indigo-300 pl-4 text-slate-500 italic my-3">$1</blockquote>')
    // Horizontal rule
    .replace(/^---$/gm, '<hr class="my-6 border-slate-200 dark:border-slate-700"/>')
    // Unordered list items
    .replace(/^\* (.+)$/gm, '<li class="ml-5 list-disc my-0.5">$1</li>')
    .replace(/^- (.+)$/gm, '<li class="ml-5 list-disc my-0.5">$1</li>')
    // Ordered list items
    .replace(/^\d+\. (.+)$/gm, '<li class="ml-5 list-decimal my-0.5">$1</li>')
    // Links
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" class="text-indigo-600 dark:text-indigo-400 underline hover:opacity-80" target="_blank" rel="noopener noreferrer">$1</a>')
    // Images
    .replace(/!\[(.+?)\]\((.+?)\)/g, '<img src="$2" alt="$1" class="my-4 max-w-full rounded-lg shadow" />')
    // Paragraphs — wrap blocks separated by blank lines
    .replace(/\n{2,}/g, '\n\n');

  // Wrap consecutive li elements in ul/ol
  html = html.replace(/(<li[^>]*>.*?<\/li>\n?)+/g, (block) => {
    return `<ul class="my-3 space-y-0.5">${block}</ul>`;
  });

  // Wrap plain text lines in <p>
  const lines = html.split('\n');
  const result: string[] = [];
  let inBlock = false;
  for (const line of lines) {
    if (!line.trim()) { inBlock = false; result.push(''); continue; }
    if (/^<(h[1-6]|ul|ol|li|hr|blockquote|img)/.test(line)) {
      inBlock = false;
      result.push(line);
    } else if (!inBlock) {
      inBlock = true;
      result.push(`<p class="my-2 leading-relaxed text-slate-700 dark:text-slate-300">${line}`);
    } else {
      result[result.length - 1] += ' ' + line;
    }
  }
  // Close unclosed <p>
  return result.map(l => (l.startsWith('<p ') && !l.includes('</p>') ? l + '</p>' : l)).join('\n');
}

type InsertType =
  | 'bold' | 'italic' | 'h1' | 'h2' | 'h3'
  | 'ul' | 'ol' | 'blockquote' | 'code' | 'link' | 'hr';

interface ToolbarButton {
  icon: React.ReactNode;
  title: string;
  action: InsertType;
}

const TOOLBAR: ToolbarButton[] = [
  {
    icon: <strong className="text-xs">B</strong>,
    title: 'Bold',
    action: 'bold',
  },
  {
    icon: <em className="text-xs">I</em>,
    title: 'Italic',
    action: 'italic',
  },
  {
    icon: <span className="text-xs font-bold">H1</span>,
    title: 'Heading 1',
    action: 'h1',
  },
  {
    icon: <span className="text-xs font-bold">H2</span>,
    title: 'Heading 2',
    action: 'h2',
  },
  {
    icon: <span className="text-xs font-bold">H3</span>,
    title: 'Heading 3',
    action: 'h3',
  },
  {
    icon: (
      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h8m-8 6h16" />
      </svg>
    ),
    title: 'Unordered List',
    action: 'ul',
  },
  {
    icon: (
      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
      </svg>
    ),
    title: 'Ordered List',
    action: 'ol',
  },
  {
    icon: (
      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
      </svg>
    ),
    title: 'Blockquote',
    action: 'blockquote',
  },
  {
    icon: <code className="text-xs">{`</>`}</code>,
    title: 'Inline Code',
    action: 'code',
  },
  {
    icon: (
      <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
      </svg>
    ),
    title: 'Link',
    action: 'link',
  },
  {
    icon: <span className="text-xs">—</span>,
    title: 'Horizontal Rule',
    action: 'hr',
  },
];

const SimpleMarkdownEditor: React.FC<SimpleMarkdownEditorProps> = ({
  value,
  onChange,
  height = 480,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeView, setActiveView] = React.useState<'split' | 'write' | 'preview'>('split');

  const insertText = useCallback((action: InsertType) => {
    const ta = textareaRef.current;
    if (!ta) return;

    const val = value || '';
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = val.slice(start, end);
    const before = val.slice(0, start);
    const after = val.slice(end);

    let insert = '';
    let cursorOffset = 0;

    switch (action) {
      case 'bold':
        insert = `**${selected || 'teks tebal'}**`;
        cursorOffset = selected ? insert.length : 2;
        break;
      case 'italic':
        insert = `*${selected || 'teks miring'}*`;
        cursorOffset = selected ? insert.length : 1;
        break;
      case 'h1':
        insert = `\n# ${selected || 'Heading 1'}\n`;
        cursorOffset = insert.length;
        break;
      case 'h2':
        insert = `\n## ${selected || 'Heading 2'}\n`;
        cursorOffset = insert.length;
        break;
      case 'h3':
        insert = `\n### ${selected || 'Heading 3'}\n`;
        cursorOffset = insert.length;
        break;
      case 'ul':
        insert = `\n- ${selected || 'Item pertama'}\n- Item kedua\n- Item ketiga\n`;
        cursorOffset = insert.length;
        break;
      case 'ol':
        insert = `\n1. ${selected || 'Item pertama'}\n2. Item kedua\n3. Item ketiga\n`;
        cursorOffset = insert.length;
        break;
      case 'blockquote':
        insert = `\n> ${selected || 'Kutipan teks di sini'}\n`;
        cursorOffset = insert.length;
        break;
      case 'code':
        insert = `\`${selected || 'kode'}\``;
        cursorOffset = selected ? insert.length : 1;
        break;
      case 'link':
        insert = `[${selected || 'teks link'}](https://url-disini.com)`;
        cursorOffset = selected ? insert.length : insert.length - 1;
        break;
      case 'hr':
        insert = `\n\n---\n\n`;
        cursorOffset = insert.length;
        break;
    }

    const newValue = before + insert + after;
    onChange(newValue);

    requestAnimationFrame(() => {
      ta.focus();
      const newPos = start + cursorOffset;
      ta.setSelectionRange(newPos, newPos);
    });
  }, [value, onChange]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Tab inserts 2 spaces
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const val = value || '';
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const newValue = val.slice(0, start) + '  ' + val.slice(end);
      onChange(newValue);
      requestAnimationFrame(() => {
        ta.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  const showEditor = activeView !== 'preview';
  const showPreview = activeView !== 'write';

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-2 py-1.5 dark:border-slate-700 dark:bg-slate-800/60">
        {TOOLBAR.map((btn) => (
          <button
            key={btn.action}
            type="button"
            title={btn.title}
            onClick={() => insertText(btn.action)}
            className="flex h-7 w-7 items-center justify-center rounded text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-slate-100"
          >
            {btn.icon}
          </button>
        ))}

        {/* Divider */}
        <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />

        {/* View toggle */}
        <div className="ml-auto flex rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
          {(['write', 'split', 'preview'] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setActiveView(v)}
              className={`px-2.5 py-1 text-xs font-medium capitalize transition-colors first:rounded-l-lg last:rounded-r-lg ${
                activeView === v
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {v === 'write' ? 'Tulis' : v === 'split' ? 'Split' : 'Preview'}
            </button>
          ))}
        </div>
      </div>

      {/* Editor + Preview panes */}
      <div className="flex" style={{ height }}>
        {/* Write pane */}
        {showEditor && (
          <div className={`flex flex-col ${showPreview ? 'w-1/2 border-r border-slate-200 dark:border-slate-700' : 'w-full'}`}>
            <div className="border-b border-slate-100 px-3 py-1 dark:border-slate-800">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Markdown</span>
            </div>
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Tulis konten artikel dalam format Markdown...

# Judul Besar
## Sub Judul

Paragraf biasa dengan **teks tebal** dan *teks miring*.

- Item satu
- Item dua

> Kutipan penting di sini"
              className="flex-1 resize-none bg-transparent p-4 font-mono text-sm leading-relaxed text-slate-800 placeholder-slate-300 focus:outline-none dark:text-slate-200 dark:placeholder-slate-700"
              spellCheck={false}
            />
          </div>
        )}

        {/* Preview pane */}
        {showPreview && (
          <div className={`flex flex-col overflow-hidden ${showEditor ? 'w-1/2' : 'w-full'}`}>
            <div className="border-b border-slate-100 px-3 py-1 dark:border-slate-800">
              <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Preview</span>
            </div>
            <div
              className="flex-1 overflow-y-auto p-4 text-sm"
              dangerouslySetInnerHTML={{ __html: value ? renderMarkdown(value) : '<p class="text-slate-300 dark:text-slate-600 italic">Preview akan muncul di sini...</p>' }}
            />
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5 dark:border-slate-800">
        <span className="text-[11px] text-slate-400">
          {(value || '').length} karakter · {(value || '').split('\n').length} baris
        </span>
        <span className="text-[11px] text-slate-400">Mendukung Markdown</span>
      </div>
    </div>
  );
};

export { renderMarkdown };
export default SimpleMarkdownEditor;
