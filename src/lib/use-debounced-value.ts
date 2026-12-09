'use client';

import { useEffect, useRef, useState } from 'react';

/** Keeps an input instant while expensive consumers wait for typing to settle. */
export function useDebouncedValue<T>(value: T, delay = 150): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

/** Binds an input to an external value (often a persisted store field) without
 * writing the store on every keystroke. External changes from clear buttons or
 * workspace switches are mirrored back into the input. */
export function useDebouncedInput<T>(
  external: T,
  write: (value: T) => void,
  delay = 150,
): [T, (value: T) => void] {
  const [value, setValue] = useState(external);
  const lastExternal = useRef(external);
  const writeRef = useRef(write);
  writeRef.current = write;
  const latest = useRef({ value, external });
  latest.current = { value, external };

  useEffect(() => {
    if (value === external) return;
    const timer = window.setTimeout(() => writeRef.current(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, external, delay]);

  useEffect(() => {
    if (external === lastExternal.current) return;
    lastExternal.current = external;
    setValue(external);
  }, [external]);

  // Don't lose the last few characters if the view unmounts before the timer.
  useEffect(() => () => {
    const pending = latest.current;
    if (pending.value !== pending.external) writeRef.current(pending.value);
  }, []);

  return [value, setValue];
}
