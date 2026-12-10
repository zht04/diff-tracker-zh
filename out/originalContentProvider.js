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
exports.OriginalContentProvider = void 0;
const vscode = __importStar(require("vscode"));
class OriginalContentProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
        this._onDidChange = new vscode.EventEmitter();
        this.onDidChange = this._onDidChange.event;
        this.diffTracker.onDidTrackChanges((event) => {
            if (!event.fullRefresh && !event.baselineChanged) {
                return;
            }
            const uris = new Set();
            const fireUri = (filePath) => {
                const uri = vscode.Uri.file(filePath).with({ scheme: 'diff-tracker-original' });
                const key = uri.toString();
                if (uris.has(key)) {
                    return;
                }
                uris.add(key);
                this._onDidChange.fire(uri);
            };
            if (event.fullRefresh) {
                vscode.workspace.textDocuments
                    .filter(doc => doc.uri.scheme === 'diff-tracker-original')
                    .forEach(doc => {
                    const key = doc.uri.toString();
                    if (uris.has(key)) {
                        return;
                    }
                    uris.add(key);
                    this._onDidChange.fire(doc.uri);
                });
                this.diffTracker.getTrackedChanges().forEach(change => {
                    fireUri(change.filePath);
                });
                return;
            }
            const affectedFiles = new Set([
                ...event.changedFiles,
                ...event.removedFiles
            ]);
            affectedFiles.forEach(filePath => {
                fireUri(filePath);
            });
        });
    }
    provideTextDocumentContent(uri) {
        // URI format: diff-tracker-original:///<file-path>
        const filePath = uri.fsPath || decodeURIComponent(uri.path);
        // Get original content from snapshots
        const originalContent = this.diffTracker.getOriginalContent(filePath);
        if (originalContent) {
            return originalContent;
        }
        return '// Original content not available';
    }
    dispose() {
        this._onDidChange.dispose();
    }
}
exports.OriginalContentProvider = OriginalContentProvider;
//# sourceMappingURL=originalContentProvider.js.map