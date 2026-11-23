'use client';

import { useEffect, type RefObject } from 'react';

const ITEM_SELECTOR = '[role="menuitem"], .menu-item';

/**
 * Arrow-key/Home/End navigation inside a menu. Buttons keep their native
 * Enter/Space activation, and Escape is handled by the host's escape stack.
 */
export function useKeyboardMenu(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const root = ref.current;
    if (!enabled || !root) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(ITEM_SELECTOR)).filter(
        (element) => !element.hasAttribute('disabled') && element.getClientRects().length > 0,
      );
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      let next = 0;
      if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
      else if (event.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
      else if (event.key === 'End') next = items.length - 1;
      event.preventDefault();
      items[next].focus();
    };
    root.addEventListener('keydown', onKeyDown);
    return () => root.removeEventListener('keydown', onKeyDown);
  }, [ref, enabled]);
}

/** Focus the first usable item when a menu opens, but not on ordinary popovers. */
export function focusFirstMenuItem(root: HTMLElement | null): void {
  if (!root) return;
  if (!root.classList.contains('menu') && !root.querySelector('.menu')) return;
  if (root.contains(document.activeElement)) return;
  const item = root.querySelector<HTMLElement>(`${ITEM_SELECTOR}:not([disabled])`);
  item?.focus();
}
