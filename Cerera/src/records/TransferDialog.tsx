import { t, useLanguage } from "../i18n";
import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { Dialog, ErrorMessage } from "../ui";
import type { WorkspaceRecord } from "./types";

export function TransferDialog({ caseId, sourceId, sourceKind = "systematisation", diagrams = {}, onClose, onDone }: { caseId:string; sourceId:string; sourceKind?:"systematisation" | "hypothesis" | "dossier"; diagrams?:Record<string, string>; onClose:() => void; onDone:(report:WorkspaceRecord) => void }) {
  useLanguage();
  const [reports, setReports] = useState<WorkspaceRecord[]>([]);
  const [target, setTarget] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    void api.listRecords(caseId, 'report').then(items => { if (active) setReports(items.filter(item => !item.deletedAt && item.fields.reportMode === 'flow' && item.flow)); })
      .catch(failure => { if (active) setError(errorText(failure)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [caseId, reload]);
  return <Dialog title={t("Перенести в Report")} busy={busy} onClose={onClose}><form className="dialog-form form-stack" onSubmit={async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { onDone(await (sourceKind === "dossier" ? api.transferDossier(caseId, sourceId, target || null, diagrams)
      : (sourceKind === "hypothesis" ? api.transferHypothesis : api.transferSystematisation)(caseId, sourceId, target || null))); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }}><p>{t("Весь документ будет перенесен вместе с разделами, списками и таблицами. В Reports можно редактировать текст и ячейки.")}</p>
    <label>{t("Куда перенести")}<select aria-label={t("Куда перенести")} value={target} disabled={loading || busy} onChange={event => setTarget(event.target.value)}><option value="">{t("Создать новый отчет")}</option>{reports.map(report => <option key={report.id} value={report.id}>{report.title}</option>)}</select></label>
    <small>{loading ? t("Загрузка отчетов…") : target ? t("Документ добавится в конец выбранного отчета с новой страницы.") : t("В разделе Reports появится отдельная редактируемая копия.")}</small>
    <ErrorMessage message={error} />{error && <button type="button" className="secondary small" onClick={() => setReload(value => value + 1)}>{t("Обновить список")}</button>}
    <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>{t("Отмена")}</button><button className="primary" disabled={loading || busy}>{busy ? t("Перенос…") : t("Перенести и открыть")}</button></div>
  </form></Dialog>;
}
