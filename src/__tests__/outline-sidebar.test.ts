import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

function mockEvent<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    event: (listener: (value: T) => void) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    fire: (value: T) => listeners.forEach((listener) => listener(value)),
    dispose: () => listeners.clear(),
  };
}

/* eslint-disable @typescript-eslint/naming-convention -- Mirrors the VS Code API. */
jest.mock('vscode', () => ({
  EventEmitter: class {
    private emitter = mockEvent();
    event = this.emitter.event;
    fire = this.emitter.fire;
    dispose = this.emitter.dispose;
  },
  TreeItem: jest.fn(function (this: any, label, collapsibleState) {
    Object.assign(this, { label, collapsibleState });
  }),
  ThemeIcon: jest.fn(function (this: any, id, color) {
    Object.assign(this, { id, color });
  }),
  ThemeColor: jest.fn(),
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  Position: jest.fn((line, character) => ({ line, character })),
  Selection: jest.fn((anchor, active) => ({ anchor, active })),
  Range: jest.fn((start, end) => ({ start, end })),
  TextEditorRevealType: { InCenterIfOutsideViewport: 2 },
  window: {},
  workspace: {},
  extensions: {},
  commands: {},
}));

import * as vscode from 'vscode';
import { registerOutline } from '../providers/outline-sidebar';
import type { Heading } from '../utils/outline-headings';

const relativeGuide = 'docs/learn/fundamentals/liquidity-on-stellar-sdex-liquidity-pools.mdx';

