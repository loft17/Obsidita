// Vista previa en vivo al estilo Obsidian para CodeMirror 6: el Markdown se ve
// con formato y los marcadores (#, **, >, [](url)...) solo aparecen en la línea
// donde está el cursor.
import { syntaxTree, syntaxHighlighting, HighlightStyle } from '@codemirror/language';
import { StateEffect, StateField, type EditorState, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { colorAtStart } from './textColor';
import { highlightColor } from './highlightColors';
import { tags } from '@lezer/highlight';
import type { MarkdownConfig } from '@lezer/markdown';
import { liveTables } from './liveTables';
import { notePath } from './notePath';
import { attachmentPath, attachmentUrl, isImage, parseSize } from './attachments';
import { followWikilink, isResolved } from './wikilinks';
import { fileName } from './paths';
import { findImages, imageFigure, imageWithWidth } from './imageTools';
import { openImageMenu } from './imageMenuEvent';
import { useStore } from './store';
import { createHtmlScanState, handleHtmlLinkClick, scanHtmlLine } from './htmlBlocks';
import { renderHtmlSnippetFragment } from './markdownRenderer';

export { notePath };

// Se dispara desde Editor.tsx cuando cambia el ajuste de renderizar HTML o el árbol de archivos
export const refreshHtml = StateEffect.define<null>();

// ==resaltado== no forma parte de GFM: se define igual que el tachado de @lezer/markdown
const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

export const HighlightSyntax: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight' },
    { name: 'HighlightMark', style: tags.processingInstruction },
  ],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61) return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !/\s|^$/.test(after), !/\s|^$/.test(before));
      },
      after: 'Emphasis',
    },
  ],
};

const markdownHighlight = HighlightStyle.define([
  // Va primero para no pisar enlaces, marcadores ni código dentro de una lista
  { tag: tags.list, color: 'var(--list-text-color, var(--text-normal))' },
  { tag: tags.heading, fontWeight: '700', color: 'var(--text-normal)' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--text-muted)' },
  { tag: [tags.link, tags.url], color: 'var(--interactive-accent)' },
  { tag: tags.monospace, fontFamily: 'var(--font-monospace)', fontSize: '0.92em' },
  { tag: tags.quote, color: 'var(--text-muted)' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], color: 'var(--text-faint)' },
  // Código dentro de los bloques ```lang (mismos colores que la vista de lectura)
  { tag: [tags.comment, tags.docComment], color: 'var(--text-faint)', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.bool, tags.null, tags.atom, tags.self], color: 'var(--text-accent)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp, tags.inserted], color: 'var(--color-green)' },
  { tag: [tags.number, tags.standard(tags.variableName)], color: 'var(--color-orange)' },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.definition(tags.function(tags.variableName)),
      tags.className,
    ],
    color: 'var(--color-blue)',
  },
  {
    tag: [tags.typeName, tags.propertyName, tags.attributeName, tags.tagName, tags.deleted],
    color: 'var(--color-red)',
  },
  { tag: [tags.meta, tags.punctuation, tags.angleBracket], color: 'var(--text-muted)' },
]);

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-lp-bullet';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-lp-checkbox';
    box.checked = this.checked;
    box.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const pos = view.posAtDOM(box);
      view.dispatch({ changes: { from: pos, to: pos + 3, insert: this.checked ? '[ ]' : '[x]' } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement('span');
    hr.className = 'cm-lp-hr';
    return hr;
  }
}

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly width?: number,
    readonly height?: number,
    readonly after = false, // en la línea del cursor: va detrás de su Markdown en vez de sustituirlo
    readonly path: string | null = null, // ruta en el vault (null: imagen externa)
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.width === this.width &&
      other.height === this.height &&
      other.after === this.after &&
      other.path === this.path
    );
  }
  toDOM(view: EditorView) {
    const figure = imageFigure({
      src: this.src,
      alt: this.alt,
      width: this.width,
      height: this.height,
      className: 'cm-lp-image',
      // Clic derecho: renombrar o convertir la imagen (solo en edición y para imágenes del vault)
      onMenu: this.path && !view.state.readOnly ? (e) => openImageMenu(e, this.path!) : undefined,
      onSource: () => {
        // Selecciona su Markdown: la línea pasa a ser la del cursor y se ve el código
        const at = imageAt(view, figure, this.after);
        if (!at) return;
        view.dispatch({ selection: { anchor: at.from, head: at.to }, scrollIntoView: true });
        view.focus();
      },
      resize: view.state.readOnly
        ? undefined
        : {
            // No más ancha que la columna del texto
            maxWidth: () => {
              const line = figure.closest<HTMLElement>('.cm-line') ?? view.contentDOM;
              const cs = getComputedStyle(line);
              return line.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
            },
            onEnd: (width) => {
              const at = imageAt(view, figure, this.after);
              if (!at) return;
              view.dispatch({
                changes: { from: at.from, to: at.to, insert: imageWithWidth(at.text, at.ref, width) },
                userEvent: 'input.resize',
              });
            },
          },
    });
    figure.classList.add('is-note');
    return figure;
  }
}

