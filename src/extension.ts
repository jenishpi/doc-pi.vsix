// The module 'vscode' contains the VS Code extensibility API
import * as vscode from 'vscode';
import { WorkspaceFolderProvider } from './WorkspaceFolderProvider';
import { OnlyOfficeEditorProvider } from './OnlyOfficeEditorProvider';
import { LocalFileServer } from './localFileServer';
import { FileItem } from './FileItem';
import { SettingsPanel } from './settingsPanel';

let localFileServer: LocalFileServer | null = null;

// ─────────────────────────────────────────────────────────────────────────────
// Activate
// ─────────────────────────────────────────────────────────────────────────────

export async function activate(context: vscode.ExtensionContext) {
  console.log('"doc-pi" DocViewer is now active!');

  // ── 0. Start Local HTTP Bridge Server for ONLYOFFICE ────────────────────
  localFileServer = new LocalFileServer();
  const config = vscode.workspace.getConfiguration('doc-pi');
  const preferredPort = config.get<number>('bridgePort', 30123);
  try {
    const boundPort = await localFileServer.start(preferredPort);
    console.log(`DocViewer bridge server listening on port ${boundPort}`);
  } catch (err: any) {
    vscode.window.showErrorMessage(`DocViewer: Failed to start local bridge server: ${err.message}`);
  }

  // ── 1. Tree Data Provider (Workspace Files) ──────────────────────────────
  const workspaceFolderProvider = new WorkspaceFolderProvider(context);

  const workspaceFolderTreeView = vscode.window.createTreeView('doc-pi.workspaceFolderView', {
    treeDataProvider: workspaceFolderProvider,
    showCollapseAll: true,
  });

  // ── 2. OnlyOffice Custom Editor Provider ────────────────────────────────
  const editorProvider = new OnlyOfficeEditorProvider(context, localFileServer);
  const editorRegistration = vscode.window.registerCustomEditorProvider(
    OnlyOfficeEditorProvider.viewType,
    editorProvider,
    { webviewOptions: { retainContextWhenHidden: true } }
  );

  // ── 3. Commands ─────────────────────────────────────────────────────────

  // -- Open File in OnlyOffice editor --
  const openFileCmd = vscode.commands.registerCommand(
    'doc-pi.openFile',
    async (uri: vscode.Uri) => {
      if (!uri) { return; }
      await vscode.commands.executeCommand('vscode.openWith', uri, OnlyOfficeEditorProvider.viewType);
    }
  );

  // -- Reveal in OS file explorer --
  const revealFileCmd = vscode.commands.registerCommand(
    'doc-pi.revealFile',
    (item: FileItem) => {
      if (!item?.fileUri) { return; }
      vscode.commands.executeCommand('revealFileInOS', item.fileUri);
    }
  );

  // -- Refresh workspace files view --
  const refreshWorkspaceFilesCmd = vscode.commands.registerCommand('doc-pi.refreshWorkspaceFiles', () => {
    workspaceFolderProvider.refresh();
  });

  // -- Open Settings form --
  const openSettingsCmd = vscode.commands.registerCommand('doc-pi.openSettings', () => {
    SettingsPanel.render(context);
  });

  // ── 4. Subscriptions ───────────────────────────────────────────────────
  context.subscriptions.push(
    { dispose: () => localFileServer?.stop() },
    workspaceFolderTreeView,
    editorRegistration,
    openFileCmd,
    revealFileCmd,
    refreshWorkspaceFilesCmd,
    openSettingsCmd
  );
}

export function deactivate() {
  if (localFileServer) {
    localFileServer.stop();
    localFileServer = null;
  }
}
