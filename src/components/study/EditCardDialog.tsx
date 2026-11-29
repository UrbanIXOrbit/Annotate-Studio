'use client';

import React, { useState } from 'react';
import { ExternalLink, Link2, Trash2 } from 'lucide-react';
import Dialog from '@/components/ui/Dialog';
import { useCanvas, type CardSource, type Resource } from '@/store/canvas';
import { normalizePropertyValue, PROPERTY_TYPES, type CardProperty, type PropertyType } from '@/lib/card-properties';
import { CARD_COLORS } from '@/lib/cards';
import { openCardSource } from '@/lib/card-actions';
import { grantExternalPath, isTauri, statExternalFile } from '@/lib/tauri-commands';
import { baseName, cn, isExternalPath, stripExtension, uid } from '@/lib/utils';
import { toast } from '@/store/toast';
import { promptDialog } from '@/store/dialogs';
import type { CanvasTemplate } from '@/lib/canvas-extras';

const EMPTY_VALUE = { name: '', type: 'text' as PropertyType };

/** Full card editor for the Card Library: content, appearance, tags, properties and source. */
export default function EditCardDialog({ card, onClose }: { card: Resource; onClose: () => void }) {
  const [title, setTitle] = useState(card.title);
  const [content, setContent] = useState(card.content ?? '');
  const [note, setNote] = useState(card.note ?? '');
  const [color, setColor] = useState(card.color ?? CARD_COLORS[0]);
  const [tags, setTags] = useState((card.tags ?? []).join(', '));
  const [starred, setStarred] = useState(!!card.starred);
  const [props, setProps] = useState<CardProperty[]>(() => card.cardProps ?? []);
  const [source, setSource] = useState<CardSource | null>(card.source ?? null);
  const [draft, setDraft] = useState(EMPTY_VALUE);

  const label = (property: CardProperty, index: number) => property.name || `property ${index + 1}`;

  /** Definition changes re-check the value immediately; typing is validated on Save. */
  const updateProp = (id: string, patch: Partial<CardProperty>, recheckValue = false) => setProps((current) => current.map((property) => {
    if (property.id !== id) return property;
    const next = { ...property, ...patch };
    return recheckValue ? { ...next, value: normalizePropertyValue(next, next.value) } : next;
  }));

  const add = () => {
    const name = draft.name.trim().slice(0, 60);
    if (!name) return;
    setProps((current) => [...current, {
      id: uid(),
      name,
      type: draft.type,
      options: draft.type === 'select' ? ['To do', 'Done'] : [],
      colors: {},
      value: '',
    }]);
    setDraft(EMPTY_VALUE);
  };

  const relink = async () => {
    if (!isTauri()) {
      toast.warning('Linking a source requires the desktop app');
      return;
    }
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selection = await open({
      multiple: false,
      title: 'Choose the source document',
      filters: [{ name: 'Documents', extensions: ['pdf', 'epub', 'mobi', 'azw3', 'txt', 'md', 'html', 'docx'] }],
    });
    if (!selection || Array.isArray(selection)) return;
    await grantExternalPath(selection).catch(() => undefined);
    const info = await statExternalFile(selection).catch(() => null);
    setSource({
      filePath: selection,
      title: info?.name ? stripExtension(info.name) : baseName(selection),
      page: source?.page ?? 1,
      cfi: undefined,
      isExternal: isExternalPath(selection),
    });
    toast.success('Source linked', 'Save the card to keep this change.');
  };

  const saveAsTemplate = async () => {
    const name = await promptDialog({ title: 'Save card as template', placeholder: 'e.g. Quote card', confirmLabel: 'Save' });
    if (!name) return;
    const template: CanvasTemplate = {
      id: uid(),
      kind: 'card',
      name,
      title,
      content,
      note,
      color,
      tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      cardProps: props as unknown[],
    };
    useCanvas.getState().saveTemplate(template);
    toast.success('Card template saved', name);
  };

  const save = () => {
    useCanvas.getState().applyCardEdits(card.id, {
      title,
      content,
      note,
      color,
      starred,
      tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
      cardProps: props,
      source,
    });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Edit card" width={560} footer={
      <>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save}>Save changes</button>
      </>
    }>
      <div className="settings-card">
        <h3>Card</h3>
        <div className="field">
          <span className="field-label">Title</span>
          <input className="input" value={title} onChange={(event) => setTitle(event.target.value.slice(0, 120))} aria-label="Card title" />
        </div>
        <div className="field">
          <span className="field-label">Captured quote / content</span>
          <textarea className="textarea" value={content} onChange={(event) => setContent(event.target.value)} placeholder="Text captured from the source…" aria-label="Captured quote or content" rows={3} />
        </div>
        <div className="field">
          <span className="field-label">Personal note</span>
          <textarea className="textarea" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Your own thoughts…" aria-label="Personal note" rows={3} />
        </div>
        <div className="field">
          <span className="field-label">Colour</span>
          <div className="card-colors edit-card-colors">
            {CARD_COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                className={cn('card-swatch', swatch.toLowerCase() === color.toLowerCase() && 'card-swatch-active')}
                style={{ background: swatch }}
                onClick={() => setColor(swatch)}
                title={`Colour ${swatch}`}
                aria-label={`Colour ${swatch}`}
                aria-pressed={swatch.toLowerCase() === color.toLowerCase()}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="settings-card">
        <h3>Tags & properties</h3>
        <label className="checkbox-row">
          <input type="checkbox" checked={starred} onChange={(event) => setStarred(event.target.checked)} />
          Starred
        </label>
        <div className="field">
          <span className="field-label">Tags</span>
          <input className="input" value={tags} onChange={(event) => setTags(event.target.value)} placeholder="biology, exam" aria-label="Card tags" />
        </div>
        <h3>Custom properties</h3>
        {props.length === 0 && <p className="muted">No properties on this card yet.</p>}
        {props.map((property, index) => (
          <div key={property.id} className="card-prop-edit">
            <input
              className="input input-sm"
              value={property.name}
              onChange={(event) => updateProp(property.id, { name: event.target.value.slice(0, 60) })}
              aria-label={`Name of property ${index + 1}`}
            />
            <select
              className="select"
              value={property.type}
              onChange={(event) => {
                const type = event.target.value as PropertyType;
                updateProp(property.id, {
                  type,
                  options: type === 'select' && property.options.length === 0 ? ['To do', 'Done'] : property.options,
                }, true);
              }}
              aria-label={`Type of ${label(property, index)}`}
            >
              {PROPERTY_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            {property.type === 'select' && (
              <input
                className="input input-sm card-prop-wide"
                value={property.options.join(', ')}
                onChange={(event) => updateProp(property.id, {
                  options: [...new Set(event.target.value.split(',').map((value) => value.trim()).filter(Boolean))].slice(0, 30),
                }, true)}
                placeholder="Options, comma separated"
                aria-label={`Options for ${label(property, index)}`}
              />
            )}
            {property.type === 'select' ? (
              <select
                className="card-prop-select"
                value={property.value}
                onChange={(event) => updateProp(property.id, { value: event.target.value })}
                aria-label={`Value for ${label(property, index)}`}
              >
                <option value="">—</option>
                {property.options.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            ) : (
              <input
                className="input input-sm"
                type={property.type === 'date' ? 'date' : property.type === 'number' ? 'number' : 'text'}
                value={property.value}
                onChange={(event) => updateProp(property.id, { value: event.target.value })}
                placeholder="Value"
                aria-label={`Value for ${label(property, index)}`}
              />
            )}
            <button
              type="button"
              className="icon-btn icon-btn-sm icon-btn-danger"
              onClick={() => setProps((current) => current.filter((item) => item.id !== property.id))}
              title={`Delete property ${label(property, index)}`}
              aria-label={`Delete property ${label(property, index)}`}
            >
              ✕
            </button>
          </div>
        ))}
        <div className="card-prop-add">
          <input className="input input-sm" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value.slice(0, 60) })} placeholder="New property name" aria-label="New property name" />
          <select className="select" value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value as PropertyType })} aria-label="New property type">
            {PROPERTY_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={add} disabled={!draft.name.trim()}>Add property</button>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void saveAsTemplate()}>Save as template…</button>
      </div>

      <div className="settings-card">
        <h3>Source</h3>
        {source ? (
          <>
            <div className="edit-card-source">
              <strong title={source.title}>{source.title}</strong>
              <span className="muted" title={source.filePath}>{source.filePath}</span>
              <div className="button-row">
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openCardSource(source)}>
                  <ExternalLink size={13} /> Open source
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void relink()}>
                  <Link2 size={13} /> Relink source…
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSource(null)} title="Remove the source link">
                  <Trash2 size={13} /> Remove
                </button>
              </div>
            </div>
            <div className="field">
              <span className="field-label">Source page</span>
              <input
                className="input input-sm"
                type="number"
                min={1}
                value={source.page}
                onChange={(event) => setSource({ ...source, page: Math.max(1, Number(event.target.value) || 1) })}
                aria-label="Source page"
              />
            </div>
          </>
        ) : (
          <div className="button-row">
            <p className="muted">No source linked to this card.</p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void relink()}>
              <Link2 size={13} /> Link source…
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