test('tracks the same guide path in two Git worktrees and updates an unsaved editor buffer', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'outline-test-'));
  const left = path.join(temp, 'left');
  const right = path.join(temp, 'right');
  const disposable = { dispose: jest.fn() };
  const context = { subscriptions: [] as vscode.Disposable[] };
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const makeUri = (file: string) => ({ path: file, toString: () => 'file://' + file });
  try {
    fs.mkdirSync(path.join(left, path.dirname(relativeGuide)), { recursive: true });
    const leftPath = path.join(left, relativeGuide);
    const rightPath = path.join(right, relativeGuide);
    // When provided, exercise the full current guide instead of the compact fixture.
    const upstreamGuide = process.env.MOONDANCER_LIQUIDITY_GUIDE;
    fs.writeFileSync(leftPath, upstreamGuide ? fs.readFileSync(upstreamGuide, 'utf8') : '## SDEX\n\n### Order books\n\n```md\n# ignored\n```\n\n## Liquidity pools\n');
    git(left, 'init', '-q', '-b', 'guide');
    git(left, 'config', 'user.name', 'Outline Test');
    git(left, 'config', 'user.email', 'test@example.test');
    git(left, 'add', relativeGuide);
    git(left, 'commit', '-qm', 'Guide');
    git(left, 'worktree', 'add', '-qb', 'guide-rewrite', right);
    fs.writeFileSync(rightPath, fs.readFileSync(rightPath, 'utf8').replace(/^## SDEX\s*$/m, '## SDEX rewrite\n'));
    git(right, 'add', relativeGuide);
    git(right, 'commit', '-qm', 'Guide rewrite');

    const makeEditor = (file: string) => {
      const document = { uri: makeUri(file), languageId: 'plaintext', text: fs.readFileSync(file, 'utf8'), getText() { return this.text; } };
      return { document, selection: { active: { line: 0, character: 0 } }, revealRange: jest.fn(), viewColumn: 1 };
    };
    const leftEditor = makeEditor(leftPath);
    const rightEditor = makeEditor(rightPath);
    const activeEditor = mockEvent<void>();
    const changedSelection = mockEvent<unknown>();
    const changedText = mockEvent<unknown>();
    const expanded = mockEvent<{ element: Heading }>();
    const collapsed = mockEvent<{ element: Heading }>();
    const branchChange = mockEvent<void>();
    const tree = { onDidExpandElement: expanded.event, onDidCollapseElement: collapsed.event, ...disposable } as { description?: string };
    let provider: vscode.TreeDataProvider<Heading>;
    const showTextDocument = jest.fn(() => Promise.resolve(leftEditor));

    Object.assign(vscode.window, {
      activeTextEditor: leftEditor,
      createTreeView: jest.fn((id, options) => {
        expect(id).toBe('moondancer.outline');
        expect(options.showCollapseAll).toBe(true);
        provider = options.treeDataProvider;
        return tree;
      }),
      onDidChangeActiveTextEditor: activeEditor.event,
      onDidChangeTextEditorSelection: changedSelection.event,
      showTextDocument,
    });
    Object.assign(vscode.workspace, {
      getWorkspaceFolder: () => undefined, onDidChangeTextDocument: changedText.event,
    });
    const commands = new Map<string, (...args: any[]) => Promise<void>>();
    Object.assign(vscode.commands, {
      registerCommand: (name: string, execute: (...args: any[]) => Promise<void>) => {
        commands.set(name, execute);
        return disposable;
      },
    });
    const repositories = [left, right].map((root) => ({
      rootUri: makeUri(root),
      state: { get HEAD() { return { name: git(root, 'branch', '--show-current') }; }, onDidChange: branchChange.event },
    }));
    Object.assign(vscode.extensions, {
      getExtension: () => ({
        activate: () => Promise.resolve({
          getAPI: () => ({
            repositories,
            getRepository: ({ path: file }: { path: string }) => repositories.find(({ rootUri }) => file.startsWith(rootUri.path + path.sep)),
            onDidOpenRepository: mockEvent().event,
            onDidCloseRepository: mockEvent().event,
          }),
        }),
      }),
    });

    registerOutline(context as unknown as vscode.ExtensionContext);
    await Promise.resolve();
    expect(tree.description).toBe('guide');
    const roots = () => provider.getChildren() as Heading[];
    const item = (node: Heading) => provider.getTreeItem(node) as vscode.TreeItem;
    expect(roots().map(({ label }) => label)).toEqual(expect.arrayContaining(['SDEX', 'Liquidity pools']));
    expect(roots()[0].children.map(({ label }) => label)).toContain('Order books');
    const base = item(roots()[0]);
    collapsed.fire({ element: roots()[0] });
    expect(item(roots()[0]).collapsibleState).toBe(1);

    Object.assign(vscode.window, { activeTextEditor: rightEditor });
    activeEditor.fire();
    expect(tree.description).toBe('guide-rewrite');
    expect(roots().map(({ label }) => label)).toContain('SDEX rewrite');
    expect(item(roots()[0]).id).not.toBe(base.id);
    expect(item(roots()[0]).collapsibleState).toBe(2);
    const staleCommand = base.command;
    if (staleCommand) {
      await commands.get(staleCommand.command)?.(...(staleCommand.arguments ?? []));
    }
    expect(showTextDocument).not.toHaveBeenCalled();

    Object.assign(vscode.window, { activeTextEditor: leftEditor });
    activeEditor.fire();
    expect(item(roots()[0]).collapsibleState).toBe(1);
    const target = roots()[0].children[0];
    const jump = commands.get(item(target).command?.command ?? '');
    await jump?.(...(item(target).command?.arguments ?? []));
    expect(leftEditor.selection.active.line).toBe(target.line);
    expect(leftEditor.revealRange).toHaveBeenCalled();
    changedSelection.fire({ textEditor: leftEditor, selections: [leftEditor.selection] });
    expect(item(target).description).toBe('Current section');

    leftEditor.document.text = leftEditor.document.text.replace('### Order books', '### Unsaved order books');
    changedText.fire({ document: leftEditor.document, contentChanges: [{}] });
    expect(roots()[0].children.map(({ label }) => label)).toContain('Unsaved order books');
    expect(fs.readFileSync(leftPath, 'utf8')).not.toContain('Unsaved order books');

    git(left, 'switch', '-qc', 'same-worktree');
    branchChange.fire();
    expect(tree.description).toBe('same-worktree');
    expect(item(roots()[0]).collapsibleState).toBe(2);
    expect(roots()[0].children.map(({ label }) => label)).toContain('Unsaved order books');
    git(left, 'switch', '-q', 'guide');
    branchChange.fire();
    expect(item(roots()[0]).collapsibleState).toBe(1);
    expect(item(roots()[0]).id).toBe(base.id);
  } finally {
    context.subscriptions.forEach((subscription) => subscription.dispose());
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
