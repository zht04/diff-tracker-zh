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
exports.SnapshotManager = void 0;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
class SnapshotManager {
    constructor(context) {
        this.context = context;
    }
    async listSnapshots() {
        return this.context.workspaceState.get(SnapshotManager.INDEX_KEY, []);
    }
    async createSnapshot(name, files) {
        const createdAt = new Date().toISOString();
        const id = `${createdAt}-${Math.random().toString(36).slice(2, 8)}`;
        const meta = {
            id,
            name,
            createdAt,
            fileCount: files.length
        };
        await this.ensureSnapshotDir();
        const payload = { files };
        const filePath = this.getSnapshotFilePath(id);
        const data = Buffer.from(JSON.stringify(payload), 'utf8');
        await vscode.workspace.fs.writeFile(vscode.Uri.file(filePath), data);
        const existing = await this.listSnapshots();
        await this.context.workspaceState.update(SnapshotManager.INDEX_KEY, [meta, ...existing]);
        return meta;
    }
    async readSnapshot(id) {
        const filePath = this.getSnapshotFilePath(id);
        try {
            const content = await vscode.workspace.fs.readFile(vscode.Uri.file(filePath));
            const text = new TextDecoder('utf-8').decode(content);
            return JSON.parse(text);
        }
        catch {
            return undefined;
        }
    }
    async deleteSnapshot(id) {
        const filePath = this.getSnapshotFilePath(id);
        try {
            await vscode.workspace.fs.delete(vscode.Uri.file(filePath));
        }
        catch {
            // ignore missing
        }
        const existing = await this.listSnapshots();
        const next = existing.filter(s => s.id !== id);
        await this.context.workspaceState.update(SnapshotManager.INDEX_KEY, next);
    }
    getSnapshotDir() {
        const base = this.context.storageUri?.fsPath;
        if (!base) {
            throw new Error('storageUri is not available');
        }
        return path.join(base, 'snapshots');
    }
    getSnapshotFilePath(id) {
        return path.join(this.getSnapshotDir(), `${id}.json`);
    }
    async ensureSnapshotDir() {
        const dir = this.getSnapshotDir();
        await vscode.workspace.fs.createDirectory(vscode.Uri.file(dir));
    }
}
exports.SnapshotManager = SnapshotManager;
SnapshotManager.INDEX_KEY = 'diffTracker.snapshots';
//# sourceMappingURL=snapshotManager.js.map