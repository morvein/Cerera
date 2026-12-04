// Localized interface
import { t } from "../i18n";
import { createContext, memo, useContext, useEffect, useState } from 'react';
import { NodeResizeControl, type NodeProps } from '@xyflow/react';
import { ConnectionHandles } from './ConnectionHandles';
import { ArrowUpRight, Download, FileText, Globe2, ImageOff } from 'lucide-react';
import { api } from '../api';
import { imageBlob, parseBoardLink } from './media';
import type { CanvasNode, GraphNode } from './model';

export const MediaActions = createContext<{
  caseId: string; resizeEnabled: boolean; openLink: (node: GraphNode) => void; saveFile: (node: GraphNode) => void;
}>({ caseId: '', resizeEnabled: false, openLink: () => {}, saveFile: () => {} });

function usePreview(caseId: string, assetId: string | undefined) {
  const [preview, setPreview] = useState<{ url?: string; error?: boolean }>({});
  useEffect(() => {
    if (!assetId) return;
    let current = true;
    let url: string | undefined;
    void api.getBoardFile(caseId, assetId).then((file) => {
      if (!current) return;
      url = URL.createObjectURL(imageBlob(file));
      setPreview({ url });
    }).catch(() => { if (current) setPreview({ error: true }); });
    return () => { current = false; if (url) URL.revokeObjectURL(url); };
  }, [caseId, assetId]);
  return { ...preview, reject: () => setPreview({ error: true }) };
}

export const MediaNode = memo(function MediaNode({ data, id, selected, isConnectable }: NodeProps<CanvasNode>) {
  const { caseId, resizeEnabled, openLink, saveFile } = useContext(MediaActions);
  const image = data.kind === 'image';
  const link = data.kind === 'link';
  const preview = usePreview(caseId, image ? data.assetId : undefined);
  const description = link ? parseBoardLink(data.url ?? '')?.host : data.description;
  const title = link ? 'Open link' : 'Save attachment';
  return <div className={`board-media board-media-${data.kind}${selected ? ' is-selected' : ''}`} title={link ? data.url : t(data.label)}>
    <ConnectionHandles label={data.label} connectable={isConnectable} />
    {image && <div className="board-media-preview">
      {preview.url ? <img src={preview.url} alt={t(data.label)} draggable={false} onError={preview.reject} />
        : <span>{preview.error ? <><ImageOff size={16} /> {t(" Preview unavailable")}</> : t("Loading image…")}</span>}
    </div>}
    <div className="board-media-caption">
      {!image && <span className="board-media-icon" aria-hidden="true">{link ? <Globe2 size={17} /> : <FileText size={17} />}</span>}
      <div><strong>{t(data.label)}</strong>{!image && <small>{description}</small>}</div>
      <button type="button" className="icon-button nodrag nopan" aria-label={`${title} ${data.label}`} title={title} onClick={(event) => {
        event.stopPropagation();
        if (link) openLink(data); else saveFile(data);
      }}>{link ? <ArrowUpRight size={17} /> : <Download size={16} />}</button>
    </div>
    {selected && resizeEnabled && <NodeResizeControl nodeId={id} position="bottom-right" minWidth={120} minHeight={image ? 96 : 74}
      maxWidth={40000} maxHeight={40000} className="board-resize" />}
  </div>;
});
