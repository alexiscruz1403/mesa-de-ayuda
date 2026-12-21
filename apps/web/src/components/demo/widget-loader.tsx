'use client';

import { useEffect } from 'react';

declare global {
  interface Window {
    HelpDeskWidget?: { open: () => void; close: () => void; destroy: () => void };
  }
}

let mounted = 0;

/** Adds the same script a customer's site would paste, and takes it out when leaving the page. */
export function WidgetLoader() {
  useEffect(() => {
    mounted++;
    const script = document.createElement('script');
    script.src = '/widget.js';
    script.async = true;
    script.dataset.label = '¿Necesitás ayuda?';
    script.onload = () => {
      // The page was left before the script arrived.
      if (mounted === 0) window.HelpDeskWidget?.destroy();
    };
    document.body.append(script);
    return () => {
      mounted--;
      script.remove();
      window.HelpDeskWidget?.destroy();
    };
  }, []);
  return null;
}
