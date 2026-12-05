'use client';

import React, { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowLeftRight, ArrowRight, GitBranch, Trash2, Type, X } from 'lucide-react';
import { activeWorkspace, hiddenResourceIds, useCanvas, type Resource } from '@/store/canvas';
import { useConnectUi } from '@/store/connect';
import { useFocus } from '@/store/focus';
import { isFilterActive, matchesFilter } from '@/lib/canvas-filter';
import { getLiveRect, useLiveRectVersion } from '@/lib/live-rects';
import {
  anchorPoint,
  CONNECTOR_KINDS,
  connectorGeometry,
  connectorKindMeta,
  hitTestBox,
  nearestSide,
  oppositeSide,
  pickTargetSide,
  type Box,
  type Connector,
  type ConnectorKind,
  type Point,
  type Side,
} from '@/lib/connectors';
import { openContextMenu, type MenuEntry } from '@/components/ui/ContextMenu';
import { promptDialog } from '@/store/dialogs';
import { edgePanVelocity } from '@/lib/edge-pan';
import { cn } from '@/lib/utils';

const SIDES: Side[] = ['n', 'e', 's', 'w'];
const MIN_DRAG_TO_CREATE = 36;

function boxOf(resource: Resource): Box {
  return getLiveRect(resource.id) ?? resource;
}

async function editLabel(connector: Connector) {
  const value = await promptDialog({
    title: 'Connector label',
    initialValue: connector.label ?? '',
    placeholder: 'e.g. causes, contradicts, example of…',
    confirmLabel: 'Save',
  });
  if (value === null) return;
  useCanvas.getState().updateConnector(connector.id, { label: value.trim().slice(0, 120) || undefined });
}

function connectorMenu(connector: Connector): MenuEntry[] {
  const canvas = useCanvas.getState();
  const items: MenuEntry[] = [
    { label: connector.label ? 'Edit label…' : 'Add label…', icon: <Type size={13} />, onSelect: () => void editLabel(connector) },
  ];
  if (connector.label) {
    items.push({ label: 'Remove label', icon: <X size={13} />, onSelect: () => canvas.updateConnector(connector.id, { label: undefined }) });
  }
  items.push(
    'separator',
    { label: connector.kind ? `Relationship: ${connectorKindMeta(connector.kind).label}` : 'Relationship: Link', icon: <GitBranch size={13} />, disabled: true, onSelect: () => {} },
    ...CONNECTOR_KINDS.map((kind) => ({
      label: `${connector.kind === kind.id ? '✓ ' : ''}${kind.label}`,
      icon: <span className={`connector-kind-dot connector-kind-${kind.id}`} />,
      onSelect: () => canvas.updateConnector(connector.id, { kind: connector.kind === kind.id ? undefined : kind.id }),
    })),
    ...(connector.kind
      ? [{ label: 'Clear relationship', icon: <X size={13} />, onSelect: () => canvas.updateConnector(connector.id, { kind: undefined }) }]
      : []),
    'separator',
    {
      label: connector.arrow ? 'Hide arrowhead' : 'Show arrowhead',
      icon: <ArrowRight size={13} />,
      onSelect: () => canvas.updateConnector(connector.id, { arrow: !connector.arrow }),
    },
    {
      label: 'Reverse direction',
      icon: <ArrowLeftRight size={13} />,
      onSelect: () =>
        canvas.updateConnector(connector.id, {
          from: connector.to,
          to: connector.from,
          fromSide: connector.toSide,
          toSide: connector.fromSide,
        }),
    },
    'separator',
    { label: 'Delete connector', icon: <Trash2 size={13} />, danger: true, onSelect: () => canvas.removeConnector(connector.id) },
  );
  return items;
}

interface Props {
  clientToWorld: (clientX: number, clientY: number) => Point;
}

