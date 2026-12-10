import { engineMessages } from '../locale/messages/engineMessages.ts';
import type { Locale } from '../locale/settings.ts';

export function draftPreviewHtml(locale: Locale) {
  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="referrer" content="no-referrer">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${engineMessages('draftTitle', {}, locale)} · ALTR Studio</title>
  <style>
    body { margin: 0 auto; padding: 2rem 1.25rem; max-width: 32rem; color: #242422; background: #faf9f6; font: 1rem/1.55 system-ui,sans-serif; overflow-wrap: anywhere }
    h1 { font-size: 1.65rem; line-height: 1.3; margin: .4rem 0 1.5rem }
    dt { font-weight: 650 }
    dd { margin: .25rem 0 1rem; white-space: pre-line }
  </style>
</head>
<body>
  <main><header>${engineMessages('draftTitle', {}, locale)}</header>
    <h1 id="name" data-placeholder="${engineMessages('openDraft', {}, locale)}">${engineMessages('openDraft', {}, locale)}</h1>
    <dl hidden>
      <dt>${engineMessages('command', {}, locale)}</dt><dd id="command"></dd>
      <dt>${engineMessages('version', {}, locale)}</dt><dd id="version"></dd>
      <dt>${engineMessages('runDetails', {}, locale)}</dt><dd id="summary"></dd>
    </dl>
  </main>
  <script>
    function showDraft() {
      const fields = new URLSearchParams(location.hash.slice(1));
      document.querySelector('dl').hidden = !fields.get('name');
      document.getElementById('name').textContent = fields.get('name') || document.getElementById('name').dataset.placeholder;
      for (const key of ['command', 'version', 'summary']) {
        document.getElementById(key).textContent = fields.get(key) || '—';
      }
    }
    showDraft();
    window.addEventListener('hashchange', showDraft);
  </script>
</body>
</html>`;
}

export const DRAFT_PREVIEW_HTML = draftPreviewHtml('ko');
