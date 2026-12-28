// Configura markdown-it con la sintaxis de Obsidian ([[enlaces]], ![[incrustaciones]],
// ==resaltado==, #etiquetas, casillas, callouts, Mermaid) y soporte opcional de HTML sanitizado
import { colorAtStart } from './textColor';
import { highlightColor } from './highlightColors';
import markdownIt from 'markdown-it';
import { parseNote } from './frontmatter';
import { attachmentUrl, isImage, parseSize } from './attachments';
import { isResolved, parseWikilink, resolveWikilink, wikilinkLabel } from './wikilinks';
import { embedSection, getEmbedContent } from './noteEmbeds';
import { MERMAID_ENABLED, cachedDiagram, currentDiagramTheme } from './mermaidDiagrams';
import { t } from './i18n';
import { fileName } from './paths';
import { youtubeId } from './youtube';
import {
  createHtmlScanState,
  expandInlineMarkdownInHtml,
  sanitizeHtmlToFragment,
  scanHtmlLine,
} from './htmlBlocks';

const HTML_BLOCK_NAMES = [
  'address',
  'article',
  'aside',
  'base',
  'basefont',
  'blockquote',
  'body',
  'caption',
  'center',
  'col',
  'colgroup',
  'dd',
  'details',
  'dialog',
  'dir',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'frame',
  'frameset',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'head',
  'header',
  'hr',
  'html',
  'iframe',
  'legend',
  'li',
  'link',
  'main',
  'menu',
  'menuitem',
  'nav',
  'noframes',
  'ol',
  'optgroup',
  'option',
  'p',
  'param',
  'search',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'title',
  'tr',
  'track',
  'ul',
];

