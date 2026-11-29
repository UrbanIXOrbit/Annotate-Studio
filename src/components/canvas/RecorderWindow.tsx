'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { Check, ChevronDown, FolderOpen, Loader2, Mic, Pause, Play, Square } from 'lucide-react';
import { activeWorkspace, useCanvas } from '@/store/canvas';
import {
  setAudioRecordingPaused,
  listAudioInputDevices,
  audioRecorderLevel,
  startAudioRecording,
  stopAudioRecording,
  grantExternalPath,
} from '@/lib/tauri-commands';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toast';
import { baseName, stripExtension } from '@/lib/utils';

type RecorderStatus = 'ready' | 'starting' | 'recording' | 'paused' | 'saving';

function defaultName() {
  const date = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date()).replace(/[,:]/g, '').replace(' ', ' ');
  return `Recording ${date}`;
}

export default function RecorderWindow({ resourceId }: { resourceId: string }) {
  const resource = useCanvas((state) => activeWorkspace(state).resources.find((item) => item.id === resourceId));
  const recordingFolder = useSettings((state) => state.recordingFolder);
  const updateSettings = useSettings((state) => state.update);
  const [status, setStatus] = useState<RecorderStatus>('ready');
  const [name, setName] = useState(defaultName);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const startingRef = useRef(false);
  const startedAtRef = useRef(0);
  const elapsedRef = useRef(0);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [devices, setDevices] = useState<string[]>([]);
  const savedDevice = useSettings((state) => state.recordingDevice);
  const [device, setDevice] = useState(savedDevice);
  const [level, setLevel] = useState(0);

  const chooseFolder = useCallback(async () => {
    try {
      const folder = await open({ directory: true, multiple: false, title: 'Choose where recordings are saved' });
      if (typeof folder !== 'string') return null;
      await grantExternalPath(folder).catch(() => undefined);
      updateSettings({ recordingFolder: folder });
      return folder;
    } catch (reason) {
      toast.error('Could not choose a recording folder', reason);
      return null;
    }
  }, [updateSettings]);

  const saveRecording = useCallback(async () => {
    if (!resource) return;
    setStatus('saving');
    try {
      const saved = await stopAudioRecording(name.trim());
      // Attach the file to the resource FIRST: if library registration fails,
      // the take is still referenced and can be added later instead of lost.
      useCanvas.getState().updateResource(resourceId, {
        type: 'audiobook',
        title: stripExtension(saved.name),
        filePath: saved.path,
        tracks: [{ path: saved.path, title: saved.name, mediaType: 'audio/wav' }],
        isExternal: true,
      });
      setSavedPath(saved.path);
      try {
        const registered = await useLibrary.getState().registerExternal(saved.path);
        setSavedPath(null);
        toast.success('Recording saved', registered ? 'Listed in your library.' : saved.path);
      } catch {
        setError(`Recording saved at ${saved.path}, but it could not be added to the library. Use "Add to library" to retry.`);
        setStatus('ready');
        return;
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('ready');
    }
  }, [name, resource, resourceId]);

  // Wall-clock elapsed time: timer ticks drift and can lose time in the background.
  useEffect(() => {
    if (status === 'recording') {
      startedAtRef.current = Date.now();
      const tick = () => setDuration(elapsedRef.current + (Date.now() - startedAtRef.current));
      const interval = window.setInterval(tick, 250);
      tick();
      return () => window.clearInterval(interval);
    }
    if (startedAtRef.current) {
      elapsedRef.current += Date.now() - startedAtRef.current;
      startedAtRef.current = 0;
      setDuration(elapsedRef.current);
    }
  }, [status]);

  useEffect(() => {
    let cancelled = false;
    void listAudioInputDevices()
      .then((names) => {
        if (cancelled) return;
        setDevices(names);
        if (!savedDevice && names.length > 0) setDevice(names[0]);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [savedDevice]);

  useEffect(() => {
    if (status !== 'recording' && status !== 'paused') {
      setLevel(0);
      return;
    }
    let cancelled = false;
    const poll = () => {
      void audioRecorderLevel()
        .then((value) => !cancelled && setLevel(value))
        .catch(() => undefined);
    };
    const interval = window.setInterval(poll, 80);
    poll();
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [status]);

  const start = async () => {
    if (startingRef.current || status !== 'ready') return;
    startingRef.current = true;
    setStatus('starting');
    const folder = recordingFolder || await chooseFolder();
    if (!folder) {
      startingRef.current = false;
      setStatus('ready');
      return;
    }
    if (!name.trim()) {
      setError('Give the recording a name first.');
      startingRef.current = false;
      setStatus('ready');
      return;
    }
    try {
      setError(null);
      const usedDevice = await startAudioRecording(folder, name.trim(), device || undefined);
      setDuration(0);
      setStatus('recording');
      toast.success('Recording started', usedDevice ? `Recording via ${usedDevice}` : undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setStatus('ready');
    } finally {
      startingRef.current = false;
    }
  };

  const attachSaved = async () => {
    if (!savedPath) return;
    try {
      const file = await useLibrary.getState().registerExternal(savedPath);
      setSavedPath(null);
      setError(null);
      toast.success('Recording added to the library', file?.path ?? savedPath);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const stop = () => void saveRecording();
  const togglePause = () => {
    if (status === 'recording') {
      void setAudioRecordingPaused(true).then(() => setStatus('paused')).catch((reason) => setError(String(reason)));
    } else if (status === 'paused') {
      void setAudioRecordingPaused(false).then(() => setStatus('recording')).catch((reason) => setError(String(reason)));
    }
  };

  if (!resource) return null;
  const totalSeconds = Math.floor(duration / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  const active = status === 'recording' || status === 'paused';
  return (
    <div className="recorder-window">
      <div className="recorder-heading"><Mic size={17} /><span>Audio recording</span></div>
      <label className="recorder-name-label">Recording name
        <input value={name} disabled={status === 'saving'} onChange={(event) => setName(event.target.value)} placeholder="Recording name" />
      </label>
      {devices.length > 0 && (
        <div className="recorder-mic">
          <div className="recorder-mic-label">
            <span className="recorder-mic-icon"><Mic size={14} /></span>
            <div>
              <strong>Preferred microphone</strong>
              <span className="recorder-mic-note">Used for every recording until you change it.</span>
            </div>
          </div>
          <div className="recorder-mic-select">
            <select
              id="recorder-mic"
              value={device}
              disabled={status !== 'ready'}
              onChange={(event) => { setDevice(event.target.value); updateSettings({ recordingDevice: event.target.value }); }}
              aria-label="Preferred microphone"
            >
              {!devices.includes(device) && device && <option value={device}>{device} (not connected)</option>}
              {devices.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden />
          </div>
        </div>
      )}
      <div className={`recorder-wave${status === 'recording' ? ' is-recording' : ''}`} aria-label="Microphone recording status">
        {Array.from({ length: 30 }, (_, index) => (
          <span
            key={index}
            style={{
              height: `${18 + Math.round(level * 82 * (0.45 + 0.55 * Math.abs(Math.sin((index + 1) * 1.7))))}%`,
            }}
          />
        ))}
      </div>
      <div className="recorder-status-row" aria-live="polite"><span className={status === 'recording' ? 'recorder-live' : ''}>{status === 'recording' ? 'Recording' : status === 'paused' ? 'Paused' : status === 'saving' ? 'Saving' : status === 'starting' ? 'Starting' : 'Ready'}</span><time dateTime={`PT${totalSeconds}S`}>{time}</time></div>
      {error && <p className="recorder-error">{error}</p>}
      {savedPath && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void attachSaved()}>
          Add saved recording to library
        </button>
      )}
      <div className="recorder-controls">
        {!active ? <button type="button" className="btn btn-primary" disabled={status === 'saving' || status === 'starting'} onClick={() => void start()}><Mic size={15} /> Start recording</button> : <>
          <button type="button" className="btn btn-secondary" onClick={togglePause}>{status === 'recording' ? <Pause size={15} /> : <Play size={15} />}{status === 'recording' ? 'Pause' : 'Resume'}</button>
          <button type="button" className="btn btn-primary" onClick={stop}><Square size={14} /> Stop and save</button>
        </>}
        {status === 'saving' && <Loader2 size={16} className="spin" />}
      </div>
      <div className="recorder-folder"><FolderOpen size={14} /><span title={recordingFolder}>{recordingFolder ? baseName(recordingFolder) : 'No folder chosen'}</span><button type="button" onClick={() => void chooseFolder()} disabled={active || status === 'saving'}>{recordingFolder ? 'Change folder' : 'Choose folder'}</button></div>
      {recordingFolder && <p className="recorder-folder-note"><Check size={13} /> Future recordings save to this folder and are listed in your library.</p>}
    </div>
  );
}
