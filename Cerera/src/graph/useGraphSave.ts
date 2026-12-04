import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorText, type ConfirmReportSave } from '../api';
import type { GraphDocument, GraphSnapshot, GraphSummary } from './model';

export type SaveGraph = (options?: { confirmReportSave: ConfirmReportSave; closingWindow?: boolean; preserveDraft?: boolean }) => Promise<boolean>;
export type RegisterGraphSave = (save: SaveGraph) => () => void;
type SaveState = { status: 'saved' | 'saving' } | { status: 'error'; message: string };

export function useGraphSave(caseId: string, document: GraphDocument, onSaved: (graph: GraphSummary) => void, registerSave: RegisterGraphSave) {
  const [state, setState] = useState<SaveState>({ status: 'saved' });
  const latest = useRef({ title: document.title, snapshot: document.snapshot, sequence: 0 });
  const persisted = useRef({ revision: document.revision, sequence: 0 });
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const flush = useCallback((): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (inFlight.current) return inFlight.current;
    if (persisted.current.sequence === latest.current.sequence) return Promise.resolve(true);
    inFlight.current = (async () => {
      try {
        while (persisted.current.sequence !== latest.current.sequence) {
          const { sequence, title, snapshot } = latest.current;
          setState({ status: 'saving' });
          const saved = await api.saveGraph(caseId, document.id, { title, snapshot, revision: persisted.current.revision });
          persisted.current = { revision: saved.revision, sequence };
          onSaved(saved);
        }
        setState({ status: 'saved' });
        return true;
      } catch (failure) {
        setState({ status: 'error', message: errorText(failure) });
        return false;
      }
    })().finally(() => { inFlight.current = null; });
    return inFlight.current;
  }, [caseId, document.id, onSaved]);

  useEffect(() => {
    const unregister = registerSave(flush);
    return () => { window.clearTimeout(timer.current); unregister(); };
  }, [flush, registerSave]);

  function enqueue(title: string, snapshot: GraphSnapshot) {
    latest.current = { title, snapshot, sequence: latest.current.sequence + 1 };
    setState({ status: 'saving' });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), 320);
  }

  return { state, enqueue, flush };
}