function attachHtmlWidgetHandlers(el: HTMLElement, view: EditorView, path: string) {
  const onLink = (e: MouseEvent) => {
    const wiki = (e.target as HTMLElement | null)?.closest<HTMLElement>('a.wikilink');
    if (wiki) {
      e.preventDefault();
      void followWikilink(wiki.dataset.href ?? '', path, e.ctrlKey || e.metaKey || e.button === 1);
      return;
    }
    const tag = (e.target as HTMLElement | null)?.closest<HTMLElement>('a.tag');
    if (tag) {
      e.preventDefault();
      useStore.getState().searchTag(tag.dataset.tag ?? '');
      return;
    }
    handleHtmlLinkClick(e, path, view.dom.closest<HTMLElement>('.editor-cm'));
  };
  el.addEventListener('click', onLink);
  el.addEventListener('auxclick', (e) => {
    if (e.button === 1) onLink(e);
  });
}

class HtmlWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly path: string,
    readonly inline: boolean,
  ) {
    super();
  }
  eq(other: HtmlWidget) {
    return other.source === this.source && other.path === this.path && other.inline === this.inline;
  }
  toDOM(view: EditorView) {
    const el = document.createElement(this.inline ? 'span' : 'div');
    el.className = this.inline ? 'cm-lp-html-inline' : 'cm-lp-html';
    el.appendChild(renderHtmlSnippetFragment(this.source, this.path, this.inline));
    attachHtmlWidgetHandlers(el, view, this.path);
    return el;
  }
  ignoreEvent(e: Event) {
    // Permite hacer clic en los enlaces <a> (y sus <img> hijas) sin mover el cursor ni desmontar el widget;
    // el resto del bloque sí mueve el cursor para mostrar el HTML en texto plano y poder editarlo
    return !!(e.target as HTMLElement | null)?.closest('a[href]');
  }
}

const PURE_HTML_COMMENT = /^\s*<!--[\s\S]*-->\s*$/;

