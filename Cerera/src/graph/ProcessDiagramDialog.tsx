import { useMemo, useState } from 'react';
import { t, useLanguage } from '../i18n';
import type { Theme } from '../api';
import { Dialog, ErrorMessage } from '../ui';
import type { ConnectionAppearance, GraphContent } from './model';
import { graphSvg } from './exportImage';
import { processDiagram, processSteps, processTextStyle, type ProcessLayout } from './processDiagram';

export function ProcessDiagramDialog({ theme, connectionStyle, onClose, onCreate }: {
  theme: Theme; connectionStyle?: ConnectionAppearance; onClose: () => void; onCreate: (diagram: GraphContent) => void;
}) {
  useLanguage();
  const [text, setText] = useState(() => t('Start\nPreparation\nReview\nDecision\nResult\nFinish'));
  const [layout, setLayout] = useState<ProcessLayout>('loop');
  const result = useMemo(() => {
    const steps = processSteps(text);
    if (steps.length < 2 || steps.length > 24 || steps.some(step => step.length > 240)) return null;
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return null;
    context.font = `${processTextStyle.fontSize}px "${processTextStyle.fontFamily}"`;
    const diagram = processDiagram(steps, layout, value => context.measureText(value).width, connectionStyle);
    return { diagram, preview: graphSvg(diagram, theme, undefined, 'lines').svg };
  }, [text, layout, theme, connectionStyle]);
  return <Dialog title={t('Create diagram')} onClose={onClose}>
    <form className="form-stack dialog-form process-diagram-form" onSubmit={event => {
      event.preventDefault();
      if (result) onCreate(result.diagram);
    }}>
      <label>{t('Diagram steps')}<textarea aria-label={t('Diagram steps')} autoFocus rows={7} maxLength={6000} value={text}
        onChange={event => setText(event.target.value)} aria-describedby="process-diagram-help" /></label>
      <p id="process-diagram-help" className="muted">{t('One step per line. Text and arrows remain editable.')}</p>
      <label>{t('Diagram layout')}<select aria-label={t('Diagram layout')} value={layout} onChange={event => setLayout(event.target.value as ProcessLayout)}>
        <option value="loop">{t('Around the canvas (like the reference)')}</option>
        <option value="horizontal">{t('Left to right')}</option><option value="vertical">{t('Top to bottom')}</option>
      </select></label>
      {result ? <div className="process-diagram-preview" role="img" aria-label={t('Diagram preview')} dangerouslySetInnerHTML={{ __html: result.preview }} />
        : <ErrorMessage message="Enter 2–24 steps, up to 240 characters per step." />}
      <div className="dialog-actions"><button className="secondary" type="button" onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" disabled={!result}>{t('Add to canvas')}</button></div>
    </form>
  </Dialog>;
}
