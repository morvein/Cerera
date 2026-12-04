// Localized interface
import { t, useLanguage } from "../i18n";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpFromLine, Bold, Copy, ExternalLink, ImagePlus, Italic, Trash2, Underline } from 'lucide-react';
import type { BoardFile } from '../graph/model';
import { parseBoardLink } from '../graph/media';
import { clamp, paper, type ImageFit, type PaperPage, type ReportObject } from './reportModel';

export function NumberField({ label, value, min, max, step = 1, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (next: number) => void;
}) {
  useLanguage();
  return <label>{t(label)}<input key={value} aria-label={t(label)} type="number" min={min} max={max} step={step} defaultValue={value}
    onBlur={(event) => {
      const next = event.currentTarget.valueAsNumber;
      const normalized = Number.isFinite(next) ? clamp(next, min, max) : value;
      if (normalized !== value) onChange(normalized);
      event.currentTarget.value = String(normalized);
    }} onKeyDown={(event) => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
    }} /></label>;
}

function FitField({ value, name, onChange }: { value: ImageFit; name: string; onChange: (fit: ImageFit) => void }) {
  useLanguage();
  return <label>{t(name)}<select aria-label={t(name)} value={value} onChange={(event) => onChange(event.target.value as ImageFit)}>
    <option value="contain">{t("Fit")}</option><option value="cover">{t("Fill and crop")}</option><option value="fill">{t("Stretch")}</option>
  </select></label>;
}

