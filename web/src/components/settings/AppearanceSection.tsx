import { useEffect, useState, type CSSProperties } from 'react';
import {
  DEFAULT_FONT_SIZE,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  useStore,
  type FontKind,
  type Theme,
} from '../../store';
import { THEME_STYLES } from '../../themes';
import { settingsApi } from '../../api';
import { useT, type MessageKey } from '../../i18n';
import { BUNDLED_FONTS, isBundledFont, loadBundledFont, type FontCategory } from '../../fonts';
import { useServerFonts } from '../../serverFonts';
import { applyCustomCss } from '../../customCss';
import { IconReset } from '../Icons';
import { errorStyle } from './shared';

// Orden de los grupos del desplegable: primero los que mejor encajan con cada uso
const FONT_GROUPS: Record<FontKind, FontCategory[]> = {
  interface: ['sans', 'serif', 'mono'],
  text: ['sans', 'serif', 'mono'],
  monospace: ['mono', 'sans', 'serif'],
};

const FONT_CATEGORY_LABELS: Record<FontCategory, MessageKey> = {
  sans: 'settings.font.sans',
  serif: 'settings.font.serif',
  mono: 'settings.font.mono',
};

const FONT_LABELS: Record<FontKind, MessageKey> = {
  interface: 'settings.font.interface',
  text: 'settings.font.text',
  monospace: 'settings.font.monospace',
};

const DEFAULT_OPTION = '';
const CUSTOM_OPTION = '__custom__';
const fontStack = (name: string, kind: FontKind) =>
  name.trim()
    ? `"${name.replace(/["\\]/g, '')}", var(--font-${kind}-default, var(--font-interface-default))`
    : undefined;

