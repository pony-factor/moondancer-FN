import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { getFootnoteFileName, usesSeparateFootnoteFile } from './footnoteStorage';

const maxFootnoteBytes = 1024 * 1024;

export function readPreviewFootnoteTexts(uri: vscode.Uri | undefined) {
  if (!uri || uri.scheme !== 'file' || !usesSeparateFootnoteFile()) {
    return undefined;
  }
  const source = vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
  if (!source) {
    return undefined;
  }
  const name = getFootnoteFileName();
  if (name !== path.basename(name) || !/\.md(?:own)?$/i.test(name) || name === path.basename(uri.fsPath)) {
    return undefined;
  }

  const candidate = path.join(path.dirname(uri.fsPath), name);
  const openNotes = vscode.workspace.textDocuments.find((document) =>
    document.uri.scheme === 'file' && document.uri.fsPath === candidate);
  if (openNotes) {
    const text = openNotes.getText();
    return Buffer.byteLength(text) <= maxFootnoteBytes
      ? { source: source.getText(), notes: text }
      : undefined;
  }

  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(candidate, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size > maxFootnoteBytes) {
      return undefined;
    }
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    let count = 0;
    while (length < buffer.length &&
           (count = fs.readSync(descriptor, buffer, length, buffer.length - length, null)) > 0) {
      length += count;
    }
    if (length > stat.size) {
      return undefined;
    }
    return { source: source.getText(), notes: buffer.toString('utf8', 0, length) };
  } catch {
    return undefined;
  } finally {
    if (descriptor !== undefined) {
      fs.closeSync(descriptor);
    }
  }
}