export function ReportInspector({ page, object, images, guides, busy, onPage, onObject, onGuides, onPickBackground, onDuplicate, onRemove, onLayer, onOpenLink, onError }: {
  page: PaperPage; object?: ReportObject; images: BoardFile[]; guides: boolean; busy: boolean;
  onPage: (value: Partial<PaperPage>) => void; onObject: (value: ReportObject) => void; onGuides: () => void;
  onPickBackground: () => void; onDuplicate: () => void; onRemove: () => void; onLayer: (top: boolean) => void;
  onOpenLink: (url: string) => void; onError: (message: string) => void;
}) {
  useLanguage();
  const index = object ? page.objects.findIndex((item) => item.id === object.id) : -1;
  return <aside className="paper-inspector" aria-label={t("Report properties")}>
    {object && <section>
      <h3>{object.kind === 'image' ? t("Image") : object.kind === 'link' ? t("Link") : t("Text box")}</h3>
      <div className="paper-fields">
        <NumberField label={t("X")} value={object.x} min={0} max={paper.width - object.width} step={.1} onChange={(x) => onObject({ ...object, x })} />
        <NumberField label={t("Y")} value={object.y} min={0} max={paper.height - object.height} step={.1} onChange={(y) => onObject({ ...object, y })} />
        <NumberField label={t("Width")} value={object.width} min={18} max={paper.width - object.x} step={.1} onChange={(width) => onObject({ ...object, width })} />
        <NumberField label={t("Height")} value={object.height} min={18} max={paper.height - object.y} step={.1} onChange={(height) => onObject({ ...object, height })} />
      </div>
      {object.kind === 'image' ? <FitField value={object.fit} name="Image fit" onChange={(fit) => onObject({ ...object, fit })} /> : <>
        <div className="paper-fields">
          <label>{t("Font")}<select aria-label={t("Font")} value={object.font} onChange={(event) => onObject({ ...object, font: event.target.value as typeof object.font })}>
            <option value="sans">{t("Sans serif")}</option><option value="serif">{t("Serif")}</option><option value="mono">{t("Monospace")}</option>
          </select></label>
          <NumberField label={t("Font size")} value={object.size} min={8} max={160} onChange={(size) => onObject({ ...object, size })} />
          <NumberField label={t("Text inset")} value={object.padding} min={0} max={60} onChange={(padding) => onObject({ ...object, padding })} />
          <NumberField label={t("Line spacing")} value={object.lineHeight} min={1} max={2.4} step={.1} onChange={(lineHeight) => onObject({ ...object, lineHeight })} />
        </div>
        <div className="paper-actions" role="group" aria-label={t("Text decoration")}>
          {([['bold', Bold], ['italic', Italic], ['underline', Underline]] as const).map(([style, Icon]) =>
            <button key={style} type="button" className="icon-button" aria-label={style} title={style} aria-pressed={object[style]}
              onClick={() => onObject({ ...object, [style]: !object[style] })}><Icon size={15} /></button>)}
          <label className="paper-color"><span>{t("Ink")}</span><input type="color" aria-label={t("Text color")} value={object.color} onChange={(event) => onObject({ ...object, color: event.target.value })} /></label>
        </div>
        <div className="paper-actions" role="group" aria-label={t("Text alignment")}>
          {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight], ['justify', AlignJustify]] as const).map(([align, Icon]) =>
            <button key={align} type="button" className="icon-button" title={t("Align {0}", align)} aria-label={t("Align {0}", align)} aria-pressed={object.align === align}
              onClick={() => onObject({ ...object, align })}><Icon size={16} /></button>)}
        </div>
        {object.kind === 'link' && <div className="paper-link-settings">
          <label>{t("Web address")}<input key={object.url} aria-label={t("Object web address")} defaultValue={object.url} maxLength={2048} onBlur={(event) => {
            const url = parseBoardLink(event.currentTarget.value);
            if (url) { if (url.href !== object.url) onObject({ ...object, url: url.href }); }
            else { event.currentTarget.value = object.url; onError('Use a valid HTTP or HTTPS address.'); }
          }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} /></label>
          <button type="button" className="icon-button" aria-label={t("Open report link")} title={t("Open report link")} onClick={() => onOpenLink(object.url)}><ExternalLink size={15} /></button>
        </div>}
      </>}
      <div className="paper-actions paper-layer-controls" aria-label={t("Object actions")}>
        <button type="button" className="icon-button" disabled={index === page.objects.length - 1} title={t("Bring to front")} aria-label={t("Bring to front")} onClick={() => onLayer(true)}><ArrowUpFromLine size={15} /></button>
        <button type="button" className="icon-button" disabled={index === 0} title={t("Send to back")} aria-label={t("Send to back")} onClick={() => onLayer(false)}><ArrowDownToLine size={15} /></button>
        <button type="button" className="icon-button" disabled={page.objects.length >= paper.maxObjects} title={t("Duplicate object")} aria-label={t("Duplicate object")} onClick={onDuplicate}><Copy size={15} /></button>
        <button type="button" className="icon-button danger-icon" title={t("Delete object")} aria-label={t("Delete object")} onClick={onRemove}><Trash2 size={15} /></button>
      </div>
    </section>}
    <section>
      <h3>{t("Page")}</h3>
      <NumberField label={t("Page margin")} value={page.margin} min={0} max={160} onChange={(margin) => onPage({ margin })} />
      <label className="check-label"><input type="checkbox" checked={guides} onChange={onGuides} /> {t(" Show margin guides")}</label>
      <label className="paper-color"><span>{t("Background")}</span><input type="color" aria-label={t("Background color")} value={page.background} onChange={(event) => onPage({ background: event.target.value })} /></label>
      <button type="button" className="secondary small" disabled={busy} onClick={onPickBackground}><ImagePlus size={15} /> {t(" Background image")}</button>
      {images.length > 0 && <label>{t("Use case image")}<select aria-label={t("Use case image as background")} value={page.image ?? ''} onChange={(event) => onPage({ image: event.target.value || undefined })}>
        <option value="">{t("None")}</option>{images.map((image) => <option key={image.id} value={image.id}>{image.name}</option>)}
      </select></label>}
      {page.image && <><FitField name="Background fit" value={page.backgroundFit} onChange={(backgroundFit) => onPage({ backgroundFit })} />
        <button type="button" className="text-button" onClick={() => onPage({ image: undefined })}>{t("Remove background image")}</button></>}
    </section>
  </aside>;
}
