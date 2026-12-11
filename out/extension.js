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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const diffTracker_1 = require("./diffTracker");
const decorationManager_1 = require("./decorationManager");
const diffTreeView_1 = require("./diffTreeView");
const hoverProvider_1 = require("./hoverProvider");
const statusBarManager_1 = require("./statusBarManager");
const originalContentProvider_1 = require("./originalContentProvider");
const inlineContentProvider_1 = require("./inlineContentProvider");
const codeLensProvider_1 = require("./codeLensProvider");
const settingsTreeView_1 = require("./settingsTreeView");
const webviewDiffPanel_1 = require("./webviewDiffPanel");
const watchExcludePanel_1 = require("./watchExcludePanel");
const inlineDiffUri_1 = require("./utils/inlineDiffUri");
let diffTracker;
let decorationManager;
let statusBarManager;
let originalContentProvider;
let inlineContentProvider;
let codeLensProvider;
let settingsTreeDataProvider;
let diffTreeDataProvider;
let changesTreeView;
function extractFilePath(filePathOrItem) {
    if (typeof filePathOrItem === 'string') {
        return filePathOrItem;
    }
    if (filePathOrItem instanceof vscode.Uri) {
        return filePathOrItem.fsPath;
    }
    return filePathOrItem?.filePath;
}
function extractIsDeleted(filePathOrItem) {
    if (!filePathOrItem || typeof filePathOrItem === 'string') {
        return undefined;
    }
    return filePathOrItem?.isDeleted === true;
}
/**
 * 取目标文件路径：优先用命令参数（树节点 / Uri / 路径），没有则退回当前编辑器。
 * 编辑器标题栏的按钮不会带参数，只能靠当前编辑器定位。
 */
