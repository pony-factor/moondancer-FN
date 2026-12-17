import vscode from 'vscode';
import FootnoteDefinitionProvider from './FootnoteDefinitionProvider';

export default class FootnoteDeclarationProvider implements vscode.DeclarationProvider {
  private readonly definitions = new FootnoteDefinitionProvider();

  provideDeclaration(
    document: vscode.TextDocument,
    position: vscode.Position,
    token: vscode.CancellationToken,
  ): Promise<vscode.Location | null> {
    return this.definitions.provideDefinition(document, position, token);
  }
}
