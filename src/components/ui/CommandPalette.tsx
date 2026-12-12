'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, Terminal } from 'lucide-react';
import Portal, { pushEscapeHandler, stopPropagation } from './Portal';
import { matchCommands, type CommandDefinition } from '@/lib/commands';
import { formatCombo } from '@/lib/shortcuts';
import { useApp } from '@/store/app';
import { useSettings } from '@/store/settings';
import { cn } from '@/lib/utils';

/** Keyboard-first launcher for actions. `⌘K` stays content search; this is
 * deliberately a separate overlay so both workflows keep their own habits. */
export default function CommandPalette() {
  const open = useApp((state) => state.paletteOpen);
  const hide = useApp((state) => state.hidePalette);
  const shortcuts = useSettings((state) => state.shortcuts);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => matchCommands(query).slice(0, 40), [query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelected(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return pushEscapeHandler(hide);
  }, [open, hide]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  if (!open) return null;

  const run = (command?: CommandDefinition) => {
    if (!command) return;
    hide();
    void command.run();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelected((index) => (results.length === 0 ? 0 : (index + 1) % results.length));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(results[selected]);
    }
  };

  const activeId = results[selected]?.id;
  return (
    <Portal>
      <div className="dialog-overlay command-palette-overlay" onPointerDown={stopPropagation} onDoubleClick={stopPropagation}>
        <div className="command-palette" role="dialog" aria-modal="true" aria-label="Command palette">
          <div className="command-palette-search">
            <Terminal size={17} aria-hidden="true" />
            <input
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Type a command…"
              aria-label="Search commands"
              dir="auto"
            />
            <kbd>esc</kbd>
          </div>
          <div className="command-palette-results" role="listbox" aria-label="Commands">
            {results.length === 0 && <p className="command-palette-empty">No matching commands</p>}
            {results.map((command, index) => {
              const combo = command.bindingId ? (shortcuts[command.bindingId] ?? '') : '';
              return (
                <button
                  key={command.id}
                  type="button"
                  role="option"
                  aria-selected={index === selected}
                  className={cn('command-palette-row', index === selected && 'active')}
                  onMouseEnter={() => setSelected(index)}
                  onClick={() => run(command)}
                >
                  <span className="command-palette-category">{command.category}</span>
                  <span className="command-palette-title">{command.title}</span>
                  {combo ? <kbd className="command-palette-key">{formatCombo(combo)}</kbd> : null}
                  {index === selected && <CornerDownLeft size={12} className="command-palette-enter" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <div className="command-palette-footer">
            <Search size={12} aria-hidden="true" /> Commands run instantly — use ↑ ↓ to browse, Enter to run.
          </div>
        </div>
      </div>
    </Portal>
  );
}
