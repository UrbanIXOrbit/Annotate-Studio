import { useCanvas } from '@/store/canvas';
import { toast } from '@/store/toast';
import { formatMediaTime } from './media-time';

/** Capture the current playback position as a card, linked back to the media item. */
export function captureMediaMoment(title: string, filePath: string, seconds: number): void {
  const stamp = formatMediaTime(seconds);
  useCanvas.getState().addCard({
    title: `${title} · ${stamp}`,
    content: `${stamp} in ${title}${filePath ? `\n${filePath}` : ''}`,
  });
  toast.success('Moment captured', `${stamp} added as a card on the canvas.`);
}
