import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureToolbarApp } from '../features/capture-window/CaptureToolbar';
import '../lib/i18n';
import '../styles/globals.css';

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <CaptureToolbarApp />
    </StrictMode>,
  );
}
