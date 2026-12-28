import { useEffect, useState, type CSSProperties } from 'react';
import { DEFAULT_IMAGE_QUALITY, useStore, type ImageAlignment, type ImageFormat } from '../../store';
import { settingsApi, type UploadExtensions } from '../../api';
import { Trans, useT } from '../../i18n';
import { IconReset } from '../Icons';
import { errorStyle } from './shared';

type AttachmentMode = 'root' | 'same' | 'sub' | 'folder';

// Traduce `attachmentFolderPath` de Obsidian a la opción del desplegable y su carpeta
const parseAttachmentSetting = (value: string): { mode: AttachmentMode; folder: string } => {
  if (value === '' || value === '/') return { mode: 'root', folder: '' };
  if (value === '.' || value === './') return { mode: 'same', folder: '' };
  if (value.startsWith('./')) return { mode: 'sub', folder: value.slice(2) };
  return { mode: 'folder', folder: value };
};

const buildAttachmentSetting = (mode: AttachmentMode, folder: string) => {
  const name = folder.trim().replace(/^\/+|\/+$/g, '') || 'attachments';
  if (mode === 'root') return '/';
  if (mode === 'same') return './';
  return mode === 'sub' ? `./${name}` : name;
};

// Se guarda en .obsidian/app.json del vault, compartido con Obsidian de escritorio
function AttachmentsSetting() {
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState<AttachmentMode>('root');
  const [folder, setFolder] = useState('');
  const [savedFolder, setSavedFolder] = useState('');
  const [error, setError] = useState('');
  const t = useT();

  useEffect(() => {
    settingsApi
      .getAttachments()
      .then((r) => {
        const parsed = parseAttachmentSetting(r.attachmentFolderPath);
        setMode(parsed.mode);
        setFolder(parsed.folder);
        setSavedFolder(parsed.folder);
        setLoaded(true);
      })
      .catch((err) => setError(err.message));
  }, []);

  const save = async (newMode: AttachmentMode, newFolder: string) => {
    setError('');
    try {
      const r = await settingsApi.setAttachments(buildAttachmentSetting(newMode, newFolder));
      const parsed = parseAttachmentSetting(r.attachmentFolderPath);
      setMode(parsed.mode);
      setFolder(parsed.folder);
      setSavedFolder(parsed.folder);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveFolder = () => folder.trim() !== savedFolder && save(mode, folder);

  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <div className="setting-name">{t('settings.attachments')}</div>
          <div className="setting-desc">{t('settings.attachments.desc')}</div>
          {error && (
            <div className="setting-desc" style={errorStyle}>
              {error}
            </div>
          )}
        </div>
        <select value={mode} disabled={!loaded} onChange={(e) => save(e.target.value as AttachmentMode, folder)}>
          <option value="root">{t('settings.attachments.root')}</option>
          <option value="same">{t('settings.attachments.same')}</option>
          <option value="sub">{t('settings.attachments.sub')}</option>
          <option value="folder">{t('settings.attachments.folder')}</option>
        </select>
      </div>
      {(mode === 'sub' || mode === 'folder') && (
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">
              {mode === 'sub' ? t('settings.attachments.subName') : t('settings.attachments.folderPath')}
            </div>
            <div className="setting-desc">
              {mode === 'sub'
                ? t('settings.attachments.subDesc', { folder: folder || 'attachments' })
                : t('settings.attachments.folderDesc')}
            </div>
          </div>
          <input
            className="setting-input"
            type="text"
            placeholder="attachments"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            onBlur={saveFolder}
            onKeyDown={(e) => e.key === 'Enter' && saveFolder()}
          />
        </div>
      )}
    </>
  );
}

function ImageAlignmentSetting() {
  const alignment = useStore((s) => s.imageAlignment);
  const setAlignment = useStore((s) => s.setImageAlignment);
  const t = useT();
  return (
    <div className="setting-item">
      <div className="setting-info">
        <label className="setting-name" htmlFor="image-alignment">{t('settings.imageAlignment')}</label>
        <div className="setting-desc">{t('settings.imageAlignment.desc')}</div>
      </div>
      <select id="image-alignment" value={alignment} onChange={(e) => setAlignment(e.target.value as ImageAlignment)}>
        <option value="left">{t('settings.imageAlignment.left')}</option>
        <option value="center">{t('settings.imageAlignment.center')}</option>
        <option value="right">{t('settings.imageAlignment.right')}</option>
      </select>
    </div>
  );
}

// Conversión de las imágenes pegadas o arrastradas al editor para que ocupen menos
function ImageFormatSetting() {
  const imageFormat = useStore((s) => s.imageFormat);
  const setImageFormat = useStore((s) => s.setImageFormat);
  const imageQuality = useStore((s) => s.imageQuality);
  const setImageQuality = useStore((s) => s.setImageQuality);
  const t = useT();
  const qualityPercent = ((imageQuality - 10) / 90) * 100;
  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <div className="setting-name">{t('settings.imageFormat')}</div>
          <div className="setting-desc">{t('settings.imageFormat.desc')}</div>
        </div>
        <select value={imageFormat} onChange={(e) => setImageFormat(e.target.value as ImageFormat)}>
          <option value="original">{t('settings.imageFormat.original')}</option>
          <option value="webp">WebP</option>
          <option value="jpg">JPG</option>
        </select>
      </div>
      {imageFormat !== 'original' && (
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.imageQuality')}</div>
            <div className="setting-desc">{t('settings.imageQuality.desc')}</div>
          </div>
          <div className="setting-slider">
            <button
              className="icon-btn"
              title={t('settings.resetDefault')}
              disabled={imageQuality === DEFAULT_IMAGE_QUALITY}
              onClick={() => setImageQuality(DEFAULT_IMAGE_QUALITY)}
            >
              <IconReset size={16} />
            </button>
            <span className="setting-slider-value">{imageQuality}</span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={imageQuality}
              style={{ '--slider-fill': `${qualityPercent}%` } as CSSProperties}
              onChange={(e) => setImageQuality(Number(e.target.value))}
            />
          </div>
        </div>
      )}
    </>
  );
}

