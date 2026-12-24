import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// A tab left open across a deployment still points at the previous build's files.
// Reload only when a newer build is live; a network failure must not discard the page.
window.addEventListener('vite:preloadError', () => {
  const current = document.querySelector('script[type="module"][src]')?.getAttribute('src');
  if (!current) return;
  void fetch('/', { cache: 'no-store' })
    .then((res) => res.text())
    .then((html) => {
      if (!html.includes(current)) window.location.reload();
    })
    .catch(() => {});
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
