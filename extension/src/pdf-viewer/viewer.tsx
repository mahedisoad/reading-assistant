import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PdfViewerApp } from './PdfViewerApp';
import './viewer.css';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PdfViewerApp />
    </StrictMode>,
  );
}
