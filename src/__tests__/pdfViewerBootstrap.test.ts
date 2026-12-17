import { runInNewContext } from 'vm';
import { createPdfViewerBootstrap, makePdfViewerHtml, PdfViewerAppearance, validatedPdfAppearance } from '../PdfViewerBootstrap';

function start(original = 'file:///tmp/test.pdf#page=4', appearance?: PdfViewerAppearance) {
  const root = 'https://webview.example.test/viewer/';
  const html = createPdfViewerBootstrap(root, original, appearance);
  const source = html.split('<script>')[1].split('</script>')[0];
  const handlers: Record<string, (...values: any[]) => void> = {};
  const posted: unknown[] = [];
  const local = new Map<string, string>();
  const document = { documentElement: { dataset: {} }, getElementById: jest.fn() };
  const window: any = {
    localStorage: { setItem: (key: string, value: string) => local.set(key, value) },
    addEventListener(event: string, handler: (...values: any[]) => void) {
      handlers[event] = handler;
    },
  };
  runInNewContext(source, {
    window,
    document,
    acquireVsCodeApi: () => ({ postMessage: (message: unknown) => posted.push(message) }),
    atob: (value: string) => Buffer.from(value, 'base64').toString('binary'),
    ...Object.fromEntries([
      ['Blob', class {}],
      ['URL', { createObjectURL: () => 'blob:mocked-pdf' }],
    ]),
  });
  return { chrome: window.chrome, handlers, posted, html, local, document };
}

test('acknowledges PDF-magic startup and page notices without background transport', async () => {
  const { chrome, handlers, posted, html } = start();
  for (const type of ['pdf-viewer:opened', 'pdf-viewer:page']) {
    await expect(chrome.runtime.sendMessage({ type }).catch(() => 'failed')).resolves.toBeUndefined();
  }
  await expect(chrome.runtime.sendMessage({ type: 'not-supported' })).rejects.toThrow(/unavailable/);
  expect(chrome.runtime.getManifest().background.service_worker).toBe('background.js');
  expect(chrome.runtime.getURL('/pdf.worker.min.mjs')).toBe('https://webview.example.test/viewer/pdf.worker.min.mjs');
  expect(html).toContain('#summarize-chatgpt');
  handlers.DOMContentLoaded();
  handlers.message({ data: { type: 'moondancer-pdf-bytes', base64: 'JVBERg==' } });
  expect(posted).toEqual([{ type: 'ready' }]);
  await expect(chrome.mimeHandler.getStreamInfo()).resolves.toEqual({
    originalUrl: 'file:///tmp/test.pdf#page=4',
    streamUrl: 'blob:mocked-pdf',
  });
});

test('keeps settings and storage change observers scoped to the PDF tab', async () => {
  const first = start().chrome;
  const second = start().chrome;
  const listener = jest.fn();
  first.storage.onChanged.addListener(listener);
  await first.storage.local.set({ accent: 'blue' });
  expect(listener).toHaveBeenCalledWith({ accent: { oldValue: undefined, newValue: 'blue' } }, 'local');
  expect(await first.storage.local.get({ accent: 'default', unrelated: true })).toEqual({
    accent: 'blue',
    unrelated: true,
  });
  expect(await second.storage.local.get('accent')).toEqual({});
  first.storage.onChanged.removeListener(listener);
  await first.storage.local.set({ accent: 'green' });
  expect(listener).toHaveBeenCalledTimes(1);
});

test('serializes the source URL as a safe script value', async () => {
  const original = 'https://example.test/document.pdf#page=2&note=<reference>';
  const { chrome, handlers, html } = start(original);
  expect(html).not.toContain('<reference>');
  handlers.message({ data: { type: 'moondancer-pdf-bytes', base64: 'JVBERg==' } });
  expect((await chrome.mimeHandler.getStreamInfo()).originalUrl).toBe(original);
});

test('seeds the PDF-magic native theme and accent settings, and sends only genuine appearance changes', async () => {
  const { chrome, posted, local, document } = start(undefined, { theme: 'dark', accent: '#144F9B' });
  expect(document.documentElement.dataset).toEqual({ theme: 'dark' });
  expect(local.get('pdf-viewer-theme')).toBe('dark');
  expect(await chrome.storage.local.get(['pdf-viewer-theme', 'pdf-viewer-accent-color'])).toEqual({
    'pdf-viewer-theme': 'dark',
    'pdf-viewer-accent-color': '#144f9b',
  });
  await chrome.storage.local.set({ 'pdf-viewer-theme': 'dark', 'pdf-viewer-accent-color': 'invalid', documentNotes: 'local only' });
  expect(posted).toEqual([]);
  await chrome.storage.local.set({ 'pdf-viewer-theme': 'light', 'pdf-viewer-accent-color': '#f27349' });
  expect(posted).toEqual([
    { type: 'moondancer-pdf-appearance', key: 'pdf-viewer-theme', value: 'light' },
    { type: 'moondancer-pdf-appearance', key: 'pdf-viewer-accent-color', value: '#f27349' },
  ]);
  expect(validatedPdfAppearance('pdf-viewer-theme', 'other')).toBeUndefined();
  expect(validatedPdfAppearance('pdf-viewer-accent-color', 'url(https://example.test/)')).toBeUndefined();
  expect(validatedPdfAppearance('documentNotes', 'never persisted')).toBeUndefined();
});

test('preserves reader CSS and modules under the asset root and reports missing PDFs to the native reader', async () => {
  const raw = '<head><link href="viewer/viewer.css"></head><script type="module" src="viewer/viewer.js"></script>';
  const root = 'https://assets.example.test/';
  const html = makePdfViewerHtml(raw, path => root + path, root, 'file:///tmp/missing.pdf', { theme: 'light' });
  expect(html).toContain('href="https://assets.example.test/viewer/viewer.css"');
  expect(html).toContain('src="https://assets.example.test/viewer/viewer.js"');
  expect(html.indexOf('acquireVsCodeApi')).toBeLessThan(html.indexOf('</head>'));
  const { handlers, chrome } = start();
  handlers.message({ data: { type: 'moondancer-pdf-error', message: 'PDF missing' } });
  await expect(chrome.mimeHandler.getStreamInfo()).rejects.toThrow('PDF missing');
});
