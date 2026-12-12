'use client';

import React, { useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import Dialog from '@/components/ui/Dialog';
import { syncZoteroNow, testZoteroConnection } from '@/lib/zotero';
import { toast } from '@/store/toast';
import { useSettings, type ZoteroSettings } from '@/store/settings';

/** Configure and run the (pull-only) Zotero Web API sync. Synced records land
 * in the "Zotero Library" project as metadata entries; local .bib export
 * remains the way to send records back to Zotero. */
export default function ZoteroSyncDialog({ onClose }: { onClose: () => void }) {
  const stored = useSettings((state) => state.zotero);
  const update = useSettings((state) => state.update);
  const [apiKey, setApiKey] = useState(stored.apiKey);
  const [libraryId, setLibraryId] = useState(stored.libraryId);
  const [libraryType, setLibraryType] = useState<ZoteroSettings['libraryType']>(stored.libraryType);
  const [busy, setBusy] = useState<'test' | 'sync' | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const config = (): ZoteroSettings => ({
    apiKey: apiKey.trim(),
    libraryId: libraryId.trim(),
    libraryType,
    lastSyncAt: stored.lastSyncAt,
    lastVersion: stored.lastVersion,
  });

  const save = () => update({ zotero: config() });
  const configured = apiKey.trim() !== '' && libraryId.trim() !== '';

  const runTest = async () => {
    setBusy('test');
    setStatus(null);
    save();
    try {
      const total = await testZoteroConnection(config());
      setStatus(`Connected — the library has ${total} item${total === 1 ? '' : 's'}.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const runSync = async () => {
    if (!configured) {
      setStatus('Enter your API key and library ID first.');
      return;
    }
    setBusy('sync');
    setStatus(null);
    save();
    try {
      const summary = await syncZoteroNow();
      if (summary) {
        setStatus(
          `Synced ${summary.total} record${summary.total === 1 ? '' : 's'}: ${summary.added} added, ${summary.updated} updated${summary.removed > 0 ? `, ${summary.removed} removed` : ''}.`,
        );
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
      toast.error('Zotero sync failed', error);
    } finally {
      setBusy(null);
    }
  };

  const lastSync = stored.lastSyncAt ? new Date(stored.lastSyncAt).toLocaleString() : null;

  return (
    <Dialog open onClose={onClose} title="Sync from Zotero" width={480}>
      <div className="zotero-sync">
        <p className="muted">
          Pull items from your Zotero library into a “Zotero Library” project here.
          Create a read-only API key at zotero.org/settings/security, then enter your
          user or group library ID (the number in your profile URL). The key stays on this device.
        </p>
        <label className="field">
          <span className="field-label">API key</span>
          <input
            className="input"
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="Zotero API key"
            aria-label="Zotero API key"
          />
        </label>
        <label className="field">
          <span className="field-label">Library ID</span>
          <input
            className="input"
            value={libraryId}
            onChange={(event) => setLibraryId(event.target.value)}
            placeholder="e.g. 1234567"
            inputMode="numeric"
            aria-label="Zotero library ID"
          />
        </label>
        <label className="field">
          <span className="field-label">Library type</span>
          <select
            className="select"
            value={libraryType}
            onChange={(event) => setLibraryType(event.target.value as ZoteroSettings['libraryType'])}
            aria-label="Zotero library type"
          >
            <option value="user">My library (user)</option>
            <option value="group">Group library</option>
          </select>
        </label>
        {lastSync && <p className="muted">Last synced: {lastSync}</p>}
        {status && <p className="zotero-sync-status" role="status">{status}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy !== null}>
            Close
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void runTest()} disabled={busy !== null || !configured}>
            {busy === 'test' ? <Loader2 size={14} className="spin" /> : null} Test connection
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void runSync()} disabled={busy !== null || !configured}>
            {busy === 'sync' ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Sync now
          </button>
        </div>
      </div>
    </Dialog>
  );
}
