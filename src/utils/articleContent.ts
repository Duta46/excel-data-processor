import DOMPurify from 'dompurify';

const HTML_TAG_PATTERN = /<\/?[a-z][\s\S]*>/i;
const MEANINGFUL_HTML_PATTERN =
  /<(img|figure|table|hr|iframe|video|audio|ul|ol|li|pre|blockquote)\b/i;
const LEGACY_ARTICLE_UPLOADS_PATTERN = /(["'(])\/article-uploads\//g;
const THEME_BOUND_STYLE_PATTERN =
  /(?:^|;)\s*(?:color|background(?:-color|-image)?|font-family|border(?:-(?:top|right|bottom|left))?-color)\s*:[^;]*/gi;

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderInlineMarkdown(value: string): string {
  return escapeHtml(value)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
    .replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    )
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

function isMarkdownBlockStart(line: string): boolean {
  const trimmed = line.trim();
  return (
    /^#{1,6}\s+/.test(trimmed) ||
    /^>\s?/.test(trimmed) ||
    /^[-*]\s+/.test(trimmed) ||
    /^\d+\.\s+/.test(trimmed) ||
    /^```/.test(trimmed) ||
    /^---+$/.test(trimmed)
  );
}

export function isHtmlArticleContent(content: string | null | undefined): boolean {
  if (!content) return false;
  return HTML_TAG_PATTERN.test(content.trim());
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: string[] = [];

  for (let index = 0; index < lines.length; ) {
    const rawLine = lines[index];
    const trimmedLine = rawLine.trim();

    if (!trimmedLine) {
      index += 1;
      continue;
    }

    if (/^---+$/.test(trimmedLine)) {
      blocks.push('<hr />');
      index += 1;
      continue;
    }

    if (/^```/.test(trimmedLine)) {
      const codeLines: string[] = [];
      index += 1;

      while (index < lines.length && !/^```/.test(lines[index].trim())) {
        codeLines.push(lines[index]);
        index += 1;
      }

      if (index < lines.length && /^```/.test(lines[index].trim())) {
        index += 1;
      }

      blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    const headingMatch = trimmedLine.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^>\s?/.test(trimmedLine)) {
      const quoteLines: string[] = [];

      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quoteLines.push(lines[index].trim().replace(/^>\s?/, ''));
        index += 1;
      }

      blocks.push(
        `<blockquote><p>${quoteLines.map(renderInlineMarkdown).join('<br />')}</p></blockquote>`
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmedLine)) {
      const listItems: string[] = [];

      while (index < lines.length && /^[-*]\s+/.test(lines[index].trim())) {
        listItems.push(lines[index].trim().replace(/^[-*]\s+/, ''));
        index += 1;
      }

      blocks.push(
        `<ul>${listItems.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ul>`
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmedLine)) {
      const listItems: string[] = [];

      while (index < lines.length && /^\d+\.\s+/.test(lines[index].trim())) {
        listItems.push(lines[index].trim().replace(/^\d+\.\s+/, ''));
        index += 1;
      }

      blocks.push(
        `<ol>${listItems.map(item => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</ol>`
      );
      continue;
    }

    const paragraphLines: string[] = [];

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) break;
      if (paragraphLines.length > 0 && isMarkdownBlockStart(line)) break;

      paragraphLines.push(line.trim());
      index += 1;
    }

    blocks.push(`<p>${paragraphLines.map(renderInlineMarkdown).join('<br />')}</p>`);
  }

  return blocks.join('\n');
}

export function sanitizeArticleHtml(html: string): string {
  const sanitized = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['class', 'style', 'target', 'rel'],
  });

  return stripThemeBoundInlineStyles(sanitized);
}

export function stripThemeBoundInlineStyles(html: string): string {
  if (!html) return '';

  if (typeof document === 'undefined') {
    return html.replace(/\sstyle=(["'])(.*?)\1/gi, (match, quote, styleValue) => {
      const nextStyle = String(styleValue)
        .replace(THEME_BOUND_STYLE_PATTERN, '')
        .split(';')
        .map(part => part.trim())
        .filter(Boolean)
        .join('; ');

      return nextStyle ? ` style=${quote}${nextStyle}${quote}` : '';
    });
  }

  const container = document.createElement('div');
  container.innerHTML = html;

  container.querySelectorAll<HTMLElement>('[style]').forEach(element => {
    const nextStyle = element
      .getAttribute('style')!
      .replace(THEME_BOUND_STYLE_PATTERN, '')
      .split(';')
      .map(part => part.trim())
      .filter(Boolean)
      .join('; ');

    if (nextStyle) {
      element.setAttribute('style', nextStyle);
    } else {
      element.removeAttribute('style');
    }
  });

  return container.innerHTML;
}

export function normalizeArticleAssetUrls(content: string): string {
  return content.replace(LEGACY_ARTICLE_UPLOADS_PATTERN, '$1/api/admin/article-uploads/');
}

export function normalizeArticleContentForEditor(content: string | null | undefined): string {
  const normalized = content?.trim() ?? '';
  if (!normalized) return '';
  const html = isHtmlArticleContent(normalized) ? normalized : markdownToHtml(normalized);
  return normalizeArticleAssetUrls(html);
}

export function renderArticleContent(content: string | null | undefined): string {
  const normalized = normalizeArticleContentForEditor(content);
  return normalized ? sanitizeArticleHtml(normalized) : '';
}

export function getFirstArticleImageUrl(content: string | null | undefined): string | null {
  const html = renderArticleContent(content);
  if (!html) return null;

  if (typeof document !== 'undefined') {
    const container = document.createElement('div');
    container.innerHTML = html;
    const image = container.querySelector('img[src]');
    const src = image?.getAttribute('src')?.trim();
    return src || null;
  }

  const match = html.match(/<img\b[^>]*\bsrc=(["'])(.*?)\1/i);
  return match?.[2]?.trim() || null;
}

export function hasMeaningfulArticleContent(content: string | null | undefined): boolean {
  const html = renderArticleContent(content);
  if (!html) return false;

  const plainText = html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|li|blockquote|h[1-6])>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return Boolean(plainText) || MEANINGFUL_HTML_PATTERN.test(html);
}
