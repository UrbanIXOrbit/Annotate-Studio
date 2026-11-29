import { activeWorkspace, useCanvas } from '@/store/canvas';
import { useMediaSeek } from '@/store/media-seek';
import { useApp } from '@/store/app';
import { toast } from '@/store/toast';
import { formatMediaTime } from './media-time';

export { formatMediaTime } from './media-time';

/** Capture the current playback position as a card linked to the media item. */
export function captureMediaMoment(title: string, filePath: string, seconds: number): void {
  const stamp = formatMediaTime(seconds);
  const id = useCanvas.getState().addCard({
    title: `${title} · ${stamp}`,
    content: `${stamp} in ${title}${filePath ? `\n${filePath}` : ''}`,
  });
  useCanvas.getState().updateResource(id, {
    mediaRef: { filePath, title, seconds },
  });
  toast.success('Moment captured', `${stamp} added as a card on the canvas.`);
}

/** Open the media a card came from and seek to the captured moment. */
export function openMediaMoment(resourceId: string, mediaRef: { filePath: string; seconds: number }): void {
  const canvas = useCanvas.getState();
  const source = activeWorkspace(canvas).resources.find((item) => item.filePath === mediaRef.filePath);
  useApp.getState().setView('canvas');
  if (source) canvas.focusResource(source.id);
  else canvas.openResource({ type: 'video', title: mediaRef.filePath.split(/[\\/]/).pop() ?? 'Media', filePath: mediaRef.filePath }, { isExternal: true });
  useMediaSeek.getState().request(mediaRef.filePath, mediaRef.seconds);
}
