// Soporte para bloques y etiquetas HTML embebidas en las notas:
// - Escáner de balance de etiquetas HTML para no romper bloques sin líneas en blanco internas ni mezclas con Markdown
// - Sanitización estricta con DOMPurify (permitiendo <p>, <a>, <img> y etiquetas/atributos seguros)
// - Resolución de rutas relativas de imágenes del vault y manejo de clics en enlaces <a>
import type { MouseEvent as ReactMouseEvent } from 'react';
import DOMPurify from 'dompurify';
import { attachmentUrl } from './attachments';
import { followWikilink, resolveWikilink, scrollToHeading } from './wikilinks';
import { useStore } from './store';

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const SKIP_INLINE_MD_TAGS = new Set(['pre', 'code', 'script', 'style', 'textarea', 'svg']);

const ALLOWED_HTML_TAGS = [
  'p',
  'a',
  'img',
  'div',
  'span',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'ins',
  'mark',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'blockquote',
  'pre',
  'code',
  'kbd',
  'samp',
  'var',
  'sub',
  'sup',
  'small',
  'big',
  'center',
  'abbr',
  'cite',
  'q',
  'time',
  'wbr',
  'details',
  'summary',
  'figure',
  'figcaption',
  'picture',
  'source',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'col',
  'colgroup',
  'caption',
];

const BASE_ALLOWED_ATTR = [
  'align',
  'valign',
  'href',
  'src',
  'alt',
  'title',
  'target',
  'rel',
  'width',
  'height',
  'id',
  'class',
  'style',
  'colspan',
  'rowspan',
  'border',
  'cellpadding',
  'cellspacing',
  'open',
  'start',
  'type',
  'reversed',
  'dir',
  'lang',
  'loading',
  'srcset',
  'sizes',
  'media',
];

const NOTE_DATA_ATTR = [
  'data-line',
  'data-table-view',
  'data-href',
  'data-tag',
  'data-embed-path',
  'data-callout',
  'data-source',
  'data-task',
  'data-obs-slot',
];

export const isExternalUrl = (url: string) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url);
const isHttpUrl = (url: string) => /^https?:/i.test(url) || url.startsWith('//');

const safeDecode = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

export interface HtmlScanState {
  depth: number;
  sawOpen: boolean;
  inComment: boolean;
  inTag: boolean;
  tagClosing: boolean;
  tagName: string;
  readingName: boolean;
  quote: '' | '"' | "'";
  lastNonSpace: string;
}

export function createHtmlScanState(initialDepth = 0): HtmlScanState {
  return {
    depth: initialDepth,
    sawOpen: false,
    inComment: false,
    inTag: false,
    tagClosing: false,
    tagName: '',
    readingName: false,
    quote: '',
    lastNonSpace: '',
  };
}

// Escanea una línea actualizando el estado de apertura/cierre de etiquetas HTML.
// Respeta comentarios <!-- ... -->, comillas con '>' dentro y etiquetas multilínea
export function scanHtmlLine(state: HtmlScanState, line: string): void {
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (state.inComment) {
      if (ch === '-' && line.slice(i, i + 3) === '-->') {
        state.inComment = false;
        i += 2;
      }
      continue;
    }
    if (state.inTag) {
      if (state.quote) {
        if (ch === state.quote) state.quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        state.quote = ch;
        state.readingName = false;
        state.lastNonSpace = ch;
        continue;
      }
      if (state.readingName) {
        if (/[a-zA-Z0-9-]/.test(ch)) {
          state.tagName += ch;
          continue;
        }
        state.readingName = false;
      }
      if (ch === '>') {
        const name = state.tagName.toLowerCase();
        const selfClosing = state.lastNonSpace === '/';
        if (name && !VOID_TAGS.has(name)) {
          if (state.tagClosing) {
            state.depth--;
          } else if (!selfClosing) {
            state.depth++;
            state.sawOpen = true;
          } else {
            state.sawOpen = true;
          }
        } else if (name) {
          state.sawOpen = true;
        }
        state.inTag = false;
        state.tagClosing = false;
        state.tagName = '';
        state.readingName = false;
        state.lastNonSpace = '';
        continue;
      }
      if (!/\s/.test(ch)) state.lastNonSpace = ch;
      continue;
    }

    if (ch === '<') {
      if (line.slice(i, i + 4) === '<!--') {
        state.inComment = true;
        i += 3;
        continue;
      }
      const next = line[i + 1] ?? '';
      if (next === '/' && /[a-zA-Z]/.test(line[i + 2] ?? '')) {
        state.inTag = true;
        state.tagClosing = true;
        state.tagName = '';
        state.readingName = true;
        state.lastNonSpace = '';
        i++;
      } else if (/[a-zA-Z]/.test(next)) {
        state.inTag = true;
        state.tagClosing = false;
        state.tagName = '';
        state.readingName = true;
        state.lastNonSpace = '';
      }
    }
  }
}