// Recoge los rangos [from, to] de bloques HTML (y pares contenedor + Markdown, como <div>...</div> o
// <table>...</table>) sin romper HTML sin líneas en blanco internas ni mezclas con Markdown
function buildHtmlBlocks(state: EditorState): DecorationSet {
  if (!useStore.getState().renderHtml) return Decoration.none;
  const { doc } = state;
  const sel = state.selection.ranges;
  const currentNote = state.facet(notePath)();
  const decos: Range<Decoration>[] = [];

  const pushRange = (from: number, to: number) => {
    if (to <= from) return;
    if (sel.some((r) => r.from <= to && r.to >= from)) return;
    const source = doc.sliceString(from, to);
    if (PURE_HTML_COMMENT.test(source)) return;
    const widget = new HtmlWidget(source, currentNote, false);
    decos.push(Decoration.replace({ widget, block: true }).range(from, to));
  };

  const cursor = syntaxTree(state).topNode.cursor();
  if (!cursor.firstChild()) return Decoration.none;

  do {
    if (cursor.name !== 'HTMLBlock') continue;
    const nodeStartLine = doc.lineAt(cursor.from).number;
    let nodeEndLine = doc.lineAt(Math.max(cursor.from, cursor.to - 1)).number;

    let n = nodeStartLine;
    while (n <= nodeEndLine) {
      const lineObj = doc.line(n);
      const trimmed = lineObj.text.trim();
      if (!trimmed) {
        n++;
        continue;
      }
      if (trimmed.startsWith('<!--')) {
        while (n <= nodeEndLine && !doc.line(n).text.includes('-->')) n++;
        n++;
        continue;
      }
      if (!trimmed.startsWith('<')) {
        // Markdown que siguió a </tag> sin línea en blanco y que Lezer absorbió en HTMLBlock
        break;
      }
      if (/^<\//.test(trimmed)) {
        // Etiqueta de cierre huérfana
        n++;
        continue;
      }

      const scan = createHtmlScanState();
      const segStartLine = n;
      let segEndLine = n;
      while (n <= nodeEndLine) {
        const cur = doc.line(n);
        scanHtmlLine(scan, cur.text);
        segEndLine = n;
        n++;
        if (!scan.inComment && !scan.inTag && scan.sawOpen && scan.depth <= 0) break;
      }

      if (!scan.inComment && !scan.inTag && scan.depth > 0) {
        // Contenedor abierto (<div ...>, <table>...): busca el HTMLBlock de cierre tras Markdown intermedio
        const look = cursor.node.cursor();
        let closedAt: number | null = null;
        let closedLine = 0;
        let closedEndLine = 0;
        let closedNode = cursor.node;
        while (look.nextSibling()) {
          if (look.name !== 'HTMLBlock') continue;
          const lStart = doc.lineAt(look.from).number;
          const lEnd = doc.lineAt(Math.max(look.from, look.to - 1)).number;
          for (let ln = lStart; ln <= lEnd; ln++) {
            scanHtmlLine(scan, doc.line(ln).text);
            if (!scan.inComment && !scan.inTag && scan.depth <= 0) {
              closedAt = doc.line(ln).to;
              closedLine = ln;
              closedEndLine = lEnd;
              closedNode = look.node;
              break;
            }
          }
          if (closedAt !== null) break;
        }
        if (closedAt !== null) {
          pushRange(doc.line(segStartLine).from, closedAt);
          // Avanza el cursor principal hasta el nodo de cierre y sigue si quedan más bloques HTML en él
          while (cursor.node.from < closedNode.from && cursor.nextSibling()) {
            // avanzar
          }
          n = closedLine + 1;
          nodeEndLine = closedEndLine;
          continue;
        }
        // Contenedor sin cierre (p. ej. aún escribiéndose): solo sustituir si ya tiene contenido visual
        const partial = doc.sliceString(doc.line(segStartLine).from, doc.line(segEndLine).to);
        if (/<img\b/i.test(partial)) {
          pushRange(doc.line(segStartLine).from, doc.line(segEndLine).to);
        }
      } else {
        pushRange(doc.line(segStartLine).from, doc.line(segEndLine).to);
      }
    }
  } while (cursor.nextSibling());

  return Decoration.set(decos, true);
}