const HTML_TYPE6_OPEN = new RegExp(`^</?(${HTML_BLOCK_NAMES.join('|')})(?=(\\s|/?>|$))`, 'i');
const HTML_TYPE1_5_OPEN = /^<(?:(?:pre|script|style|textarea)(?=(\s|>|$))|!--|\?|![A-Z]|!\[CDATA\[)/i;
const HTML_TAG_ONLY_LINE = /^<(?:[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:[^"'=<>`\s]+|'[^']*'|"[^"]*"))?)*\s*\/?|\/[A-Za-z][A-Za-z0-9-]*\s*)>\s*$/;

const TABLE_VIEW_LINE = /^<!--\s*table-view:(.*)-->\s*$/;

const COPY_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

const svg = (body: string) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const CALLOUT_ICONS: Record<string, string> = {
  note: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  abstract: svg(
    '<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  ),
  info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
  todo: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  tip: svg(
    '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  ),
  success: svg('<polyline points="20 6 9 17 4 12"/>'),
  question: svg(
    '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  ),
  warning: svg(
    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  ),
  failure: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  danger: svg('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'),
  bug: svg(
    '<path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/>',
  ),
  example: svg(
    '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
  ),
  quote: svg(
    '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>',
  ),
};

const CALLOUT_FOLD_ICON = svg('<polyline points="9 18 15 12 9 6"/>');

const CALLOUT_ALIASES: Record<string, string> = {
  summary: 'abstract',
  tldr: 'abstract',
  hint: 'tip',
  important: 'tip',
  check: 'success',
  done: 'success',
  help: 'question',
  faq: 'question',
  caution: 'warning',
  attention: 'warning',
  fail: 'failure',
  missing: 'failure',
  error: 'danger',
  cite: 'quote',
};

type CalloutMeta = { type: string; title: string; fold: '' | '+' | '-' };

interface TrustedSlots {
  nonce: string;
  items: string[];
}

function makeNonce(): string {
  const arr = new Uint32Array(2);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => n.toString(16).padStart(8, '0')).join('');
}

function trustSlot(env: unknown, html: string): string {
  const slots = (env as { trustedSlots?: TrustedSlots } | undefined)?.trustedSlots;
  if (!slots) return html;
  const idx = slots.items.push(html) - 1;
  return `<span data-obs-slot="${slots.nonce}:${idx}"></span>`;
}

const INLINE_TAG = /^#([\p{L}\p{N}_\-/]*[\p{L}_\-/][\p{L}\p{N}_\-/]*)/u;
const MAX_EMBED_DEPTH = 4;

const embedTarget = (meta: unknown) => String((meta as { inner?: string } | null)?.inner ?? '');
const embedYoutube = (meta: unknown) => (meta as { youtube?: string } | null)?.youtube;
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

function createMarkdown(html: boolean, breaks = true) {
  const md = markdownIt({
    html,
    linkify: true,
    breaks,
  });

  // Comentario `<!-- table-view: … -->` que guarda el orden y el filtro de una tabla
  md.block.ruler.before(
    'html_block',
    'table_view_comment',
    (state, startLine, _endLine, silent) => {
      const start = state.bMarks[startLine] + state.tShift[startLine];
      const line = state.src.slice(start, state.eMarks[startLine]);
      const m = TABLE_VIEW_LINE.exec(line);
      if (!m) return false;
      if (!silent) {
        state.push('table_view', '', 0).meta = { json: m[1].trim() };
        state.line = startLine + 1;
      }
      return true;
    },
    { alt: ['paragraph'] },
  );

  // En CommonMark los bloques HTML tipo 6/7 (<p>, <div>, <table>...) solo terminan en una línea
  // en blanco, lo que traga el Markdown que viene justo debajo sin línea en blanco. Aquí cerramos
  // el bloque en cuanto las etiquetas abiertas vuelven a quedar equilibradas
  if (html) {
    md.block.ruler.before(
      'html_block',
      'html_block_balanced',
      (state, startLine, endLine, silent) => {
        if (!state.md.options.html) return false;
        if (state.sCount[startLine] - state.blkIndent >= 4) return false;
        const start = state.bMarks[startLine] + state.tShift[startLine];
        if (state.src.charCodeAt(start) !== 60 /* < */) return false;
        const firstLine = state.src.slice(start, state.eMarks[startLine]);
        if (HTML_TYPE1_5_OPEN.test(firstLine)) return false;

        const isType6 = HTML_TYPE6_OPEN.test(firstLine);
        const isType7 = !isType6 && HTML_TAG_ONLY_LINE.test(firstLine);
        if (!isType6 && !isType7) return false;
        if (silent) return isType6;

        let nextLine = startLine;
        const startsClosing = /^<\//.test(firstLine);
        if (startsClosing) {
          nextLine = startLine + 1;
          while (nextLine < endLine) {
            if (state.sCount[nextLine] < state.blkIndent || state.isEmpty(nextLine)) break;
            const pos = state.bMarks[nextLine] + state.tShift[nextLine];
            if (state.src.charCodeAt(pos) !== 60 /* < */) break;
            nextLine++;
          }
        } else {
          const scan = createHtmlScanState();
          while (nextLine < endLine) {
            if (nextLine > startLine && (state.sCount[nextLine] < state.blkIndent || state.isEmpty(nextLine))) break;
            const pos = state.bMarks[nextLine] + state.tShift[nextLine];
            const line = state.src.slice(pos, state.eMarks[nextLine]);
            scanHtmlLine(scan, line);
            nextLine++;
            if (!scan.inComment && !scan.inTag && scan.sawOpen && scan.depth <= 0) break;
          }
        }

        state.line = nextLine;
        const token = state.push('html_block', '', 0);
        token.map = [startLine, nextLine];
        token.content = state.getLines(startLine, nextLine, state.blkIndent, true);
        return true;
      },
      { alt: ['paragraph', 'reference', 'blockquote'] },
    );
  }

  md.core.ruler.after('block', 'table_view_attr', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length - 1; i++) {
      if (tokens[i].type === 'table_view' && tokens[i + 1].type === 'table_open')
        tokens[i + 1].attrSet('data-table-view', String(tokens[i].meta?.json ?? ''));
    }
  });

  md.renderer.rules.table_view = () => '';

  md.core.ruler.push('source_line', (state) => {
    if (Array.isArray(state.env?.embedStack)) return;
    for (const token of state.tokens) {
      if (token.map && token.nesting !== -1 && token.type !== 'inline') token.attrSet('data-line', String(token.map[0]));
    }
  });

  md.inline.ruler.before('html_inline', 'text_color', (state, silent) => {
    const start = state.pos;
    if (!state.src.startsWith('<span style="color: ', start)) return false;
    const match = colorAtStart.exec(state.src.slice(start, state.posMax));
    if (!match) return false;
    const end = start + match[0].length;
    if (!silent) {
      state.push('color_open', 'span', 1).attrSet('style', 'color: ' + match[1] + ';');
      const max = state.posMax;
      state.posMax = end - '</span>'.length;
      state.pos = state.posMax - match[2].length;
      state.md.inline.tokenize(state);
      state.posMax = max;
      state.push('color_close', 'span', -1);
    }
    state.pos = end;
    return true;
  });

  // Resaltado al estilo Obsidian: ==texto== → <mark>
  md.inline.ruler.before('emphasis', 'mark', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '==') return false;
    const end = state.src.indexOf('==', start + 2);
    if (end < 0 || end === start + 2 || end + 2 > state.posMax) return false;
    if (!silent) {
      const color = highlightColor(state.src.slice(start + 2, start + 4), end - start - 2);
      const mark = state.push('mark_open', 'mark', 1);
      if (color) mark.attrSet('class', 'highlight-' + color);
      const max = state.posMax;
      state.pos = start + (color ? 4 : 2);
      state.posMax = end;
      state.md.inline.tokenize(state);
      state.posMax = max;
      state.push('mark_close', 'mark', -1);
    }
    state.pos = end + 2;
    return true;
  });

  // Etiquetas en línea al estilo Obsidian: #etiqueta
  md.inline.ruler.before('emphasis', 'tag', (state, silent) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x23 /* # */) return false;
    if (start > 0 && !/\s/.test(state.src[start - 1])) return false;
    const m = INLINE_TAG.exec(state.src.slice(start, state.posMax));
    if (!m) return false;
    if (!silent) {
      const open = state.push('tag_open', 'a', 1);
      open.attrSet('href', '#');
      open.attrSet('class', 'tag');
      open.attrSet('data-tag', m[1]);
      state.push('text', '', 0).content = m[0];
      state.push('tag_close', 'a', -1);
    }
    state.pos = start + m[0].length;
    return true;
  });

  function pushWikilink(state: typeof md.inline.State.prototype, inner: string) {
    const notePath = String(state.env.notePath ?? '');
    const open = state.push('wikilink_open', 'a', 1);
    open.attrSet('href', '#');
    open.attrSet('class', isResolved(inner, notePath) ? 'wikilink' : 'wikilink is-unresolved');
    open.attrSet('data-href', inner);
    state.push('text', '', 0).content = wikilinkLabel(inner);
    state.push('wikilink_close', 'a', -1);
  }

  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== '[[') return false;
    const end = state.src.indexOf(']]', start + 2);
    if (end < 0 || end + 2 > state.posMax) return false;
    const inner = state.src.slice(start + 2, end);
    if (!inner.trim() || inner.includes('\n') || inner.includes('[')) return false;
    if (!silent) pushWikilink(state, inner);
    state.pos = end + 2;
    return true;
  });

  md.inline.ruler.before('image', 'embed', (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 3) !== '![[') return false;
    const end = state.src.indexOf(']]', start + 3);
    if (end < 0 || end + 2 > state.posMax) return false;
    const inner = state.src.slice(start + 3, end);
    if (!inner || inner.includes('\n')) return false;
    if (!silent) {
      const [target] = inner.split('|');
      const videoId = youtubeId(target);
      if (videoId) {
        state.push('note_embed', '', 0).meta = { inner, youtube: videoId };
      } else if (isImage(target.split('#')[0].trim())) {
        const token = state.push('image', 'img', 0);
        token.attrs = [['src', target.trim()]];
        token.content = inner.includes('|') ? inner : fileName(target.trim());
        token.children = [];
      } else {
        state.push('note_embed', '', 0).meta = { inner };
      }
    }
    state.pos = end + 2;
    return true;
  });

  const renderWikilink = (inner: string, notePath: string) =>
    `<a href="#" class="${isResolved(inner, notePath) ? 'wikilink' : 'wikilink is-unresolved'}"` +
    ` data-href="${md.utils.escapeHtml(inner)}">${md.utils.escapeHtml(wikilinkLabel(inner))}</a>`;

  md.renderer.rules.note_embed = (tokens, idx, _options, env) => {
    const videoId = embedYoutube(tokens[idx].meta);
    if (videoId)
      return `<a href="${watchUrl(videoId)}" target="_blank" rel="noopener noreferrer">YouTube</a>`;
    return renderWikilink(embedTarget(tokens[idx].meta), String(env?.notePath ?? ''));
  };

  md.core.ruler.after('inline', 'note_embed_block', (state) => {
    const tokens = state.tokens;
    for (let i = tokens.length - 3; i >= 0; i--) {
      if (tokens[i].type !== 'paragraph_open' || tokens[i + 2]?.type !== 'paragraph_close') continue;
      const children = tokens[i + 1].children ?? [];
      const embeds = children.filter((t) => t.type === 'note_embed');
      const onlyEmbeds = children.every(
        (t) => t.type === 'note_embed' || t.type === 'softbreak' || (t.type === 'text' && !t.content.trim()),
      );
      if (!embeds.length || !onlyEmbeds) continue;
      tokens.splice(
        i,
        3,
        ...embeds.map((t) => {
          const block = new state.Token('note_embed_block', 'div', 0);
          block.block = true;
          block.meta = t.meta;
          return block;
        }),
      );
    }
  });

  const TASK = /^\[([ xX])\](?=\s|$)\s?/;

  md.core.ruler.after('inline', 'task_list', (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i];
      if (inline.type !== 'inline' || tokens[i - 1].type !== 'paragraph_open') continue;
      const item = tokens[i - 2];
      if (item.type !== 'list_item_open') continue;
      const first = inline.children?.[0];
      const m = first?.type === 'text' ? TASK.exec(first.content) : null;
      if (!first || !m) continue;

      first.content = first.content.slice(m[0].length);
      const box = new state.Token('task_checkbox', 'input', 0);
      box.meta = { checked: m[1] !== ' ', line: inline.map?.[0] ?? item.map?.[0] };
      inline.children!.unshift(box);
      item.attrJoin('class', m[1] === ' ' ? 'task-list-item' : 'task-list-item is-checked');
      if (m[1] !== ' ') item.attrSet('data-task', m[1]);

      for (let j = i - 3, depth = 0; j >= 0; j--) {
        const type = tokens[j].type;
        if (type === 'bullet_list_close' || type === 'ordered_list_close') depth++;
        else if (type === 'bullet_list_open' || type === 'ordered_list_open') {
          if (depth-- === 0) {
            if (!/contains-task-list/.test(String(tokens[j].attrGet('class') ?? '')))
              tokens[j].attrJoin('class', 'contains-task-list');
            break;
          }
        }
      }
    }
  });

  md.renderer.rules.task_checkbox = (tokens, idx, _options, env) => {
    const { checked, line } = tokens[idx].meta as { checked: boolean; line?: number };
    const editable = line !== undefined && !Array.isArray(env?.embedStack);
    const htmlBox =
      '<input type="checkbox" class="task-list-item-checkbox"' +
      (editable ? ` data-line="${line}"` : ' disabled') +
      (checked ? ' checked' : '') +
      '>';
    return trustSlot(env, htmlBox);
  };

  md.renderer.rules.note_embed_block = (tokens, idx, _options, env) => {
    const inner = embedTarget(tokens[idx].meta);
    const notePath = String(env?.notePath ?? '');

    const videoId = embedYoutube(tokens[idx].meta);
    if (videoId) {
      if (!env?.youtube) {
        return `<div class="youtube-embed is-off"><a href="${watchUrl(videoId)}" target="_blank" rel="noopener noreferrer">${md.utils.escapeHtml(t('embed.youtubeOff'))}</a></div>\n`;
      }
      const frame =
        `<div class="youtube-embed"><iframe src="https://www.youtube-nocookie.com/embed/${videoId}"` +
        ' title="YouTube" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"' +
        ' allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"' +
        ' allowfullscreen></iframe></div>\n';
      return trustSlot(env, frame);
    }

    const stack: string[] = Array.isArray(env?.embedStack) ? env.embedStack : [notePath];
    const { target, heading } = parseWikilink(inner);
    const path = resolveWikilink(target, notePath);
    const link = renderWikilink(inner, notePath);
    if (!path || !/\.md$/i.test(path)) return `<p>${link}</p>\n`;
    if ((stack.includes(path) && !heading) || stack.length > MAX_EMBED_DEPTH) return `<p>${link}</p>\n`;

    const title = `<div class="internal-embed-title">${link}</div>`;
    const content = getEmbedContent(path);
    let innerHtml: string;
    if (content === undefined) {
      innerHtml = `<div class="internal-embed-status">${md.utils.escapeHtml(t('common.loading'))}</div>`;
    } else if (content === null) {
      innerHtml = `<div class="internal-embed-status">${md.utils.escapeHtml(t('embed.loadError'))}</div>`;
    } else {
      const section = embedSection(parseNote(content).body, heading);
      innerHtml =
        section === null
          ? `<div class="internal-embed-status">${md.utils.escapeHtml(t('embed.headingNotFound', { heading }))}</div>`
          : md.render(section, { ...env, notePath: path, embedStack: [...stack, path] });
    }
    return (
      `<div class="internal-embed">${title}` +
      `<div class="internal-embed-content" data-embed-path="${md.utils.escapeHtml(path)}">${innerHtml}</div></div>\n`
    );
  };

  md.renderer.rules.image = (tokens, idx, _options, env) => {
    const token = tokens[idx];
    const { text, width, height } = parseSize(token.content);
    const src = attachmentUrl(String(token.attrGet('src') ?? ''), String(env?.notePath ?? ''));
    const title = token.attrGet('title');
    return (
      `<img src="${md.utils.escapeHtml(src)}" alt="${md.utils.escapeHtml(text)}"` +
      (title ? ` title="${md.utils.escapeHtml(String(title))}"` : '') +
      (width ? ` width="${width}"` : '') +
      (height ? ` height="${height}"` : '') +
      ' loading="lazy">'
    );
  };

  md.core.ruler.before('inline', 'callout', (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'blockquote_open') continue;
      const inline = tokens[i + 2];
      if (tokens[i + 1]?.type !== 'paragraph_open' || inline?.type !== 'inline') continue;
      const m = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)/.exec(inline.content);
      if (!m) continue;

      const raw = m[1].toLowerCase();
      const type = CALLOUT_ALIASES[raw] ?? raw;
      const title = m[3].trim() || raw.charAt(0).toUpperCase() + raw.slice(1);
      const fold = m[2] === '+' || m[2] === '-' ? m[2] : '';
      tokens[i].meta = { callout: { type, title, fold } };

      let depth = 0;
      for (let j = i; j < tokens.length; j++) {
        if (tokens[j].type === 'blockquote_open') depth++;
        else if (tokens[j].type === 'blockquote_close' && --depth === 0) {
          tokens[j].meta = { callout: true, fold: fold !== '' };
          break;
        }
      }

      const nl = inline.content.indexOf('\n');
      if (nl < 0) tokens.splice(i + 1, 3);
      else inline.content = inline.content.slice(nl + 1);
    }
  });

  md.renderer.rules.blockquote_open = (tokens, idx, options, env, self) => {
    const callout = (tokens[idx].meta as { callout?: CalloutMeta } | null)?.callout;
    if (!callout) return self.renderToken(tokens, idx, options);
    const icon = CALLOUT_ICONS[callout.type]
      ? `<span class="callout-icon">${trustSlot(env, CALLOUT_ICONS[callout.type])}</span>`
      : '<span class="callout-icon is-custom" aria-hidden="true"></span>';
    const type = md.utils.escapeHtml(callout.type);
    const title = md.renderInline(callout.title, env);
    if (callout.fold) {
      const open = callout.fold === '+' ? ' open' : '';
      return (
        `<details class="callout is-foldable" data-callout="${type}"${open}>` +
        `<summary class="callout-title"><span class="callout-fold">${trustSlot(env, CALLOUT_FOLD_ICON)}</span>` +
        `${icon}` +
        `<span class="callout-title-inner">${title}</span></summary>` +
        '<div class="callout-content">'
      );
    }
    return (
      `<div class="callout" data-callout="${type}">` +
      `<div class="callout-title">${icon}` +
      `<span class="callout-title-inner">${title}</span></div>` +
      '<div class="callout-content">'
    );
  };

  md.renderer.rules.blockquote_close = (tokens, idx, options, _env, self) => {
    const meta = tokens[idx].meta as { callout?: boolean; fold?: boolean } | null;
    if (!meta?.callout) return self.renderToken(tokens, idx, options);
    return meta.fold ? '</div></details>\n' : '</div></div>\n';
  };

  function renderMermaidFence(source: string, env: unknown) {
    const rendered = cachedDiagram(source, currentDiagramTheme());
    const attr = `data-source="${md.utils.escapeHtml(source)}"`;
    if (rendered) return `<div class="mermaid-diagram is-rendered" ${attr}>${trustSlot(env, rendered)}</div>\n`;
    return `<div class="mermaid-diagram" ${attr}><pre><code>${md.utils.escapeHtml(source)}</code></pre></div>\n`;
  }

  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const lang = tokens[idx].info.trim().split(/\s+/)[0];
    if (MERMAID_ENABLED && lang.toLowerCase() === 'mermaid') return renderMermaidFence(tokens[idx].content, env);
    const label = lang ? `<span class="code-block-lang">${md.utils.escapeHtml(lang)}</span>` : '<span></span>';
    const copy = md.utils.escapeHtml(t('common.copy'));
    const btn = `<button type="button" class="code-block-copy" title="${copy}" aria-label="${copy}">${COPY_ICON}</button>`;
    return (
      '<div class="code-block">' +
      `<div class="code-block-header">${label}${trustSlot(env, btn)}</div>` +
      defaultFence(tokens, idx, options, env, self) +
      '</div>'
    );
  };

  return md;
}

