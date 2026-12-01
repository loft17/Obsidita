import { useStore } from '../../store';
import { useT } from '../../i18n';

export default function TablesSection() {
  const t = useT();
  const tableNumberColumns = useStore((s) => s.tableNumberColumns);
  const setTableNumberColumns = useStore((s) => s.setTableNumberColumns);
  const tableSortToFile = useStore((s) => s.tableSortToFile);
  const setTableSortToFile = useStore((s) => s.setTableSortToFile);
  const tableTitleRow = useStore((s) => s.tableTitleRow);
  const setTableTitleRow = useStore((s) => s.setTableTitleRow);
  const tableTitleColor = useStore((s) => s.tableTitleColor);
  const setTableTitleColor = useStore((s) => s.setTableTitleColor);
  const tableShowCount = useStore((s) => s.tableShowCount);
  const setTableShowCount = useStore((s) => s.setTableShowCount);
  const tableSearchFilters = useStore((s) => s.tableSearchFilters);
  const setTableSearchFilters = useStore((s) => s.setTableSearchFilters);
  const tableWide = useStore((s) => s.tableWide);
  const setTableWide = useStore((s) => s.setTableWide);

  return (
    <>
      <h3 className="settings-heading settings-heading-first">{t('settings.behavior')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableNumbers')}</div>
            <div className="setting-desc">{t('settings.tableNumbers.desc')}</div>
          </div>
        </div>
        <div className="setting-item">
          <input
            className="setting-input"
            type="text"
            placeholder="#, número, orden"
            value={tableNumberColumns}
            onChange={(e) => setTableNumberColumns(e.target.value)}
          />
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableSortToFile')}</div>
            <div className="setting-desc">{t('settings.tableSortToFile.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={tableSortToFile} onChange={(e) => setTableSortToFile(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableSearchFilters')}</div>
            <div className="setting-desc">{t('settings.tableSearchFilters.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={tableSearchFilters} onChange={(e) => setTableSearchFilters(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>

      <h3 className="settings-heading">{t('settings.display')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableTitle')}</div>
            <div className="setting-desc">{t('settings.tableTitle.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={tableTitleRow} onChange={(e) => setTableTitleRow(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableTitleColor')}</div>
          </div>
          <div className="setting-color">
            <input
              className="setting-color-input"
              type="color"
              value={tableTitleColor}
              disabled={!tableTitleRow}
              onChange={(e) => setTableTitleColor(e.target.value)}
            />
            <code>{tableTitleColor}</code>
          </div>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableCount')}</div>
            <div className="setting-desc">{t('settings.tableCount.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={tableShowCount} onChange={(e) => setTableShowCount(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.tableWide')}</div>
            <div className="setting-desc">{t('settings.tableWide.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={tableWide} onChange={(e) => setTableWide(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>
    </>
  );
}
