import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { useT, type MessageKey } from '../i18n';
import { useIsMobile } from '../mobile';
import {
  IconCalendarDays,
  IconChevronLeft,
  IconClose,
  IconEdit,
  IconEye,
  IconFolderNew,
  IconList,
  IconLock,
  IconSearch,
  IconSettings,
  IconSidebar,
  IconSparkles,
  IconSync,
  IconTable,
  IconUserCircle,
} from './Icons';
import AiSettings from './AiSettings';
import AboutSection from './settings/AboutSection';
import AppearanceSection from './settings/AppearanceSection';
import EditorSection from './settings/EditorSection';
import FilesSection from './settings/FilesSection';
import GeneralSection from './settings/GeneralSection';
import NotesSection from './settings/NotesSection';
import SecuritySection from './settings/SecuritySection';
import ShortcutsSection from './settings/ShortcutsSection';
import SidebarSection from './settings/SidebarSection';
import SyncSection from './settings/SyncSection';
import TablesSection from './settings/TablesSection';

interface Props {
  onClose: () => void;
}

type SectionId =
  | 'general'
  | 'appearance'
  | 'sidebar'
  | 'editor'
  | 'tables'
  | 'notes'
  | 'files'
  | 'sync'
  | 'ai'
  | 'security'
  | 'shortcuts'
  | 'about';

interface SectionDef {
  id: SectionId;
  group: MessageKey;
  label: MessageKey;
  Icon: typeof IconEye;
  Component: ComponentType;
  keywords: MessageKey[];
  extra?: string[];
}

const SECTIONS: SectionDef[] = [
  {
    id: 'general',
    group: 'settings.group.preferences',
    label: 'settings.section.general',
    Icon: IconSettings,
    Component: GeneralSection,
    keywords: [
      'settings.site',
      'settings.language',
      'settings.siteTitle',
      'settings.general.session',
      'settings.defaultMode',
      'settings.restoreTabs',
    ],
  },
  {
    id: 'appearance',
    group: 'settings.group.preferences',
    label: 'settings.section.appearance',
    Icon: IconEye,
    Component: AppearanceSection,
    keywords: [
      'settings.theme',
      'settings.customCss',
      'settings.appearance.interface',
      'settings.tabHeader',
      'settings.font',
      'settings.font.interface',
      'settings.font.text',
      'settings.font.monospace',
      'settings.fontSize',
      'settings.quickFont',
    ],
    extra: ['css', 'dark', 'light', 'font'],
  },
  {
    id: 'sidebar',
    group: 'settings.group.preferences',
    label: 'settings.section.sidebar',
    Icon: IconSidebar,
    Component: SidebarSection,
    keywords: ['settings.ribbon', 'settings.ribbonItems.title', 'settings.ribbonItems.desc'],
    extra: ['ribbon', 'cinta'],
  },
  {
    id: 'editor',
    group: 'settings.group.preferences',
    label: 'settings.section.editor',
    Icon: IconEdit,
    Component: EditorSection,
    keywords: [
      'settings.behavior',
      'settings.autoPairBrackets',
      'settings.autoPairMarkdown',
      'settings.updateDate',
      'settings.updateDateProperty',
      'settings.display',
      'settings.inlineTitle',
      'settings.readableLine',
      'settings.lineWidth',
      'settings.lineNumbers',
      'settings.listTextTone',
      'settings.listTextAmount',
      'settings.editor.viewer',
      'settings.pdfViewer',
      'settings.renderHtml',
    ],
    extra: ['pdf', 'html', 'frontmatter'],
  },
  {
    id: 'tables',
    group: 'settings.group.preferences',
    label: 'settings.section.tables',
    Icon: IconTable,
    Component: TablesSection,
    keywords: [
      'settings.tableNumbers',
      'settings.tableSortToFile',
      'settings.tableSearchFilters',
      'settings.tableTitle',
      'settings.tableTitleColor',
      'settings.tableCount',
      'settings.tableWide',
    ],
  },
  {
    id: 'notes',
    group: 'settings.group.vault',
    label: 'settings.section.notes',
    Icon: IconCalendarDays,
    Component: NotesSection,
    keywords: [
      'settings.daily',
      'settings.daily.folder',
      'settings.daily.template',
      'settings.templates',
      'settings.templates.folder',
      'settings.dateFormat',
      'settings.timeFormat',
    ],
  },
  {
    id: 'files',
    group: 'settings.group.vault',
    label: 'settings.section.files',
    Icon: IconFolderNew,
    Component: FilesSection,
    keywords: [
      'settings.files.vault',
      'settings.vaultPath',
      'settings.files.download',
      'settings.download.git',
      'settings.download.trash',
      'settings.download.data',
      'settings.files.attachments',
      'settings.attachments',
      'settings.imageFormat',
      'settings.imageQuality',
      'settings.uploads',
      'settings.files.explorer',
      'settings.hiddenFolders',
      'settings.hiddenExtensions',
    ],
    extra: ['zip', 'webp', 'jpg', 'backup'],
  },
  {
    id: 'sync',
    group: 'settings.group.vault',
    label: 'settings.section.sync',
    Icon: IconSync,
    Component: SyncSection,
    keywords: ['sync.service', 'sync.auto', 'sync.repo', 'sync.branch', 'sync.token', 'sync.status'],
    extra: ['github', 'git'],
  },
  {
    id: 'ai',
    group: 'settings.group.vault',
    label: 'settings.section.ai',
    Icon: IconSparkles,
    Component: AiSettings,
    keywords: [
      'aiSettings.providers',
      'aiSettings.baseUrl',
      'aiSettings.model',
      'aiSettings.key',
      'aiSettings.default',
      'aiSettings.fallback',
      'aiSettings.actions',
    ],
    extra: ['openai', 'deepseek', 'gemini', 'ollama', 'openrouter', 'api'],
  },
  {
    id: 'security',
    group: 'settings.group.system',
    label: 'settings.section.security',
    Icon: IconLock,
    Component: SecuritySection,
    keywords: [
      'settings.security.access',
      'security.changePassword',
      'security.revoke',
      'otp.title',
      'settings.security.privacy',
      'settings.remoteImages',
      'settings.youtubeEmbeds',
    ],
    extra: ['2fa', 'totp', 'qr', 'csp', 'youtube'],
  },
  {
    id: 'shortcuts',
    group: 'settings.group.system',
    label: 'settings.section.shortcuts',
    Icon: IconList,
    Component: ShortcutsSection,
    keywords: [
      'shortcuts.general',
      'shortcuts.quickOpen',
      'shortcuts.save',
      'shortcuts.toggleMode',
      'shortcuts.toggleSidebar',
      'shortcuts.aiEdit',
      'shortcuts.file',
      'shortcuts.findInNote',
    ],
    extra: ['ctrl', 'cmd', 'hotkey'],
  },
  {
    id: 'about',
    group: 'settings.group.system',
    label: 'settings.section.about',
    Icon: IconUserCircle,
    Component: AboutSection,
    keywords: [
      'about.version',
      'about.vaultSize',
      'limits.title',
      'limits.maxNote',
      'limits.maxUpload',
      'limits.minPassword',
      'limits.maxQuery',
      'limits.sessionMax',
      'limits.sessionIdle',
    ],
    extra: [
      'variables',
      'MAX_NOTE_MB',
      'MAX_UPLOAD_MB',
      'MIN_PASSWORD_LENGTH',
      'SEARCH_MAX_QUERY_LENGTH',
      'SEARCH_MAX_FILE_MB',
      'SEARCH_MAX_SCANNED_MB',
      'SEARCH_RATE_MAX',
      'SEARCH_MAX_RESULTS',
      'SEARCH_MAX_MATCHES_PER_FILE',
      'SESSION_MAX_DAYS',
      'SESSION_IDLE_DAYS',
    ],
  },
];

