import * as vscode from 'vscode';
import { Heading, headingAtLine, parseOutline } from '../utils/outline-headings';

const VIEW = 'moondancer.outline';
const JUMP = 'moondancer.revealOutlineHeading';
const ACCENTS = ['blue', 'green', 'orange', 'purple', 'red', 'yellow'];

interface Repository {
  readonly rootUri: vscode.Uri;
  readonly state: {
    // eslint-disable-next-line @typescript-eslint/naming-convention
    readonly HEAD?: { readonly name?: string; readonly commit?: string };
    readonly onDidChange: vscode.Event<void>;
  };
}

interface GitApi {
  readonly repositories: readonly Repository[];
  readonly onDidOpenRepository: vscode.Event<Repository>;
  readonly onDidCloseRepository: vscode.Event<Repository>;
  getRepository(uri: vscode.Uri): Repository | null;
}

function isMdx(document: vscode.TextDocument): boolean {
  return document.languageId === 'mdx' || /\.mdx$/i.test(document.uri.path);
}

function isMarkdown(document: vscode.TextDocument): boolean {
  return document.languageId === 'markdown' || isMdx(document) || /\.(md|markdown)$/i.test(document.uri.path);
}

function accent(identity: string): vscode.ThemeColor {
  let hash = 0;
  for (let i = 0; i < identity.length; i++) {
    hash = (Math.imul(31, hash) + identity.charCodeAt(i)) >>> 0;
  }
  return new vscode.ThemeColor('charts.' + ACCENTS[hash % ACCENTS.length]);
}

export function registerOutline(context: vscode.ExtensionContext): void {
  const changed = new vscode.EventEmitter<Heading | undefined>();
  const gitSubscriptions = new Map<Repository, vscode.Disposable>();
  const scopeByNode = new WeakMap<Heading, string>();
  const collapseByDocument = new Map<string, Map<string, boolean>>();
  let git: GitApi | undefined;
  let editor: vscode.TextEditor | undefined;
  let key = '';
  let color = accent('');
  let roots: Heading[] = [];
  let ordered: Heading[] = [];
  let active: Heading | undefined;
  let disposed = false;

  const tree = vscode.window.createTreeView(VIEW, {
    showCollapseAll: true,
    treeDataProvider: {
      onDidChangeTreeData: changed.event,
      getChildren: (node?: Heading) => node ? node.children : roots,
      getTreeItem(node: Heading) {
        const scope = scopeByNode.get(node);
        const expanded = scope === undefined ? true : (collapseByDocument.get(scope)?.get(node.id) ?? true);
        const state = !node.children.length ? vscode.TreeItemCollapsibleState.None
          : expanded ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
        const item = new vscode.TreeItem(node.label, state);
        item.id = JSON.stringify([scope, node.id]);
        const root = roots.includes(node);
        item.iconPath = new vscode.ThemeIcon(
          node === active ? 'location' : root ? 'symbol-namespace' : 'symbol-string',
          node === active || root ? color : undefined,
        );
        item.description = node === active ? 'Current section' : undefined;
        item.tooltip = `H${node.level} · Line ${node.line + 1}`;
        item.command = { command: JUMP, title: 'Go to Heading', arguments: [scope, node] };
        return item;
      },
    },
  });

  function update(onlyIfIdentityChanged = false): void {
    const next = vscode.window.activeTextEditor;
    const supported = next && isMarkdown(next.document) ? next : undefined;
    const uri = supported?.document.uri;
    const repo = uri ? git?.getRepository(uri) : undefined;
    const head = repo?.state.HEAD;
    const branch = head?.name ?? (head?.commit ? `Detached at ${head.commit.slice(0, 8)}` : undefined);
    const worktree = repo?.rootUri.toString() ?? (uri ? vscode.workspace.getWorkspaceFolder(uri)?.uri.toString() : undefined);
    const branchIdentity = head?.name ?? head?.commit;
    const nextKey = uri ? JSON.stringify([worktree ?? null, branchIdentity ?? null, uri.toString()]) : '';
    if (onlyIfIdentityChanged && editor === supported && key === nextKey) {
      return;
    }
    editor = supported;
    key = nextKey;
    color = accent(JSON.stringify([worktree, branchIdentity]));
    const snapshot = editor ? parseOutline(editor.document.getText(), isMdx(editor.document)) : { roots: [], ordered: [] };
    roots = snapshot.roots;
    ordered = snapshot.ordered;
    ordered.forEach((node) => scopeByNode.set(node, key));
    active = editor ? headingAtLine(ordered, editor.selection.active.line) : undefined;
    tree.description = branch ?? (repo ? 'No branch' : undefined);
    tree.message = !editor ? 'Open a Markdown or MDX file to see its headings.'
      : !ordered.length ? 'No headings in this file.' : undefined;
    changed.fire(undefined);
  }

  function remember(node: Heading, expanded: boolean): void {
    if (!ordered.includes(node)) {
      return;
    }
    let saved = collapseByDocument.get(key);
    if (!saved) {
      saved = new Map();
      collapseByDocument.set(key, saved);
    }
    saved.set(node.id, expanded);
  }

  context.subscriptions.push(
    tree,
    changed,
    tree.onDidExpandElement(({ element }) => remember(element, true)),
    tree.onDidCollapseElement(({ element }) => remember(element, false)),
    vscode.window.onDidChangeActiveTextEditor(() => update()),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (document === editor?.document && contentChanges.length) {
        update();
      }
    }),
    vscode.window.onDidChangeTextEditorSelection(({ textEditor, selections }) => {
      if (textEditor !== editor || !selections.length) {
        return;
      }
      const next = headingAtLine(ordered, selections[0].active.line);
      if (next !== active) {
        const previous = active;
        active = next;
        if (previous) {
          changed.fire(previous);
        }
        if (next) {
          changed.fire(next);
        }
      }
    }),
    vscode.commands.registerCommand(JUMP, async (sourceKey: string, node: Heading) => {
      const target = editor;
      if (!target || sourceKey !== key || !ordered.some(({ id }) => id === node.id)) {
        return;
      }
      const shown = await vscode.window.showTextDocument(target.document, target.viewColumn);
      if (editor?.document !== target.document || key !== sourceKey) {
        return;
      }
      const current = ordered.find(({ id }) => id === node.id);
      if (current) {
        const position = new vscode.Position(current.line, 0);
        shown.selection = new vscode.Selection(position, position);
        shown.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }
    }),
    { dispose() {
      disposed = true;
      gitSubscriptions.forEach((subscription) => subscription.dispose());
    } },
  );
  update();

  const extension = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
  void (async () => {
    const exports = await extension?.activate();
    if (disposed || !exports) {
      return;
    }
    const api = exports.getAPI(1);
    git = api;
    function watch(repository: Repository): void {
      if (!gitSubscriptions.has(repository)) {
        gitSubscriptions.set(repository, repository.state.onDidChange(() => update(true)));
      }
    }
    api.repositories.forEach(watch);
    context.subscriptions.push(
      api.onDidOpenRepository((repository) => {
        watch(repository);
        update(true);
      }),
      api.onDidCloseRepository((repository) => {
        gitSubscriptions.get(repository)?.dispose();
        gitSubscriptions.delete(repository);
        update(true);
      }),
    );
    update(true);
  })().catch(() => {
    // Outline navigation still works without the optional built-in Git extension.
  });
}