const liveHtmlBlocks = StateField.define<DecorationSet>({
  create: buildHtmlBlocks,
  update(decos, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      tr.effects.some((e) => e.is(refreshHtml)) ||
      syntaxTree(tr.startState) !== syntaxTree(tr.state)
    ) {
      return buildHtmlBlocks(tr.state);
    }
    return decos;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Imagen del documento que pinta un widget: empieza en su posición o, en la línea del cursor
// (`after`: la imagen se pinta detrás de su Markdown), acaba en ella
function imageAt(view: EditorView, dom: HTMLElement, after: boolean) {
  if (!dom.isConnected) return null;
  const pos = view.posAtDOM(dom);
  const line = view.state.doc.lineAt(pos);
  const ref = findImages(line.text).find((r) => line.from + r.at + (after ? r.len : 0) === pos);
  if (!ref) return null;
  const from = line.from + ref.at;
  return { from, to: from + ref.len, ref, text: line.text };
}

const hide = Decoration.replace({});
const bullet = Decoration.replace({ widget: new BulletWidget() });
const rule = Decoration.replace({ widget: new RuleWidget() });
const linkText = Decoration.mark({ class: 'cm-lp-link' });
const wikilinkMark = (inner: string, resolved: boolean) =>
  Decoration.mark({
    class: resolved ? 'cm-lp-wikilink' : 'cm-lp-wikilink is-unresolved',
    attributes: { 'data-href': inner },
  });
const line = (cls: string) => Decoration.line({ class: cls });

function activeLines(state: EditorState) {
  const lines = new Set<number>();
  for (const r of state.selection.ranges) {
    const last = state.doc.lineAt(r.to).number;
    for (let n = state.doc.lineAt(r.from).number; n <= last; n++) lines.add(n);
  }
  return lines;
}

// `images` recibe los tramos de las imágenes ocultas: se tratan como un bloque (ver atomicRanges)
function build(view: EditorView, images: Range<Decoration>[] = []): DecorationSet {
  const { state } = view;
  const { doc } = state;
  const active = activeLines(state);
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  const decos: Range<Decoration>[] = [];
  const add = (deco: Decoration, from: number, to: number) => {
    if (to > from) decos.push(deco.range(from, to));
  };
  // Oculta el marcador y el espacio que lo sigue (#, >, -)
  const hideWithSpace = (from: number, to: number) =>
    add(hide, from, doc.sliceString(to, to + 1) === ' ' ? to + 1 : to);
  const eachLine = (from: number, to: number, cls: string) => {
    const last = doc.lineAt(to).number;
    for (let n = doc.lineAt(from).number; n <= last; n++) decos.push(line(cls).range(doc.line(n).from));
  };
  // La imagen sustituye a su sintaxis. El Markdown solo se ve (con la imagen debajo) si la selección
  // entra en él, p. ej. con el botón </>: con el cursor al lado (al pegar una imagen) no
  const currentNote = state.facet(notePath)();
  const image = (from: number, to: number, src: string, altText: string) => {
    const { text, width, height } = parseSize(altText);
    const after = state.selection.ranges.some((r) => r.from < to && r.to > from);
    const widget = new ImageWidget(
      attachmentUrl(src, currentNote),
      text,
      width,
      height,
      after,
      attachmentPath(src, currentNote),
    );
    if (after) decos.push(Decoration.widget({ widget, side: 1 }).range(to));
    else if (to > from) {
      const deco = Decoration.replace({ widget });
      add(deco, from, to);
      images.push(deco.range(from, to));
    }
  };

  const renderHtml = useStore.getState().renderHtml;
  const htmlBlockDecos = renderHtml ? state.field(liveHtmlBlocks, false) : undefined;
  const insideHtmlBlock = (from: number, to: number) => {
    if (!htmlBlockDecos) return false;
    let hit = false;
    htmlBlockDecos.between(from, to, () => {
      hit = true;
    });
    return hit;
  };
  const colorClosings = new Set<number>();
  const inlineHtmlTags: { from: number; to: number; lineNum: number }[] = [];

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        const heading = /^ATXHeading(\d)$/.exec(node.name);
        if (heading) {
          decos.push(line(`cm-lp-h${heading[1]}`).range(doc.lineAt(node.from).from));
          return;
        }
        switch (node.name) {
          case 'HTMLTag': {
            if (colorClosings.has(node.from)) return;
            const source = doc.sliceString(node.from, doc.lineAt(node.from).to);
            const match = colorAtStart.exec(source);
            if (!match) break;
            const end = node.from + match[0].length;
            const close = end - '</span>'.length;
            colorClosings.add(close);
            add(Decoration.mark({ attributes: { style: 'color: ' + match[1] } }), node.to, close);
            if (!isActive(node.from)) {
              add(hide, node.from, node.to);
              add(hide, close, end);
            }
            return;
          }
          case 'Highlight': {
            const start = node.from + 2;
            const color = highlightColor(doc.sliceString(start, start + 2), node.to - start - 2);
            const cls = color ? 'cm-lp-highlight highlight-' + color : 'cm-lp-highlight';
            add(Decoration.mark({ class: cls }), node.from, node.to);
            if (color && !isActive(node.from)) add(hide, start, start + 2);
            return;
          }
          case 'Blockquote':
            eachLine(node.from, node.to, 'cm-lp-quote');
            return;
          case 'FencedCode':
          case 'CodeBlock':
          case 'Table':
            // El aspecto del bloque lo pone codeBlocks / liveTables; su contenido se deja tal cual
            return false;
          case 'Image': {
            // ![alt](url "título")
            const marks = node.node.getChildren('LinkMark');
            const url = node.node.getChild('URL');
            if (marks.length < 2 || !url) return false;
            let src = doc.sliceString(url.from, url.to);
            if (src.startsWith('<') && src.endsWith('>')) src = src.slice(1, -1);
            image(node.from, node.to, src, doc.sliceString(marks[0].to, marks[1].from));
            return false;
          }
        }
        if (isActive(node.from)) return;
        switch (node.name) {
          case 'HeaderMark':
            if (node.node.parent?.name.startsWith('ATXHeading')) hideWithSpace(node.from, node.to);
            break;
          case 'QuoteMark':
            hideWithSpace(node.from, node.to);
            break;
          case 'EmphasisMark':
          case 'StrikethroughMark':
          case 'HighlightMark':
            add(hide, node.from, node.to);
            break;
          case 'CodeMark':
            if (node.node.parent?.name === 'InlineCode') add(hide, node.from, node.to);
            break;
          case 'ListMark': {
            const item = node.node.parent;
            if (item?.getChild('Task')) hideWithSpace(node.from, node.to);
            else if (item?.parent?.name === 'BulletList') add(bullet, node.from, node.to);
            break;
          }
          case 'TaskMarker': {
            const checked = /x/i.test(doc.sliceString(node.from, node.to));
            add(Decoration.replace({ widget: new CheckboxWidget(checked) }), node.from, node.to);
            break;
          }
          case 'HorizontalRule':
            add(rule, node.from, node.to);
            break;
          case 'Link': {
            // [texto](url): se muestra solo "texto"
            const marks = node.node.getChildren('LinkMark');
            if (marks.length < 2 || !node.node.getChild('URL')) break;
            add(hide, node.from, marks[0].to);
            add(linkText, marks[0].to, marks[1].from);
            add(hide, marks[1].from, node.to);
            return false;
          }
          case 'HTMLTag': {
            if (renderHtml && !insideHtmlBlock(node.from, node.to)) {
              inlineHtmlTags.push({
                from: node.from,
                to: node.to,
                lineNum: doc.lineAt(node.from).number,
              });
            }
            break;
          }
        }
      },
    });

    // Etiquetas HTML en línea (p. ej. <a id="top"></a>, <a href="..."><img ...></a>, <kbd>Ctrl</kbd>)
    if (renderHtml && inlineHtmlTags.length) {
      let i = 0;
      while (i < inlineHtmlTags.length) {
        const startTag = inlineHtmlTags[i];
        const scan = createHtmlScanState();
        scanHtmlLine(scan, doc.sliceString(startTag.from, startTag.to));
        if (scan.inComment || scan.inTag || (!scan.sawOpen && scan.depth <= 0)) {
          i++;
          continue;
        }
        if (scan.sawOpen && scan.depth <= 0) {
          const source = doc.sliceString(startTag.from, startTag.to);
          add(Decoration.replace({ widget: new HtmlWidget(source, currentNote, true) }), startTag.from, startTag.to);
          i++;
          continue;
        }
        // Busca el cierre correspondiente en la misma línea
        let endIdx = -1;
        for (let j = i + 1; j < inlineHtmlTags.length && inlineHtmlTags[j].lineNum === startTag.lineNum; j++) {
          scanHtmlLine(scan, doc.sliceString(inlineHtmlTags[j].from, inlineHtmlTags[j].to));
          if (!scan.inComment && !scan.inTag && scan.depth <= 0) {
            endIdx = j;
            break;
          }
        }
        if (endIdx >= 0) {
          const endPos = inlineHtmlTags[endIdx].to;
          const source = doc.sliceString(startTag.from, endPos);
          add(Decoration.replace({ widget: new HtmlWidget(source, currentNote, true) }), startTag.from, endPos);
          i = endIdx + 1;
        } else {
          i++;
        }
      }
      inlineHtmlTags.length = 0;
    }

    // [[enlaces internos]]
    const text = doc.sliceString(from, to);
    for (const m of text.matchAll(/!?\[\[([^\]\n]+)\]\]/g)) {
      const start = from + m.index!;
      const end = start + m[0].length;
      if (/Code/.test(syntaxTree(state).resolveInner(start, 1).name)) continue;
      // ![[imagen.png|300]]
      const [target] = m[1].split('|');
      if (m[0].startsWith('!') && isImage(target.split('#')[0].trim())) {
        image(start, end, target.trim(), m[1].includes('|') ? m[1] : fileName(target.trim()));
        continue;
      }
      const open = start + m[0].indexOf('[[') + 2;
      const mark = wikilinkMark(m[1], isResolved(m[1], currentNote));
      if (isActive(start)) {
        add(mark, open, end - 2);
      } else {
        // [[nota|alias]]: fuera de la línea del cursor solo se ve el alias
        const bar = m[1].indexOf('|');
        const labelFrom = bar < 0 ? open : open + bar + 1;
        add(hide, start, labelFrom);
        add(mark, labelFrom, end - 2);
        add(hide, end - 2, end);
      }
    }
  }
  return Decoration.set(decos, true);
}