export function isBalancedHtml(html: string): boolean {
  const st = createHtmlScanState();
  for (const line of html.split('\n')) scanHtmlLine(st, line);
  return !st.inComment && !st.inTag && st.depth === 0;
}

const POTENTIAL_INLINE_MD = /[*_`\[~=]|https?:\/\//;

// Convierte Markdown en línea (*cursiva*, **negrita**, [[nota]], etc.) dentro de nodos de texto
// de un bloque HTML ya balanceado, sin tocar URLs ni atributos ni generar <br> por saltos de línea
export function expandInlineMarkdownInHtml(html: string, renderInline: (text: string) => string): string {
  if (!POTENTIAL_INLINE_MD.test(html) || !isBalancedHtml(html)) return html;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;

  const textNodes: Text[] = [];
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.nodeValue || !POTENTIAL_INLINE_MD.test(node.nodeValue)) continue;
    let skip = false;
    for (let p = node.parentElement; p; p = p.parentElement) {
      if (SKIP_INLINE_MD_TAGS.has(p.tagName.toLowerCase())) {
        skip = true;
        break;
      }
    }
    if (!skip) textNodes.push(node);
  }

  for (const node of textNodes) {
    const raw = node.nodeValue ?? '';
    const insideLink = !!node.parentElement?.closest('a');
    const rendered = renderInline(raw);
    if (rendered === raw) continue;
    const fragTpl = document.createElement('template');
    fragTpl.innerHTML = rendered;
    // Evita <a> anidados si el texto estaba dentro de un enlace HTML
    if (insideLink) {
      fragTpl.content.querySelectorAll('a').forEach((a) => {
        a.replaceWith(...a.childNodes);
      });
    }
    node.replaceWith(fragTpl.content);
  }

  return tpl.innerHTML;
}

// Ajusta imágenes y enlaces dentro de un fragmento HTML ya sanitizado
function postProcessHtmlFragment(fragment: DocumentFragment, notePath: string) {
  fragment.querySelectorAll<HTMLImageElement>('img').forEach((img) => {
    const src = img.getAttribute('src')?.trim() ?? '';
    if (src && !src.startsWith('/api/files/raw/') && !isExternalUrl(src)) {
      img.setAttribute('src', attachmentUrl(src, notePath));
    }
    if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
  });

  fragment.querySelectorAll<HTMLAnchorElement>('a').forEach((a) => {
    if (a.classList.contains('wikilink') || a.classList.contains('tag')) return;
    const href = a.getAttribute('href')?.trim() ?? '';
    if (!href) return;
    if (isHttpUrl(href) && !a.getAttribute('target')) {
      a.setAttribute('target', '_blank');
    }
    if (a.getAttribute('target') === '_blank') {
      const rel = new Set((a.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean));
      rel.add('noopener');
      rel.add('noreferrer');
      a.setAttribute('rel', [...rel].join(' '));
    }
  });
}

export function sanitizeHtmlToFragment(
  html: string,
  notePath: string,
  includeNoteDataAttrs = false,
): DocumentFragment {
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ALLOWED_HTML_TAGS,
    ALLOWED_ATTR: includeNoteDataAttrs ? [...BASE_ALLOWED_ATTR, ...NOTE_DATA_ATTR] : BASE_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  }) as DocumentFragment;
  postProcessHtmlFragment(fragment, notePath);
  return fragment;
}

export function sanitizeHtmlToString(
  html: string,
  notePath: string,
  includeNoteDataAttrs = false,
): string {
  const fragment = sanitizeHtmlToFragment(html, notePath, includeNoteDataAttrs);
  const host = document.createElement('div');
  host.appendChild(fragment);
  return host.innerHTML;
}

// Convierte un encabezado al estilo slug de GitHub (p. ej. "✨ Features" -> "-features")
function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

function scrollToAnchor(container: HTMLElement | null, rawId: string): boolean {
  if (!container || !rawId) return false;
  const decoded = safeDecode(rawId).trim();
  const byId =
    container.querySelector<HTMLElement>(`[id="${CSS.escape(decoded)}"]`) ??
    container.querySelector<HTMLElement>(`a[name="${CSS.escape(decoded)}"]`);
  if (byId) {
    byId.scrollIntoView({ block: 'start' });
    return true;
  }
  const wanted = decoded.toLowerCase();
  const heading = [...container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].find((h) => {
    const txt = (h.textContent ?? '').trim();
    return txt.toLowerCase() === wanted || headingSlug(txt) === wanted;
  });
  if (heading) {
    heading.scrollIntoView({ block: 'start' });
    return true;
  }
  scrollToHeading(container, decoded);
  return true;
}

function parentDir(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx < 0 ? '' : path.slice(0, idx);
}

function joinRelative(dir: string, rel: string): string {
  const out: string[] = [];
  for (const part of `${dir}/${rel}`.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

function resolveRelativeLink(rawPath: string, notePath: string): { kind: 'file' | 'folder'; path: string } | null {
  const decoded = safeDecode(rawPath).trim();
  if (!decoded) return null;
  const clean = decoded.replace(/^\/+/, '').replace(/\/+$/, '');
  const tree = useStore.getState().tree;
  const files = tree.filter((i) => i.type !== 'folder');
  const folders = tree.filter((i) => i.type === 'folder');
  const lower = (s: string) => s.toLowerCase();

  const candidateFromNote = decoded.startsWith('/') ? clean : joinRelative(parentDir(notePath), clean);
  const fileMatch =
    files.find((f) => lower(f.path) === lower(candidateFromNote)) ??
    files.find((f) => lower(f.path) === lower(clean));
  if (fileMatch) return { kind: 'file', path: fileMatch.path };

  const viaWiki = resolveWikilink(clean, notePath);
  if (viaWiki) return { kind: 'file', path: viaWiki };

  const folderMatch =
    folders.find((f) => lower(f.path) === lower(candidateFromNote)) ??
    folders.find((f) => lower(f.path) === lower(clean));
  if (folderMatch) return { kind: 'folder', path: folderMatch.path };

  return null;
}

// Maneja clics sobre etiquetas <a href="..."> en vista de lectura y vista previa en vivo:
// - Enlaces #ancla desplazan al elemento o encabezado dentro del documento
// - Enlaces relativos al vault abren la nota (o adjunto/carpeta) dentro de Obsidita
// - Enlaces externos siguen su comportamiento nativo del navegador
export function handleHtmlLinkClick(
  e: MouseEvent | ReactMouseEvent,
  notePath: string,
  container: HTMLElement | null,
): boolean {
  const link = (e.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]');
  if (!link || link.classList.contains('wikilink') || link.classList.contains('tag')) return false;
  const href = link.getAttribute('href')?.trim() ?? '';
  if (!href) return false;

  if (href.startsWith('#')) {
    e.preventDefault();
    scrollToAnchor(container, href.slice(1));
    return true;
  }

  if (isExternalUrl(href)) {
    return false;
  }

  // Enlace relativo a una nota, adjunto o carpeta del vault
  const [rawTarget, rawHash] = href.split('#');
  const resolved = resolveRelativeLink(rawTarget, notePath);
  if (!resolved) {
    // Evita navegar fuera de la SPA si la ruta relativa no existe
    e.preventDefault();
    return true;
  }

  e.preventDefault();
  if (resolved.kind === 'folder') {
    useStore.getState().revealFolder(resolved.path);
    return true;
  }

  const newTab = e.ctrlKey || e.metaKey || e.button === 1;
  const target = rawHash ? `${resolved.path}#${safeDecode(rawHash)}` : resolved.path;
  void followWikilink(target, notePath, newTab);
  return true;
}