const mdPlain = createMarkdown(false, true);
const mdHtml = createMarkdown(true, true);
const mdInlineNoBreaks = createMarkdown(false, false);

// Dentro de un bloque HTML completo, procesa el Markdown en línea sin añadir <br> por saltos de línea
mdHtml.renderer.rules.html_block = (tokens, idx, _options, env) =>
  expandInlineMarkdownInHtml(tokens[idx].content, (text) => mdInlineNoBreaks.renderInline(text, env));

function restoreTrustedSlots(fragment: DocumentFragment, slots: TrustedSlots): void {
  if (!slots.items.length) return;
  const prefix = `${slots.nonce}:`;
  fragment.querySelectorAll<HTMLElement>('span[data-obs-slot]').forEach((el) => {
    const val = el.getAttribute('data-obs-slot') ?? '';
    if (!val.startsWith(prefix)) return;
    const idx = Number(val.slice(prefix.length));
    const raw = slots.items[idx];
    if (typeof raw !== 'string') return;
    const tpl = document.createElement('template');
    tpl.innerHTML = raw;
    el.replaceWith(tpl.content);
  });
}

// Renderiza una nota completa para la vista de lectura (con HTML sanitizado solo si `renderHtml` está activo)
export function renderNoteHtml(
  markdownContent: string,
  { notePath, youtube, renderHtml }: { notePath: string; youtube: boolean; renderHtml: boolean },
): string {
  if (!renderHtml) return mdPlain.render(markdownContent, { notePath, youtube });
  const trustedSlots: TrustedSlots = { nonce: makeNonce(), items: [] };
  const raw = mdHtml.render(markdownContent, { notePath, youtube, trustedSlots });
  const fragment = sanitizeHtmlToFragment(raw, notePath, true);
  restoreTrustedSlots(fragment, trustedSlots);
  const host = document.createElement('div');
  host.appendChild(fragment);
  return host.innerHTML;
}

// Renderiza un bloque HTML (o una mezcla de HTML + Markdown) a un fragmento DOM sanitizado para
// la vista previa en vivo de CodeMirror
export function renderHtmlSnippetFragment(source: string, notePath: string, inline = false): DocumentFragment {
  const trustedSlots: TrustedSlots = { nonce: makeNonce(), items: [] };
  const raw = inline
    ? mdHtml.renderInline(source, { notePath, youtube: false, trustedSlots })
    : mdHtml.render(source, { notePath, youtube: false, trustedSlots });
  const fragment = sanitizeHtmlToFragment(raw, notePath, true);
  restoreTrustedSlots(fragment, trustedSlots);
  return fragment;
}
