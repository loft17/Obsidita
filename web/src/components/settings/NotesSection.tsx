import { useEffect, useState, type ReactNode } from 'react';
import { settingsApi, type NotesConfig, type NotesConfigUpdate } from '../../api';
import {
  DEFAULT_DAILY_FORMAT,
  DEFAULT_DATE_FORMAT,
  DEFAULT_TIME_FORMAT,
  formatDate as formatMoment,
} from '../../templates';
import { Trans, useT } from '../../i18n';
import { errorStyle } from './shared';

type NotesGroup = keyof NotesConfig;

// Campo de texto que se guarda al salir de él o al pulsar Intro
function NotesField({
  name,
  desc,
  placeholder,
  value,
  disabled,
  onSave,
}: {
  name: string;
  desc: ReactNode;
  placeholder?: string;
  value: string;
  disabled: boolean;
  onSave: (value: string) => void;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const save = () => text.trim() !== value && onSave(text.trim());
  return (
    <div className="setting-item">
      <div className="setting-info">
        <div className="setting-name">{name}</div>
        <div className="setting-desc">{desc}</div>
      </div>
      <input
        className="setting-input"
        type="text"
        placeholder={placeholder}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
    </div>
  );
}

// Notas diarias y plantillas: se guardan en .obsidian/daily-notes.json y templates.json,
// compartidos con los plugins de Obsidian de escritorio
export default function NotesSection() {
  const [config, setConfig] = useState<NotesConfig | null>(null);
  const [error, setError] = useState('');
  const t = useT();

  useEffect(() => {
    settingsApi
      .getNotes()
      .then(setConfig)
      .catch((err) => setError(err.message));
  }, []);

  const save = async <G extends NotesGroup>(group: G, key: keyof NotesConfig[G], value: string) => {
    setError('');
    try {
      setConfig(await settingsApi.setNotes({ [group]: { [key]: value } } as NotesConfigUpdate));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const now = new Date();
  const preview = (format: string, fallback: string) => (
    <Trans
      k="settings.notes.formatPreview"
      values={{ example: <code>{fallback}</code>, preview: <strong>{formatMoment(now, format || fallback)}</strong> }}
    />
  );
  const disabled = !config;
  const daily = config?.dailyNotes ?? { folder: '', format: '', template: '' };
  const templates = config?.templates ?? { folder: '', dateFormat: '', timeFormat: '' };

  return (
    <>
      <h3 className="settings-heading settings-heading-first">{t('settings.daily')}</h3>
      {error && (
        <div className="setting-desc" style={errorStyle}>
          {error}
        </div>
      )}
      <div className="settings-group">
        <NotesField
          name={t('settings.dateFormat')}
          desc={
            <>
              {preview(daily.format, DEFAULT_DAILY_FORMAT)}.{' '}
              <Trans k="settings.daily.subfolders" values={{ example: <code>YYYY/MM/YYYY-MM-DD</code> }} />
            </>
          }
          placeholder={DEFAULT_DAILY_FORMAT}
          value={daily.format}
          disabled={disabled}
          onSave={(v) => save('dailyNotes', 'format', v)}
        />
        <NotesField
          name={t('settings.daily.folder')}
          desc={t('settings.daily.folder.desc')}
          placeholder={t('settings.daily.folder.placeholder')}
          value={daily.folder}
          disabled={disabled}
          onSave={(v) => save('dailyNotes', 'folder', v)}
        />
        <NotesField
          name={t('settings.daily.template')}
          desc={t('settings.daily.template.desc')}
          placeholder={t('settings.daily.template.placeholder')}
          value={daily.template}
          disabled={disabled}
          onSave={(v) => save('dailyNotes', 'template', v)}
        />
      </div>

      <h3 className="settings-heading">{t('settings.templates')}</h3>
      <div className="settings-group">
        <NotesField
          name={t('settings.templates.folder')}
          desc={t('settings.templates.folder.desc')}
          placeholder={t('settings.templates.folder.placeholder')}
          value={templates.folder}
          disabled={disabled}
          onSave={(v) => save('templates', 'folder', v)}
        />
        <NotesField
          name={t('settings.dateFormat')}
          desc={
            <>
              {preview(templates.dateFormat, DEFAULT_DATE_FORMAT)}.{' '}
              <Trans k="settings.templates.usedIn" values={{ variable: <code>{'{{date}}'}</code> }} />
            </>
          }
          placeholder={DEFAULT_DATE_FORMAT}
          value={templates.dateFormat}
          disabled={disabled}
          onSave={(v) => save('templates', 'dateFormat', v)}
        />
        <NotesField
          name={t('settings.timeFormat')}
          desc={
            <>
              {preview(templates.timeFormat, DEFAULT_TIME_FORMAT)}.{' '}
              <Trans k="settings.templates.usedIn" values={{ variable: <code>{'{{time}}'}</code> }} />
            </>
          }
          placeholder={DEFAULT_TIME_FORMAT}
          value={templates.timeFormat}
          disabled={disabled}
          onSave={(v) => save('templates', 'timeFormat', v)}
        />
      </div>
    </>
  );
}
