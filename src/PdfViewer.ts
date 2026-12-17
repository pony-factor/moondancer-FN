import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { PDF_VIEW_TYPE, registerPdfOpenCommands } from './PdfOpenCommands';
import { createPdfViewerBootstrap } from './PdfViewerBootstrap';

function viewerCheckout(): string | undefined {
  const configured = vscode.workspace.getConfiguration('moondancer')
    .inspect<string>('pdfViewerCheckout')?.globalValue?.trim();
  const candidates = configured ? [configured] : [
    path.join(os.homedir(), 'PDF-magic', 'viewer'),
    path.join(os.homedir(), 'Developer', 'PDF-magic', 'viewer'),
  ];
  return candidates.map(candidate => candidate.replace(/^~(?=\/|$)/, os.homedir()))
    .filter(candidate => path.isAbsolute(candidate))
    .find(candidate => fs.existsSync(path.join(candidate, 'dist', 'viewer.html'))
      && fs.existsSync(path.join(candidate, 'dist', 'pdf.worker.min.mjs')));
}

const MAX_PDF_BYTES = 150 * 1024 * 1024;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character] || character));
}

async function readPdf(uri: vscode.Uri): Promise<Uint8Array> {
  if (uri.scheme !== 'http' && uri.scheme !== 'https') {
    if (uri.scheme !== 'file') {
      throw new Error('Only local files and explicit web PDF URLs are supported.');
    }
    if ((await vscode.workspace.fs.stat(uri)).size > MAX_PDF_BYTES) {
      throw new Error('PDF exceeds the 150 MiB webview transfer limit.');
    }
    const data = await vscode.workspace.fs.readFile(uri);
    if (data.byteLength > MAX_PDF_BYTES) {
      throw new Error('PDF exceeds the 150 MiB webview transfer limit.');
    }
    return data;
  }
  // Web PDFs are requested by the extension host, avoiding webview CORS limitations.
  // Do not silently forward browser cookies or VS Code authentication tokens.
  const https = require(uri.scheme) as typeof import('https');
  return new Promise((resolve, reject) => {
    const request = https.get(uri.toString(true), response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error('PDF server returned HTTP ' + response.statusCode));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_PDF_BYTES) {
          request.destroy(new Error('PDF exceeds the 150 MiB webview transfer limit.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.setTimeout(30000, () => request.destroy(new Error('PDF server timed out.')));
  });
}

function makeHtml(webview: vscode.Webview, dist: vscode.Uri, originalUrl: string): string {
  const raw = fs.readFileSync(vscode.Uri.joinPath(dist, 'viewer.html').fsPath, 'utf8');
  const rootUri = webview.asWebviewUri(dist).toString().replace(/\/$/, '') + '/';
  const localResource = (item: string) => {
    if (/^(?:https?:|data:|#|mailto:)/i.test(item)) return item;
    if (item.startsWith('/') || item.includes('..')) return '#';
    return webview.asWebviewUri(vscode.Uri.joinPath(dist, item)).toString();
  };
  const rewritten = raw.replace(/(\b(?:src|href)=")([^"]+)(")/g, (_match, prefix, item, suffix) =>
    prefix + escapeHtml(localResource(item)) + suffix);
  const bootstrap = createPdfViewerBootstrap(rootUri, originalUrl);
  return rewritten.replace('</head>', bootstrap + '</head>');
}

export function registerPdfViewer(context: vscode.ExtensionContext): void {
  const provider: vscode.CustomReadonlyEditorProvider = {
    async openCustomDocument(uri): Promise<vscode.CustomDocument> {
      return { uri, dispose() {} };
    },
    async resolveCustomEditor(document, panel): Promise<void> {
      const checkout = viewerCheckout();
      if (!checkout) {
        panel.webview.html = '<p>Build your local PDF-magic/viewer checkout with <code>npm install && npm run build</code>, '
          + 'then set <code>moondancer.pdfViewerCheckout</code> to its folder.</p>';
        return;
      }
      const dist = vscode.Uri.file(path.join(checkout, 'dist'));
      panel.webview.options = {
        enableScripts: true,
        localResourceRoots: [dist],
      };
      panel.webview.html = makeHtml(panel.webview, dist, document.uri.toString(true));
      let disposed = false;
      panel.onDidDispose(() => { disposed = true; });
      let started = false;
      panel.webview.onDidReceiveMessage(async event => {
        if (event?.type !== 'ready' || started) return;
        started = true;
        try {
          const data = await readPdf(document.uri);
          if (!disposed) {
            await panel.webview.postMessage({
              type: 'moondancer-pdf-bytes',
              base64: Buffer.from(data).toString('base64'),
            });
          }
        } catch (error) {
          if (!disposed) await panel.webview.postMessage({
            type: 'moondancer-pdf-error',
            message: 'Could not load PDF: ' + String(error),
          });
        }
      });
    },
  };
  context.subscriptions.push(vscode.window.registerCustomEditorProvider(PDF_VIEW_TYPE, provider, {
    webviewOptions: { retainContextWhenHidden: true },
    supportsMultipleEditorsPerDocument: true,
  }));
  registerPdfOpenCommands(context);
  context.subscriptions.push(vscode.commands.registerCommand('moondancer.openWebPdf', async () => {
    const url = await vscode.window.showInputBox({
      title: 'Open PDF-magic viewer',
      prompt: 'HTTPS URL of a PDF document',
      validateInput: value => /^https?:\/\//i.test(value) ? undefined : 'Enter an HTTP or HTTPS URL',
    });
    if (!url) return;
    const uri = vscode.Uri.parse(url);
    await vscode.commands.executeCommand('vscode.openWith', uri, PDF_VIEW_TYPE);
  }));
}
