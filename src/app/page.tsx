'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import TitleBar from '@/components/layout/TitleBar';
import Sidebar from '@/components/layout/Sidebar';
import Toaster from '@/components/ui/Toaster';
import HelpDialog from '@/components/ui/HelpDialog';
import FirstRunDialog from '@/components/ui/FirstRunDialog';
import DialogHost from '@/components/ui/DialogHost';
import ContextMenuHost from '@/components/ui/ContextMenu';
import GlobalSearchDialog from '@/components/search/GlobalSearchDialog';
import CommandPalette from '@/components/ui/CommandPalette';
import GraphView from '@/components/graph/GraphView';
import ScratchCaptureDialog from '@/components/canvas/ScratchCaptureDialog';
import SmartArrangeDialog from '@/components/canvas/SmartArrangeDialog';
import ReadingLinkDialog from '@/components/canvas/ReadingLinkDialog';
import WorkspaceHealthDialog from '@/components/study/WorkspaceHealthDialog';
import { useAppEngines } from '@/components/app/useAppEngines';
import { useApp } from '@/store/app';
import { useCanvas } from '@/store/canvas';
import { useFocus } from '@/store/focus';
import { cn } from '@/lib/utils';

const CanvasZone = dynamic(() => import('@/components/canvas/CanvasZone'), { ssr: false });
const WorkspaceBoardMap = dynamic(() => import('@/components/canvas/WorkspaceBoardMap'), { ssr: false });
const ChatPanel = dynamic(() => import('@/components/chatbot/ChatPanel'), { ssr: false });
const LibraryTab = dynamic(() => import('@/components/study/LibraryTab'), { ssr: false });
const InboxTab = dynamic(() => import('@/components/study/InboxTab'), { ssr: false });
const AnnotationsTab = dynamic(() => import('@/components/study/AnnotationsTab'), { ssr: false });
const CardLibraryTab = dynamic(() => import('@/components/study/CardLibraryTab'), { ssr: false });
const FlashcardsTab = dynamic(() => import('@/components/study/flashcards/FlashcardsTab'), { ssr: false });
const ExamsTab = dynamic(() => import('@/components/study/exams/ExamsTab'), { ssr: false });
const PomodoroTab = dynamic(() => import('@/components/study/PomodoroTab'), { ssr: false });
const MotivationTab = dynamic(() => import('@/components/study/MotivationTab'), { ssr: false });
const SettingsTab = dynamic(() => import('@/components/study/SettingsTab'), { ssr: false });
const BooksTab = dynamic(() => import('@/components/study/BooksTab'), { ssr: false });

export default function Home() {
  useAppEngines();
  const view = useApp((state) => state.currentView);
  const onCanvas = view === 'canvas';
  const focusedId = useFocus((state) => state.focusedId);
  const presentationOpen = useCanvas((state) => state.presentation.open);

  return (
    <div className={cn('app', focusedId && 'focus-mode', presentationOpen && 'presentation-mode')}>
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="app-main">
          <div className="view-stack">
            <div className={cn('view', onCanvas ? 'view-visible' : 'view-hidden')} aria-hidden={!onCanvas}>
              <CanvasZone />
            </div>
            {!onCanvas && (
              <div className="view view-visible view-scroll">
                {view === 'boardmap' && <WorkspaceBoardMap />}
                {view === 'library' && <LibraryTab />}
                {view === 'inbox' && <InboxTab />}
                {view === 'annotations' && <AnnotationsTab />}
            {view === 'cards' && <CardLibraryTab />}
                {view === 'flashcards' && <FlashcardsTab />}
                {view === 'exams' && <ExamsTab />}
                {view === 'pomodoro' && <PomodoroTab />}
                {view === 'motivation' && <MotivationTab />}
                {view === 'settings' && <SettingsTab />}
                {view === 'books' && <BooksTab />}
              </div>
            )}
          </div>
          <ChatPanel visible={onCanvas} />
        </main>
      </div>
      <Toaster />
      <DialogHost />
      <HelpDialog />
      <FirstRunDialog />
      <WorkspaceHealthDialog />
      <GlobalSearchDialog />
      <CommandPalette />
      <GraphView />
      <ScratchCaptureDialog />
      <SmartArrangeDialog />
      <ReadingLinkDialog />
      <ContextMenuHost />
    </div>
  );
}
