import { useEffect, useState } from 'react';
import { syncApi, type SyncConfig, type SyncConfigUpdate, type SyncProvider } from '../../api';
import { getLang, Trans, useT, type MessageKey } from '../../i18n';
import { runSync } from '../../syncNotify';
import { errorStyle, fieldStyle } from './shared';

const INTERVAL_OPTIONS: { value: number; label: MessageKey; n?: number }[] = [
  { value: 0, label: 'sync.interval.manual' },
  { value: 5, label: 'sync.interval.minutes', n: 5 },
  { value: 15, label: 'sync.interval.minutes', n: 15 },
  { value: 30, label: 'sync.interval.minutes', n: 30 },
  { value: 60, label: 'sync.interval.hour' },
  { value: 180, label: 'sync.interval.hours', n: 3 },
  { value: 1440, label: 'sync.interval.day' },
];

const formatDate = (iso: string | null, never: string) => (iso ? new Date(iso).toLocaleString(getLang()) : never);

// La configuración y el token se guardan en el servidor (data/sync.json);
// el token nunca vuelve al navegador, solo si está guardado
export default function SyncSection() {
  const [config, setConfig] = useState<SyncConfig | null>(null);
  const [provider, setProvider] = useState<SyncProvider>('none');
  const [interval, setIntervalValue] = useState(0);
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [githubToken, setGithubToken] = useState('');
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const t = useT();

  const applyConfig = (c: SyncConfig, p: SyncProvider = c.provider) => {
    setConfig(c);
    setProvider(p);
    setIntervalValue(c.interval);
    setRepo(c.github.repo);
    setBranch(c.github.branch);
    setGithubToken('');
  };

  useEffect(() => {
    syncApi
      .get()
      .then((c) => applyConfig(c))
      .catch((err) => setMessage({ error: true, text: err.message }));
  }, []);

  // Si hay una sincronización automática en marcha, se sigue su estado
  const running = Boolean(config?.status.running);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      syncApi
        .get()
        .then((c) => setConfig((prev) => (prev ? { ...prev, status: c.status } : c)))
        .catch(() => {});
    }, 3000);
    return () => window.clearInterval(id);
  }, [running]);

  const changeProvider = (p: SyncProvider) => {
    setMessage(null);
    if (config) applyConfig(config, p);
    else setProvider(p);
  };

  const dirty =
    !!config &&
    (provider !== config.provider ||
      interval !== config.interval ||
      (provider === 'github' &&
        (repo.trim() !== config.github.repo || branch.trim() !== config.github.branch || githubToken.trim() !== '')));

  const save = async () => {
    setMessage(null);
    setBusy(true);
    const changes: SyncConfigUpdate = { provider, interval };
    if (provider === 'github') changes.github = { repo: repo.trim(), branch: branch.trim(), token: githubToken.trim() };
    try {
      applyConfig(await syncApi.configure(changes));
      setMessage({ error: false, text: t('common.saved') });
    } catch (err) {
      setMessage({ error: true, text: (err as Error).message });
    }
    setBusy(false);
  };

  const forgetToken = async () => {
    setMessage(null);
    try {
      applyConfig(await syncApi.configure({ github: { token: null } }), provider);
    } catch (err) {
      setMessage({ error: true, text: (err as Error).message });
    }
  };

  const syncNow = async () => {
    setMessage(null);
    setBusy(true);
    setConfig((prev) => (prev ? { ...prev, status: { ...prev.status, running: true } } : prev));
    try {
      // Avisa del resultado y recarga el árbol, que puede haber traído notas nuevas o cambiadas
      setConfig(await runSync());
    } catch (err) {
      setMessage({ error: true, text: (err as Error).message });
    }
    setBusy(false);
  };

  if (!config) {
    return message ? (
      <div className="setting-desc" style={errorStyle}>
        {message.text}
      </div>
    ) : null;
  }

  const hasToken = provider === 'github' && config.github.hasToken;
  const status = config.status;

  return (
    <>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('sync.service')}</div>
            <div className="setting-desc">{t('sync.service.desc')}</div>
          </div>
          <select value={provider} onChange={(e) => changeProvider(e.target.value as SyncProvider)} disabled={busy}>
            <option value="none">{t('sync.disabled')}</option>
            <option value="github">GitHub</option>
          </select>
        </div>
        {provider !== 'none' && (
          <div className="setting-item">
            <div className="setting-info">
              <div className="setting-name">{t('sync.auto')}</div>
              <div className="setting-desc">{t('sync.auto.desc')}</div>
            </div>
            <select value={interval} onChange={(e) => setIntervalValue(Number(e.target.value))} disabled={busy}>
              {INTERVAL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {t(o.label, { n: o.n ?? 0 })}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {provider === 'github' && (
        <>
          <h3 className="settings-heading">GitHub</h3>
          <div className="settings-group">
            <div className="setting-item">
              <div className="setting-info">
                <div className="setting-name">{t('sync.repo')}</div>
                <div className="setting-desc">
                  <Trans k="sync.repo.desc" values={{ example: <code>{t('sync.repo.example')}</code> }} />
                </div>
              </div>
              <input
                className="setting-input"
                style={fieldStyle}
                type="text"
                placeholder={t('sync.repo.placeholder')}
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className="setting-item">
              <div className="setting-info">
                <div className="setting-name">{t('sync.branch')}</div>
              </div>
              <input
                className="setting-input"
                style={fieldStyle}
                type="text"
                placeholder="main"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className="setting-item">
              <div className="setting-info">
                <div className="setting-name">{t('sync.token')}</div>
                <div className="setting-desc">
                  <Trans
                    k="sync.token.desc"
                    values={{ tokens: <em>Fine-grained tokens</em>, permission: <em>Contents: Read and write</em> }}
                  />
                  {hasToken && ` ${t('sync.token.saved')}`}
                </div>
              </div>
              <input
                className="setting-input"
                style={fieldStyle}
                type="password"
                autoComplete="off"
                placeholder={hasToken ? `•••••••• (${t('sync.token.savedShort')})` : 'github_pat_…'}
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>
          <div className="setting-desc" style={{ marginTop: 8 }}>
            <Trans k="sync.howItWorks" values={{ trash: <code>.trash/</code> }} />
          </div>
        </>
      )}

      <div className="setting-item" style={{ borderBottom: 'none' }}>
        <div className="setting-info">
          {message && (
            <div className="setting-desc" style={message.error ? errorStyle : undefined}>
              {message.text}
            </div>
          )}
        </div>
        <div className="setting-actions">
          {hasToken && (
            <button onClick={forgetToken} disabled={busy}>
              {t('sync.forgetToken')}
            </button>
          )}
          <button onClick={save} disabled={busy || !dirty}>
            {t('common.save')}
          </button>
        </div>
      </div>

      {config.provider !== 'none' && (
        <>
          <h3 className="settings-heading">{t('sync.status')}</h3>
          <div className="settings-group">
            <div className="setting-item">
              <div className="setting-info">
                <div className="setting-name">
                  {status.running
                    ? t('sync.running')
                    : t('sync.last', { date: formatDate(status.lastSync, t('sync.never')) })}
                </div>
                {!status.running && status.lastError && (
                  <div className="setting-desc" style={errorStyle}>
                    Error ({formatDate(status.lastAttempt, t('sync.never'))}): {status.lastError}
                  </div>
                )}
                {!status.running && !status.lastError && status.lastMessage && (
                  <div className="setting-desc">{status.lastMessage}</div>
                )}
              </div>
              <button
                onClick={syncNow}
                disabled={busy || status.running || dirty}
                title={dirty ? t('sync.saveFirst') : undefined}
              >
                {t('sync.now')}
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
