'use client';

import React, { useEffect, useState } from 'react';
import { Check, FolderOpen, Layers, Sparkles } from 'lucide-react';
import Dialog from './Dialog';
import { useSettings } from '@/store/settings';
import { useCanvas } from '@/store/canvas';
import { promptDialog } from '@/store/dialogs';
import { grantExternalPath, getDataDir, isTauri } from '@/lib/tauri-commands';
import { toast } from '@/store/toast';
import { openHelp } from '@/lib/help';
import { cn } from '@/lib/utils';

const STEPS = ['Welcome', 'Your files', 'Notes folder', 'Workspace', 'Ready'] as const;

/** Short guided setup shown once, replayable from Help. */
export default function FirstRunDialog() {
  const hydrated = useSettings((state) => state.hydrated);
  const firstRunSeen = useSettings((state) => state.firstRunSeen);
  const dismiss = useSettings((state) => state.dismissFirstRun);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [noteFolder, setNoteFolder] = useState('');

  useEffect(() => {
    if (hydrated && !firstRunSeen) setOpen(true);
  }, [hydrated, firstRunSeen]);

  useEffect(() => {
    const replay = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener('annotate:replay-tour', replay);
    return () => window.removeEventListener('annotate:replay-tour', replay);
  }, []);

  useEffect(() => {
    setNoteFolder(useSettings.getState().noteFolder);
  }, [open]);

  const finish = () => {
    dismiss();
    setOpen(false);
  };

  const chooseNotes = async () => {
    if (!isTauri()) {
      toast.warning('Choosing a folder requires the desktop app');
      return;
    }
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      let defaultPath: string | undefined;
      try {
        defaultPath = `${(await getDataDir()).replace(/[\\/]+$/, '')}/notes`;
      } catch {
        defaultPath = undefined;
      }
      // Always open the picker here — resolveNoteFolder() short-circuits when
      // a folder is already set, which is exactly the "Change folder" case.
      const picked = await open({
        directory: true,
        multiple: false,
        title: 'Choose where new notes are saved',
        defaultPath,
      });
      if (typeof picked !== 'string') return;
      await grantExternalPath(picked).catch(() => undefined);
      useSettings.getState().update({ noteFolder: picked });
      setNoteFolder(picked);
    } catch (error) {
      toast.error('Could not choose a folder', error);
    }
  };

  const createWorkspace = async () => {
    const name = await promptDialog({
      title: 'New workspace',
      message: 'A workspace keeps its own canvas, library and notes. You can add more at any time.',
      placeholder: 'e.g. Organic Chemistry',
      confirmLabel: 'Create',
      validate: (value) => value.trim().length <= 80 ? null : 'Use 80 characters or fewer.',
    });
    if (name?.trim()) useCanvas.getState().createWorkspace(name);
  };

  return (
    <Dialog
      open={open}
      onClose={finish}
      title="Welcome to Annotate Studio"
      width={540}
      className="first-run-dialog"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => { finish(); openHelp('start'); }}>More guidance</button>
          <div className="first-run-nav">
            {step > 0 && <button type="button" className="btn btn-secondary" onClick={() => setStep((value) => value - 1)}>Back</button>}
            {step < STEPS.length - 1 ? (
              <button type="button" className="btn btn-primary" onClick={() => setStep((value) => value + 1)}>Next</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={finish}>Start studying</button>
            )}
          </div>
        </>
      }
    >
      <div className="first-run-body">
        <div className="first-run-dots" aria-hidden>
          {STEPS.map((label, index) => (
            <span key={label} className={cn('first-run-dot', index === step && 'active', index < step && 'done')}>
              {index < step ? <Check size={11} /> : index + 1}
            </span>
          ))}
        </div>

        {step === 0 && (
          <div className="first-run-step">
            <Sparkles size={26} />
            <h3>Make it yours</h3>
            <p>Annotate Studio is a local-first study space. This short tour covers the four things that make it different — about a minute in total.</p>
          </div>
        )}
        {step === 1 && (
          <div className="first-run-step">
            <FolderOpen size={26} />
            <h3>Your files stay where they are</h3>
            <p>Opening a PDF, book or image references the original file in its own folder. Nothing is copied into the app, and other programs can still edit it. The only things the app creates are notes and captures in folders you choose.</p>
          </div>
        )}
        {step === 2 && (
          <div className="first-run-step">
            <FolderOpen size={26} />
            <h3>Choose a notes folder</h3>
            <p>New notes and quick captures go into a folder on your computer, not into the app.</p>
            <button type="button" className="btn btn-secondary" onClick={() => void chooseNotes()}>
              <FolderOpen size={14} /> {noteFolder ? 'Change folder' : 'Choose folder'}
            </button>
            {noteFolder && <code className="first-run-path">{noteFolder}</code>}
          </div>
        )}
        {step === 3 && (
          <div className="first-run-step">
            <Layers size={26} />
            <h3>Create your first workspace</h3>
            <p>Workspaces keep projects separate. The default workspace is ready to use, but creating one now makes the switcher and its controls easier to discover. You can create more later from the top bar.</p>
            <button type="button" className="btn btn-secondary" onClick={() => void createWorkspace()}>
              <Layers size={14} /> Create a workspace
            </button>
          </div>
        )}
        {step === 4 && (
          <div className="first-run-step">
            <Check size={26} />
            <h3>You're ready</h3>
            <p>Open files from the Library, double-click the canvas for a note, and find all your highlights in the Annotations tab. Press <kbd>?</kbd> any time for the full guide.</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}
