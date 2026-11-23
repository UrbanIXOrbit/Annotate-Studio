'use client';

import React, { useState } from 'react';
import Dialog from '@/components/ui/Dialog';
import { WORKSPACE_ICON_OPTIONS } from './WorkspaceIcon';
import { useCanvas, type Workspace } from '@/store/canvas';
import {
  DEFAULT_WORKSPACE_COLOR,
  MAX_WORKSPACE_DESCRIPTION,
  WORKSPACE_COLORS,
} from '@/lib/workspace-meta';
import { cn } from '@/lib/utils';

/** Edit a workspace's project-level identity: name, icon, colour and description. */
export default function WorkspaceDialog({ workspace, onClose }: { workspace: Workspace; onClose: () => void }) {
  const [name, setName] = useState(workspace.name);
  const [icon, setIcon] = useState<string | undefined>(workspace.icon);
  const [color, setColor] = useState<string>(workspace.color ?? DEFAULT_WORKSPACE_COLOR);
  const [description, setDescription] = useState(workspace.description ?? '');
  const update = useCanvas((state) => state.updateWorkspace);

  const save = () => {
    if (!name.trim()) return;
    update(workspace.id, { name: name.trim(), icon, color, description });
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="Workspace settings"
      width={480}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={!name.trim()}>Save</button>
        </>
      }
    >
      <div className="workspace-form">
        <label className="field-label" htmlFor="workspace-name">Name</label>
        <input
          id="workspace-name"
          className="input"
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          data-autofocus
        />

        <span className="field-label">Icon</span>
        <div className="workspace-icon-grid" role="group" aria-label="Workspace icon">
          <button
            type="button"
            className={cn('workspace-icon-choice', !icon && 'active')}
            onClick={() => setIcon(undefined)}
            title="No icon" aria-label="No icon"
          >
            —
          </button>
          {WORKSPACE_ICON_OPTIONS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={cn('workspace-icon-choice', icon === id && 'active')}
              onClick={() => setIcon(id)}
              title={label}
              aria-label={label}
            >
              <Icon size={14} />
            </button>
          ))}
        </div>

        <span className="field-label">Colour</span>
        <div className="workspace-color-grid" role="group" aria-label="Workspace colour">
          {WORKSPACE_COLORS.map((choice) => (
            <button
              key={choice}
              type="button"
              className={cn('workspace-color-choice', color === choice && 'active')}
              style={{ background: choice }}
              onClick={() => setColor(choice)}
              title={choice}
              aria-label={choice}
            />
          ))}
        </div>

        <label className="field-label" htmlFor="workspace-description">Description</label>
        <textarea
          id="workspace-description"
          className="input textarea"
          rows={3}
          value={description}
          maxLength={MAX_WORKSPACE_DESCRIPTION}
          placeholder="What is this workspace for?"
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
    </Dialog>
  );
}
