import { Handle, Position } from '@xyflow/react';
import { t } from '../i18n';

// Loose connection mode lets either handle act as the start or end of a line.
export function ConnectionHandles({ label, connectable }: { label: string; connectable: boolean }) {
  return <>
    <Handle id="left" type="source" position={Position.Left} isConnectable={connectable} aria-label={t('Connection on the left of {0}', label)} />
    <Handle id="right" type="source" position={Position.Right} isConnectable={connectable} aria-label={t('Connection on the right of {0}', label)} />
    <Handle id="top" type="source" position={Position.Top} isConnectable={connectable} aria-label={t('Connection above {0}', label)} />
    <Handle id="bottom" type="source" position={Position.Bottom} isConnectable={connectable} aria-label={t('Connection below {0}', label)} />
  </>;
}
