import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { FileItem, FolderItem } from './FileItem';

export type WorkspaceTreeItem = FolderItem | FileItem;

// Supported extensions (must match customEditors selectors in package.json)
const SUPPORTED_EXTENSIONS = new Set([
  '.docx', '.doc', '.docm', '.dotx', '.dotm', '.odt', '.rtf', '.docxf', '.oform',
  '.xlsx', '.xls', '.xlsm', '.xltx', '.xltm', '.ods', '.csv', '.tsv',
  '.pptx', '.ppt', '.pptm', '.potx', '.ppsx', '.odp',
  '.pdf', '.djvu', '.xps',
]);

/**
 * Provides a hierarchical directory tree of files in the current workspace
 * folders that the plugin can open (filtered by supported extensions).
 * Directories without any supported files (directly or in subdirectories) are omitted.
 *
 * Refreshes automatically when workspace folders or files change.
 */
export class WorkspaceFolderProvider implements vscode.TreeDataProvider<WorkspaceTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<WorkspaceTreeItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private _watchers: vscode.FileSystemWatcher[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    // Refresh when workspace folders are added/removed
    context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.resetWatchers())
    );
    this.resetWatchers();
  }

  // ── TreeDataProvider ────────────────────────────────────────────────────────

  getTreeItem(element: WorkspaceTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: WorkspaceTreeItem): WorkspaceTreeItem[] {
    if (!element) {
      const folders = vscode.workspace.workspaceFolders;
      if (!folders || folders.length === 0) {
        return [];
      }

      // Single-root workspace: show root directory contents directly
      if (folders.length === 1) {
        return this._getDirectoryChildren(folders[0].uri.fsPath);
      }

      // Multi-root workspace: show each non-empty workspace folder as a top-level node
      return folders
        .filter((f) => this._hasSupportedFiles(f.uri.fsPath))
        .map((f) => new FolderItem(f.uri, f.name, vscode.TreeItemCollapsibleState.Expanded));
    }

    if (element instanceof FolderItem) {
      return this._getDirectoryChildren(element.folderUri.fsPath);
    }

    return [];
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  // ── Private helpers ─────────────────────────────────────────────────────────

  /** Return sorted FolderItems (that contain supported files) and FileItems for `dir`. */
  private _getDirectoryChildren(dir: string): WorkspaceTreeItem[] {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    const dirs: FolderItem[] = [];
    const files: FileItem[] = [];

    for (const entry of entries) {
      if (this._isIgnoredName(entry.name)) {
        continue;
      }

      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (this._hasSupportedFiles(fullPath)) {
          dirs.push(new FolderItem(vscode.Uri.file(fullPath)));
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          files.push(new FileItem(vscode.Uri.file(fullPath), 'workspaceFile', this.context.extensionPath, false));
        }
      }
    }

    dirs.sort((a, b) =>
      path.basename(a.folderUri.fsPath).localeCompare(path.basename(b.folderUri.fsPath))
    );
    files.sort((a, b) =>
      path.basename(a.fileUri.fsPath).localeCompare(path.basename(b.fileUri.fsPath))
    );

    return [...dirs, ...files];
  }

  /** Return true if `dir` or any non-ignored descendant contains a supported file. */
  private _hasSupportedFiles(dir: string): boolean {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }

    for (const entry of entries) {
      if (this._isIgnoredName(entry.name)) {
        continue;
      }

      if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          return true;
        }
      } else if (entry.isDirectory()) {
        if (this._hasSupportedFiles(path.join(dir, entry.name))) {
          return true;
        }
      }
    }

    return false;
  }

  private _isIgnoredName(name: string): boolean {
    return name.startsWith('.') || name === 'node_modules';
  }

  /** Set up file-system watchers for supported-extension globs in each folder. */
  private resetWatchers(): void {
    for (const w of this._watchers) {
      w.dispose();
    }
    this._watchers = [];

    const folders = vscode.workspace.workspaceFolders ?? [];
    for (const folder of folders) {
      const pattern = new vscode.RelativePattern(folder, '**/*');
      const watcher = vscode.workspace.createFileSystemWatcher(pattern);
      const handleCreateOrDelete = (uri: vscode.Uri) => {
        const segments = uri.fsPath.split(path.sep);
        if (segments.some((s) => this._isIgnoredName(s))) {
          return;
        }
        const ext = path.extname(uri.fsPath).toLowerCase();
        // Refresh for supported files or directory changes (empty extension)
        if (SUPPORTED_EXTENSIONS.has(ext) || ext === '') {
          this.refresh();
        }
      };
      const handleChange = (uri: vscode.Uri) => {
        const ext = path.extname(uri.fsPath).toLowerCase();
        if (SUPPORTED_EXTENSIONS.has(ext)) {
          this.refresh();
        }
      };
      watcher.onDidCreate(handleCreateOrDelete);
      watcher.onDidDelete(handleCreateOrDelete);
      watcher.onDidChange(handleChange);
      this._watchers.push(watcher);
      this.context.subscriptions.push(watcher);
    }

    this.refresh();
  }
}
