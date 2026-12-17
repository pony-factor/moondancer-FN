export const PDF_THEME_KEY = 'pdf-viewer-theme';
export const PDF_ACCENT_KEY = 'pdf-viewer-accent-color';

export type PdfTheme = 'light' | 'dark';
export interface PdfViewerAppearance {
  theme: PdfTheme;
  accent?: string;
}

export function validatedPdfAppearance(key: unknown, value: unknown): string | undefined {
  if (key === PDF_THEME_KEY && (value === 'light' || value === 'dark')) {
    return value;
  }
  if (key === PDF_ACCENT_KEY && typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
    return value.toLowerCase();
  }
  return undefined;
}

function scriptValue(value: string): string {
  // These values become JavaScript inside HTML, not a standalone JS file.
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function createPdfViewerBootstrap(
  rootUri: string,
  originalUrl: string,
  appearance: PdfViewerAppearance = { theme: 'dark' },
): string {
  return `<style>
    #enhance-nav, #open-enhancer-setup, #section-enhance-pdf, #summarize-chatgpt {
      display: none !important;
    }
  </style><script>
    (() => {
      const assetRoot = ${scriptValue(rootUri)};
      const originalUrl = ${scriptValue(originalUrl)};
      const vscode = acquireVsCodeApi();
      const themeKey = ${scriptValue(PDF_THEME_KEY)};
      const accentKey = ${scriptValue(PDF_ACCENT_KEY)};
      const initialTheme = ${scriptValue(validatedPdfAppearance(PDF_THEME_KEY, appearance.theme) || 'dark')};
      const initialAccent = ${scriptValue(validatedPdfAppearance(PDF_ACCENT_KEY, appearance.accent) || '')};
      document.documentElement.dataset.theme = initialTheme;
      // PDF-magic uses DOM storage to initialize dark mode, but its settings
      // module mirrors user changes to chrome.storage for persistence.
      try { window.localStorage.setItem(themeKey, initialTheme); } catch { /* Storage may be disabled. */ }
      let resolveStream, rejectStream;
      const documentStream = new Promise((resolve, reject) => {
        resolveStream = resolve;
        rejectStream = reject;
      });
      // The host may report an error before PDF-magic calls getStreamInfo.
      void documentStream.catch(() => {});
      window.addEventListener('message', event => {
        if (event.data?.type === 'moondancer-pdf-bytes' && typeof event.data.base64 === 'string') {
          const data = Uint8Array.from(atob(event.data.base64), ch => ch.charCodeAt(0));
          resolveStream(URL.createObjectURL(new Blob([data], { type: 'application/pdf' })));
        }
        if (event.data?.type === 'moondancer-pdf-error') {
          rejectStream(new Error(event.data.message));
          const status = document.getElementById('status');
          if (status) status.textContent = event.data.message;
        }
      });

      // The viewer's page registry lives in Chrome's extension background page.
      // In VS Code the editor owns the tab, so acknowledge only its notifications
      // without storing a URL, opening another tab, or making an external call.
      const browserTabNotices = new Set(['pdf-viewer:opened', 'pdf-viewer:page']);
      const values = Object.create(null);
      values[themeKey] = initialTheme;
      if (initialAccent) values[accentKey] = initialAccent;
      const storageListeners = new Set();
      function changeStorage(changes) {
        if (!Object.keys(changes).length) return;
        for (const listener of storageListeners) listener(changes, 'local');
      }
      window.chrome = {
        runtime: {
          id: 'moondancer-pdf-viewer',
          getURL: item => assetRoot + String(item).replace(/^\\//, ''),
          getManifest: () => ({ background: { service_worker: 'background.js' } }),
          sendMessage: async message => {
            if (!browserTabNotices.has(message?.type)) {
              throw new Error('This browser extension operation is unavailable in the VS Code viewer.');
            }
          },
          connectNative: () => { throw new Error('PDF Enhancer native messaging is unavailable in VS Code.'); },
        },
        mimeHandler: {
          getStreamInfo: async () => ({ originalUrl, streamUrl: await documentStream }),
        },
        storage: {
          local: {
            get: async keys => {
              if (keys == null) return { ...values };
              const keysToGet = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
              const result = Array.isArray(keys) || typeof keys === 'string' ? {} : { ...keys };
              for (const key of keysToGet) {
                if (Object.prototype.hasOwnProperty.call(values, key)) result[key] = values[key];
              }
              return result;
            },
            set: async updates => {
              const changes = Object.create(null);
              for (const [key, newValue] of Object.entries(updates)) {
                const oldValue = values[key];
                if (oldValue === newValue) continue;
                values[key] = newValue;
                changes[key] = { oldValue, newValue };
                if ((key === themeKey && (newValue === 'dark' || newValue === 'light')) ||
                    (key === accentKey && typeof newValue === 'string' && /^#[0-9a-f]{6}$/i.test(newValue))) {
                  vscode.postMessage({ type: 'moondancer-pdf-appearance', key, value: newValue });
                }
              }
              changeStorage(changes);
            },
          },
          onChanged: {
            addListener: listener => storageListeners.add(listener),
            removeListener: listener => storageListeners.delete(listener),
          },
        },
        tabs: { getCurrent: async () => null },
      };

      window.addEventListener('DOMContentLoaded', () => vscode.postMessage({ type: 'ready' }));
    })();
  </script>`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
}

export function makePdfViewerHtml(
  raw: string,
  assetUrl: (asset: string) => string,
  rootUri: string,
  originalUrl: string,
  appearance: PdfViewerAppearance,
): string {
  const localResource = (item: string) => {
    if (/^(?:https?:|data:|#|mailto:)/i.test(item)) return item;
    if (item.startsWith('/') || item.includes('..')) return '#';
    return assetUrl(item);
  };
  const rewritten = raw.replace(/(\b(?:src|href)=")([^"]+)(")/g, (_match, prefix, item, suffix) =>
    prefix + escapeHtml(localResource(item)) + suffix);
  const bootstrap = createPdfViewerBootstrap(rootUri, originalUrl, appearance);
  return rewritten.replace('</head>', bootstrap + '</head>');
}
