import { useTabScroll } from '../useTabScroll';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import { parseNote } from '../frontmatter';
import Properties from './Properties';
import InlineTitle from './InlineTitle';
import { useStore } from '../store';
import {
  followWikilink,
  parseWikilink,
  rememberReadingTopLine,
  resolveWikilink,
  scrollToHeading,
  scrollToLine,
  subscribePendingScroll,
  takePendingHeading,
  takePendingLine,
} from '../wikilinks';
import { getEmbedsVersion, refreshEmbeds, subscribeEmbeds } from '../noteEmbeds';
import { cancelPendingSave, NOTES_CHANGED, saveNote, withUpdatedDate } from './Editor';
import { highlightCodeBlocks } from '../codeHighlight';
import { renderMermaidDiagrams } from '../mermaidDiagrams';
import { t, useI18n } from '../i18n';
import { copyText } from '../clipboard';
import { enhanceReadingTables, refreshReadingTables } from '../readingTables';
import { enhanceReadingImages } from '../imageTools';
import { settingsApi } from '../api';
import { renderNoteHtml } from '../markdownRenderer';
import { handleHtmlLinkClick } from '../htmlBlocks';

// Marca o desmarca la tarea de la línea indicada del cuerpo de la nota
function toggleTask(body: string, line: number, checked: boolean): string | null {
  const lines = body.split('\n');
  const re = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)[ xX](\])/;
  if (line < 0 || line >= lines.length || !re.test(lines[line])) return null;
  lines[line] = lines[line].replace(re, `$1${checked ? 'x' : ' '}$2`);
  return lines.join('\n');
}

const COPY_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

// Clic en [[enlace]]: abre la nota (Ctrl/Cmd o botón central → pestaña nueva);
// [[#encabezado]] o un enlace a la propia nota solo desplaza la vista
function openWikilink(e: MouseEvent<HTMLDivElement>, notePath: string) {
  const link = (e.target as HTMLElement).closest<HTMLElement>('a.wikilink');
  if (!link) return false;
  e.preventDefault();
  const inner = link.dataset.href ?? '';
  // Los enlaces de una nota incrustada se resuelven desde esa nota
  notePath = link.closest<HTMLElement>('[data-embed-path]')?.dataset.embedPath ?? notePath;
  const { target, heading } = parseWikilink(inner);
  if (resolveWikilink(target, notePath) === notePath) {
    if (heading) scrollToHeading(e.currentTarget, heading);
  } else {
    followWikilink(inner, notePath, e.ctrlKey || e.metaKey || e.button === 1);
  }
  return true;
}

function handleContentClick(
  e: MouseEvent<HTMLDivElement>,
  notePath: string,
  onToggleTask: (line: number, checked: boolean) => void,
) {
  if (openWikilink(e, notePath)) return;
  const box = (e.target as HTMLElement).closest<HTMLInputElement>('input.task-list-item-checkbox');
  if (box) {
    if (box.dataset.line === undefined) e.preventDefault();
    else onToggleTask(Number(box.dataset.line), box.checked);
    return;
  }
  const tag = (e.target as HTMLElement).closest<HTMLElement>('a.tag');
  if (tag) {
    e.preventDefault();
    useStore.getState().searchTag(tag.dataset.tag ?? '');
    return;
  }
  if (handleHtmlLinkClick(e, notePath, e.currentTarget)) return;
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.code-block-copy');
  if (!btn) return;
  const code = btn.closest('.code-block')?.querySelector('pre code');
  if (!code) return;
  copyText(code.textContent ?? '').then(() => {
    btn.innerHTML = CHECK_ICON;
    btn.classList.add('copied');
    setTimeout(() => {
      btn.innerHTML = COPY_ICON;
      btn.classList.remove('copied');
    }, 1500);
  });
}

interface Props {
  content: string;
  filePath?: string;
  onContentChange?: (content: string) => void;
}