function resolveFilePath(filePathOrItem) {
    const fromArg = extractFilePath(filePathOrItem);
    if (typeof fromArg === 'string' && fromArg.length > 0) {
        return fromArg;
    }
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document.uri.scheme === 'file') {
        return editor.document.uri.fsPath;
    }
    return undefined;
}
function getDefaultOpenMode() {
    const config = vscode.workspace.getConfiguration('diffTracker');
    const mode = config.get('defaultOpenMode', 'webview');
    if (mode === 'inline' || mode === 'sideBySide' || mode === 'original' || mode === 'splitOriginalWebview' || mode === 'webview') {
        return mode;
    }
    return 'webview';
}
function activate(context) {
    // Initialize services
    diffTracker = new diffTracker_1.DiffTracker();
    decorationManager = new decorationManager_1.DecorationManager(diffTracker);
    statusBarManager = new statusBarManager_1.StatusBarManager(diffTracker);
    originalContentProvider = new originalContentProvider_1.OriginalContentProvider(diffTracker);
    inlineContentProvider = new inlineContentProvider_1.InlineContentProvider(diffTracker);
    codeLensProvider = new codeLensProvider_1.DiffCodeLensProvider(diffTracker);
    settingsTreeDataProvider = new settingsTreeView_1.SettingsTreeDataProvider();
    // Register tree view provider for activity bar
    diffTreeDataProvider = new diffTreeView_1.DiffTreeDataProvider(diffTracker);
    changesTreeView = vscode.window.createTreeView('diffTracker.changesView', {
        treeDataProvider: diffTreeDataProvider,
        showCollapseAll: false
    });
    context.subscriptions.push(changesTreeView);
    // Register settings tree view
    context.subscriptions.push(vscode.window.registerTreeDataProvider('diffTracker.settingsView', settingsTreeDataProvider));
    // 编辑器标题栏按钮只在「当前文件确实有未处理的变更」时出现，避免在每个文件上都堆一串按钮
    const FILE_CHANGES_CONTEXT_KEY = 'diffTracker.hasFileChanges';
    let hasFileChangesState;
    let lastBlockCount = -1;
    const updateFileChangesContext = () => {
        const editor = vscode.window.activeTextEditor;
        let count = 0;
        if (editor && editor.document.uri.scheme === 'file' && diffTracker.getIsRecording()) {
            try {
                count = diffTracker.getChangeBlocks(editor.document.uri.fsPath).length;
            }
            catch {
                count = 0;
            }
        }
        const has = count > 0;
        if (count !== lastBlockCount) {
            lastBlockCount = count;
            statusBarManager.updateChangeNav(has, count);
        }
        if (has === hasFileChangesState) {
            return;
        }
        hasFileChangesState = has;
        void vscode.commands.executeCommand('setContext', FILE_CHANGES_CONTEXT_KEY, has);
    };
    const refreshChangesTree = () => {
        diffTreeDataProvider.refresh();
        updateFileChangesContext();
        if (!changesTreeView) {
            return;
        }
        const count = diffTracker.getTrackedChanges().length;
        if (count > 0) {
            changesTreeView.badge = {
                value: count,
                tooltip: `${count} 个已变更文件`
            };
        }
        else {
            changesTreeView.badge = undefined;
        }
    };
    const startRecordingFlow = () => {
        diffTracker.startRecording();
        void vscode.commands.executeCommand('setContext', 'diffTracker.isRecording', true);
        updateFileChangesContext();
    };
    const stopRecordingFlow = () => {
        diffTracker.stopRecording();
        void vscode.commands.executeCommand('setContext', 'diffTracker.isRecording', false);
        updateFileChangesContext();
    };
    // Register toggle setting command
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.toggleSetting', async (settingKey) => {
        await settingsTreeDataProvider.toggleSetting(settingKey);
        // Refresh decorations after setting change
        vscode.window.visibleTextEditors.forEach(editor => {
            decorationManager.updateDecorations(editor);
        });
        codeLensProvider.refresh();
    }));
    // Register hover provider to show diff details
    context.subscriptions.push(vscode.languages.registerHoverProvider('*', new hoverProvider_1.DiffHoverProvider(diffTracker)));
    // Register CodeLens provider for block-wise actions
    context.subscriptions.push(vscode.languages.registerCodeLensProvider('*', codeLensProvider));
    // Register virtual document provider for original content
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('diff-tracker-original', originalContentProvider));
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('diff-tracker-inline', inlineContentProvider));
    // Register commands
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.toggleRecording', () => {
        if (diffTracker.getIsRecording()) {
            stopRecordingFlow();
        }
        else {
            startRecordingFlow();
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.startRecording', () => {
        startRecordingFlow();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.stopRecording', () => {
        stopRecordingFlow();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showInlineDiff', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        const inlineUri = (0, inlineDiffUri_1.createInlineDiffUri)(filePath);
        const doc = await vscode.workspace.openTextDocument(inlineUri);
        const editor = await vscode.window.showTextDocument(doc);
        decorationManager.updateDecorations(editor);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showSideBySideDiff', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        // Show side-by-side diff using VS Code's built-in diff editor
        const currentUri = vscode.Uri.file(filePath);
        const originalUri = currentUri.with({ scheme: 'diff-tracker-original' });
        const fileName = filePath.split('/').pop() || filePath.split('\\').pop() || 'file';
        await vscode.commands.executeCommand('vscode.diff', originalUri, currentUri, `原始版本  ↔  当前版本：${fileName}`);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showSideBySideDiffActive', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'file') {
            return;
        }
        await vscode.commands.executeCommand('diffTracker.showSideBySideDiff', editor.document.uri.fsPath);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showDiffs', async () => {
        // Update decorations for current editor
        if (vscode.window.activeTextEditor) {
            decorationManager.updateDecorations(vscode.window.activeTextEditor);
        }
        vscode.window.showInformationMessage('已对编辑器应用差异高亮');
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.revertAllChanges', async () => {
        const changes = diffTracker.getTrackedChanges();
        if (changes.length === 0) {
            return;
        }
        // Confirm with user
        const answer = await vscode.window.showWarningMessage(`将全部 ${changes.length} 个文件还原为初始状态？此操作无法撤销。`, { modal: true }, '全部撤销', '取消');
        if (answer === '全部撤销') {
            const revertedCount = await diffTracker.revertAllChanges();
            refreshChangesTree();
            decorationManager.clearAllDecorations();
            vscode.window.showInformationMessage(`已还原 ${revertedCount} 个文件`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.keepAllChanges', async () => {
        const changes = diffTracker.getTrackedChanges();
        if (changes.length === 0) {
            return;
        }
        const acceptedCount = await diffTracker.keepAllChanges();
        refreshChangesTree();
        decorationManager.clearAllDecorations();
        vscode.window.showInformationMessage(`已接受 ${acceptedCount} 个文件`);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.revertFile', async (filePathOrItem) => {
        const filePath = typeof filePathOrItem === 'string'
            ? filePathOrItem
            : filePathOrItem?.filePath;
        if (!filePath) {
            return;
        }
        const answer = await vscode.window.showWarningMessage(`确定撤销 ${filePath} 的更改吗？此操作无法撤销。`, { modal: true }, '撤销', '取消');
        if (answer !== '撤销') {
            return;
        }
        const success = await diffTracker.revertFile(filePath);
        if (success) {
            refreshChangesTree();
            decorationManager.clearAllDecorations();
            vscode.window.showInformationMessage('文件已还原为原始内容');
        }
    }));
    // Open the original file (not the diff view)
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.openOriginalFile', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        const uri = vscode.Uri.file(filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.openDiffDefault', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        const deletedFromItem = extractIsDeleted(filePathOrItem);
        const deletedFromTracked = diffTracker.getTrackedChanges().find(change => change.filePath === filePath)?.isDeleted === true;
        const isDeleted = deletedFromItem ?? deletedFromTracked;
        const defaultMode = getDefaultOpenMode();
        if (isDeleted && defaultMode === 'original') {
            await vscode.commands.executeCommand('diffTracker.showWebviewDiff', filePath);
            return;
        }
        switch (defaultMode) {
            case 'inline':
                await vscode.commands.executeCommand('diffTracker.showInlineDiff', filePath);
                break;
            case 'sideBySide':
                await vscode.commands.executeCommand('diffTracker.showSideBySideDiff', filePath);
                break;
            case 'original':
                await vscode.commands.executeCommand('diffTracker.openOriginalFile', filePath);
                break;
            case 'splitOriginalWebview':
                await vscode.commands.executeCommand('diffTracker.showOriginalAndWebviewSplit', filePath);
                break;
            case 'webview':
            default:
                await vscode.commands.executeCommand('diffTracker.showWebviewDiff', filePath);
                break;
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.clearDiffs', async () => {
        if (diffTracker.getIsRecording()) {
            await diffTracker.resetBaselineToCurrentState();
        }
        else {
            diffTracker.clearDiffs();
        }
        refreshChangesTree();
        decorationManager.clearAllDecorations();
        vscode.window.showInformationMessage('差异追踪：基线已重置为当前工作区状态');
    }));
    // Block-wise revert command
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.revertBlock', async (filePath, blockRef) => {
        const success = await diffTracker.revertBlock(filePath, blockRef);
        if (success) {
            codeLensProvider.refresh();
            refreshChangesTree();
        }
        return success;
    }));
    // Block-wise keep command
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.keepBlock', async (filePath, blockRef) => {
        const success = await diffTracker.keepBlock(filePath, blockRef);
        if (success) {
            codeLensProvider.refresh();
            refreshChangesTree();
        }
        return success;
    }));
    // Navigate to block
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.goToBlock', async (filePath, blockRef) => {
        const blocks = diffTracker.getChangeBlocks(filePath);
        if (blocks.length === 0) {
            return;
        }
        let block;
        if (typeof blockRef === 'number') {
            if (blockRef < 0 || blockRef >= blocks.length) {
                return;
            }
            block = blocks[blockRef];
        }
        else {
            block = blocks.find(item => item.blockId === blockRef);
            if (!block) {
                return;
            }
        }
        const uri = vscode.Uri.file(filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        const editor = await vscode.window.showTextDocument(doc);
        const line = Math.max(0, block.startLine - 1);
        const position = new vscode.Position(line, 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    }));
    // Revert all blocks in a file（CodeLens / 网页面板用，点了就执行）
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.revertAllBlocksInFile', async (filePathOrItem) => {
        const filePath = resolveFilePath(filePathOrItem);
        if (!filePath) {
            return false;
        }
        const success = await diffTracker.revertFile(filePath);
        if (success) {
            codeLensProvider.refresh();
            refreshChangesTree();
        }
        return success;
    }));
    // 编辑器标题栏用：撤销本文件全部更改（带确认，防止误点）
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.revertAllChangesInFile', async (filePathOrItem) => {
        const filePath = resolveFilePath(filePathOrItem);
        if (!filePath) {
            return false;
        }
        if (diffTracker.getChangeBlocks(filePath).length === 0) {
            vscode.window.showInformationMessage('差异追踪：当前文件没有待处理的变更');
            return false;
        }
        const fileName = filePath.split(/[\\/]/).pop() || filePath;
        const answer = await vscode.window.showWarningMessage(`确定撤销 ${fileName} 的全部更改吗？此操作无法恢复。`, { modal: true }, '撤销', '取消');
        if (answer !== '撤销') {
            return false;
        }
        const success = await diffTracker.revertFile(filePath);
        if (success) {
            codeLensProvider.refresh();
            refreshChangesTree();
            decorationManager.clearAllDecorations();
            vscode.window.showInformationMessage(`差异追踪：${fileName} 已还原为原始内容`);
        }
        return success;
    }));
    // Keep all blocks in a file (accept all changes)
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.keepAllBlocksInFile', async (filePathOrItem) => {
        const filePath = resolveFilePath(filePathOrItem);
        if (!filePath) {
            return false;
        }
        const success = await diffTracker.keepAllChangesInFile(filePath);
        if (success) {
            codeLensProvider.refresh();
            refreshChangesTree();
        }
        return success;
    }));
    // 树视图：保留单个文件的全部更改
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.keepFile', async (filePathOrItem) => {
        const filePath = resolveFilePath(filePathOrItem);
        if (!filePath) {
            return false;
        }
        const success = await diffTracker.keepAllChangesInFile(filePath);
        if (success) {
            const fileName = filePath.split(/[\\/]/).pop() || filePath;
            codeLensProvider.refresh();
            refreshChangesTree();
            vscode.window.showInformationMessage(`差异追踪：已接受 ${fileName} 的全部更改`);
        }
        return success;
    }));
    // 在当前文件里跳到上一处 / 下一处变更（处理后原地继续，不用自己找）
    const jumpToChange = async (direction) => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'file') {
            return false;
        }
        const filePath = editor.document.uri.fsPath;
        const blocks = diffTracker.getChangeBlocks(filePath);
        if (blocks.length === 0) {
            vscode.window.showInformationMessage('差异追踪：当前文件没有待处理的变更');
            return false;
        }
        const ordered = blocks.slice().sort((a, b) => a.startLine - b.startLine);
        const currentLine = editor.selection.active.line;
        let targetIndex = -1;
        let wrapped = false;
        if (direction > 0) {
            targetIndex = ordered.findIndex(block => block.startLine - 1 > currentLine);
            if (targetIndex < 0) {
                targetIndex = 0;
                wrapped = true;
            }
        }
        else {
            for (let i = ordered.length - 1; i >= 0; i--) {
                if (ordered[i].startLine - 1 < currentLine) {
                    targetIndex = i;
                    break;
                }
            }
            if (targetIndex < 0) {
                targetIndex = ordered.length - 1;
                wrapped = true;
            }
        }
        const target = ordered[targetIndex];
        const maxLine = Math.max(0, editor.document.lineCount - 1);
        const line = Math.min(Math.max(0, target.startLine - 1), maxLine);
        const position = new vscode.Position(line, 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        const hint = wrapped
            ? `差异追踪：已${direction > 0 ? '从头' : '从末尾'}循环 · 第 ${targetIndex + 1} / ${ordered.length} 处变更`
            : `差异追踪：第 ${targetIndex + 1} / ${ordered.length} 处变更`;
        vscode.window.setStatusBarMessage(hint, 2500);
        return true;
    };
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.goToNextChange', () => jumpToChange(1)));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.goToPreviousChange', () => jumpToChange(-1)));
    // 状态栏「N 处变更」入口：一个按钮收拢四个动作，避免编辑器标题栏/CodeLens 挤不下
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showFileActions', async (filePathOrItem) => {
        const editor = vscode.window.activeTextEditor;
        const filePath = resolveFilePath(filePathOrItem)
            || (editor && editor.document.uri.scheme === 'file' ? editor.document.uri.fsPath : undefined);
        if (!filePath) {
            return false;
        }
        const blocks = diffTracker.getChangeBlocks(filePath) || [];
        if (blocks.length === 0) {
            vscode.window.showInformationMessage('差异追踪：当前文件没有待处理的变更');
            return false;
        }
        const fileName = filePath.split(/[\\/]/).pop() || filePath;
        const picked = await vscode.window.showQuickPick([
            {
                label: '$(arrow-down) 下一处变更',
                description: 'F7',
                action: 'next'
            },
            {
                label: '$(arrow-up) 上一处变更',
                description: 'Shift+F7',
                action: 'previous'
            },
            {
                label: '$(check) 保留本文件全部更改',
                description: '接受为新基线',
                action: 'keep'
            },
            {
                label: '$(discard) 撤销本文件全部更改',
                description: '需二次确认',
                action: 'revert'
            }
        ], {
            placeHolder: `差异追踪：${fileName} · 共 ${blocks.length} 处变更`
        });
        if (!picked) {
            return false;
        }
        switch (picked.action) {
            case 'next':
                return jumpToChange(1);
            case 'previous':
                return jumpToChange(-1);
            case 'keep':
                return vscode.commands.executeCommand('diffTracker.keepAllBlocksInFile', filePath);
            case 'revert':
                return vscode.commands.executeCommand('diffTracker.revertAllChangesInFile', filePath);
            default:
                return false;
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showInlineDiffActive', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'file') {
            return;
        }
        await vscode.commands.executeCommand('diffTracker.showInlineDiff', editor.document.uri.fsPath);
    }));
    // Webview-based diff commands
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showWebviewDiff', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        webviewDiffPanel_1.WebviewDiffPanel.createOrShow(context.extensionUri, diffTracker, filePath);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showOriginalAndWebviewSplit', async (filePathOrItem) => {
        const filePath = extractFilePath(filePathOrItem);
        if (!filePath) {
            return;
        }
        const uri = vscode.Uri.file(filePath);
        const doc = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(doc, {
            viewColumn: vscode.ViewColumn.One,
            preserveFocus: true,
            preview: false
        });
        webviewDiffPanel_1.WebviewDiffPanel.createOrShow(context.extensionUri, diffTracker, filePath, vscode.ViewColumn.Two);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.selectDefaultOpenMode', async () => {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const current = getDefaultOpenMode();
        const items = [
            { label: '网页视图', description: '可交互的差异面板', value: 'webview' },
            { label: '内联（只读）', description: '虚拟的内联差异文档', value: 'inline' },
            { label: '左右对照', description: 'VS Code 内置差异编辑器', value: 'sideBySide' },
            { label: '原始文件', description: '直接打开原始文件', value: 'original' },
            { label: '分屏：原始文件 | 网页视图', description: '左侧原始文件，右侧差异面板', value: 'splitOriginalWebview' }
        ];
        const selected = await vscode.window.showQuickPick(items.map(item => ({
            label: item.value === current ? `$(check) ${item.label}` : item.label,
            description: item.description,
            value: item.value
        })), { placeHolder: '选择点击已变更文件时的默认打开方式' });
        if (!selected) {
            return;
        }
        await config.update('defaultOpenMode', selected.value, vscode.ConfigurationTarget.Global);
        settingsTreeDataProvider.refresh();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.showWebviewDiffActive', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor || editor.document.uri.scheme !== 'file') {
            return;
        }
        webviewDiffPanel_1.WebviewDiffPanel.createOrShow(context.extensionUri, diffTracker, editor.document.uri.fsPath);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.editWatchExcludes', () => {
        watchExcludePanel_1.WatchExcludePanel.createOrShow(context.extensionUri, diffTracker);
    }));
    // ---- 记录模式：自动 / 手动 ----
    const AUTO_START_DELAY_MS = 800;
    let autoStartTimer;
    const getRecordingMode = () => {
        const mode = vscode.workspace.getConfiguration('diffTracker').get('recordingMode', 'auto');
        return mode === 'manual' ? 'manual' : 'auto';
    };
    const cancelAutoStart = () => {
        if (autoStartTimer) {
            clearTimeout(autoStartTimer);
            autoStartTimer = undefined;
        }
    };
    const scheduleAutoStart = (delay = AUTO_START_DELAY_MS) => {
        if (getRecordingMode() !== 'auto' || diffTracker.getIsRecording()) {
            return;
        }
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            // 没打开工作区时没有可对比的基线，等打开工作区再自动开始
            return;
        }
        cancelAutoStart();
        autoStartTimer = setTimeout(() => {
            autoStartTimer = undefined;
            if (getRecordingMode() !== 'auto' || diffTracker.getIsRecording()) {
                return;
            }
            startRecordingFlow();
        }, delay);
    };
    context.subscriptions.push({ dispose: cancelAutoStart });
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.selectRecordingMode', async () => {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const current = getRecordingMode();
        const items = [
            { label: '自动记录', description: '打开工作区后自动开始记录，无需手动点击（配合 AI 编程推荐）', value: 'auto' },
            { label: '手动记录', description: '需要手动点击「开始记录」', value: 'manual' }
        ];
        const selected = await vscode.window.showQuickPick(items.map(item => ({
            label: item.value === current ? `$(check) ${item.label}` : item.label,
            description: item.description,
            value: item.value
        })), { placeHolder: '选择记录模式' });
        if (!selected) {
            return;
        }
        await config.update('recordingMode', selected.value, vscode.ConfigurationTarget.Global);
        settingsTreeDataProvider.refresh();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.selectRecordScope', async () => {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const current = config.get('recordScope', 'external') === 'all' ? 'all' : 'external';
        const items = [
            { label: '仅外部写入', description: '只显示外部工具（如 AI）写入的改动，自己在编辑器里的修改不显示', value: 'external' },
            { label: '全部改动', description: '编辑器内自己的修改和外部写入都显示', value: 'all' }
        ];
        const selected = await vscode.window.showQuickPick(items.map(item => ({
            label: item.value === current ? `$(check) ${item.label}` : item.label,
            description: item.description,
            value: item.value
        })), { placeHolder: '选择记录范围' });
        if (!selected) {
            return;
        }
        await config.update('recordScope', selected.value, vscode.ConfigurationTarget.Global);
        settingsTreeDataProvider.refresh();
        vscode.window.showInformationMessage(selected.value === 'external'
            ? '差异追踪：只记录外部写入，自己在编辑器里的修改不再显示'
            : '差异追踪：记录全部改动');
    }));
    context.subscriptions.push(vscode.commands.registerCommand('diffTracker.toggleExternalOnly', async () => {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const next = !config.get('externalOnly', false);
        await config.update('externalOnly', next, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(next ? '差异追踪：只显示外部写入的变更' : '差异追踪：显示全部变更');
    }));
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => {
        scheduleAutoStart(200);
    }));
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('diffTracker.recordingMode')) {
            if (getRecordingMode() === 'auto') {
                scheduleAutoStart();
                vscode.window.showInformationMessage('差异追踪：已切换为自动记录，打开工作区后自动开始记录');
            }
            else {
                cancelAutoStart();
                vscode.window.showInformationMessage('差异追踪：已切换为手动记录，需要手动点击「开始记录」');
            }
        }
        if (event.affectsConfiguration('diffTracker.recordScope')) {
            if (diffTracker.isOnlyExternalScope()) {
                const pruned = diffTracker.pruneEditorOnlyChanges();
                vscode.window.showInformationMessage(pruned > 0
                    ? `差异追踪：已切换为只记录外部写入，移除了 ${pruned} 个编辑器内改动的记录`
                    : '差异追踪：已切换为只记录外部写入');
            }
            else {
                vscode.window.showInformationMessage('差异追踪：已切换为记录全部改动');
            }
            refreshChangesTree();
            settingsTreeDataProvider.refresh();
        }
        if (event.affectsConfiguration('diffTracker.externalOnly') ||
            event.affectsConfiguration('diffTracker.showWriteSource')) {
            refreshChangesTree();
        }
    }));
    // Update decorations when switching editors
    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(editor => {
        updateFileChangesContext();
        if (editor) {
            decorationManager.updateDecorations(editor);
        }
    }));
    const updateVisibleDecorations = (affectedFiles) => {
        vscode.window.visibleTextEditors.forEach(editor => {
            if (affectedFiles &&
                editor.document.uri.scheme === 'file' &&
                !affectedFiles.has(editor.document.uri.fsPath)) {
                return;
            }
            decorationManager.updateDecorations(editor);
        });
    };
    // Update decorations when changes are tracked
    context.subscriptions.push(diffTracker.onDidTrackChanges((event) => {
        refreshChangesTree();
        if (event.fullRefresh) {
            updateVisibleDecorations();
            return;
        }
        const affectedFiles = new Set([
            ...event.changedFiles,
            ...event.removedFiles
        ]);
        if (affectedFiles.size === 0) {
            return;
        }
        updateVisibleDecorations(affectedFiles);
    }));
    context.subscriptions.push(diffTracker.onDidChangeBaselineState(() => {
        refreshChangesTree();
    }));
    refreshChangesTree();
    // 自动记录模式：启动后稍等片刻再抓基线，避免与窗口初始化抢资源
    scheduleAutoStart();
    // Register disposables
    context.subscriptions.push(statusBarManager);
    context.subscriptions.push(originalContentProvider);
}
function deactivate() {
    if (diffTracker) {
        diffTracker.dispose();
    }
    if (decorationManager) {
        decorationManager.dispose();
    }
    if (statusBarManager) {
        statusBarManager.dispose();
    }
    if (originalContentProvider) {
        originalContentProvider.dispose();
    }
    if (inlineContentProvider) {
        inlineContentProvider.dispose();
    }
    if (codeLensProvider) {
        codeLensProvider.dispose();
    }
    if (settingsTreeDataProvider) {
        settingsTreeDataProvider.dispose();
    }
    if (diffTreeDataProvider) {
        diffTreeDataProvider.dispose();
    }
}
//# sourceMappingURL=extension.js.map