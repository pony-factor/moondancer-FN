import * as vscode from 'vscode';

export const PDF_VIEW_TYPE = 'moondancer.pdfViewer';
export const OPEN_LOCAL_PDF = 'moondancer.openLocalPdf';
export const OPEN_GIT_PDF_BESIDE_DIFF = 'moondancer.openGitPdfBesideDiff';

function isLocalPdf(uri: unknown): uri is vscode.Uri {
  return uri instanceof vscode.Uri && uri.scheme === 'file' && /\.pdf$/i.test(uri.path);
}

export async function openGitPdfBesideDiff(resource?: vscode.SourceControlResourceState): Promise<void> {
  const uri = resource?.resourceUri;
  if (!isLocalPdf(uri)) {
    await vscode.window.showWarningMessage('Select a local PDF in Git Source Control.');
    return;
  }
  // Pass the selected resource (not only its path) so Git keeps the actual
  // staged/unstaged comparison, including both when a path is in both groups.
  try {
    await vscode.commands.executeCommand('git.openChange', resource);
  } catch {
    await vscode.window.showWarningMessage('Could not open the Git change. Open it from Source Control and try again.');
    return;
  }
  try {
    const stat = await vscode.workspace.fs.stat(uri);
    if (!(stat.type & vscode.FileType.File)) {
      throw new Error('Not a working file');
    }
  } catch {
    await vscode.window.showWarningMessage('No working-tree PDF is available. The Git change is still open.');
    return;
  }
  await vscode.commands.executeCommand('vscode.openWith', uri, PDF_VIEW_TYPE, {
    viewColumn: vscode.ViewColumn.Beside,
    preserveFocus: true,
    preview: false,
  });
}

export async function openLocalPdf(uri?: vscode.Uri): Promise<void> {
  if (!uri) {
    [uri] = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { pdf: ['pdf'] },
      openLabel: 'Open with Moondancer',
    }) || [];
    if (!uri) {
      return;
    }
  }
  if (!isLocalPdf(uri)) {
    await vscode.window.showWarningMessage('Select a local PDF.');
    return;
  }
  await vscode.commands.executeCommand('vscode.openWith', uri, PDF_VIEW_TYPE);
}

export function registerPdfOpenCommands(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(OPEN_LOCAL_PDF, openLocalPdf),
    vscode.commands.registerCommand(OPEN_GIT_PDF_BESIDE_DIFF, openGitPdfBesideDiff),
  );
}