// Extensiones que se pueden subir arrastrando archivos al explorador (se guarda en el servidor)
function UploadsSetting() {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState('');
  const [isDefault, setIsDefault] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const t = useT();

  const apply = (r: UploadExtensions) => {
    const text = r.extensions.map((e) => `.${e}`).join(', ');
    setValue(text);
    setSaved(text);
    setIsDefault(r.extensions.join() === r.defaults.join());
    setLoaded(true);
  };

  useEffect(() => {
    settingsApi
      .getUploads()
      .then(apply)
      .catch((err) => setError(err.message));
  }, []);

  const save = async (text: string) => {
    if (text.trim() === saved) return setValue(saved);
    setError('');
    try {
      apply(await settingsApi.setUploads(text));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <div className="setting-name">{t('settings.uploads')}</div>
          <div className="setting-desc">
            <Trans k="settings.uploads.desc" values={{ a: <code>.txt, .pdf</code> }} />
          </div>
          {error && (
            <div className="setting-desc" style={errorStyle}>
              {error}
            </div>
          )}
        </div>
        <button
          className="icon-btn"
          title={t('settings.resetDefault')}
          disabled={!loaded || isDefault}
          onClick={() => save('')}
        >
          <IconReset size={16} />
        </button>
      </div>
      <div className="setting-item">
        <input
          className="setting-input"
          type="text"
          disabled={!loaded}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={() => save(value)}
          onKeyDown={(e) => e.key === 'Enter' && save(value)}
        />
      </div>
    </>
  );
}

export default function FilesSection() {
  const hiddenFolders = useStore((s) => s.hiddenFolders);
  const setHiddenFolders = useStore((s) => s.setHiddenFolders);
  const hiddenExtensions = useStore((s) => s.hiddenExtensions);
  const setHiddenExtensions = useStore((s) => s.setHiddenExtensions);
  const [vaultPath, setVaultPath] = useState('');
  const [savedPath, setSavedPath] = useState('');
  const [vaultPassword, setVaultPassword] = useState('');
  const [vaultError, setVaultError] = useState('');
  const [saving, setSaving] = useState(false);
  const [includeGit, setIncludeGit] = useState(false);
  const [includeTrash, setIncludeTrash] = useState(false);
  const [includeData, setIncludeData] = useState(false);
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [downloadPassword, setDownloadPassword] = useState('');
  const [downloadCode, setDownloadCode] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [otpActive, setOtpActive] = useState(false);
  const t = useT();

  useEffect(() => {
    settingsApi
      .getVault()
      .then((r) => {
        setVaultPath(r.vaultPath);
        setSavedPath(r.vaultPath);
      })
      .catch((err) => setVaultError(err.message));
  }, []);

  useEffect(() => {
    if (!includeData) return;
    settingsApi
      .getOtp()
      .then((r) => setOtpActive(r.enabled))
      .catch(() => {});
  }, [includeData]);

  const saveVault = async () => {
    setVaultError('');
    setSaving(true);
    try {
      await settingsApi.setVault(vaultPath.trim(), vaultPassword);
      // Recargar para descartar pestañas y árbol de la bóveda anterior
      window.location.reload();
    } catch (err) {
      setVaultError((err as Error).message);
      setSaving(false);
    }
  };

  // Enlace directo sin data/; con data/ se autoriza primero con contraseña (y OTP si aplica)
  const downloadUrl = settingsApi.downloadVaultUrl({ git: includeGit, trash: includeTrash });
  const canAuthorizeDownload = !downloading && downloadPassword !== '' && (!otpActive || downloadCode.trim() !== '');

  const downloadWithData = async () => {
    setDownloadError('');
    setDownloading(true);
    try {
      const { token } = await settingsApi.authorizeVaultDownload(
        downloadPassword,
        otpActive ? downloadCode.trim() : undefined,
        includeSecrets,
      );
      // El navegador guarda el ZIP en streaming sin incluir el permiso en la URL.
      const form = document.createElement('form');
      form.method = 'post';
      form.action = downloadUrl;
      const field = document.createElement('input');
      field.type = 'hidden';
      field.name = 'token';
      field.value = token;
      form.appendChild(field);
      document.body.appendChild(form);
      try {
        form.submit();
      } finally {
        form.remove();
      }
      setDownloadPassword('');
      setDownloadCode('');
    } catch (err) {
      setDownloadError((err as Error).message);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <h3 className="settings-heading settings-heading-first">{t('settings.files.vault')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.vaultPath')}</div>
            <div className="setting-desc">{t('settings.vaultPath.desc')}</div>
            {vaultError && (
              <div className="setting-desc" style={errorStyle}>
                {vaultError}
              </div>
            )}
          </div>
        </div>
        <div className="setting-item">
          <input
            className="setting-input"
            type="text"
            value={vaultPath}
            onChange={(e) => setVaultPath(e.target.value)}
            disabled={saving}
          />
        </div>
        {vaultPath.trim() !== savedPath && (
          <div className="setting-item">
            <input
              className="setting-input"
              type="password"
              placeholder={t('password.current')}
              autoComplete="current-password"
              value={vaultPassword}
              onChange={(e) => setVaultPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && vaultPath.trim() && vaultPassword && saveVault()}
              disabled={saving}
            />
            <button onClick={saveVault} disabled={saving || !vaultPath.trim() || !vaultPassword}>
              {t('common.save')}
            </button>
          </div>
        )}
      </div>

      <h3 className="settings-heading">{t('settings.files.download')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.download.git')}</div>
            <div className="setting-desc">{t('settings.download.git.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={includeGit} onChange={(e) => setIncludeGit(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.download.trash')}</div>
            <div className="setting-desc">{t('settings.download.trash.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={includeTrash} onChange={(e) => setIncludeTrash(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.download.data')}</div>
            <div className="setting-desc">{t('settings.download.data.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input
              type="checkbox"
              checked={includeData}
              onChange={(e) => {
                setIncludeData(e.target.checked);
                if (!e.target.checked) {
                  setIncludeSecrets(false);
                  setDownloadPassword('');
                  setDownloadCode('');
                  setDownloadError('');
                }
              }}
            />
            <span />
          </label>
        </div>
        {includeData && (
          <>
            <div className="setting-item">
              <div className="setting-info">
                <div className="setting-name">{t('settings.download.secrets')}</div>
                <div className="setting-desc">{t('settings.download.secrets.desc')}</div>
              </div>
              <label className="setting-toggle">
                <input type="checkbox" checked={includeSecrets} onChange={(e) => setIncludeSecrets(e.target.checked)} />
                <span />
              </label>
            </div>
            <div className="setting-item">
              <input
                className="setting-input"
                type="password"
                placeholder={t('password.current')}
                autoComplete="current-password"
                value={downloadPassword}
                onChange={(e) => setDownloadPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && canAuthorizeDownload && downloadWithData()}
                disabled={downloading}
              />
              {otpActive && (
                <input
                  className="setting-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder={t('otp.code')}
                  maxLength={9}
                  value={downloadCode}
                  onChange={(e) => setDownloadCode(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && canAuthorizeDownload && downloadWithData()}
                  disabled={downloading}
                />
              )}
            </div>
            {downloadError && (
              <div className="setting-item">
                <div className="setting-desc" style={errorStyle}>
                  {downloadError}
                </div>
              </div>
            )}
          </>
        )}
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('common.download')}</div>
            <div className="setting-desc">{t('settings.download.desc')}</div>
          </div>
          {includeData ? (
            <button onClick={downloadWithData} disabled={!canAuthorizeDownload}>
              {t('common.download')}
            </button>
          ) : (
            <a className="button" href={downloadUrl} download>
              {t('common.download')}
            </a>
          )}
        </div>
      </div>

      <h3 className="settings-heading">{t('settings.files.attachments')}</h3>
      <div className="settings-group">
        <AttachmentsSetting />
        <ImageAlignmentSetting />
        <ImageFormatSetting />
        <UploadsSetting />
      </div>

      <h3 className="settings-heading">{t('settings.files.explorer')}</h3>
      <div className="settings-group">
        <div className="setting-item" style={{ borderBottom: 'none' }}>
          <div className="setting-info">
            <div className="setting-name">{t('settings.hiddenFolders')}</div>
            <div className="setting-desc">
              <Trans
                k="settings.hiddenFolders.desc"
                values={{ a: <code>{t('settings.hiddenFolders.example')}</code>, b: <code>_*</code> }}
              />
            </div>
          </div>
        </div>
        <div className="setting-item" style={{ paddingTop: 0 }}>
          <textarea
            className="setting-textarea"
            style={{ margin: 0 }}
            rows={6}
            placeholder={`${t('settings.hiddenFolders.example')}\n_*`}
            value={hiddenFolders}
            onChange={(e) => setHiddenFolders(e.target.value)}
          />
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.hiddenExtensions')}</div>
            <div className="setting-desc">
              <Trans k="settings.hiddenExtensions.desc" values={{ a: <code>.txt, .pdf</code> }} />
            </div>
          </div>
        </div>
        <div className="setting-item">
          <input
            className="setting-input"
            type="text"
            placeholder=".txt, .pdf"
            value={hiddenExtensions}
            onChange={(e) => setHiddenExtensions(e.target.value)}
          />
        </div>
      </div>
    </>
  );
}
