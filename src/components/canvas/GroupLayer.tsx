'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronRight, MoreHorizontal } from 'lucide-react';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import { getLiveRect, useLiveRectVersion } from '@/lib/live-rects';
import { dragWindows } from '@/lib/drag-windows';
import { collapsedRect, frameRect, type Group } from '@/lib/groups';
import { CARD_COLORS } from '@/lib/cards';
import { colorName, isColorLabel } from '@/lib/groups';
import { groupMenu } from '@/lib/group-actions';
import { openContextMenu, type MenuEntry } from '@/components/ui/ContextMenu';
import { cn } from '@/lib/utils';

function TitleEditor({ initial, onDone }: { initial: string; onDone: (value: string | null) => void }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="group-title-input"
      value={value}
      maxLength={80}
      dir="auto"
      onChange={(event) => setValue(event.target.value)}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={() => onDone(value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') onDone(value);
        else if (event.key === 'Escape') onDone(null);
      }}
    />
  );
}

export default function GroupLayer() {
  // Only groups/resources are needed here — subscribing to the whole workspace
  // would re-render every group on each pan frame, which only changes view x/y.
  const { groups, resources } = useCanvas(useShallow((state) => {
    const workspace = activeWorkspace(state);
    return { groups: workspace.groups, resources: workspace.resources };
  }));
  const selectedIds = useCanvas((state) => state.selectedIds);
  const [editing, setEditing] = useState<string | null>(null);
  const liveVersion = useLiveRectVersion();
  const byId = useMemo(
    () => new Map(resources.filter((resource) => !resource.minimized).map((resource) => [resource.id, getLiveRect(resource.id) ?? resource])),
    [resources, liveVersion],
  );
  if (groups.length === 0 || resources.some((r) => r.maximized)) return null;

  const boxOf = (id: string) => byId.get(id) ?? null;

  const startDrag = (event: React.PointerEvent<HTMLElement>, group: Group) => {
    if (event.button !== 0) return;
    if ((event.target as Element).closest('button, input')) return;
    event.preventDefault();
    event.stopPropagation();
    const additive = event.ctrlKey || event.metaKey || event.shiftKey;
    const state = useCanvas.getState();
    const members = group.members.filter((id) => state.workspaces.find((w) => w.id === state.activeWorkspaceId)?.resources.some((r) => r.id === id));
    dragWindows({
      ids: members,
      start: { x: event.clientX, y: event.clientY },
      zoom: activeWorkspace(useCanvas.getState()).view.zoom,
      handle: event.currentTarget,
      pointerId: event.pointerId,
      reconcile: false,
      onFinish: (moved) => {
        // Clicking a group's header (without dragging) selects every card in it.
        if (!moved) useCanvas.getState().selectMany(members, additive);
      },
    });
  };

  const colorEntries = (group: Group): MenuEntry[] =>
    CARD_COLORS.map((color) => ({
      label: colorName(color),
      icon: <span className="menu-swatch" style={{ background: color }} />,
      onSelect: () => useCanvas.getState().setGroupColor(group.id, color),
    }));

  const openMenu = (event: React.MouseEvent, group: Group) => {
    event.preventDefault();
    event.stopPropagation();
    openContextMenu(event, groupMenu(group, { rename: () => setEditing(group.id), colors: colorEntries(group), toggleSection: () => useCanvas.getState().toggleGroupSection(group.id) }));
  };

  const commitTitle = (group: Group, value: string | null) => {
    setEditing(null);
    if (value !== null && value.trim() && value.trim() !== group.title) useCanvas.getState().renameGroup(group.id, value);
  };

  return (
    <div className="group-layer">
      {groups.map((group) => {
        const boxes = group.members.map(boxOf).filter((box): box is NonNullable<typeof box> => box !== null);
        const frame = frameRect(boxes);
        if (!frame) return null;
        const rect = group.collapsed ? collapsedRect(frame) : frame;
        const allSelected = group.members.length > 0 && group.members.every((id) => selectedIds.includes(id));
        return (
          <div
            key={group.id}
            className={cn('group-frame', group.collapsed && 'group-collapsed', allSelected && 'group-selected')}
            style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, '--group-color': group.color } as React.CSSProperties}
          >
            <div
              className="group-header"
              data-canvas-ui
              tabIndex={0}
              role="group"
              aria-label={`Group ${group.title}, ${group.members.length} items. Press Enter to rename.`}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  setEditing(group.id);
                }
              }}
              onPointerDown={(event) => startDrag(event, group)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                setEditing(group.id);
              }}
              onContextMenu={(event) => openMenu(event, group)}
            >
              <button
                type="button"
                className="group-collapse"
                title={group.collapsed ? 'Expand group' : 'Collapse group'}
                aria-label={group.collapsed ? `Expand group ${group.title}` : `Collapse group ${group.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  useCanvas.getState().toggleGroupCollapsed(group.id);
                }}
              >
                {group.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              </button>
              <button
                type="button"
                className="group-dot"
                title="Change colour"
                aria-label="Change group colour"
                onClick={(event) => {
                  event.stopPropagation();
                  openContextMenu(event, colorEntries(group));
                }}
              />
              {editing === group.id ? (
                <TitleEditor initial={group.title} onDone={(value) => commitTitle(group, value)} />
              ) : !isColorLabel(group.title, group.color) ? (
                <span className="group-title" title="Double-click to rename" dir="auto">
                  {group.title}
                </span>
              ) : null}
              <span className="group-count" title={`${group.members.length} item${group.members.length === 1 ? '' : 's'}`}>
                {group.members.length}
              </span>
              <button type="button" className="group-more" title="Group options" aria-label="Group options" onClick={(event) => openMenu(event, group)}>
                <MoreHorizontal size={15} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
