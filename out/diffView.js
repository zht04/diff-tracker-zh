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
exports.DiffViewProvider = void 0;
const vscode = __importStar(require("vscode"));
const Diff = __importStar(require("diff"));
class DiffViewProvider {
    constructor(extensionUri, diffTracker) {
        this.extensionUri = extensionUri;
        this.diffTracker = diffTracker;
    }
    async show() {
        const columnToShowIn = vscode.window.activeTextEditor
            ? vscode.window.activeTextEditor.viewColumn
            : undefined;
        if (this.panel) {
            this.panel.reveal(columnToShowIn);
        }
        else {
            this.panel = vscode.window.createWebviewPanel('diffTrackerChangesPanel', '差异追踪 - 变更列表', columnToShowIn || vscode.ViewColumn.One, {
                enableScripts: true,
                localResourceRoots: [
                    vscode.Uri.joinPath(this.extensionUri, 'media')
                ]
            });
            this.panel.onDidDispose(() => {
                this.panel = undefined;
            });
            this.panel.webview.onDidReceiveMessage(message => {
                switch (message.command) {
                    case 'clearDiffs':
                        this.diffTracker.clearDiffs();
                        this.update();
                        break;
                    case 'openFile':
                        this.openFile(message.filePath);
                        break;
                }
            });
        }
        this.update();
    }
    update() {
        if (this.panel) {
            this.panel.webview.html = this.getWebviewContent();
        }
    }
    async openFile(filePath) {
        const uri = vscode.Uri.file(filePath);
        await vscode.window.showTextDocument(uri);
    }
    getWebviewContent() {
        const changes = this.diffTracker.getTrackedChanges();
        if (changes.length === 0) {
            return this.getEmptyStateHtml();
        }
        const diffsHtml = changes.map(diff => this.generateDiffHtml(diff)).join('');
        return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Diff Tracker</title>
    <style>
        ${this.getStyles()}
    </style>
</head>
<body>
    <div class="header">
        <h1>📊 已跟踪的变更</h1>
        <button onclick="clearAllDiffs()" class="clear-btn">全部清空</button>
    </div>
    <div class="diffs-container">
        ${diffsHtml}
    </div>
    <script>
        const vscode = acquireVsCodeApi();
        
        function clearAllDiffs() {
            vscode.postMessage({ command: 'clearDiffs' });
        }
        
        function openFile(filePath) {
            vscode.postMessage({ command: 'openFile', filePath: filePath });
        }
    </script>
</body>
</html>`;
    }
    getEmptyStateHtml() {
        return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Diff Tracker</title>
    <style>
        ${this.getStyles()}
    </style>
</head>
<body>
    <div class="empty-state">
        <h2>暂无跟踪的变更</h2>
        <p>开启记录并修改文件后，即可在此查看差异。</p>
    </div>
</body>
</html>`;
    }
    generateDiffHtml(fileDiff) {
        const timeStr = fileDiff.timestamp.toLocaleTimeString();
        const inlineView = this.diffTracker.buildInlineViewFromContents(fileDiff.originalContent, fileDiff.currentContent);
        const linesHtml = inlineView
            ? this.renderInlineView(inlineView.content, inlineView.lineTypes)
            : this.renderLegacyDiff(fileDiff);
        return `
            <div class="file-diff">
                <div class="file-header" onclick="openFile('${fileDiff.filePath}')">
                    <span class="file-name">📄 ${fileDiff.fileName}</span>
                    <span class="file-time">${timeStr}</span>
                </div>
                <div class="diff-content">
                    ${linesHtml}
                </div>
            </div>
        `;
    }
    renderInlineView(content, lineTypes) {
        const lines = content.split('\n');
        const total = Math.min(lines.length, lineTypes.length);
        let oldLineNumber = 1;
        let newLineNumber = 1;
        let html = '';
        let index = 0;
        while (index < total) {
            const type = lineTypes[index];
            // Check for consecutive deleted lines followed by consecutive added lines
            if (type === 'deleted') {
                // Collect all consecutive deleted lines
                const deletedStart = index;
                while (index < total && lineTypes[index] === 'deleted') {
                    index++;
                }
                const deletedEnd = index;
                const deletedCount = deletedEnd - deletedStart;
                // Collect all consecutive added lines that follow
                const addedStart = index;
                while (index < total && lineTypes[index] === 'added') {
                    index++;
                }
                const addedEnd = index;
                const addedCount = addedEnd - addedStart;
                // Pair deleted and added lines by position for word-level diff
                const pairCount = Math.min(deletedCount, addedCount);
                for (let i = 0; i < pairCount; i++) {
                    const oldLine = lines[deletedStart + i];
                    const newLine = lines[addedStart + i];
                    html += this.renderModifiedLinePair(oldLine, newLine, oldLineNumber, newLineNumber);
                    oldLineNumber++;
                    newLineNumber++;
                }
                // Render remaining unpaired deleted lines
                for (let i = pairCount; i < deletedCount; i++) {
                    html += this.renderInlineLine(lines[deletedStart + i], 'deleted', oldLineNumber, newLineNumber);
                    oldLineNumber++;
                }
                // Render remaining unpaired added lines
                for (let i = pairCount; i < addedCount; i++) {
                    html += this.renderInlineLine(lines[addedStart + i], 'added', oldLineNumber, newLineNumber);
                    newLineNumber++;
                }
                continue;
            }
            if (type === 'added') {
                html += this.renderInlineLine(lines[index], type, oldLineNumber, newLineNumber);
                newLineNumber++;
                index++;
                continue;
            }
            let runEnd = index;
            while (runEnd < total && lineTypes[runEnd] === 'unchanged') {
                runEnd++;
            }
            const runLength = runEnd - index;
            if (runLength > 6) {
                for (let i = 0; i < 2; i++) {
                    html += this.renderInlineLine(lines[index + i], 'unchanged', oldLineNumber, newLineNumber);
                    oldLineNumber++;
                    newLineNumber++;
                }
                const skippedCount = runLength - 4;
                html += `
                    <div class="diff-line ellipsis">
                        <span class="line-num old">...</span>
                        <span class="line-num new">...</span>
                        <span class="line-marker"> </span>
                        <span class="line-content">... （${skippedCount} 行未变更） ...</span>
                    </div>`;
                oldLineNumber += skippedCount;
                newLineNumber += skippedCount;
                for (let i = runLength - 2; i < runLength; i++) {
                    html += this.renderInlineLine(lines[index + i], 'unchanged', oldLineNumber, newLineNumber);
                    oldLineNumber++;
                    newLineNumber++;
                }
            }
            else {
                for (let i = 0; i < runLength; i++) {
                    html += this.renderInlineLine(lines[index + i], 'unchanged', oldLineNumber, newLineNumber);
                    oldLineNumber++;
                    newLineNumber++;
                }
            }
            index = runEnd;
        }
        return html;
    }
    /**
     * Render a modified line pair (deleted + added) with word-level diff highlighting
     */
    renderModifiedLinePair(oldLine, newLine, oldLineNumber, newLineNumber) {
        const wordDiff = Diff.diffWordsWithSpace(oldLine, newLine);
        let oldHtml = '';
        let newHtml = '';
        for (const part of wordDiff) {
            const escaped = this.escapeHtml(part.value);
            if (part.removed) {
                oldHtml += `<span class="word-removed">${escaped}</span>`;
            }
            else if (part.added) {
                newHtml += `<span class="word-added">${escaped}</span>`;
            }
            else {
                oldHtml += escaped;
                newHtml += escaped;
            }
        }
        return `
            <div class="diff-line removed">
                <span class="line-num old">${oldLineNumber}</span>
                <span class="line-num new"></span>
                <span class="line-marker">-</span>
                <span class="line-content">${oldHtml}</span>
            </div>
            <div class="diff-line added">
                <span class="line-num old"></span>
                <span class="line-num new">${newLineNumber}</span>
                <span class="line-marker">+</span>
                <span class="line-content">${newHtml}</span>
            </div>`;
    }
    renderInlineLine(line, type, oldLineNumber, newLineNumber) {
        const safeLine = this.escapeHtml(line);
        if (type === 'added') {
            return `
                <div class="diff-line added">
                    <span class="line-num old"></span>
                    <span class="line-num new">${newLineNumber}</span>
                    <span class="line-marker">+</span>
                    <span class="line-content">${safeLine}</span>
                </div>`;
        }
        if (type === 'deleted') {
            return `
                <div class="diff-line removed">
                    <span class="line-num old">${oldLineNumber}</span>
                    <span class="line-num new"></span>
                    <span class="line-marker">-</span>
                    <span class="line-content">${safeLine}</span>
                </div>`;
        }
        return `
            <div class="diff-line unchanged">
                <span class="line-num old">${oldLineNumber}</span>
                <span class="line-num new">${newLineNumber}</span>
                <span class="line-marker"> </span>
                <span class="line-content">${safeLine}</span>
            </div>`;
    }
    renderLegacyDiff(fileDiff) {
        let originalLineNumber = 1;
        let currentLineNumber = 1;
        return fileDiff.changes.map(change => {
            if (change.added) {
                const lines = change.value.split('\n').filter((l) => l !== '');
                const result = lines.map((line) => {
                    const html = `
                        <div class="diff-line added">
                            <span class="line-num old"></span>
                            <span class="line-num new">${currentLineNumber}</span>
                            <span class="line-marker">+</span>
                            <span class="line-content">${this.escapeHtml(line)}</span>
                        </div>`;
                    currentLineNumber++;
                    return html;
                }).join('');
                return result;
            }
            if (change.removed) {
                const lines = change.value.split('\n').filter((l) => l !== '');
                const result = lines.map((line) => {
                    const html = `
                        <div class="diff-line removed">
                            <span class="line-num old">${originalLineNumber}</span>
                            <span class="line-num new"></span>
                            <span class="line-marker">-</span>
                            <span class="line-content">${this.escapeHtml(line)}</span>
                        </div>`;
                    originalLineNumber++;
                    return html;
                }).join('');
                return result;
            }
            const lines = change.value.split('\n').filter((l) => l !== '');
            if (lines.length > 6) {
                const firstLines = lines.slice(0, 2);
                const lastLines = lines.slice(-2);
                let result = firstLines.map((line) => {
                    const html = `
                        <div class="diff-line unchanged">
                            <span class="line-num old">${originalLineNumber}</span>
                            <span class="line-num new">${currentLineNumber}</span>
                            <span class="line-marker"> </span>
                            <span class="line-content">${this.escapeHtml(line)}</span>
                        </div>`;
                    originalLineNumber++;
                    currentLineNumber++;
                    return html;
                }).join('');
                const skippedCount = lines.length - 4;
                result += `
                    <div class="diff-line ellipsis">
                        <span class="line-num old">...</span>
                        <span class="line-num new">...</span>
                        <span class="line-marker"> </span>
                        <span class="line-content">... （${skippedCount} 行未变更） ...</span>
                    </div>`;
                originalLineNumber += skippedCount;
                currentLineNumber += skippedCount;
                result += lastLines.map((line) => {
                    const html = `
                        <div class="diff-line unchanged">
                            <span class="line-num old">${originalLineNumber}</span>
                            <span class="line-num new">${currentLineNumber}</span>
                            <span class="line-marker"> </span>
                            <span class="line-content">${this.escapeHtml(line)}</span>
                        </div>`;
                    originalLineNumber++;
                    currentLineNumber++;
                    return html;
                }).join('');
                return result;
            }
            return lines.map((line) => {
                const html = `
                    <div class="diff-line unchanged">
                        <span class="line-num old">${originalLineNumber}</span>
                        <span class="line-num new">${currentLineNumber}</span>
                        <span class="line-marker"> </span>
                        <span class="line-content">${this.escapeHtml(line)}</span>
                    </div>`;
                originalLineNumber++;
                currentLineNumber++;
                return html;
            }).join('');
        }).join('');
    }
    escapeHtml(text) {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;')
            .replace(/ /g, '&nbsp;')
            .replace(/\t/g, '&nbsp;&nbsp;&nbsp;&nbsp;');
    }
    getStyles() {
        return `
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }

            body {
                font-family: var(--vscode-font-family);
                font-size: var(--vscode-font-size);
                color: var(--vscode-foreground);
                background-color: var(--vscode-editor-background);
                padding: 20px;
            }

            .header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 20px;
                padding-bottom: 15px;
                border-bottom: 1px solid var(--vscode-panel-border);
            }

            h1 {
                font-size: 24px;
                font-weight: 600;
            }

            .clear-btn {
                background-color: var(--vscode-button-background);
                color: var(--vscode-button-foreground);
                border: none;
                padding: 8px 16px;
                cursor: pointer;
                border-radius: 4px;
                font-size: 14px;
                transition: background-color 0.2s;
            }

            .clear-btn:hover {
                background-color: var(--vscode-button-hoverBackground);
            }

            .empty-state {
                text-align: center;
                padding: 60px 20px;
                color: var(--vscode-descriptionForeground);
            }

            .empty-state h2 {
                margin-bottom: 10px;
                font-size: 20px;
            }

            .diffs-container {
                display: flex;
                flex-direction: column;
                gap: 20px;
            }

            .file-diff {
                border: 1px solid var(--vscode-panel-border);
                border-radius: 6px;
                overflow: hidden;
                background-color: var(--vscode-editor-background);
            }

            .file-header {
                background-color: var(--vscode-editorGroupHeader-tabsBackground);
                padding: 12px 16px;
                display: flex;
                justify-content: space-between;
                align-items: center;
                cursor: pointer;
                transition: background-color 0.2s;
            }

            .file-header:hover {
                background-color: var(--vscode-list-hoverBackground);
            }

            .file-name {
                font-weight: 600;
                font-size: 15px;
            }

            .file-time {
                font-size: 12px;
                color: var(--vscode-descriptionForeground);
            }

            .diff-content {
                font-family: var(--vscode-editor-font-family);
                font-size: 13px;
                line-height: 1.6;
            }

            .diff-line {
                display: flex;
                align-items: center;
                padding: 2px 0;
                min-height: 22px;
            }

            .line-num {
                display: inline-block;
                width: 50px;
                text-align: right;
                padding: 0 8px;
                color: var(--vscode-editorLineNumber-foreground);
                font-size: 12px;
                user-select: none;
                flex-shrink: 0;
            }

            .line-marker {
                display: inline-block;
                width: 20px;
                text-align: center;
                font-weight: bold;
                flex-shrink: 0;
            }

            .line-content {
                flex: 1;
                padding: 0 8px;
                white-space: pre;
                overflow-x: auto;
            }

            .diff-line.added {
                background-color: rgba(63, 185, 80, 0.15);
            }

            .diff-line.added .line-marker {
                color: #3fb950;
            }

            .diff-line.removed {
                background-color: rgba(248, 81, 73, 0.15);
            }

            .diff-line.removed .line-marker {
                color: #f85149;
            }

            .diff-line.unchanged {
                opacity: 0.6;
            }

            .diff-line.ellipsis {
                background-color: var(--vscode-editorGutter-background);
                opacity: 0.5;
                font-style: italic;
            }

            /* Word-level diff highlighting */
            .word-added {
                background-color: rgba(63, 185, 80, 0.4);
                border-radius: 2px;
                padding: 1px 0;
            }

            .word-removed {
                background-color: rgba(248, 81, 73, 0.4);
                border-radius: 2px;
                padding: 1px 0;
            }

            /* Scrollbar styling */
            ::-webkit-scrollbar {
                width: 10px;
                height: 10px;
            }

            ::-webkit-scrollbar-track {
                background: var(--vscode-scrollbarSlider-background);
            }

            ::-webkit-scrollbar-thumb {
                background: var(--vscode-scrollbarSlider-hoverBackground);
                border-radius: 5px;
            }

            ::-webkit-scrollbar-thumb:hover {
                background: var(--vscode-scrollbarSlider-activeBackground);
            }
        `;
    }
}
exports.DiffViewProvider = DiffViewProvider;
//# sourceMappingURL=diffView.js.map