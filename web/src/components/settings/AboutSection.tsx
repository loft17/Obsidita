import { useEffect, useState } from 'react';
import { settingsApi, type UpdateStatus, type VaultStats } from '../../api';
import { formatBytes } from '../../format';
import { getLang, Trans, useT } from '../../i18n';
import { useServerLimits } from './shared';

export default function AboutSection() {
  const t = useT();
  const limits = useServerLimits();
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const [vaultStats, setVaultStats] = useState<VaultStats | null>(null);

  useEffect(() => {
    settingsApi
      .getUpdate()
      .then(setUpdate)
      .catch(() => {});
    settingsApi
      .getVaultStats()
      .then(setVaultStats)
      .catch(() => {});
  }, []);

  const updateText = !update
    ? null
    : !update.enabled
      ? t('about.updateDisabled')
      : !update.latest
        ? t('about.updateUnknown')
        : update.updateAvailable
          ? null
          : t('about.upToDate');

  const limitRows: [string, string, string][] = limits
    ? [
        [t('limits.maxNote'), `${limits.maxNoteMB} MB`, 'MAX_NOTE_MB'],
        [t('limits.maxUpload'), `${limits.maxUploadMB} MB`, 'MAX_UPLOAD_MB'],
        [t('limits.minPassword'), t('limits.chars', { n: limits.minPasswordLength }), 'MIN_PASSWORD_LENGTH'],
        [t('limits.maxQuery'), t('limits.chars', { n: limits.searchMaxQueryLength }), 'SEARCH_MAX_QUERY_LENGTH'],
        [t('limits.skippedNotes'), t('limits.moreThanMB', { n: limits.searchMaxFileMB }), 'SEARCH_MAX_FILE_MB'],
        [t('limits.indexedNotes'), `${limits.searchMaxScannedMB} MB`, 'SEARCH_MAX_SCANNED_MB'],
        [t('limits.searchRate'), `${limits.searchRateMax}`, 'SEARCH_RATE_MAX'],
        [t('limits.searchResults'), t('limits.files', { n: limits.searchMaxResults }), 'SEARCH_MAX_RESULTS'],
        [t('limits.matchesPerFile'), `${limits.searchMaxMatchesPerFile}`, 'SEARCH_MAX_MATCHES_PER_FILE'],
        [t('limits.sessionMax'), t('limits.days', { n: limits.sessionMaxDays }), 'SESSION_MAX_DAYS'],
        [t('limits.sessionIdle'), t('limits.days', { n: limits.sessionIdleDays }), 'SESSION_IDLE_DAYS'],
      ]
    : [];

  return (
    <>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('about.version', { version: __APP_VERSION__ })}</div>
            <div className="setting-desc">Obsidita{updateText && ` · ${updateText}`}</div>
          </div>
        </div>
        {update?.updateAvailable && update.latest && (
          <div className="setting-item">
            <div className="setting-info">
              <div className="setting-name" style={{ color: 'var(--interactive-accent)' }}>
                {t('about.updateAvailable', { version: update.latest })}
              </div>
              <div className="setting-desc">{t('about.updateDesc')}</div>
            </div>
            <button onClick={() => window.open(update.url, '_blank', 'noopener,noreferrer')}>
              {t('about.viewOnGithub')}
            </button>
          </div>
        )}
        {vaultStats && (
          <div className="setting-item">
            <div className="setting-info">
              <div className="setting-name">{t('about.vaultSize', { size: formatBytes(vaultStats.size) })}</div>
              <div className="setting-desc">
                {t('about.vaultCounts', {
                  notes: vaultStats.notes.toLocaleString(getLang()),
                  files: vaultStats.files.toLocaleString(getLang()),
                  folders: vaultStats.folders.toLocaleString(getLang()),
                })}
              </div>
            </div>
          </div>
        )}
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">
              {t('about.developedBy')}{' '}
              <a href="https://github.com/loft17" target="_blank" rel="noopener noreferrer">
                <strong>Jose Luis Romera</strong>
              </a>
            </div>
            <div className="setting-desc">{t('about.tagline')}</div>
          </div>
        </div>
      </div>

      {limits && (
        <>
          <h3 className="settings-heading">{t('limits.title')}</h3>
          <div className="setting-desc" style={{ marginBottom: 10 }}>
            <Trans k="limits.desc" values={{ file: <code>.env.example</code> }} />
          </div>
          <div className="settings-group">
            {limitRows.map(([name, value, env]) => (
              <div className="setting-item" key={env}>
                <div className="setting-info">
                  <div className="setting-name">{name}</div>
                  <div className="setting-desc">
                    <code>{env}</code>
                  </div>
                </div>
                <div>{value}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
