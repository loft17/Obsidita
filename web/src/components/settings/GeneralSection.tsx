import { useState } from 'react';
import { DEFAULT_SITE_TITLE, useStore } from '../../store';
import { settingsApi } from '../../api';
import { LANGUAGES, useI18n, useT, type Lang } from '../../i18n';
import { IconReset } from '../Icons';
import { errorStyle } from './shared';

// Título de la web: se guarda en el servidor (vale para todos los dispositivos) al salir del campo o pulsar Intro
function SiteTitleSetting() {
  const siteTitle = useStore((s) => s.siteTitle);
  const setSiteTitle = useStore((s) => s.setSiteTitle);
  const [value, setValue] = useState(siteTitle);
  const [error, setError] = useState('');
  const t = useT();

  const save = async (title: string) => {
    const clean = title.trim();
    if (clean === siteTitle) return setValue(clean);
    setError('');
    try {
      const saved = await settingsApi.setSiteTitle(clean);
      setSiteTitle(saved.siteTitle);
      setValue(saved.siteTitle);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="setting-item">
      <div className="setting-info">
        <div className="setting-name">{t('settings.siteTitle')}</div>
        <div className="setting-desc">{t('settings.siteTitle.desc', { title: DEFAULT_SITE_TITLE })}</div>
        {error && (
          <div className="setting-desc" style={errorStyle}>
            {error}
          </div>
        )}
      </div>
      <div className="setting-slider">
        <button className="icon-btn" title={t('settings.resetDefault')} disabled={!siteTitle} onClick={() => save('')}>
          <IconReset size={16} />
        </button>
        <input
          className="setting-input setting-font-input"
          type="text"
          maxLength={60}
          placeholder={DEFAULT_SITE_TITLE}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => save(value)}
          onKeyDown={(e) => e.key === 'Enter' && save(value)}
        />
      </div>
    </div>
  );
}

export default function GeneralSection() {
  const defaultEditMode = useStore((s) => s.defaultEditMode);
  const setDefaultEditMode = useStore((s) => s.setDefaultEditMode);
  const restoreTabs = useStore((s) => s.restoreTabs);
  const setRestoreTabs = useStore((s) => s.setRestoreTabs);
  const lang = useI18n((s) => s.lang);
  const setLang = useI18n((s) => s.setLang);
  const t = useT();

  return (
    <>
      <h3 className="settings-heading settings-heading-first">{t('settings.site')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.language')}</div>
            <div className="setting-desc">{t('settings.language.desc')}</div>
          </div>
          <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <SiteTitleSetting />
      </div>

      <h3 className="settings-heading">{t('settings.general.session')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.defaultMode')}</div>
            <div className="setting-desc">{t('settings.defaultMode.desc')}</div>
          </div>
          <select
            value={defaultEditMode ? 'edit' : 'view'}
            onChange={(e) => setDefaultEditMode(e.target.value === 'edit')}
          >
            <option value="view">{t('settings.defaultMode.view')}</option>
            <option value="edit">{t('settings.defaultMode.edit')}</option>
          </select>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.restoreTabs')}</div>
            <div className="setting-desc">{t('settings.restoreTabs.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={restoreTabs} onChange={(e) => setRestoreTabs(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>
    </>
  );
}
