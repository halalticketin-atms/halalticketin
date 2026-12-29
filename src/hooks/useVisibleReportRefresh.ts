'use client';

import { useEffect } from 'react';

export function subscribeToVisibleReportRefresh(refresh: () => void) {
  const refreshIfVisible = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  const intervalId = window.setInterval(refreshIfVisible, 30_000);
  document.addEventListener('visibilitychange', refreshIfVisible);
  return () => {
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', refreshIfVisible);
  };
}

export function useVisibleReportRefresh(refresh: () => void) {
  useEffect(() => subscribeToVisibleReportRefresh(refresh), [refresh]);
}
