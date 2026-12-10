"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiffWebviewPanelProvider = void 0;
const vscode = __importStar(require("vscode"));
/**
 * Webview panel provider for rendering diffs using @pierre/diffs library.
 * Provides interactive Accept/Reject buttons similar to Cursor.
 */
class DiffWebviewPanelProvider {
    constructor(extensionUri, diffTracker) {
        this.extensionUri = extensionUri;
        this.diffTracker = diffTracker;
        this.disposables = [];
    }
    /**
     * Show or reveal the diffs panel
     */
    show() {
        const column = vscode.ViewColumn.Beside;
        if (this.panel) {
            this.panel.reveal(column);
            this.refresh();
            return;
        }
        this.panel = vscode.window.createWebviewPanel(DiffWebviewPanelProvider.viewType, '差异面板', column, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [
                vscode.Uri.joinPath(this.extensionUri, 'out', 'webview'),
                vscode.Uri.joinPath(this.extensionUri, 'webview'),
            ],
        });
        this.panel.webview.html = this.getHtmlContent();
        // Handle messages from webview
        this.panel.webview.onDidReceiveMessage((message) => this.handleMessage(message), null, this.disposables);
        // Clean up on dispose
        this.panel.onDidDispose(() => {
            this.panel = undefined;
            this.disposables.forEach(d => d.dispose());
            this.disposables = [];
        }, null, this.disposables);
        // Send initial data
        this.refresh();
    }
    /**
     * Refresh the panel with current tracked changes
     */
    refresh() {
        if (!this.panel) {
            return;
        }
        const changes = this.diffTracker.getTrackedChanges();
        const files = changes.map(c => ({
            path: c.filePath,
            name: c.fileName,
            timestamp: c.timestamp.toISOString(),
        }));
        // Get the theme type
        const themeKind = vscode.window.activeColorTheme.kind;
        const themeType = themeKind === vscode.ColorThemeKind.Dark || themeKind === vscode.ColorThemeKind.HighContrast
            ? 'dark'
            : 'light';
        this.panel.webview.postMessage({
            type: 'updateFiles',
            files,
            themeType,
        });
        // If a file is selected, send its diff data
        if (this.selectedFilePath) {
            this.sendFileDiff(this.selectedFilePath);
        }
        else if (files.length > 0) {
            // Auto-select first file
            this.selectedFilePath = files[0].path;
            this.sendFileDiff(this.selectedFilePath);
        }
    }
    /**
     * Send diff data for a specific file to the webview
     */
    sendFileDiff(filePath) {
        if (!this.panel) {
            return;
        }
        const originalContent = this.diffTracker.getOriginalContent(filePath);
        const changes = this.diffTracker.getTrackedChanges();
        const fileChange = changes.find(c => c.filePath === filePath);
        if (!fileChange || originalContent === undefined) {
            return;
        }
        const fileName = filePath.split('/').pop() || filePath;
        this.panel.webview.postMessage({
            type: 'showDiff',
            filePath,
            fileName,
            originalContent,
            currentContent: fileChange.currentContent,
        });
    }
    /**
     * Handle messages from the webview
     */
    async handleMessage(message) {
        switch (message.type) {
            case 'selectFile':
                this.selectedFilePath = message.filePath;
                this.sendFileDiff(message.filePath);
                break;
            case 'acceptHunk':
                await this.handleAcceptHunk(message.filePath, message.hunkIndex);
                break;
            case 'rejectHunk':
                await this.handleRejectHunk(message.filePath, message.hunkIndex);
                break;
            case 'acceptAll':
                this.diffTracker.keepAllChangesInFile(message.filePath);
                this.refresh();
                break;
            case 'rejectAll':
                await this.diffTracker.revertFile(message.filePath);
                this.refresh();
                break;
            case 'ready':
                this.refresh();
                break;
        }
    }
    /**
     * Accept a specific hunk (keep the new version)
     */
    async handleAcceptHunk(filePath, hunkIndex) {
        const blocks = this.diffTracker.getChangeBlocks(filePath);
        if (hunkIndex >= 0 && hunkIndex < blocks.length) {
            this.diffTracker.keepBlock(filePath, hunkIndex);
            this.refresh();
        }
    }
    /**
     * Reject a specific hunk (revert to original)
     */
    async handleRejectHunk(filePath, hunkIndex) {
        const blocks = this.diffTracker.getChangeBlocks(filePath);
        if (hunkIndex >= 0 && hunkIndex < blocks.length) {
            await this.diffTracker.revertBlock(filePath, hunkIndex);
            this.refresh();
        }
    }
    /**
     * Get HTML content for the webview
     */
    getHtmlContent() {
        const webview = this.panel.webview;
        // Get URI for the bundled webview JS
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'out', 'webview', 'diffPanel.js'));
        const nonce = this.getNonce();
        return /* html */ `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="
        default-src 'none';
        style-src ${webview.cspSource} 'unsafe-inline';
        script-src 'nonce-${nonce}';
        font-src ${webview.cspSource};
    ">
    <title>差异面板</title>
    <style>
        * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
        }
        
        html, body {
            height: 100%;
            overflow: hidden;
            font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif);
            font-size: var(--vscode-font-size, 13px);
            background: var(--vscode-editor-background);
            color: var(--vscode-editor-foreground);
        }

        .container {
            display: flex;
            height: 100%;
        }

        .sidebar {
            width: 250px;
            min-width: 200px;
            border-right: 1px solid var(--vscode-panel-border, #454545);
            display: flex;
            flex-direction: column;
            background: var(--vscode-sideBar-background, #252526);
        }

        .sidebar-header {
            padding: 12px;
            font-weight: 600;
            border-bottom: 1px solid var(--vscode-panel-border, #454545);
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .sidebar-header-actions {
            display: flex;
            gap: 4px;
        }

        .sidebar-header-actions button {
            background: transparent;
            border: none;
            color: var(--vscode-editor-foreground);
            cursor: pointer;
            padding: 4px 8px;
            border-radius: 3px;
            font-size: 11px;
        }

        .sidebar-header-actions button:hover {
            background: var(--vscode-list-hoverBackground, #2a2d2e);
        }

        .file-list {
            flex: 1;
            overflow-y: auto;
            padding: 4px 0;
        }

        .file-item {
            padding: 8px 12px;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
            border-left: 3px solid transparent;
        }

        .file-item:hover {
            background: var(--vscode-list-hoverBackground, #2a2d2e);
        }

        .file-item.selected {
            background: var(--vscode-list-activeSelectionBackground, #094771);
            border-left-color: var(--vscode-focusBorder, #007fd4);
        }

        .file-icon {
            font-size: 16px;
        }

        .file-name {
            flex: 1;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .content {
            flex: 1;
            display: flex;
            flex-direction: column;
            overflow: hidden;
        }

        .content-header {
            padding: 12px;
            border-bottom: 1px solid var(--vscode-panel-border, #454545);
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .content-header-title {
            font-weight: 600;
        }

        .content-header-actions {
            display: flex;
            gap: 8px;
        }

        .content-header-actions button {
            background: var(--vscode-button-background, #0e639c);
            color: var(--vscode-button-foreground, #ffffff);
            border: none;
            padding: 6px 12px;
            border-radius: 3px;
            cursor: pointer;
            font-size: 12px;
        }

        .content-header-actions button:hover {
            background: var(--vscode-button-hoverBackground, #1177bb);
        }

        .content-header-actions button.reject {
            background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
        }

        .content-header-actions button.reject:hover {
            background: #6a2d2d;
        }

        #diff-container {
            flex: 1;
            overflow: auto;
            padding: 0;
        }

        .empty-state {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: 100%;
            color: var(--vscode-descriptionForeground, #999);
            gap: 12px;
        }

        .empty-state-icon {
            font-size: 48px;
            opacity: 0.5;
        }

        .empty-state-text {
            text-align: center;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="sidebar">
            <div class="sidebar-header">
                <span>已变更文件</span>
                <div class="sidebar-header-actions">
                    <button id="btn-refresh" title="刷新">↻</button>
                </div>
            </div>
            <div class="file-list" id="file-list">
                <div class="empty-state">
                    <div class="empty-state-text">暂无跟踪的变更</div>
                </div>
            </div>
        </div>
        <div class="content">
            <div class="content-header">
                <span class="content-header-title" id="content-title">请选择文件</span>
                <div class="content-header-actions" id="content-actions" style="display: none;">
                    <button class="accept" id="btn-accept-all">✓ 全部接受</button>
                    <button class="reject" id="btn-reject-all">✗ 全部撤销</button>
                </div>
            </div>
            <div id="diff-container">
                <div class="empty-state">
                    <div class="empty-state-icon">📝</div>
                    <div class="empty-state-text">
                        从左侧列表选择文件<br>查看它的变更
                    </div>
                </div>
            </div>
        </div>
    </div>
    <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
    }
    /**
     * Generate a nonce for CSP
     */
    getNonce() {
        let text = '';
        const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        for (let i = 0; i < 32; i++) {
            text += possible.charAt(Math.floor(Math.random() * possible.length));
        }
        return text;
    }
    dispose() {
        if (this.panel) {
            this.panel.dispose();
        }
        this.disposables.forEach(d => d.dispose());
    }
}
exports.DiffWebviewPanelProvider = DiffWebviewPanelProvider;
DiffWebviewPanelProvider.viewType = 'diffTracker.diffsPanel';
//# sourceMappingURL=diffWebviewPanel.js.map