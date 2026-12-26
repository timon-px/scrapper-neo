import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PreviewToolbarApp } from '../features/preview-window/PreviewToolbar';
import '../lib/i18n';
import '../styles/globals.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <PreviewToolbarApp />
    </StrictMode>,
  );
}
