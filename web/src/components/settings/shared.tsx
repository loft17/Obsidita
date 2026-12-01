import { useEffect, useState } from 'react';
import { settingsApi, type ServerLimits } from '../../api';
import { useT, type MessageKey } from '../../i18n';

export const errorStyle = { color: 'var(--text-error, #e5484d)' };
export const fieldStyle = { flex: '0 1 280px', minWidth: 0 };

// Límites del servidor (variables de entorno); null mientras se cargan o si falla la petición
export function useServerLimits() {
  const [limits, setLimits] = useState<ServerLimits | null>(null);
  useEffect(() => {
    settingsApi
      .getLimits()
      .then(setLimits)
      .catch(() => {});
  }, []);
  return limits;
}

// Preferencia global del servidor aplicada vía CSP: afecta a todos los dispositivos y requiere recargar
export function ReloadToggleSetting({
  name,
  desc,
  load,
  save,
}: {
  name: MessageKey;
  desc: MessageKey;
  load: () => Promise<boolean>;
  save: (value: boolean) => Promise<boolean>;
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState('');
  const t = useT();

  // Solo se lee al abrir: `load` cambia en cada render del padre y no debe repetir la petición
  useEffect(() => {
    load()
      .then(setEnabled)
      .catch((err) => setError((err as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (value: boolean) => {
    setError('');
    try {
      setEnabled(await save(value));
      setChanged(true);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="setting-item">
      <div className="setting-info">
        <div className="setting-name">{t(name)}</div>
        <div className="setting-desc">{t(desc)}</div>
        {error && (
          <div className="setting-desc" style={errorStyle}>
            {error}
          </div>
        )}
      </div>
      <div className="setting-slider">
        {changed && <button onClick={() => window.location.reload()}>{t('settings.remoteImages.reload')}</button>}
        <label className="setting-toggle">
          <input
            type="checkbox"
            checked={!!enabled}
            disabled={enabled === null}
            onChange={(e) => toggle(e.target.checked)}
          />
          <span />
        </label>
      </div>
    </div>
  );
}
