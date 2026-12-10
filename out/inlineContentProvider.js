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
exports.InlineContentProvider = void 0;
const vscode = __importStar(require("vscode"));
const inlineDiffUri_1 = require("./utils/inlineDiffUri");
class InlineContentProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
        this._onDidChange = new vscode.EventEmitter();
        this.onDidChange = this._onDidChange.event;
        this.diffTracker.onDidTrackChanges((event) => {
            const firedUris = new Set();
            const fireUri = (uri) => {
                const key = uri.toString();
                if (firedUris.has(key)) {
                    return;
                }
                firedUris.add(key);
                this._onDidChange.fire(uri);
            };
            if (event.fullRefresh) {
                vscode.workspace.textDocuments
                    .filter(doc => doc.uri.scheme === 'diff-tracker-inline')
                    .forEach(doc => {
                    fireUri(doc.uri);
                });
                this.diffTracker.getTrackedChanges().forEach(change => {
                    fireUri((0, inlineDiffUri_1.createInlineDiffUri)(change.filePath));
                });
                return;
            }
            const affectedFiles = new Set([
                ...event.changedFiles,
                ...event.removedFiles
            ]);
            if (affectedFiles.size === 0) {
                return;
            }
            vscode.workspace.textDocuments
                .filter(doc => doc.uri.scheme === 'diff-tracker-inline')
                .forEach(doc => {
                const filePath = (0, inlineDiffUri_1.toTrackedFilePath)(doc.uri.fsPath);
                if (affectedFiles.has(filePath)) {
                    fireUri(doc.uri);
                }
            });
            affectedFiles.forEach(filePath => {
                fireUri((0, inlineDiffUri_1.createInlineDiffUri)(filePath));
            });
        });
    }
    provideTextDocumentContent(uri) {
        const filePath = (0, inlineDiffUri_1.toTrackedFilePath)(uri.fsPath);
        const content = this.diffTracker.getInlineContent(filePath);
        if (content !== undefined) {
            return content;
        }
        return '// Inline diff not available for: ' + filePath;
    }
    dispose() {
        this._onDidChange.dispose();
    }
}
exports.InlineContentProvider = InlineContentProvider;
//# sourceMappingURL=inlineContentProvider.js.map