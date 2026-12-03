"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False while the page is still plain HTML from the server, true once React is running in the
 * browser. Controls that only work with JavaScript stay disabled until then, so a fast click
 * (or a test) can't be lost.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