// Una de las fuentes incluidas o, con "Otra fuente instalada", el nombre de cualquier fuente del equipo
function FontSetting({ kind }: { kind: FontKind }) {
  const font = useStore((s) => s.fonts[kind]);
  const setFont = useStore((s) => s.setFont);
  const serverFamilies = useServerFonts((s) => s.families);
  // "Otra fuente instalada" se elige a mano o se deduce de una fuente que no está en ninguna lista
  const [chooseOther, setChooseOther] = useState(false);
  const known = !font || isBundledFont(font) || serverFamilies.includes(font);
  const custom = chooseOther || !known;
  const [text, setText] = useState(font);
  const t = useT();
  useEffect(() => setText(font), [font]);
  // El desplegable muestra cada opción en su propia fuente: aquí sí hacen falta todas. Se cargan
  // solo al abrir Ajustes (no en el arranque), porque fuera de aquí basta con la elegida
  useEffect(() => {
    for (const names of Object.values(BUNDLED_FONTS)) for (const name of names) void loadBundledFont(name);
  }, []);
  const save = () => text.trim() !== font && setFont(kind, text);

  const choose = (value: string) => {
    if (value === CUSTOM_OPTION) {
      setChooseOther(true);
      setText(known ? '' : font);
      return;
    }
    setChooseOther(false);
    setFont(kind, value);
  };

  return (
    <div className="setting-item">
      <div className="setting-info">
        <div className="setting-name">{t(FONT_LABELS[kind])}</div>
        <div className="setting-desc">{t(`${FONT_LABELS[kind]}.desc` as MessageKey)}</div>
      </div>
      <div className="setting-slider">
        <button
          className="icon-btn"
          title={t('settings.resetDefault')}
          disabled={!font && !custom}
          onClick={() => choose(DEFAULT_OPTION)}
        >
          <IconReset size={16} />
        </button>
        {custom && (
          <input
            className="setting-input setting-font-input"
            type="text"
            autoFocus={!font}
            placeholder={t('settings.font.customPlaceholder')}
            value={text}
            style={{ fontFamily: fontStack(text, kind) }}
            onChange={(e) => setText(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        )}
        <select
          value={custom ? CUSTOM_OPTION : font}
          style={{ fontFamily: custom ? undefined : fontStack(font, kind) }}
          onChange={(e) => choose(e.target.value)}
        >
          <option value={DEFAULT_OPTION}>{t('settings.font.default')}</option>
          {serverFamilies.length > 0 && (
            <optgroup label={t('settings.font.server')}>
              {serverFamilies.map((name) => (
                <option key={name} value={name} style={{ fontFamily: fontStack(name, kind) }}>
                  {name}
                </option>
              ))}
            </optgroup>
          )}
          {FONT_GROUPS[kind].map((category) => (
            <optgroup key={category} label={t(FONT_CATEGORY_LABELS[category])}>
              {BUNDLED_FONTS[category].map((name) => (
                <option key={name} value={name} style={{ fontFamily: fontStack(name, kind) }}>
                  {name}
                </option>
              ))}
            </optgroup>
          ))}
          <option value={CUSTOM_OPTION}>{t('settings.font.custom')}</option>
        </select>
      </div>
    </div>
  );
}

// CSS propio (data/custom.css en el servidor): se edita aquí y se aplica al guardar
function CustomCssSetting() {
  const t = useT();
  const [open, setOpen] = useState(false);
  // null = todavía no cargado
  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  useEffect(() => {
    if (!open || saved !== null) return;
    let cancelled = false;
    settingsApi
      .getCustomCss()
      .then((css) => {
        if (cancelled) return;
        setSaved(css);
        setDraft(css);
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [open, saved]);

  const save = async () => {
    setStatus('saving');
    try {
      await settingsApi.saveCustomCss(draft);
      applyCustomCss(draft);
      setSaved(draft);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };

  const dirty = saved !== null && draft !== saved;
  return (
    <>
      <div className="setting-item" style={open ? { borderBottom: 'none' } : undefined}>
        <div className="setting-info">
          <div className="setting-name">{t('settings.customCss')}</div>
          <div className="setting-desc">{t('settings.customCss.desc')}</div>
        </div>
        <button onClick={() => setOpen((o) => !o)}>
          {open ? t('settings.customCss.close') : t('settings.customCss.edit')}
        </button>
      </div>
      {open && (
        <div className="setting-stack">
          {saved === null && status !== 'error' ? (
            <div className="setting-desc">{t('settings.customCss.loading')}</div>
          ) : (
            <>
              <textarea
                className="setting-textarea"
                rows={14}
                spellCheck={false}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setStatus('idle');
                }}
              />
              <div className="setting-stack-actions">
                <button onClick={save} disabled={!dirty || status === 'saving'}>
                  {t('settings.customCss.save')}
                </button>
                {status === 'saved' && !dirty && <span className="setting-desc">{t('settings.customCss.saved')}</span>}
                {status === 'error' && <span style={errorStyle}>{t('settings.customCss.error')}</span>}
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

const THEME_MODES = ['light', 'dark', 'system'] as const;

export default function AppearanceSection() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const themeStyle = useStore((s) => s.themeStyle);
  const setThemeStyle = useStore((s) => s.setThemeStyle);
  const fontSize = useStore((s) => s.fontSize);
  const setFontSize = useStore((s) => s.setFontSize);
  const showTabHeader = useStore((s) => s.showTabHeader);
  const setShowTabHeader = useStore((s) => s.setShowTabHeader);
  const quickFontSize = useStore((s) => s.quickFontSize);
  const setQuickFontSize = useStore((s) => s.setQuickFontSize);
  const t = useT();
  const fontPercent = ((fontSize - MIN_FONT_SIZE) / (MAX_FONT_SIZE - MIN_FONT_SIZE)) * 100;

  return (
    <>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.theme')}</div>
            <div className="setting-desc">{t('settings.theme.desc')}</div>
          </div>
          {/* Cada estilo de styles/themes/ en sus variantes; el valor es "estilo:variante" */}
          <select
            value={`${themeStyle}:${theme}`}
            onChange={(e) => {
              const [style, mode] = e.target.value.split(':');
              setThemeStyle(style);
              setTheme(mode as Theme);
            }}
          >
            {THEME_STYLES.map(({ id, label }) =>
              THEME_MODES.map((mode) => (
                <option key={`${id}:${mode}`} value={`${id}:${mode}`}>
                  {t(`settings.theme.${mode}`, { name: label })}
                </option>
              )),
            )}
          </select>
        </div>
        <CustomCssSetting />
      </div>

      <h3 className="settings-heading">{t('settings.appearance.interface')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tabHeader')}</div>
            <div className="setting-desc">{t('settings.tabHeader.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={showTabHeader} onChange={(e) => setShowTabHeader(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>

      <h3 className="settings-heading">{t('settings.font')}</h3>
      <div className="settings-group">
        <FontSetting kind="interface" />
        <FontSetting kind="text" />
        <FontSetting kind="monospace" />
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.fontSize')}</div>
            <div className="setting-desc">{t('settings.fontSize.desc')}</div>
          </div>
          <div className="setting-slider">
            <button
              className="icon-btn"
              title={t('settings.resetDefault')}
              disabled={fontSize === DEFAULT_FONT_SIZE}
              onClick={() => setFontSize(DEFAULT_FONT_SIZE)}
            >
              <IconReset size={16} />
            </button>
            <span className="setting-slider-value">{fontSize}</span>
            <input
              type="range"
              min={MIN_FONT_SIZE}
              max={MAX_FONT_SIZE}
              step={1}
              value={fontSize}
              style={{ '--slider-fill': `${fontPercent}%` } as CSSProperties}
              onChange={(e) => setFontSize(Number(e.target.value))}
            />
          </div>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.quickFont')}</div>
            <div className="setting-desc">{t('settings.quickFont.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={quickFontSize} onChange={(e) => setQuickFontSize(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>
    </>
  );
}
