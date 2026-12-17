function scriptValue(value: string): string {
  // These values become JavaScript inside HTML, not a standalone JS file.
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function createPdfViewerBootstrap(rootUri: string, originalUrl: string): string {
  return `<style>
    #enhance-nav, #open-enhancer-setup, #section-enhance-pdf, #summarize-chatgpt {
      display: none !important;
    }
  </style><script>
    (() => {
      const assetRoot = ${scriptValue(rootUri)};
      const originalUrl = ${scriptValue(originalUrl)};
      const vscode = acquireVsCodeApi();
      let resolveStream;
      const documentStream = new Promise(resolve => { resolveStream = resolve; });
      window.addEventListener('message', event => {
        if (event.data?.type === 'moondancer-pdf-bytes' && typeof event.data.base64 === 'string') {
          const data = Uint8Array.from(atob(event.data.base64), ch => ch.charCodeAt(0));
          resolveStream(URL.createObjectURL(new Blob([data], { type: 'application/pdf' })));
        }
        if (event.data?.type === 'moondancer-pdf-error') {
          document.getElementById('status').textContent = event.data.message;
        }
      });

      // The viewer's page registry lives in Chrome's extension background page.
      // In VS Code the editor owns the tab, so acknowledge only its notifications
      // without storing a URL, opening another tab, or making an external call.
      const browserTabNotices = new Set(['pdf-viewer:opened', 'pdf-viewer:page']);
      const values = Object.create(null);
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
