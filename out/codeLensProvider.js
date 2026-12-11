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
exports.DiffCodeLensProvider = void 0;
const vscode = __importStar(require("vscode"));
/**
 * Provides CodeLens actions for change blocks
 */
class DiffCodeLensProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
        this._onDidChangeCodeLenses = new vscode.EventEmitter();
        this.onDidChangeCodeLenses = this._onDidChangeCodeLenses.event;
        this.lensCache = new Map();
        this.pendingPrewarmFullRefresh = false;
        this.pendingPrewarmFiles = new Set();
        this.disposed = false;
        this.prewarmDelayMs = 20;
        // Refresh CodeLens when diff changes
        this.diffTracker.onDidTrackChanges((event) => {
            if (event.fullRefresh) {
                this.clearLensCache();
                this._onDidChangeCodeLenses.fire();
                this.schedulePrewarmVisibleEditors();
                return;
            }
            const affectedFiles = new Set([
                ...event.changedFiles,
                ...event.removedFiles
            ]);
            if (affectedFiles.size === 0) {
                return;
            }
            this.invalidateLensCacheForFiles(affectedFiles);
            this._onDidChangeCodeLenses.fire();
            this.schedulePrewarmVisibleEditors(affectedFiles);
        });
    }
    refresh() {
        this._onDidChangeCodeLenses.fire();
    }
    provideCodeLenses(document, _token) {
        if (!this.diffTracker.getIsRecording()) {
            return [];
        }
        // Check if CodeLens is enabled in settings
        const config = vscode.workspace.getConfiguration('diffTracker');
        if (!config.get('showCodeLens', true)) {
            return [];
        }
        if (document.uri.scheme !== 'file') {
            return [];
        }
        const cacheKey = this.getCacheKey(document);
        const cached = this.lensCache.get(cacheKey);
        if (cached) {
            return cached;
        }
        const filePath = document.uri.fsPath;
        const blocks = this.diffTracker.getChangeBlocks(filePath);
        if (blocks.length === 0) {
            this.lensCache.set(cacheKey, []);
            return [];
        }
        const codeLenses = [];
        // 文件级工具条：放在文件第一行上方，等于「文件内的操作栏」
        const topRange = new vscode.Range(0, 0, 0, 0);
        codeLenses.push(new vscode.CodeLens(topRange, {
            title: '↩ 全部撤销',
            command: 'diffTracker.revertAllBlocksInFile',
            arguments: [filePath],
            tooltip: '撤销本文件的全部更改'
        }));
        codeLenses.push(new vscode.CodeLens(topRange, {
            title: '✓ 全部保留',
            command: 'diffTracker.keepAllBlocksInFile',
            arguments: [filePath],
            tooltip: '接受本文件的全部更改'
        }));
        codeLenses.push(new vscode.CodeLens(topRange, {
            title: '↑ 上一处',
            command: 'diffTracker.goToPreviousChange',
            arguments: [],
            tooltip: '跳到上一处变更（Shift+F7）'
        }));
        codeLenses.push(new vscode.CodeLens(topRange, {
            title: '↓ 下一处',
            command: 'diffTracker.goToNextChange',
            arguments: [],
            tooltip: '跳到下一处变更（F7）'
        }));
        codeLenses.push(new vscode.CodeLens(topRange, {
            title: `${blocks.length} 处变更`,
            command: '',
            arguments: []
        }));
        // Block-level actions
        blocks.forEach((block, index) => {
            // Position CodeLens at the start of the block
            const line = Math.max(0, block.startLine - 1);
            const range = new vscode.Range(line, 0, line, 0);
            // "Revert" action
            codeLenses.push(new vscode.CodeLens(range, {
                title: '↩ 撤销',
                command: 'diffTracker.revertBlock',
                arguments: [filePath, block.blockId],
                tooltip: '将此变更块还原为原始内容'
            }));
            // "Keep" action
            codeLenses.push(new vscode.CodeLens(range, {
                title: '✓ 保留',
                command: 'diffTracker.keepBlock',
                arguments: [filePath, block.blockId],
                tooltip: '接受此更改并从差异中移除'
            }));
            // Block counter and navigation
            const totalBlocks = blocks.length;
            const blockNum = index + 1;
            if (totalBlocks > 1) {
                // Previous block
                if (index > 0) {
                    codeLenses.push(new vscode.CodeLens(range, {
                        title: '↑',
                        command: 'diffTracker.goToBlock',
                        arguments: [filePath, blocks[index - 1].blockId],
                        tooltip: '跳转到上一处变更'
                    }));
                }
                // Block counter
                codeLenses.push(new vscode.CodeLens(range, {
                    title: `${blockNum} / ${totalBlocks}`,
                    command: '',
                    arguments: []
                }));
                // Next block
                if (index < totalBlocks - 1) {
                    codeLenses.push(new vscode.CodeLens(range, {
                        title: '↓',
                        command: 'diffTracker.goToBlock',
                        arguments: [filePath, blocks[index + 1].blockId],
                        tooltip: '跳转到下一处变更'
                    }));
                }
            }
        });
        this.lensCache.set(cacheKey, codeLenses);
        return codeLenses;
    }
    dispose() {
        this.disposed = true;
        if (this.prewarmTimer) {
            clearTimeout(this.prewarmTimer);
            this.prewarmTimer = undefined;
        }
        this.clearLensCache();
        this._onDidChangeCodeLenses.dispose();
    }
    getCacheKey(document) {
        return `${document.uri.toString()}::${document.version}`;
    }
    clearLensCache() {
        this.lensCache.clear();
    }
    invalidateLensCacheForFiles(filePaths) {
        if (filePaths.size === 0) {
            return;
        }
        const prefixes = Array.from(filePaths).map(filePath => `${vscode.Uri.file(filePath).toString()}::`);
        for (const key of this.lensCache.keys()) {
            if (prefixes.some(prefix => key.startsWith(prefix))) {
                this.lensCache.delete(key);
            }
        }
    }
    schedulePrewarmVisibleEditors(filePaths) {
        if (this.disposed) {
            return;
        }
        if (filePaths && filePaths.size > 0) {
            filePaths.forEach(filePath => this.pendingPrewarmFiles.add(filePath));
        }
        else {
            this.pendingPrewarmFullRefresh = true;
        }
        if (this.prewarmTimer) {
            return;
        }
        this.prewarmTimer = setTimeout(() => {
            this.prewarmTimer = undefined;
            const fullRefresh = this.pendingPrewarmFullRefresh;
            const pendingFiles = new Set(this.pendingPrewarmFiles);
            this.pendingPrewarmFullRefresh = false;
            this.pendingPrewarmFiles.clear();
            if (fullRefresh) {
                void this.prewarmVisibleEditors();
                return;
            }
            void this.prewarmVisibleEditors(pendingFiles);
        }, this.prewarmDelayMs);
    }
    async prewarmVisibleEditors(filePaths) {
        if (this.disposed || !this.diffTracker.getIsRecording()) {
            return;
        }
        const config = vscode.workspace.getConfiguration('diffTracker');
        if (!config.get('showCodeLens', true)) {
            return;
        }
        const seen = new Set();
        for (const editor of vscode.window.visibleTextEditors) {
            if (this.disposed) {
                return;
            }
            const document = editor.document;
            if (document.uri.scheme !== 'file') {
                continue;
            }
            if (filePaths && filePaths.size > 0 && !filePaths.has(document.uri.fsPath)) {
                continue;
            }
            const uriKey = document.uri.toString();
            if (seen.has(uriKey)) {
                continue;
            }
            seen.add(uriKey);
            const cacheKey = this.getCacheKey(document);
            if (this.lensCache.has(cacheKey)) {
                continue;
            }
            try {
                await vscode.commands.executeCommand('vscode.executeCodeLensProvider', document.uri);
            }
            catch {
                // Ignore prewarm failures and let normal pull-based rendering continue.
            }
        }
    }
}
exports.DiffCodeLensProvider = DiffCodeLensProvider;
//# sourceMappingURL=codeLensProvider.js.map