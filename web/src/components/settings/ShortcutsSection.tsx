import { useT, type MessageKey } from '../../i18n';

// Las teclas con nombre propio en cada idioma (Mayús, Retroceso) van como clave de traducción
const SHIFT: MessageKey = 'key.shift';
const BACKSPACE: MessageKey = 'key.backspace';

const SHORTCUT_GROUPS: { title: MessageKey; items: { keys: string[]; desc: MessageKey }[] }[] = [
  {
    title: 'shortcuts.general',
    items: [
      { keys: ['Ctrl', 'P'], desc: 'shortcuts.quickOpen' },
      { keys: ['Ctrl', 'S'], desc: 'shortcuts.save' },
      { keys: ['Ctrl', 'E'], desc: 'shortcuts.toggleMode' },
      { keys: ['Ctrl', 'B'], desc: 'shortcuts.toggleSidebar' },
      { keys: ['Ctrl', 'K'], desc: 'shortcuts.aiEdit' },
      { keys: ['Ctrl', 'D'], desc: 'shortcuts.bookmarkToggle' },
      { keys: ['Alt', '1–9'], desc: 'shortcuts.bookmarkOpen' },
      { keys: ['Esc'], desc: 'shortcuts.close' },
    ],
  },
  {
    title: 'shortcuts.file',
    items: [
      { keys: ['F2'], desc: 'shortcuts.rename' },
      { keys: ['Ctrl', SHIFT, 'M'], desc: 'shortcuts.move' },
      { keys: ['Ctrl', SHIFT, BACKSPACE], desc: 'shortcuts.delete' },
    ],
  },
  {
    title: 'shortcuts.findInNote',
    items: [
      { keys: ['Ctrl', 'F'], desc: 'shortcuts.openFind' },
      { keys: ['Enter'], desc: 'shortcuts.nextResultShift' },
      { keys: ['F3'], desc: 'shortcuts.nextResult' },
      { keys: [SHIFT, 'F3'], desc: 'shortcuts.prevResult' },
      { keys: ['Ctrl', 'H'], desc: 'shortcuts.openReplace' },
      { keys: ['Enter'], desc: 'shortcuts.replaceKeys' },
    ],
  },
  {
    title: 'quickOpen.title',
    items: [
      { keys: ['↑', '↓'], desc: 'shortcuts.moveResults' },
      { keys: ['Enter'], desc: 'shortcuts.openSelected' },
    ],
  },
  {
    title: 'props.title',
    items: [
      { keys: ['Enter'], desc: 'shortcuts.addValue' },
      { keys: [','], desc: 'shortcuts.addListValue' },
      { keys: [BACKSPACE], desc: 'shortcuts.removeLast' },
      { keys: ['Esc'], desc: 'shortcuts.cancelProperty' },
    ],
  },
];

export default function ShortcutsSection() {
  const t = useT();
  const keyName = (k: string) => (k === SHIFT || k === BACKSPACE ? t(k) : k);
  return (
    <>
      <div className="setting-desc" style={{ marginBottom: 14 }}>
        {t('shortcuts.mac')}
      </div>
      {SHORTCUT_GROUPS.map((group, index) => (
        <div key={group.title}>
          <h3 className={`settings-heading${index === 0 ? ' settings-heading-first' : ''}`}>{t(group.title)}</h3>
          <div className="settings-group">
            {group.items.map((item) => (
              <div className="setting-item" key={item.desc}>
                <div className="setting-info">
                  <div className="setting-name">{t(item.desc)}</div>
                </div>
                <div className="shortcut-keys">
                  {item.keys.map((k, i) => (
                    <span key={i}>
                      {i > 0 && ' + '}
                      <kbd>{keyName(k)}</kbd>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
