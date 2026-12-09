'use client';

import React, { useMemo, useRef, useState } from 'react';
import { GitBranch } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { CONNECTOR_KINDS, type ConnectorKind } from '@/lib/connectors';
import { cn } from '@/lib/utils';
import { activeWorkspace, useCanvas } from '@/store/canvas';

/** Toolbar popover explaining typed arrows and letting you focus on one kind. */
export default function ConnectorLegendPanel({ asToolbarButton = false }: { asToolbarButton?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const connectors = useCanvas((state) => activeWorkspace(state).connectors);
  const kindFilter = useCanvas((state) => state.connectorKindFilter);
  const setKindFilter = useCanvas((state) => state.setConnectorKindFilter);

  const counts = useMemo(() => {
    const result = new Map<ConnectorKind, number>();
    for (const connector of connectors) {
      if (!connector.kind) continue;
      result.set(connector.kind, (result.get(connector.kind) ?? 0) + 1);
    }
    return result;
  }, [connectors]);
  const untyped = connectors.filter((connector) => !connector.kind).length;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={asToolbarButton ? cn('toolbar-btn', (open || kindFilter !== null) && 'toolbar-btn-active') : cn('tool-btn', open && 'tool-btn-active')}
        onClick={() => setOpen((value) => !value)}
        title="Relationship legend — colour meanings and counts"
        aria-label="Relationship legend"
        aria-expanded={open}
      >
        <GitBranch size={14} />
        {asToolbarButton && <span className="toolbar-label">Relations</span>}
      </button>
      <Popover anchorRef={anchor} open={open} onClose={() => setOpen(false)} width={320}>
        <div className="connector-legend">
          <div className="connector-legend-head">
            <strong>Relationships</strong>
            {kindFilter !== null && (
              <button type="button" className="icon-btn icon-btn-sm" onClick={() => setKindFilter(null)} title="Show all relationships" aria-label="Show all relationships">
                <GitBranch size={13} />
              </button>
            )}
          </div>
          {CONNECTOR_KINDS.map((kind) => (
            <button
              key={kind.id}
              type="button"
              className={cn('connector-legend-row', kindFilter === kind.id && 'active', `connector-kind-${kind.id}`)}
              onClick={() => setKindFilter(kindFilter === kind.id ? null : kind.id)}
              aria-pressed={kindFilter === kind.id}
              title={kindFilter === kind.id ? 'Show all relationships' : `Focus on ${kind.label.toLowerCase()} arrows`}
            >
              <span className="connector-legend-swatch" />
              <span className="connector-legend-text">
                <strong>{kind.label}</strong>
                <small>{kind.description}</small>
              </span>
              <span className="connector-legend-count">{counts.get(kind.id) ?? 0}</span>
            </button>
          ))}
          <p className="connector-legend-note">
            Right-click an arrow to set its relationship. Other arrows fade out while a kind is selected.
            {untyped > 0 && ` ${untyped} untyped ${untyped === 1 ? 'arrow' : 'arrows'} stay neutral.`}
          </p>
        </div>
      </Popover>
    </>
  );
}
