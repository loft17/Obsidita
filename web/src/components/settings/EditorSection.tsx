import { useEffect, useState, type CSSProperties } from 'react';
import {
  DEFAULT_LINE_WIDTH,
  DEFAULT_LIST_TEXT_AMOUNT,
  DEFAULT_UPDATE_DATE_PROPERTY,
  MAX_LINE_WIDTH,
  MAX_LIST_TEXT_AMOUNT,
  MIN_LINE_WIDTH,
  MIN_LIST_TEXT_AMOUNT,
  useStore,
  type ListTextTone,
} from '../../store';
import { useT } from '../../i18n';
import { IconReset } from '../Icons';

// Nombre de la propiedad de fecha que se actualiza al guardar; se guarda al salir del campo
function UpdateDatePropertyInput() {
  const name = useStore((s) => s.updateDateProperty);
  const setName = useStore((s) => s.setUpdateDateProperty);
  const [text, setText] = useState(name);
  useEffect(() => setText(name), [name]);
  return (
    <input
      className="setting-input"
      type="text"
      placeholder={DEFAULT_UPDATE_DATE_PROPERTY}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== name && setName(text)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

export default function EditorSection() {
  const showInlineTitle = useStore((s) => s.showInlineTitle);
  const setShowInlineTitle = useStore((s) => s.setShowInlineTitle);
  const showLineNumbers = useStore((s) => s.showLineNumbers);
  const setShowLineNumbers = useStore((s) => s.setShowLineNumbers);
  const readableLineLength = useStore((s) => s.readableLineLength);
  const setReadableLineLength = useStore((s) => s.setReadableLineLength);
  const lineWidth = useStore((s) => s.lineWidth);
  const setLineWidth = useStore((s) => s.setLineWidth);
  const pdfViewer = useStore((s) => s.pdfViewer);
  const setPdfViewer = useStore((s) => s.setPdfViewer);
  const renderHtml = useStore((s) => s.renderHtml);
  const setRenderHtml = useStore((s) => s.setRenderHtml);
  const autoPairBrackets = useStore((s) => s.autoPairBrackets);
  const setAutoPairBrackets = useStore((s) => s.setAutoPairBrackets);
  const autoPairMarkdown = useStore((s) => s.autoPairMarkdown);
  const setAutoPairMarkdown = useStore((s) => s.setAutoPairMarkdown);
  const updateDateOnSave = useStore((s) => s.updateDateOnSave);
  const setUpdateDateOnSave = useStore((s) => s.setUpdateDateOnSave);
  const listTextTone = useStore((s) => s.listTextTone);
  const setListTextTone = useStore((s) => s.setListTextTone);
  const listTextAmount = useStore((s) => s.listTextAmount);
  const setListTextAmount = useStore((s) => s.setListTextAmount);
  const listAmountPercent =
    ((listTextAmount - MIN_LIST_TEXT_AMOUNT) / (MAX_LIST_TEXT_AMOUNT - MIN_LIST_TEXT_AMOUNT)) * 100;
  const lineWidthPercent = ((lineWidth - MIN_LINE_WIDTH) / (MAX_LINE_WIDTH - MIN_LINE_WIDTH)) * 100;
  const t = useT();

  return (
    <>
      <h3 className="settings-heading settings-heading-first">{t('settings.behavior')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.autoPairBrackets')}</div>
            <div className="setting-desc">{t('settings.autoPairBrackets.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={autoPairBrackets} onChange={(e) => setAutoPairBrackets(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.autoPairMarkdown')}</div>
            <div className="setting-desc">{t('settings.autoPairMarkdown.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={autoPairMarkdown} onChange={(e) => setAutoPairMarkdown(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.updateDate')}</div>
            <div className="setting-desc">{t('settings.updateDate.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={updateDateOnSave} onChange={(e) => setUpdateDateOnSave(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.updateDateProperty')}</div>
            <div className="setting-desc">{t('settings.updateDateProperty.desc')}</div>
          </div>
          <UpdateDatePropertyInput />
        </div>
      </div>

      <h3 className="settings-heading">{t('settings.display')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.inlineTitle')}</div>
            <div className="setting-desc">{t('settings.inlineTitle.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={showInlineTitle} onChange={(e) => setShowInlineTitle(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.readableLine')}</div>
            <div className="setting-desc">{t('settings.readableLine.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input
              type="checkbox"
              checked={readableLineLength}
              onChange={(e) => setReadableLineLength(e.target.checked)}
            />
            <span />
          </label>
        </div>
        {readableLineLength && (
          <div className="setting-item">
            <div className="setting-info">
              <div className="setting-name">{t('settings.lineWidth')}</div>
              <div className="setting-desc">{t('settings.lineWidth.desc')}</div>
            </div>
            <div className="setting-slider">
              <button
                className="icon-btn"
                title={t('settings.resetDefault')}
                disabled={lineWidth === DEFAULT_LINE_WIDTH}
                onClick={() => setLineWidth(DEFAULT_LINE_WIDTH)}
              >
                <IconReset size={16} />
              </button>
              <span className="setting-slider-value">{lineWidth}px</span>
              <input
                type="range"
                min={MIN_LINE_WIDTH}
                max={MAX_LINE_WIDTH}
                step={10}
                value={lineWidth}
                style={{ '--slider-fill': `${lineWidthPercent}%` } as CSSProperties}
                onChange={(e) => setLineWidth(Number(e.target.value))}
              />
            </div>
          </div>
        )}
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.lineNumbers')}</div>
            <div className="setting-desc">{t('settings.lineNumbers.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={showLineNumbers} onChange={(e) => setShowLineNumbers(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.listTextTone')}</div>
            <div className="setting-desc">{t('settings.listTextTone.desc')}</div>
          </div>
          <select value={listTextTone} onChange={(e) => setListTextTone(e.target.value as ListTextTone)}>
            <option value="normal">{t('settings.listTextTone.normal')}</option>
            <option value="lighten">{t('settings.listTextTone.lighten')}</option>
            <option value="darken">{t('settings.listTextTone.darken')}</option>
          </select>
        </div>
        {listTextTone !== 'normal' && (
          <div className="setting-item">
            <div className="setting-info">
              <div className="setting-name">{t('settings.listTextAmount')}</div>
              <div className="setting-desc">{t('settings.listTextAmount.desc')}</div>
            </div>
            <div className="setting-slider">
              <span className="setting-list-preview">• {t('settings.listTextAmount.preview')}</span>
              <button
                className="icon-btn"
                title={t('settings.resetDefault')}
                disabled={listTextAmount === DEFAULT_LIST_TEXT_AMOUNT}
                onClick={() => setListTextAmount(DEFAULT_LIST_TEXT_AMOUNT)}
              >
                <IconReset size={16} />
              </button>
              <span className="setting-slider-value">{listTextAmount}%</span>
              <input
                type="range"
                min={MIN_LIST_TEXT_AMOUNT}
                max={MAX_LIST_TEXT_AMOUNT}
                step={5}
                value={listTextAmount}
                style={{ '--slider-fill': `${listAmountPercent}%` } as CSSProperties}
                onChange={(e) => setListTextAmount(Number(e.target.value))}
              />
            </div>
          </div>
        )}
      </div>

      <h3 className="settings-heading">{t('settings.editor.viewer')}</h3>
      <div className="settings-group">
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.pdfViewer')}</div>
            <div className="setting-desc">{t('settings.pdfViewer.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={pdfViewer} onChange={(e) => setPdfViewer(e.target.checked)} />
            <span />
          </label>
        </div>
        <div className="setting-item">
          <div className="setting-info">
            <div className="setting-name">{t('settings.renderHtml')}</div>
            <div className="setting-desc">{t('settings.renderHtml.desc')}</div>
          </div>
          <label className="setting-toggle">
            <input type="checkbox" checked={renderHtml} onChange={(e) => setRenderHtml(e.target.checked)} />
            <span />
          </label>
        </div>
      </div>
    </>
  );
}