const GROUPS: MessageKey[] = [
  'settings.group.preferences',
  'settings.group.vault',
  'settings.group.system',
];

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export default function SettingsModal({ onClose }: Props) {
  const [section, setSection] = useState<SectionId>('general');
  const [query, setQuery] = useState('');
  // En el móvil no caben la lista y la sección a la vez: primero la lista y luego la sección elegida
  const mobile = useIsMobile();
  const [showSection, setShowSection] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const t = useT();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const normalizedQuery = normalize(query.trim());

  const visibleSections = useMemo(() => {
    if (!normalizedQuery) return SECTIONS;
    return SECTIONS.filter((s) => {
      const haystack = [t(s.label), ...s.keywords.map((k) => t(k)), ...(s.extra ?? [])].map(normalize);
      return haystack.some((entry) => entry.includes(normalizedQuery));
    });
  }, [normalizedQuery, t]);

  // Si la búsqueda deja fuera la sección actual, saltar a la primera coincidencia
  useEffect(() => {
    if (visibleSections.length > 0 && !visibleSections.some((s) => s.id === section)) {
      setSection(visibleSections[0].id);
    }
  }, [visibleSections, section]);

  // Resalta las filas cuyos textos coinciden con la búsqueda (incluye contenido cargado de forma asíncrona)
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;
    let scrolled = false;
    const markMatches = () => {
      const items = container.querySelectorAll<HTMLElement>('.setting-item');
      items.forEach((el) => {
        const match = Boolean(normalizedQuery) && normalize(el.textContent ?? '').includes(normalizedQuery);
        el.classList.toggle('setting-item-match', match);
        if (match && !scrolled) {
          scrolled = true;
          el.scrollIntoView({ block: 'nearest' });
        }
      });
    };
    markMatches();
    if (!normalizedQuery) return;
    const observer = new MutationObserver(markMatches);
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [normalizedQuery, section]);

  const active = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  const ActiveComponent = active.Component;

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className="settings-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="settings-titlebar">
          {mobile && showSection ? (
            <button className="settings-back" onClick={() => setShowSection(false)}>
              <IconChevronLeft size={16} />
              <span>{t(active.label)}</span>
            </button>
          ) : (
            <span>{t('settings.title')}</span>
          )}
          <button className="icon-btn" title={t('common.close')} onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>
        <div className={`settings-body ${mobile ? (showSection ? 'mobile-section' : 'mobile-nav') : ''}`}>
          <nav className="settings-sidebar">
            <div className="settings-search">
              <IconSearch size={14} />
              <input placeholder={t('settings.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {visibleSections.length === 0 ? (
              <div className="settings-nav-title">{t('settings.searchEmpty')}</div>
            ) : (
              GROUPS.map((group) => {
                const items = visibleSections.filter((s) => s.group === group);
                if (items.length === 0) return null;
                return (
                  <div className="settings-nav-group" key={group}>
                    <div className="settings-nav-title">{t(group)}</div>
                    {items.map(({ id, label, Icon }) => (
                      <div
                        key={id}
                        className={`settings-nav-item ${section === id ? 'active' : ''}`}
                        onClick={() => {
                          setSection(id);
                          setShowSection(true);
                        }}
                      >
                        <Icon size={16} />
                        <span>{t(label)}</span>
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </nav>
          <div className="settings-content" ref={contentRef}>
            <ActiveComponent />
          </div>
        </div>
      </div>
    </div>
  );
}