export default function ReadingView({ content, filePath, onContentChange }: Props) {
  const { data: frontmatter, body: markdownContent, head } = useMemo(() => parseNote(content), [content]);
  const searchTag = useStore((s) => s.searchTag);
  const showInlineTitle = useStore((s) => s.showInlineTitle);
  const renderHtml = useStore((s) => s.renderHtml);
  // Las rutas de las imágenes se resuelven contra el árbol del vault
  // (y también los [[enlaces]], para marcar los que apuntan a notas inexistentes)
  const tree = useStore((s) => s.tree);
  // Los textos de la interfaz que van dentro del HTML (Copiar, Cargando…) siguen el idioma
  const lang = useI18n((s) => s.lang);
  // Los diagramas Mermaid se dibujan con los colores del tema
  const theme = useStore((s) => s.theme);
  const contentRef = useRef<HTMLDivElement>(null);
  const { ref: scrollRef } = useTabScroll<HTMLDivElement>(filePath ?? '', 'reading');
  const scrollFrame = useRef(0);
  const notePath = filePath ?? '';

  // Guarda el bloque que queda arriba al desplazarse: al editar, el editor se monta de nuevo
  // y necesita saber dónde estaba (un frame por lote de eventos de scroll, no uno por evento)
  const onScroll = () => {
    if (scrollFrame.current) return;
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = 0;
      const box = scrollRef.current;
      const el = contentRef.current;
      if (!box || !el || !notePath) return;
      const top = box.getBoundingClientRect().top;
      for (const block of el.querySelectorAll<HTMLElement>('[data-line]')) {
        // Las notas incrustadas traen sus propias líneas: no son del cuerpo de esta nota
        if (block.closest('.internal-embed')) continue;
        if (block.getBoundingClientRect().bottom > top) {
          rememberReadingTopLine(notePath, Number(block.dataset.line));
          return;
        }
      }
    });
  };
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), []);

  // Las notas incrustadas se cargan aparte: al llegar (o cambiar) se vuelve a pintar
  const embedsVersion = useSyncExternalStore(subscribeEmbeds, getEmbedsVersion);
  // Al abrir una nota se releen sus incrustaciones, por si han cambiado mientras tanto
  useEffect(refreshEmbeds, [notePath]);

  // Vídeos de YouTube: el ajuste de Preferencias (null mientras se lee; se pinta como desactivado)
  const [youtubeOn, setYoutubeOn] = useState<boolean | null>(null);
  useEffect(() => {
    settingsApi
      .getYoutubeEmbeds()
      .then((r) => setYoutubeOn(r.youtubeEmbeds))
      .catch(() => setYoutubeOn(false));
  }, []);

  const html = useMemo(
    () => renderNoteHtml(markdownContent, { notePath, youtube: youtubeOn === true, renderHtml }),
    [markdownContent, notePath, tree, embedsVersion, lang, theme, youtubeOn, renderHtml],
  );

  // También al volver a la pestaña y cuando el servidor reescribe enlaces
  useEffect(() => {
    const refresh = () => document.visibilityState === 'visible' && refreshEmbeds();
    window.addEventListener('focus', refresh);
    window.addEventListener(NOTES_CHANGED, refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener(NOTES_CHANGED, refresh);
    };
  }, []);

  // Un resultado de búsqueda de la nota ya abierta no cambia `html`: hay que reaccionar al aviso
  const [scrollRequest, setScrollRequest] = useState(0);
  useEffect(() => subscribePendingScroll(() => setScrollRequest((n) => n + 1)), []);

  // Llegada desde [[nota#encabezado]] o desde resultados de búsqueda
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const heading = takePendingHeading(notePath);
    if (heading) return scrollToHeading(el, heading);
    const line = takePendingLine(notePath);
    // La búsqueda cuenta líneas del fichero completo (1-indexed); data-line, del cuerpo (0-indexed)
    if (line) scrollToLine(el, line - 1 - (head?.match(/\n/g)?.length ?? 0));
  }, [html, notePath, head, scrollRequest]);

  useEffect(() => {
    if (!contentRef.current) return;
    highlightCodeBlocks(contentRef.current);
    renderMermaidDiagrams(contentRef.current, t('mermaid.error'));
    // Barra de búsqueda, filtros y orden de las tablas (solo vista: no toca el archivo)
    enhanceReadingTables(contentRef.current, notePath);
    // Botón de ampliar en las imágenes (como en la edición)
    enhanceReadingImages(contentRef.current);
  }, [html]);

  // El ajuste «buscar ocultando filas» cambia cómo se aplica la búsqueda
  const tableSearchFilters = useStore((s) => s.tableSearchFilters);
  useEffect(() => {
    if (contentRef.current) refreshReadingTables(contentRef.current);
  }, [tableSearchFilters]);

  // Clic en una casilla: se cambia en el texto de la nota y se guarda
  const toggleTaskAt = (line: number, checked: boolean) => {
    const body = toggleTask(markdownContent, line, checked);
    if (body === null || !filePath) return;
    const next = withUpdatedDate(head + body);
    // Un autoguardado programado llevaría el texto anterior: pisaría este cambio al dispararse
    cancelPendingSave(filePath);
    onContentChange?.(next);
    saveNote(filePath, next);
  };

  return (
    <div className="reading-view" ref={scrollRef} onScroll={onScroll}>
      <div className="reading-view-inner">
        {showInlineTitle && filePath && <InlineTitle filePath={filePath} />}

        <Properties data={frontmatter} onTagClick={searchTag} notePath={notePath} />

        <div
          ref={contentRef}
          className="reading-view-content"
          onClick={(e) => handleContentClick(e, notePath, toggleTaskAt)}
          onAuxClick={(e) => {
            if (e.button === 1 && !openWikilink(e, notePath)) handleHtmlLinkClick(e, notePath, e.currentTarget);
          }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