export default function ConnectorLayer({ clientToWorld }: Props) {
  // Pan changes view.x/y but not these values, so subscribing to primitives
  // keeps the whole connector layer out of every pan frame.
  const parts = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return {
      resources: workspace.resources,
      connectors: workspace.connectors,
      groups: workspace.groups,
      stacks: workspace.stacks,
      regions: workspace.regions,
      zoom: workspace.view.zoom,
    };
  }));
  const selectedId = useCanvas((state) => state.selectedId);
  const selectedConnectorId = useCanvas((state) => state.selectedConnectorId);
  const hoverId = useConnectUi((state) => state.hoverId);
  const drag = useConnectUi((state) => state.drag);
  const filter = useCanvas((state) => state.filter);
  const kindFilter = useCanvas((state) => state.connectorKindFilter);
  const focusedId = useFocus((state) => state.focusedId);
  const [keyboardStart, setKeyboardStart] = useState<{ fromId: string; fromSide: Side } | null>(null);
  const liveVersion = useLiveRectVersion();

  const hidden = useMemo(
    () => hiddenResourceIds(activeWorkspace(useCanvas.getState())),
    [parts.resources, parts.connectors, parts.groups, parts.stacks, parts.regions],
  );
  const visible = useMemo(
    () => parts.resources.filter((resource) => !resource.minimized && !hidden.has(resource.id)),
    [parts.resources, hidden],
  );
  const boxes = useMemo(() => new Map<string, Box>(visible.map((resource) => [resource.id, boxOf(resource)])), [visible, liveVersion]);
  const dimmedIds = useMemo(() => {
    if (!isFilterActive(filter)) return new Set<string>();
    return new Set(visible.filter((resource) => !resource.maximized && resource.id !== focusedId && !matchesFilter(resource, filter)).map((resource) => resource.id));
  }, [visible, filter, focusedId]);
  const zoom = parts.zoom;
  const arrowSize = Math.min(34, Math.max(9, 11 / zoom));
  const handleSize = Math.min(40, Math.max(12, 14 / zoom));
  const uiScale = Math.min(3, 1 / zoom);
  if (visible.some((resource) => resource.maximized)) return null;

  const startConnect = (event: React.PointerEvent, fromId: string, fromSide: Side) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const ui = useConnectUi.getState();
    const origin = clientToWorld(event.clientX, event.clientY);
    ui.setDrag({ fromId, fromSide, pointer: origin, targetId: null, targetSide: null });

    // Snapshot candidates once per drag. Recomputing hiddenResourceIds() for
    // every resource on every pointermove was quadratic in window count.
    const canvasState = useCanvas.getState();
    const active = canvasState.workspaces.find((w) => w.id === canvasState.activeWorkspaceId);
    const hidden = active ? hiddenResourceIds(active) : new Set<string>();
    const candidates = (active?.resources ?? [])
      .filter((r) => !r.minimized && !hidden.has(r.id))
      .map((r) => ({ ...r, ...boxOf(r) }));
    const targetAt = (world: Point) => hitTestBox(candidates, world, fromId);

    const onMove = (e: PointerEvent) => {
      const surface = document.querySelector('.canvas-viewport');
      if (surface) {
        const pan = edgePanVelocity({ x: e.clientX, y: e.clientY }, surface.getBoundingClientRect());
        if (pan.x !== 0 || pan.y !== 0) useCanvas.getState().panBy(pan.x, pan.y);
      }
      const world = clientToWorld(e.clientX, e.clientY);
      const target = targetAt(world);
      const targetBox = target ? boxOf(target) : null;
      const sourceResource = useCanvas
        .getState()
        .workspaces.find((w) => w.id === useCanvas.getState().activeWorkspaceId)
        ?.resources.find((r) => r.id === fromId);
      const facing = sourceResource ? anchorPoint(boxOf(sourceResource), fromSide) : origin;
      ui.setDrag({
        fromId,
        fromSide,
        pointer: world,
        targetId: target?.id ?? null,
        targetSide: targetBox ? pickTargetSide(targetBox, world, facing) : null,
      });
    };

    const finish = (e: PointerEvent) => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', onKeyDown, true);
      const world = clientToWorld(e.clientX, e.clientY);
      ui.setDrag(null);
      // Re-evaluate at the release point: the last pointermove can be stale or
      // coalesced, so trusting it connects to the wrong window (or creates a
      // card) when the user releases quickly.
      const dropTarget = targetAt(world);
      const sourceResource = useCanvas
        .getState()
        .workspaces.find((w) => w.id === useCanvas.getState().activeWorkspaceId)
        ?.resources.find((r) => r.id === fromId);
      const facing = sourceResource ? anchorPoint(boxOf(sourceResource), fromSide) : origin;
      const dropSide = dropTarget ? pickTargetSide(boxOf(dropTarget), world, facing) : null;
      const canvas = useCanvas.getState();
      if (dropTarget && dropSide) {
        canvas.addConnector({ from: fromId, to: dropTarget.id, fromSide, toSide: dropSide });
        return;
      }
      const source = canvas.workspaces.find((w) => w.id === canvas.activeWorkspaceId)?.resources.find((r) => r.id === fromId);
      if (!source || Math.hypot(world.x - origin.x, world.y - origin.y) < MIN_DRAG_TO_CREATE) return;
      const cardId = canvas.addCard({ title: 'Card', content: '', center: world });
      const card = useCanvas.getState().workspaces.find((w) => w.id === useCanvas.getState().activeWorkspaceId)?.resources.find((r) => r.id === cardId);
      if (!card) return;
      const sourceAnchor = anchorPoint(boxOf(source), fromSide);
      useCanvas.getState().addConnector({ from: fromId, to: cardId, fromSide, toSide: nearestSide(card, sourceAnchor) });
      useCanvas.getState().select(cardId);
    };

    const cancel = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', onKeyDown, true);
      ui.setDrag(null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancel();
      }
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('keydown', onKeyDown, true);
  };

  const handleOwnerId = drag?.fromId ?? hoverId ?? selectedId;
  const handleOwner = handleOwnerId ? visible.find((r) => r.id === handleOwnerId) : undefined;

  const rendered = useMemo(() => parts.connectors.flatMap((connector) => {
    const a = boxes.get(connector.from);
    const b = boxes.get(connector.to);
    if (!a || !b) return [];
    const geometry = connectorGeometry(anchorPoint(a, connector.fromSide), connector.fromSide, anchorPoint(b, connector.toSide), connector.toSide, arrowSize, connector.arrow);
    return [{ connector, geometry }];
  }), [parts.connectors, boxes, arrowSize]);

  const selected = rendered.find((entry) => entry.connector.id === selectedConnectorId);

  let preview: { d: string; arrow: string | null } | null = null;
  let targetBox: Box | null = null;
  if (drag) {
    const fromBox = boxes.get(drag.fromId);
    if (fromBox) {
      const start = anchorPoint(fromBox, drag.fromSide);
      targetBox = drag.targetId ? (boxes.get(drag.targetId) ?? null) : null;
      if (targetBox && drag.targetSide) {
        preview = connectorGeometry(start, drag.fromSide, anchorPoint(targetBox, drag.targetSide), drag.targetSide, arrowSize, true);
      } else {
        preview = connectorGeometry(start, drag.fromSide, drag.pointer, oppositeSide(drag.fromSide), arrowSize, true);
      }
    }
  }

  const nameOf = (id: string) => parts.resources.find((resource) => resource.id === id)?.title ?? id;

  return (
    <>
      <div className="connector-layer" aria-hidden={rendered.length === 0 ? true : undefined}>
        <svg className="connector-svg" width="1" height="1">
          {rendered.map(({ connector, geometry }) => {
            const active = connector.id === selectedConnectorId;
            const faded = dimmedIds.has(connector.from) || dimmedIds.has(connector.to)
              || (kindFilter !== null && connector.kind !== kindFilter);
            return (
              <g key={connector.id} className={cn('connector', connector.kind && `connector-kind-${connector.kind}`, active && 'connector-active', faded && 'connector-filter-dim')}>
                <path
                  className="connector-hit"
                  d={geometry.d}
                  data-canvas-ui
                  tabIndex={0}
                  role="button"
                  aria-label={`${connectorKindMeta(connector.kind).label}: ${nameOf(connector.from)} to ${nameOf(connector.to)}. Press Enter to select, Delete to remove.`}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      useCanvas.getState().selectConnector(connector.id);
                    } else if (event.key === 'Delete' || event.key === 'Backspace') {
                      event.preventDefault();
                      useCanvas.getState().removeConnector(connector.id);
                    }
                  }}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.stopPropagation();
                    useCanvas.getState().selectConnector(connector.id);
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                    void editLabel(connector);
                  }}
                  onContextMenu={(event) => {
                    useCanvas.getState().selectConnector(connector.id);
                    openContextMenu(event, connectorMenu(connector));
                  }}
                />
                <path className="connector-line" d={geometry.d} />
                {geometry.arrow && <polygon className="connector-arrow" points={geometry.arrow} />}
              </g>
            );
          })}
          {preview && (
            <g className="connector connector-preview">
              <path className="connector-line" d={preview.d} />
              {preview.arrow && <polygon className="connector-arrow" points={preview.arrow} />}
            </g>
          )}
        </svg>
        {rendered.map(({ connector, geometry }) =>
          connector.label ? (
            <button
              key={connector.id}
              type="button"
              data-canvas-ui
              className={cn('connector-label', connector.kind && `connector-kind-${connector.kind}`, connector.id === selectedConnectorId && 'connector-label-active', (dimmedIds.has(connector.from) || dimmedIds.has(connector.to) || (kindFilter !== null && connector.kind !== kindFilter)) && 'connector-filter-dim')}
              style={{ left: geometry.mid.x, top: geometry.mid.y, transform: `translate(-50%, -50%) scale(${uiScale})` }}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => useCanvas.getState().selectConnector(connector.id)}
              onDoubleClick={() => void editLabel(connector)}
              onContextMenu={(event) => {
                useCanvas.getState().selectConnector(connector.id);
                openContextMenu(event, connectorMenu(connector));
              }}
              dir="auto"
            >
              {connector.label}
            </button>
          ) : null,
        )}
        {targetBox && (
          <div
            className="connector-target"
            style={{ left: targetBox.x - 4, top: targetBox.y - 4, width: targetBox.width + 8, height: targetBox.height + 8 }}
          />
        )}
      </div>

      <div className="connector-overlay">
        {handleOwner &&
          SIDES.map((side) => {
            const point = anchorPoint(boxOf(handleOwner), side);
            const isTarget = drag?.targetId === handleOwner.id && drag.targetSide === side;
            return (
              <button
                key={side}
                type="button"
                data-canvas-ui
                data-handle-for={handleOwner.id}
                className={isTarget ? 'connector-handle connector-handle-target' : 'connector-handle'}
                style={{ left: point.x, top: point.y, width: handleSize, height: handleSize }}
                onPointerDown={(event) => startConnect(event, handleOwner.id, side)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    useConnectUi.getState().setDrag(null);
                    setKeyboardStart(null);
                    return;
                  }
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (!keyboardStart) {
                    setKeyboardStart({ fromId: handleOwner.id, fromSide: side });
                    useConnectUi.getState().setDrag({
                      fromId: handleOwner.id, fromSide: side, pointer: point, targetId: null, targetSide: null,
                    });
                    return;
                  }
                  if (keyboardStart.fromId === handleOwner.id && keyboardStart.fromSide === side) {
                    useConnectUi.getState().setDrag(null);
                    setKeyboardStart(null);
                    return;
                  }
                  useCanvas.getState().addConnector({
                    from: keyboardStart.fromId,
                    to: handleOwner.id,
                    fromSide: keyboardStart.fromSide,
                    toSide: side,
                  });
                  useConnectUi.getState().setDrag(null);
                  setKeyboardStart(null);
                }}
                title={keyboardStart ? 'Press Enter here to finish the connector' : 'Drag to connect, or press Enter and choose another handle'}
                aria-label={`Connect ${handleOwner.title} from the ${side} side. Press Enter to start or finish, Escape to cancel.`}
              />
            );
          })}
        {selected && !drag && (
          <div
            className="connector-toolbar"
            data-canvas-ui
            style={{ left: selected.geometry.mid.x, top: selected.geometry.mid.y, transform: `translate(-50%, calc(-100% - 10px)) scale(${uiScale})` }}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <button type="button" title="Label" aria-label="Label" onClick={() => void editLabel(selected.connector)}>
              <Type size={13} />
            </button>
            <button
              type="button"
              title={selected.connector.arrow ? 'Hide arrowhead' : 'Show arrowhead'}
              aria-label={selected.connector.arrow ? 'Hide arrowhead' : 'Show arrowhead'}
              className={selected.connector.arrow ? 'is-on' : undefined}
              onClick={() => useCanvas.getState().updateConnector(selected.connector.id, { arrow: !selected.connector.arrow })}
            >
              <ArrowRight size={13} />
            </button>
            <button
              type="button"
              title="Reverse direction" aria-label="Reverse direction"
              onClick={() =>
                useCanvas.getState().updateConnector(selected.connector.id, {
                  from: selected.connector.to,
                  to: selected.connector.from,
                  fromSide: selected.connector.toSide,
                  toSide: selected.connector.fromSide,
                })
              }
            >
              <ArrowLeftRight size={13} />
            </button>
            <button type="button" title="Delete (Del)" aria-label="Delete (Del)" className="danger" onClick={() => useCanvas.getState().removeConnector(selected.connector.id)}>
              <Trash2 size={13} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
