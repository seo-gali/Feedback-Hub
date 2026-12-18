import { createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

function Host() {
  useEffect(() => {
    const host = window as unknown as { mountWidget(): void; controller: { destroy(): void } };
    host.mountWidget();
    return () => host.controller.destroy();
  }, []);
  return createElement('p', null, 'React host');
}

createRoot(document.getElementById('host')!).render(createElement(Host));
