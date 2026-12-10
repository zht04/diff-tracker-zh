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
exports.DiffHoverProvider = void 0;
const vscode = __importStar(require("vscode"));
class DiffHoverProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
    }
    provideHover(document, position, token) {
        if (!this.diffTracker.getIsRecording()) {
            return null;
        }
        const filePath = document.uri.fsPath;
        const lineChanges = this.diffTracker.getLineChanges(filePath);
        if (!lineChanges) {
            return null;
        }
        // Find changes for this line (1-based)
        const lineNumber = position.line + 1;
        const changesForLine = lineChanges.filter(c => c.lineNumber === lineNumber);
        const deletedChangesForAnchor = lineChanges.filter(c => {
            if (c.type !== 'deleted') {
                return false;
            }
            const anchorLine = Math.min(Math.max(c.lineNumber - 1, 1), document.lineCount);
            return anchorLine === lineNumber;
        });
        if (changesForLine.length === 0 && deletedChangesForAnchor.length === 0) {
            return null;
        }
        let hoverText = '';
        const deletedTexts = deletedChangesForAnchor
            .filter(c => c.type === 'deleted' && c.oldText !== undefined)
            .map(c => c.oldText === '' ? '(空行)' : c.oldText);
        const addedTexts = changesForLine
            .filter(c => c.type === 'added' && c.newText !== undefined)
            .map(c => c.newText === '' ? '(空行)' : c.newText);
        const modifiedOld = changesForLine
            .filter(c => c.type === 'modified' && c.oldText !== undefined)
            .map(c => c.oldText === '' ? '(空行)' : c.oldText);
        const modifiedNew = changesForLine
            .filter(c => c.type === 'modified' && c.newText !== undefined)
            .map(c => c.newText === '' ? '(空行)' : c.newText);
        if (deletedTexts.length > 0) {
            hoverText = `**已删除（${deletedTexts.length} 行）：**\n\`\`\`\n${deletedTexts.join('\n')}\n\`\`\``;
        }
        else if (modifiedOld.length > 0 || modifiedNew.length > 0) {
            const oldBlock = modifiedOld.length > 0 ? modifiedOld.join('\n') : '';
            const newBlock = modifiedNew.length > 0 ? modifiedNew.join('\n') : '';
            hoverText = `**已修改：**\n\n**原始内容：**\n\`\`\`\n${oldBlock}\n\`\`\`\n\n**当前内容：**\n\`\`\`\n${newBlock}\n\`\`\``;
        }
        else if (addedTexts.length > 0) {
            hoverText = `**已新增（${addedTexts.length} 行）：**\n\`\`\`\n${addedTexts.join('\n')}\n\`\`\``;
        }
        if (hoverText) {
            return new vscode.Hover(new vscode.MarkdownString(hoverText));
        }
        return null;
    }
}
exports.DiffHoverProvider = DiffHoverProvider;
//# sourceMappingURL=hoverProvider.js.map