const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    images: DecorationSet = Decoration.none;
    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshHtml))) ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = this.build(u.view);
      }
    }
    build(view: EditorView) {
      const images: Range<Decoration>[] = [];
      const decos = build(view, images);
      this.images = Decoration.set(images, true);
      return decos;
    }
  },
  {
    decorations: (v) => v.decorations,
    // Una imagen oculta es un bloque: el cursor la salta y Retroceso/Supr la borran entera, en vez
    // de comerse un carácter de su Markdown invisible
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.images ?? Decoration.none),
  },
);

const indentGuide = Decoration.mark({ class: 'cm-lp-indent' });

// Fondo y fuente monoespaciada de los bloques ```, y guías verticales de sangría (como en
// Obsidian) en las líneas sangradas con Tab o 4 espacios, en los dos modos del editor
function buildCodeBlocks(view: EditorView): DecorationSet {
  const { doc } = view.state;
  const decos: Range<Decoration>[] = [];
  const fenced = new Set<number>();
  for (const { from, to } of view.visibleRanges) {
    syntaxTree(view.state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== 'FencedCode' && node.name !== 'CodeBlock') return;
        const first = doc.lineAt(node.from).number;
        const last = doc.lineAt(node.to).number;
        if (node.name === 'CodeBlock') {
          // Markdown trata el texto sangrado como código; aquí se ve como texto normal
          for (let n = first; n <= last; n++) decos.push(line('cm-lp-indented-text').range(doc.line(n).from));
          return false;
        }
        // Las vallas ```lang se ven con el color del texto, no atenuadas
        const fences = new Set(node.node.getChildren('CodeMark').map((m) => doc.lineAt(m.from).number));
        for (let n = first; n <= last; n++) {
          fenced.add(n);
          // La primera y la última línea redondean las esquinas del bloque, como en la vista de lectura
          let cls = 'cm-lp-codeblock';
          if (n === first) cls += ' cm-lp-codeblock-first';
          if (n === last && last !== first) cls += ' cm-lp-codeblock-last';
          if (fences.has(n)) cls += ' cm-lp-codefence';
          decos.push(line(cls).range(doc.line(n).from));
        }
        return false;
      },
    });

    for (let n = doc.lineAt(from).number; n <= doc.lineAt(to).number; n++) {
      if (fenced.has(n)) continue;
      const { from: start, text } = doc.line(n);
      const units = text.match(/^(?: {0,3}\t| {4})*/)![0].match(/ {0,3}\t| {4}/g);
      if (!units) continue;
      decos.push(line('cm-lp-indented').range(start));
      let pos = start;
      for (const unit of units) {
        decos.push(indentGuide.range(pos, pos + unit.length));
        pos += unit.length;
      }
    }
  }
  return Decoration.set(decos, true);
}

const codeBlocks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildCodeBlocks(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) {
        this.decorations = buildCodeBlocks(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

// Clic en un [[enlace]] ya renderizado (fuera de la línea del cursor) o Ctrl/Cmd+clic
// en cualquiera: abre la nota. Ctrl/Cmd o botón central → pestaña nueva.
const wikilinkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    const link = (e.target as HTMLElement).closest<HTMLElement>('.cm-lp-wikilink');
    if (!link || e.button > 1 || e.shiftKey || e.altKey) return false;
    const modifier = e.ctrlKey || e.metaKey;
    const pos = view.posAtDOM(link);
    if (!modifier && e.button === 0 && activeLines(view.state).has(view.state.doc.lineAt(pos).number)) return false;
    e.preventDefault();
    followWikilink(link.dataset.href ?? '', view.state.facet(notePath)(), modifier || e.button === 1);
    return true;
  },
});

export const livePreview = [
  syntaxHighlighting(markdownHighlight),
  codeBlocks,
  liveHtmlBlocks,
  livePreviewPlugin,
  liveTables,
  wikilinkClicks,
];
