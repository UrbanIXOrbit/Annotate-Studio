'use client';

import React from 'react';
import {
  Atom, Bookmark, BookOpen, Brain, Dna, Folder, FlaskConical, Landmark, Laptop,
  Leaf, Music2, Palette, PenLine, Ruler, Star, Archive,
  type LucideIcon,
} from 'lucide-react';
import type { WorkspaceIconId } from '@/lib/workspace-meta';

export const WORKSPACE_ICON_OPTIONS: { id: WorkspaceIconId; label: string; Icon: LucideIcon }[] = [
  { id: 'folder', label: 'Folder', Icon: Folder },
  { id: 'book', label: 'Book', Icon: BookOpen },
  { id: 'flask', label: 'Science', Icon: FlaskConical },
  { id: 'atom', label: 'Physics', Icon: Atom },
  { id: 'ruler', label: 'Math', Icon: Ruler },
  { id: 'palette', label: 'Art', Icon: Palette },
  { id: 'music', label: 'Music', Icon: Music2 },
  { id: 'dna', label: 'Biology', Icon: Dna },
  { id: 'leaf', label: 'Nature', Icon: Leaf },
  { id: 'brain', label: 'Mind', Icon: Brain },
  { id: 'pen', label: 'Writing', Icon: PenLine },
  { id: 'archive-box', label: 'Archive', Icon: Archive },
  { id: 'landmark', label: 'History', Icon: Landmark },
  { id: 'laptop', label: 'Tech', Icon: Laptop },
  { id: 'bookmark', label: 'Reading', Icon: Bookmark },
  { id: 'star', label: 'Starred', Icon: Star },
];

const ICONS = new Map<string, LucideIcon>(WORKSPACE_ICON_OPTIONS.map((option) => [option.id, option.Icon]));

export function WorkspaceIconView({ id, size = 13 }: { id?: string; size?: number }) {
  const Icon = (id && ICONS.get(id)) || Folder;
  return <Icon size={size} strokeWidth={2} />;
}
