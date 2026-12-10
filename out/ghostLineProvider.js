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
exports.GhostLineProvider = void 0;
const vscode = __importStar(require("vscode"));
/**
 * Shows ghost lines (original content) using InlineCompletionItemProvider
 * Automatically triggers on modified/deleted lines
 */
class GhostLineProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
    }
    provideInlineCompletionItems(document, position, context, token) {
        if (!this.diffTracker.getIsRecording()) {
            return [];
        }
        const filePath = document.uri.fsPath;
        const lineChanges = this.diffTracker.getLineChanges(filePath);
        if (!lineChanges) {
            return [];
        }
        const lineNumber = position.line + 1;
        const items = [];
        // Find modified line at this position
        const modifiedChange = lineChanges.find(c => c.type === 'modified' && c.lineNumber === lineNumber && c.oldText !== undefined);
        if (modifiedChange && modifiedChange.oldText !== undefined) {
            // Show original text as ghost line above current line
            const oldText = modifiedChange.oldText || '(空行)';
            const item = new vscode.InlineCompletionItem(oldText, new vscode.Range(position.line, 0, position.line, 0));
            // Make it insert at the beginning of the line
            item.filterText = '';
            return [item];
        }
        // Find deleted lines anchored near this position
        // Group consecutive deleted lines
        const deletedChanges = lineChanges.filter(c => c.type === 'deleted' && c.oldText !== undefined);
        // Find deleted lines that should appear above this line
        // (their anchor line is the current line)
        const deletedForThisLine = deletedChanges.filter(c => {
            const anchorLine = c.anchorLineNumber ?? c.lineNumber;
            return anchorLine === lineNumber;
        });
        if (deletedForThisLine.length > 0) {
            // Combine all deleted lines into one ghost block
            const deletedTexts = deletedForThisLine
                .map(c => c.oldText === '' ? '(空行)' : c.oldText)
                .join('\n');
            const item = new vscode.InlineCompletionItem(deletedTexts, new vscode.Range(position.line, 0, position.line, 0));
            item.filterText = '';
            return [item];
        }
        return [];
    }
    dispose() {
        // Nothing to dispose
    }
}
exports.GhostLineProvider = GhostLineProvider;
//# sourceMappingURL=ghostLineProvider.js.map