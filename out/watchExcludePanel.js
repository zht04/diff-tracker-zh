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
exports.WatchExcludePanel = void 0;
const vscode = __importStar(require("vscode"));
class WatchExcludePanel {
    constructor(panel, extensionUri, diffTracker) {
        this.diffTracker = diffTracker;
        this.disposables = [];
        this.panel = panel;
        this.extensionUri = extensionUri;
        this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
        this.panel.webview.onDidReceiveMessage(async (message) => this.handleMessage(message), null, this.disposables);
        this.panel.webview.html = this.getHtmlContent();
    }
    static createOrShow(extensionUri, diffTracker) {
        const column = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;
        if (WatchExcludePanel.currentPanel) {
            WatchExcludePanel.currentPanel.panel.reveal(column);
            return WatchExcludePanel.currentPanel;
        }
        const panel = vscode.window.createWebviewPanel('diffTrackerWatchExcludes', '差异追踪：监听忽略规则', column ?? vscode.ViewColumn.Active, {
            enableScripts: true,
            retainContextWhenHidden: true,
            localResourceRoots: [extensionUri]
        });
        WatchExcludePanel.currentPanel = new WatchExcludePanel(panel, extensionUri, diffTracker);
        return WatchExcludePanel.currentPanel;
    }
    async handleMessage(message) {
        if (message.command === 'save' && Array.isArray(message.patterns)) {
            const config = vscode.workspace.getConfiguration('diffTracker');
            await config.update('watchExclude', message.patterns, vscode.ConfigurationTarget.Global);
            vscode.window.showInformationMessage('差异追踪：监听忽略规则已保存');
            await this.postCurrentPatterns();
            return;
        }
        if (message.command === 'reload') {
            await this.postCurrentPatterns();
        }
        if (message.command === 'testPath') {
            const result = this.diffTracker.testIgnorePath(message.testPath);
            this.panel.webview.postMessage({
                command: 'testResult',
                ...result
            });
        }
    }
    async postCurrentPatterns() {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const patterns = config.get('watchExclude', []);
        this.panel.webview.postMessage({ command: 'setPatterns', patterns });
    }
    getHtmlContent() {
        const webview = this.panel.webview;
        const cspSource = webview.cspSource;
        const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'webview', 'watchExcludePanel.js'));
        return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' ${cspSource}; script-src ${cspSource};">
    <title>监听忽略规则</title>
    <style>
        body {
            font-family: var(--vscode-font-family);
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
            margin: 0;
            padding: 16px;
        }
        h1 {
            font-size: 14px;
            margin: 0 0 8px 0;
            font-weight: 600;
        }
        p {
            margin: 0 0 12px 0;
            color: var(--vscode-descriptionForeground);
            font-size: 12px;
        }
        .test-hint {
            margin: 12px 0 6px 0;
        }
        ul {
            margin: 0 0 12px 16px;
            padding: 0;
            color: var(--vscode-descriptionForeground);
            font-size: 12px;
        }
        li {
            margin: 2px 0;
        }
        textarea {
            width: 100%;
            min-height: 240px;
            resize: vertical;
            font-family: var(--vscode-editor-font-family);
            font-size: 12px;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            padding: 8px;
            box-sizing: border-box;
        }
        .actions {
            margin-top: 12px;
            display: flex;
            gap: 8px;
        }
        .test {
            margin-top: 16px;
            display: flex;
            gap: 8px;
            align-items: center;
        }
        .test input {
            flex: 1;
            background: var(--vscode-input-background);
            color: var(--vscode-input-foreground);
            border: 1px solid var(--vscode-input-border);
            padding: 6px 8px;
            font-size: 12px;
        }
        .test span {
            font-size: 12px;
            color: var(--vscode-descriptionForeground);
        }
        button {
            background: var(--vscode-button-background);
            color: var(--vscode-button-foreground);
            border: none;
            padding: 6px 12px;
            cursor: pointer;
            border-radius: 2px;
            font-size: 12px;
        }
        button.secondary {
            background: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
        }
    </style>
</head>
<body>
    <h1>监听忽略规则</h1>
    <p>规则按以下顺序生效：</p>
    <ul>
        <li>.gitignore 文件（含子目录中的）</li>
        <li>内置默认值（.git、node_modules、out、dist、build、coverage、tmp）</li>
        <li>VS Code 排除项（files.watcherExclude / search.exclude / files.exclude）</li>
        <li>下方自定义规则（每行一条，gitignore 风格）</li>
    </ul>
    <textarea id="patterns" spellcheck="false"></textarea>
    <div class="actions">
        <button id="save">保存</button>
        <button id="reload" class="secondary">重新加载</button>
    </div>
    <p class="test-hint">用当前已保存的规则测试某个路径是否会被忽略。</p>
    <div class="test">
        <input id="test-path" type="text" placeholder="测试路径，例如 src/app.ts" />
        <button id="test-btn" class="secondary">测试</button>
        <span id="test-result"></span>
    </div>

    <script src="${scriptUri}"></script>
</body>
</html>`;
    }
    dispose() {
        WatchExcludePanel.currentPanel = undefined;
        this.panel.dispose();
        while (this.disposables.length) {
            const disposable = this.disposables.pop();
            if (disposable) {
                disposable.dispose();
            }
        }
    }
}
exports.WatchExcludePanel = WatchExcludePanel;
//# sourceMappingURL=watchExcludePanel.js.map