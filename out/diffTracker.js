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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiffTracker = void 0;
const vscode = __importStar(require("vscode"));
const Diff = __importStar(require("diff"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const ignore_1 = __importDefault(require("ignore"));
class DiffTracker {
    constructor() {
        this.isRecording = false;
        this.fileSnapshots = new Map();
        this.trackedChanges = new Map();
        this.trackedChangesVersion = 0;
        this.trackedChangesCacheVersion = -1;
        this.trackedChangesCache = [];
        this.lineChanges = new Map();
        this.lineChangesVersionByFile = new Map();
        this.changeBlocksCache = new Map();
        this.inlineViews = new Map();
        this.disposables = [];
        this.fileWatchers = [];
        this.ignoreMatchers = new Map();
        this.ignoreResultCache = new Map();
        this.ignoreResultCacheMaxEntries = 5000;
        this.gitignoreCache = new Map();
        this.externalWatcherEnabled = false;
        this.snapshotInitialized = false;
        this.baselineBuilding = false;
        this.pendingExternalChanges = new Set();
        this.externalChangeTimers = new Map();
        this.documentChangeTimers = new Map();
        // 改动来源识别：区分「编辑器内修改/保存」与「磁盘外部写入」（例如 AI 工具直接写文件）
        this.writeSources = new Map();
        this.editorWriteTimes = new Map();
        this.editorActivityTimes = new Map();
        this.externalWriteTimes = new Map();
        // 版本管理操作识别：git / svn / hg 的检出、拉取、切分支会整片写盘，
        // 这些写入不应被算作「外部改动」，用仓库元数据的修改时间做判定
        this.vcsRootCache = new Map();
        this.vcsActivityCache = new Map();
        this.vcsActivityWindowMs = 4000;
        this.vcsSuppressedCount = 0;
        this._onDidChangeRecordingState = new vscode.EventEmitter();
        this._onDidTrackChanges = new vscode.EventEmitter();
        this._onDidChangeBaselineState = new vscode.EventEmitter();
        this.onDidChangeRecordingState = this._onDidChangeRecordingState.event;
        this.onDidTrackChanges = this._onDidTrackChanges.event;
        this.onDidChangeBaselineState = this._onDidChangeBaselineState.event;
        this.disposables.push(vscode.workspace.onDidChangeTextDocument(this.onDocumentChanged, this));
        this.disposables.push(vscode.workspace.onDidOpenTextDocument(this.onDocumentOpened, this));
        // 编辑器保存是判断「写入来自编辑器」的关键信号（外部工具写盘不会触发该事件）
        this.disposables.push(vscode.workspace.onWillSaveTextDocument(event => this.noteEditorWrite(event.document)));
        this.disposables.push(vscode.workspace.onDidSaveTextDocument(doc => this.noteEditorWrite(doc)));
        this.disposables.push(vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('diffTracker.watchExclude') ||
                e.affectsConfiguration('files.watcherExclude') ||
                e.affectsConfiguration('search.exclude') ||
                e.affectsConfiguration('files.exclude')) {
                if (this.isRecording) {
                    this.refreshIgnoreMatchers().catch(() => undefined);
                }
            }
        }));
    }
    /**
     * 记录一次「编辑器发起」的写入（保存/即将保存）。
     */
    noteEditorWrite(doc) {
        if (!doc || !doc.uri || doc.uri.scheme !== 'file') {
            return;
        }
        this.editorWriteTimes.set(doc.uri.fsPath, Date.now());
    }
    /**
     * 记录编辑器内的输入活动：文档变脏说明是用户在编辑器里改的，
     * 而外部写入导致的自动重载不会让文档变脏，可安全区分。
     */
    noteEditorActivity(doc) {
        if (!doc || !doc.uri || doc.uri.scheme !== 'file' || !doc.isDirty) {
            return;
        }
        this.editorActivityTimes.set(doc.uri.fsPath, Date.now());
    }
    hasRecentEditorSave(filePath, windowMs = 1500) {
        const at = this.editorWriteTimes.get(filePath);
        return typeof at === 'number' && Date.now() - at <= windowMs;
    }
    hasRecentEditorWrite(filePath, windowMs = 1500) {
        // 保存事件是最强信号；编辑器内的输入活动作为兜底（有些保存路径不触发保存事件）
        const saved = this.editorWriteTimes.get(filePath);
        const typed = this.editorActivityTimes.get(filePath);
        const latest = Math.max(typeof saved === 'number' ? saved : 0, typeof typed === 'number' ? typed : 0);
        return latest > 0 && Date.now() - latest <= windowMs;
    }
    hasRecentExternalWrite(filePath, windowMs = 2000) {
        const at = this.externalWriteTimes.get(filePath);
        return typeof at === 'number' && Date.now() - at <= windowMs;
    }
    /**
     * 合并并返回某个文件的写入来源：editor / external / mixed
     * hint 为本次改动的初步判断，编辑器保存会同时触发文件监听，这里做二次校正。
     */
    resolveWriteSource(filePath, hint) {
        const prev = this.writeSources.get(filePath);
        let source = hint;
        if (source === 'external' && this.hasRecentEditorWrite(filePath)) {
            source = 'editor';
        }
        // 没有明确来源时（例如撤销/保留后重算差异）沿用之前的判断
        if (!source) {
            return prev ?? 'editor';
        }
        if (!prev) {
            this.writeSources.set(filePath, source);
            return source;
        }
        if (prev !== source) {
            // 之前的「编辑器」判断若没有任何保存事件支撑，多半是外部写入触发了编辑器自动重载，
            // 这里直接纠正为外部写入，避免把纯 AI 改动显示成「编辑器+外部」。
            if (prev === 'editor' && source === 'external' && !this.hasRecentEditorSave(filePath, 5000)) {
                this.writeSources.set(filePath, 'external');
                return 'external';
            }
            this.writeSources.set(filePath, 'mixed');
            return 'mixed';
        }
        return prev;
    }
    getWriteSource(filePath) {
        return this.writeSources.get(filePath);
    }
    /**
     * 判定一条变更的类型：added（基线里没有这个文件）/ deleted（磁盘上已删除）/ modified。
     * created / deleted 由文件监听事件直接给出，避免「空文件」被内容比较吞掉。
     */
    resolveChangeType(originalContent, currentContent, options) {
        if (options?.deleted) {
            return 'deleted';
        }
        if (options?.created) {
            return 'added';
        }
        const originalText = originalContent ?? '';
        const currentText = currentContent ?? '';
        if (originalText.length === 0 && currentText.length > 0) {
            return 'added';
        }
        if (originalText.length > 0 && currentText.length === 0) {
            return 'deleted';
        }
        return 'modified';
    }
    getChangeType(filePath) {
        return this.trackedChanges.get(filePath)?.changeType;
    }
    getChangeTypeStats() {
        const stats = { added: 0, deleted: 0, modified: 0, total: 0 };
        for (const change of this.trackedChanges.values()) {
            stats.total++;
            if (change.changeType === 'added') {
                stats.added++;
            }
            else if (change.changeType === 'deleted') {
                stats.deleted++;
            }
            else {
                stats.modified++;
            }
        }
        return stats;
    }
    /**
     * 记录范围：external = 只记录外部写入（编辑器内的自有修改自动并入基线）；
     * all = 编辑器和外部写入都记录。
     */
    getRecordScope() {
        const scope = vscode.workspace.getConfiguration('diffTracker').get('recordScope', 'external');
        return scope === 'all' ? 'all' : 'external';
    }
    isOnlyExternalScope() {
        return this.getRecordScope() === 'external';
    }
    /**
     * 是否忽略版本管理操作（git / svn / hg）产生的写入，默认开启。
     */
    isVcsIgnoreEnabled() {
        return vscode.workspace.getConfiguration('diffTracker').get('ignoreVcsOperations', true);
    }
    /**
     * 从文件所在目录向上找版本库根，返回 { type, root, meta }。
     * meta 对 git 是真正的 .git 目录（支持 worktree / submodule 的 .git 文件）。
     */
    findVcsInfo(startDir) {
        let current = startDir;
        for (let depth = 0; depth < 12; depth++) {
            if (this.vcsRootCache.has(current)) {
                const cached = this.vcsRootCache.get(current);
                if (cached) {
                    return cached;
                }
            }
            else {
                const info = this.detectVcsAt(current);
                this.vcsRootCache.set(current, info ?? null);
                if (info) {
                    return info;
                }
            }
            const parent = path.dirname(current);
            if (!parent || parent === current) {
                break;
            }
            current = parent;
        }
        return undefined;
    }
    detectVcsAt(dir) {
        const gitPath = path.join(dir, '.git');
        if (fs.existsSync(gitPath)) {
            let gitDir = gitPath;
            try {
                if (fs.statSync(gitPath).isFile()) {
                    const content = fs.readFileSync(gitPath, 'utf8');
                    const match = /gitdir:\s*(.+)/.exec(content);
                    if (match) {
                        gitDir = path.resolve(dir, match[1].trim());
                    }
                }
            }
            catch {
                // 读不到就按普通 .git 目录处理
            }
            return { type: 'git', root: dir, meta: gitDir };
        }
        const svnPath = path.join(dir, '.svn');
        if (fs.existsSync(svnPath)) {
            return { type: 'svn', root: dir, meta: svnPath };
        }
        const hgPath = path.join(dir, '.hg');
        if (fs.existsSync(hgPath)) {
            return { type: 'hg', root: dir, meta: hgPath };
        }
        return undefined;
    }
    /**
     * 版本库元数据文件清单。只挑「内容真的被改写时才变化」的文件，
     * 故意不包含 git 的 index —— 编辑器/工具频繁跑 git status 会刷新它的时间，
     * 拿它判断会误伤 AI 的真实写入。
     */
    getVcsMarkers(info) {
        if (!info) {
            return [];
        }
        if (info.type === 'git') {
            return ['HEAD', 'ORIG_HEAD', 'FETCH_HEAD', 'logs/HEAD', 'index.lock', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']
                .map(name => path.join(info.meta, name));
        }
        if (info.type === 'svn') {
            // wc.db 是 1.7+ 的单库；entries 兼容 1.6 及更早的每目录元数据
            return ['wc.db', 'wc.db-journal', 'wc.db-wal', 'wc.db-shm', 'svn-commit.tmp', 'tmp', 'entries']
                .map(name => path.join(info.meta, name));
        }
        if (info.type === 'hg') {
            return ['dirstate', 'wlock', 'last-message.txt']
                .map(name => path.join(info.meta, name));
        }
        return [];
    }
    /**
     * 这个文件的写入是否来自版本管理操作（检出 / 拉取 / 切分支 / 更新）。
     */
    hasRecentVcsActivity(filePath) {
        if (!this.isVcsIgnoreEnabled()) {
            return false;
        }
        const now = Date.now();
        const cached = this.vcsActivityCache.get(filePath);
        if (cached && now - cached.at <= 500) {
            return cached.active;
        }
        const info = this.findVcsInfo(path.dirname(filePath));
        let active = false;
        if (info) {
            for (const marker of this.getVcsMarkers(info)) {
                try {
                    const stat = fs.statSync(marker);
                    if (now - stat.mtimeMs <= this.vcsActivityWindowMs) {
                        active = true;
                        break;
                    }
                }
                catch {
                    // 标记文件不存在，跳过
                }
            }
        }
        if (this.vcsActivityCache.size > 5000) {
            this.vcsActivityCache.clear();
        }
        this.vcsActivityCache.set(filePath, { at: now, active });
        return active;
    }
    getVcsSuppressedCount() {
        return this.vcsSuppressedCount;
    }
    /**
     * 版本管理操作的写入：直接并入基线，不产生变更记录。
     */
    absorbVcsWrite(filePath, content) {
        this.vcsSuppressedCount++;
        this.fileSnapshots.set(filePath, content);
        const hadTracked = this.trackedChanges.has(filePath);
        const hadLineChanges = this.lineChanges.has(filePath);
        const hadInlineView = this.inlineViews.has(filePath);
        this.deleteTrackedChange(filePath);
        this.lineChanges.delete(filePath);
        this.inlineViews.delete(filePath);
        this.markLineChangesUpdated(filePath);
        if (hadTracked || hadLineChanges || hadInlineView) {
            this.resetChangeBlocksCaches();
            this.emitTrackChangesEvent({ removedFiles: [filePath], baselineChanged: true });
        }
        return true;
    }
    /**
     * 编辑器内的自有修改不产生差异记录，直接并入基线（只记录外部写入时使用）。
     * 若该文件已存在外部写入的差异，则保留该差异，避免把 AI 的改动吞掉。
     */
    absorbEditorWrite(filePath, content) {
        const tracked = this.trackedChanges.get(filePath);
        if (tracked && tracked.writeSource && tracked.writeSource !== 'editor') {
            return false;
        }
        this.fileSnapshots.set(filePath, content);
        const hadTracked = !!tracked;
        this.deleteTrackedChange(filePath);
        this.writeSources.set(filePath, 'editor');
        this.lineChanges.delete(filePath);
        this.inlineViews.delete(filePath);
        this.markLineChangesUpdated(filePath);
        if (hadTracked) {
            this.resetChangeBlocksCaches();
            this.emitTrackChangesEvent({ removedFiles: [filePath], baselineChanged: true });
        }
        return true;
    }
    /**
     * 清理历史遗留的「编辑器」来源记录（切换到「只记录外部写入」时调用）。
     */
    pruneEditorOnlyChanges() {
        const removed = [];
        for (const [filePath, change] of Array.from(this.trackedChanges.entries())) {
            const source = change.writeSource ?? this.writeSources.get(filePath);
            if (source === 'editor') {
                this.fileSnapshots.set(filePath, change.currentContent);
                this.deleteTrackedChange(filePath);
                this.lineChanges.delete(filePath);
                this.inlineViews.delete(filePath);
                this.markLineChangesUpdated(filePath);
                removed.push(filePath);
            }
        }
        if (removed.length > 0) {
            this.resetChangeBlocksCaches();
            this.emitTrackChangesEvent({ removedFiles: removed, baselineChanged: true });
        }
        return removed.length;
    }
    /**
     * 统计当前跟踪的改动来源分布，供状态栏/树视图展示。
     */
    getWriteSourceStats() {
        let external = 0;
        let editor = 0;
        let mixed = 0;
        for (const change of this.trackedChanges.values()) {
            const source = change.writeSource ?? this.writeSources.get(change.filePath);
            if (source === 'external') {
                external++;
            }
            else if (source === 'mixed') {
                external++;
                mixed++;
            }
            else {
                editor++;
            }
        }
        return { total: this.trackedChanges.size, external, editor, mixed };
    }
    startRecording() {
        const removedFiles = Array.from(this.trackedChanges.keys());
        this.isRecording = true;
        this.fileSnapshots.clear();
        this.clearTrackedChanges();
        this.lineChanges.clear();
        this.resetChangeBlocksCaches();
        this.inlineViews.clear();
        this.pendingExternalChanges.clear();
        this.writeSources.clear();
        this.editorWriteTimes.clear();
        this.editorActivityTimes.clear();
        this.externalWriteTimes.clear();
        this.snapshotInitialized = false;
        this.baselineBuilding = true;
        this._onDidChangeBaselineState.fire('building');
        vscode.workspace.textDocuments.forEach(doc => {
            this.ensureSnapshotForDocument(doc);
        });
        this.startExternalWatchers();
        this.initializeWorkspaceSnapshots();
        this._onDidChangeRecordingState.fire(true);
        this.emitTrackChangesEvent({
            removedFiles,
            fullRefresh: true,
            baselineChanged: true
        });
    }
    stopRecording() {
        this.isRecording = false;
        this.baselineBuilding = false;
        this._onDidChangeBaselineState.fire('idle');
        this.clearExternalChangeTimers();
        this.clearDocumentChangeTimers();
        this.disposeFileWatchers();
        this.resetChangeBlocksCaches();
        this._onDidChangeRecordingState.fire(false);
        this.emitTrackChangesEvent({ fullRefresh: true });
    }
    clearDiffs() {
        const removedFiles = Array.from(this.trackedChanges.keys());
        this.clearTrackedChanges();
        this.lineChanges.clear();
        this.resetChangeBlocksCaches();
        this.inlineViews.clear();
        this.emitTrackChangesEvent({
            removedFiles,
            fullRefresh: true
        });
    }
    async resetBaselineToCurrentState() {
        if (!this.isRecording) {
            this.clearDiffs();
            return;
        }
        const removedFiles = Array.from(this.trackedChanges.keys());
        this.clearExternalChangeTimers();
        this.clearDocumentChangeTimers();
        this.fileSnapshots.clear();
        this.clearTrackedChanges();
        this.lineChanges.clear();
        this.resetChangeBlocksCaches();
        this.inlineViews.clear();
        this.pendingExternalChanges.clear();
        this.writeSources.clear();
        this.editorWriteTimes.clear();
        this.editorActivityTimes.clear();
        this.externalWriteTimes.clear();
        this.snapshotInitialized = false;
        this.baselineBuilding = true;
        this._onDidChangeBaselineState.fire('building');
        try {
            // Open editors may be ahead of on-disk state; use their in-memory text as baseline.
            vscode.workspace.textDocuments.forEach(doc => {
                this.ensureSnapshotForDocument(doc);
            });
            await this.initializeWorkspaceSnapshots();
        }
        catch (error) {
            console.error('Failed to reset baseline to current state:', error);
        }
        finally {
            // Ensure we never leave baseline-building state hanging after failures.
            if (this.isRecording && this.baselineBuilding) {
                this.snapshotInitialized = true;
                this.baselineBuilding = false;
                this._onDidChangeBaselineState.fire('ready');
            }
            this.emitTrackChangesEvent({
                removedFiles,
                fullRefresh: true,
                baselineChanged: true
            });
        }
    }
    async startExternalWatchers() {
        this.disposeFileWatchers();
        this.externalWatcherEnabled = false;
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            return;
        }
        try {
            await this.refreshIgnoreMatchers();
        }
        catch (error) {
            console.warn('Failed to build ignore rules for file watcher', error);
        }
        try {
            const patternGlob = '**/*';
            for (const folder of folders) {
                const createWatcher = (glob) => {
                    const pattern = new vscode.RelativePattern(folder, glob);
                    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
                    watcher.onDidChange(uri => this.onExternalFileChanged(uri));
                    watcher.onDidCreate(uri => this.onExternalFileCreated(uri));
                    watcher.onDidDelete(uri => this.onExternalFileDeleted(uri));
                    this.fileWatchers.push(watcher);
                };
                createWatcher(patternGlob);
            }
            this.externalWatcherEnabled = true;
        }
        catch (error) {
            this.externalWatcherEnabled = false;
            this.disposeFileWatchers();
            const message = error?.code === 'ENOSPC'
                ? '差异追踪：文件监听数量已达系统上限（ENOSPC），暂时只监听已打开的文件。'
                : '差异追踪：文件监听启动失败，暂时只监听已打开的文件。';
            vscode.window.showWarningMessage(message);
        }
    }
    disposeFileWatchers() {
        this.fileWatchers.forEach(w => w.dispose());
        this.fileWatchers = [];
    }
    clearExternalChangeTimers() {
        this.externalChangeTimers.forEach(timer => clearTimeout(timer));
        this.externalChangeTimers.clear();
    }
    clearDocumentChangeTimers() {
        this.documentChangeTimers.forEach(timer => clearTimeout(timer));
        this.documentChangeTimers.clear();
    }
    async refreshIgnoreMatchers() {
        this.ignoreMatchers.clear();
        this.ignoreResultCache.clear();
        const folders = vscode.workspace.workspaceFolders;
        if (!folders) {
            return;
        }
        for (const folder of folders) {
            const matcher = await this.buildIgnoreMatcher(folder);
            this.ignoreMatchers.set(folder.uri.fsPath, matcher);
        }
        this.pruneIgnoredTrackedChanges();
    }
    getDefaultExcludePatterns() {
        return [
            '**/.git/**',
            '**/.svn/**',
            '**/.hg/**',
            '**/node_modules/**',
            '**/out/**',
            '**/dist/**',
            '**/build/**',
            '**/coverage/**',
            '**/tmp/**'
        ];
    }
    getVsCodeExcludePatterns() {
        const config = vscode.workspace.getConfiguration();
        const watcherExclude = config.get('files.watcherExclude', {});
        const searchExclude = config.get('search.exclude', {});
        const filesExclude = config.get('files.exclude', {});
        const patterns = new Set();
        const addPatterns = (obj) => {
            Object.entries(obj).forEach(([pattern, enabled]) => {
                if (enabled) {
                    patterns.add(pattern);
                }
            });
        };
        addPatterns(watcherExclude);
        addPatterns(searchExclude);
        addPatterns(filesExclude);
        return Array.from(patterns);
    }
    getWatchExcludePatterns() {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const raw = config.get('watchExclude', []) ?? [];
        const ignoreRules = [];
        raw.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed) {
                return;
            }
            ignoreRules.push(trimmed);
        });
        return ignoreRules;
    }
    async buildIgnoreMatcher(folder) {
        const ig = (0, ignore_1.default)();
        const watchExcludes = this.getWatchExcludePatterns();
        const basePatterns = [
            ...this.getDefaultExcludePatterns(),
            ...this.getVsCodeExcludePatterns(),
            ...watchExcludes
        ];
        ig.add(basePatterns);
        const gitignoreFiles = await this.getCachedGitignoreFiles(folder);
        for (const uri of gitignoreFiles) {
            try {
                const content = await vscode.workspace.fs.readFile(uri);
                const text = new TextDecoder('utf-8').decode(content);
                const relPath = this.toPosixPath(path.relative(folder.uri.fsPath, uri.fsPath));
                const relDir = path.posix.dirname(relPath);
                const prefix = relDir === '.' ? '' : `${relDir}/`;
                this.addGitignorePatterns(ig, text, prefix);
            }
            catch {
                // ignore read errors
            }
        }
        const infoExcludePath = path.join(folder.uri.fsPath, '.git', 'info', 'exclude');
        if (fs.existsSync(infoExcludePath)) {
            try {
                const text = fs.readFileSync(infoExcludePath, 'utf8');
                this.addGitignorePatterns(ig, text, '');
            }
            catch {
                // ignore read errors
            }
        }
        return ig;
    }
    async getCachedGitignoreFiles(folder) {
        const folderPath = folder.uri.fsPath;
        const cached = this.gitignoreCache.get(folderPath);
        if (!cached) {
            return this.refreshGitignoreCache(folder);
        }
        const mtimeMap = cached.mtimeMap;
        for (const filePath of cached.files) {
            try {
                const stat = await vscode.workspace.fs.stat(vscode.Uri.file(filePath));
                const mtime = stat.mtime;
                if (mtimeMap.get(filePath) !== mtime) {
                    return this.refreshGitignoreCache(folder);
                }
            }
            catch {
                return this.refreshGitignoreCache(folder);
            }
        }
        return cached.files.map(filePath => vscode.Uri.file(filePath));
    }
    async refreshGitignoreCache(folder) {
        const gitignoreFiles = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/.gitignore'), new vscode.RelativePattern(folder, '**/.git/**'));
        const mtimeMap = new Map();
        const files = [];
        for (const uri of gitignoreFiles) {
            files.push(uri.fsPath);
            try {
                const stat = await vscode.workspace.fs.stat(uri);
                mtimeMap.set(uri.fsPath, stat.mtime);
            }
            catch {
                // ignore stat errors
            }
        }
        this.gitignoreCache.set(folder.uri.fsPath, { files, mtimeMap });
        return gitignoreFiles;
    }
    addGitignorePatterns(ig, content, prefix) {
        const lines = content.split(/\r?\n/);
        lines.forEach(line => {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) {
                return;
            }
            if (trimmed.startsWith('!')) {
                ig.add(`!${prefix}${trimmed.slice(1)}`);
            }
            else {
                ig.add(`${prefix}${trimmed}`);
            }
        });
    }
    toPosixPath(value) {
        return value.split(path.sep).join(path.posix.sep);
    }
    testIgnorePath(inputPath) {
        if (!inputPath || inputPath.trim().length === 0) {
            return { ignored: false, reason: '未提供路径' };
        }
        const normalizedInput = inputPath.trim();
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            return { ignored: false, reason: '未打开工作区文件夹' };
        }
        let targetFolder;
        let relPath = normalizedInput;
        if (path.isAbsolute(normalizedInput)) {
            const uri = vscode.Uri.file(normalizedInput);
            targetFolder = vscode.workspace.getWorkspaceFolder(uri);
            if (!targetFolder) {
                return { ignored: false, reason: '路径不在工作区内' };
            }
            relPath = this.toPosixPath(path.relative(targetFolder.uri.fsPath, normalizedInput));
        }
        else {
            targetFolder = folders[0];
            relPath = this.toPosixPath(relPath);
        }
        let matcher = this.ignoreMatchers.get(targetFolder.uri.fsPath);
        if (!matcher) {
            return { ignored: false, reason: '忽略规则尚未初始化' };
        }
        const ignored = matcher.ignores(relPath);
        const result = { ignored, reason: ignored ? '命中忽略规则' : '未命中任何忽略规则' };
        return result;
    }
    isPathIgnored(uri) {
        const folder = vscode.workspace.getWorkspaceFolder(uri);
        if (!folder) {
            return true;
        }
        const matcher = this.ignoreMatchers.get(folder.uri.fsPath);
        if (!matcher) {
            return false;
        }
        const relPath = this.toPosixPath(path.relative(folder.uri.fsPath, uri.fsPath));
        const cacheKey = `${folder.uri.fsPath}::${relPath}`;
        const cached = this.ignoreResultCache.get(cacheKey);
        if (cached !== undefined) {
            return cached;
        }
        const ignored = matcher.ignores(relPath);
        this.setIgnoreResultCache(cacheKey, ignored);
        return ignored;
    }
    pruneIgnoredTrackedChanges() {
        const removedFiles = [];
        for (const filePath of this.trackedChanges.keys()) {
            const uri = vscode.Uri.file(filePath);
            if (this.isPathIgnored(uri)) {
                this.deleteTrackedChange(filePath);
                this.lineChanges.delete(filePath);
                this.markLineChangesUpdated(filePath);
                this.inlineViews.delete(filePath);
                removedFiles.push(filePath);
            }
        }
        if (removedFiles.length > 0) {
            this.emitTrackChangesEvent({ removedFiles });
        }
    }
    async initializeWorkspaceSnapshots() {
        const folders = vscode.workspace.workspaceFolders;
        if (!folders || folders.length === 0) {
            this.snapshotInitialized = true;
            this.baselineBuilding = false;
            this._onDidChangeBaselineState.fire('ready');
            return;
        }
        await this.refreshIgnoreMatchers();
        for (const folder of folders) {
            if (!this.isRecording) {
                return;
            }
            const files = await vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*'), new vscode.RelativePattern(folder, '**/{node_modules,.git,out,dist,build,coverage,tmp}/**'));
            const candidates = files.filter(uri => {
                if (this.isPathIgnored(uri)) {
                    return false;
                }
                return !this.fileSnapshots.has(uri.fsPath);
            });
            const batchSize = 50;
            const readConcurrency = 8;
            for (let i = 0; i < candidates.length; i += batchSize) {
                if (!this.isRecording) {
                    return;
                }
                const batch = candidates.slice(i, i + batchSize);
                await this.runWithConcurrency(batch, readConcurrency, async (uri) => {
                    if (!this.isRecording) {
                        return;
                    }
                    if (this.fileSnapshots.has(uri.fsPath)) {
                        return;
                    }
                    const text = await this.readFileSnapshot(uri);
                    if (text === null) {
                        return;
                    }
                    this.fileSnapshots.set(uri.fsPath, text);
                });
                if (!this.isRecording) {
                    return;
                }
                await this.yieldToEventLoop();
            }
        }
        this.snapshotInitialized = true;
        if (this.isRecording && this.baselineBuilding) {
            this.baselineBuilding = false;
            this._onDidChangeBaselineState.fire('ready');
        }
        this.processPendingExternalChanges();
    }
    async readFileSnapshot(uri) {
        try {
            const stat = await vscode.workspace.fs.stat(uri);
            const maxSizeBytes = 5 * 1024 * 1024;
            if (stat.size > maxSizeBytes) {
                return null;
            }
            const content = await vscode.workspace.fs.readFile(uri);
            if (this.isLikelyBinaryContent(content)) {
                return null;
            }
            return new TextDecoder('utf-8').decode(content);
        }
        catch {
            return null;
        }
    }
    isLikelyBinaryContent(content) {
        if (content.length === 0) {
            return false;
        }
        const sampleSize = Math.min(content.length, 8192);
        let nonPrintableCount = 0;
        for (let i = 0; i < sampleSize; i++) {
            const byte = content[i];
            if (byte === 0x00) {
                return true;
            }
            const isAsciiControl = byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d;
            const isDel = byte === 0x7f;
            if (isAsciiControl || isDel) {
                nonPrintableCount++;
            }
        }
        return nonPrintableCount / sampleSize > 0.3;
    }
    async runWithConcurrency(items, limit, worker) {
        let index = 0;
        const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (index < items.length) {
                const current = items[index++];
                await worker(current);
            }
        });
        await Promise.all(workers);
    }
    async yieldToEventLoop() {
        await new Promise(resolve => setTimeout(resolve, 0));
    }
    async processPendingExternalChanges() {
        if (this.pendingExternalChanges.size === 0) {
            return;
        }
        const pending = Array.from(this.pendingExternalChanges);
        this.pendingExternalChanges.clear();
        for (const filePath of pending) {
            if (!this.isRecording) {
                return;
            }
            const uri = vscode.Uri.file(filePath);
            if (this.isPathIgnored(uri)) {
                continue;
            }
            await this.readFileAndUpdate(filePath, uri, 'external');
        }
    }
    async onExternalFileChanged(uri) {
        if (!this.isRecording || !this.externalWatcherEnabled) {
            return;
        }
        if (uri.scheme !== 'file') {
            return;
        }
        if (this.isPathIgnored(uri)) {
            return;
        }
        const filePath = uri.fsPath;
        const doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === filePath);
        if (doc && doc.isDirty) {
            return;
        }
        // 无论后续是否防抖合并，先打上「外部写入」时间戳，供文档变更事件判断来源
        this.externalWriteTimes.set(filePath, Date.now());
        if (!this.fileSnapshots.has(filePath) && !this.snapshotInitialized) {
            this.pendingExternalChanges.add(filePath);
            return;
        }
        const existingTimer = this.externalChangeTimers.get(filePath);
        if (existingTimer) {
            clearTimeout(existingTimer);
        }
        const timer = setTimeout(() => {
            this.externalChangeTimers.delete(filePath);
            if (!this.isRecording || !this.externalWatcherEnabled) {
                return;
            }
            if (this.isPathIgnored(uri)) {
                return;
            }
            this.readFileAndUpdate(filePath, uri, 'external').catch(() => undefined);
        }, 120);
        this.externalChangeTimers.set(filePath, timer);
    }
    onDocumentOpened(doc) {
        this.ensureSnapshotForDocument(doc);
    }
    async onExternalFileCreated(uri) {
        if (!this.isRecording || !this.externalWatcherEnabled) {
            return;
        }
        if (uri.scheme !== 'file') {
            return;
        }
        if (this.isPathIgnored(uri)) {
            return;
        }
        const filePath = uri.fsPath;
        // 版本管理操作（检出 / 拉取）新建的文件：并入基线，不当作「AI 新建」
        if (this.hasRecentVcsActivity(filePath)) {
            const vcsText = await this.readFileSnapshot(uri);
            if (vcsText !== null) {
                this.absorbVcsWrite(filePath, vcsText);
            }
            else {
                this.fileSnapshots.delete(filePath);
            }
            return;
        }
        const text = await this.readFileSnapshot(uri);
        if (text === null) {
            this.fileSnapshots.delete(filePath);
            return;
        }
        // 基线里没有这个文件 => 这是「外部新建」，即使内容为空也要记一条
        const knownAtBaseline = this.fileSnapshots.has(filePath);
        if (!knownAtBaseline) {
            this.fileSnapshots.set(filePath, '');
        }
        this.externalWriteTimes.set(filePath, Date.now());
        this.updateTrackedDiff(filePath, text, { source: 'external', created: !knownAtBaseline });
    }
    async onExternalFileDeleted(uri) {
        if (!this.isRecording || !this.externalWatcherEnabled) {
            return;
        }
        if (uri.scheme !== 'file') {
            return;
        }
        if (this.isPathIgnored(uri)) {
            return;
        }
        const filePath = uri.fsPath;
        // 版本管理操作删除的文件（切分支、更新到旧版本）：静默并入基线
        if (this.hasRecentVcsActivity(filePath)) {
            const hadTrackedChange = this.trackedChanges.has(filePath);
            this.vcsSuppressedCount++;
            this.fileSnapshots.delete(filePath);
            this.deleteTrackedChange(filePath);
            this.lineChanges.delete(filePath);
            this.markLineChangesUpdated(filePath);
            this.inlineViews.delete(filePath);
            if (hadTrackedChange) {
                this.emitTrackChangesEvent({ removedFiles: [filePath], baselineChanged: true });
            }
            return;
        }
        const tracked = this.trackedChanges.get(filePath);
        // 本次会话里新建、又被删掉的文件：净变化为零，直接从列表里移除
        if (tracked && tracked.changeType === 'added') {
            this.fileSnapshots.delete(filePath);
            this.deleteTrackedChange(filePath);
            this.lineChanges.delete(filePath);
            this.markLineChangesUpdated(filePath);
            this.inlineViews.delete(filePath);
            this.emitTrackChangesEvent({ removedFiles: [filePath] });
            return;
        }
        const originalContent = this.fileSnapshots.get(filePath);
        if (originalContent === undefined) {
            return;
        }
        this.externalWriteTimes.set(filePath, Date.now());
        this.updateTrackedDiff(filePath, '', { source: 'external', deleted: true });
    }
    async readFileAndUpdate(filePath, uri, source) {
        const text = await this.readFileSnapshot(uri);
        if (text !== null) {
            this.updateTrackedDiff(filePath, text, { source });
        }
        else {
            const hadTracked = this.trackedChanges.has(filePath);
            this.deleteTrackedChange(filePath);
            this.lineChanges.delete(filePath);
            this.markLineChangesUpdated(filePath);
            this.inlineViews.delete(filePath);
            if (hadTracked) {
                this.emitTrackChangesEvent({ removedFiles: [filePath] });
            }
        }
    }
    updateTrackedDiff(filePath, currentContent, options) {
        const resolvedSource = this.resolveWriteSource(filePath, options?.source);
        // 只记录外部写入：编辑器内的自有修改不产生差异，直接并入基线
        if (this.isOnlyExternalScope() && resolvedSource === 'editor' && this.absorbEditorWrite(filePath, currentContent)) {
            return;
        }
        // 版本管理操作（git checkout / svn update / hg update 等）整片写盘，不算外部改动
        if (resolvedSource !== 'editor' && this.hasRecentVcsActivity(filePath)) {
            this.absorbVcsWrite(filePath, currentContent);
            return;
        }
        const hadTrackedChange = this.trackedChanges.has(filePath);
        const hadLineChanges = this.lineChanges.has(filePath);
        const hadInlineView = this.inlineViews.has(filePath);
        let originalContent = this.fileSnapshots.get(filePath);
        if (originalContent === undefined) {
            // Fallback baseline for unknown files
            this.fileSnapshots.set(filePath, currentContent);
            return;
        }
        const originalModel = this.toTextLineModel(originalContent);
        const currentModel = this.toTextLineModel(currentContent);
        const sameLogicalLines = originalModel.lines.length === currentModel.lines.length &&
            originalModel.lines.every((line, index) => line === currentModel.lines[index]);
        // Ignore pure EOL-style / final-EOL toggles and track only logical line changes.
        // 例外：新建的空文件 / 删除的空文件仍然要留下一条记录，否则用户看不到发生过什么。
        const keepWhileEmpty = options?.created === true || options?.deleted === true;
        if (sameLogicalLines && !keepWhileEmpty) {
            this.deleteTrackedChange(filePath);
            this.lineChanges.delete(filePath);
            this.markLineChangesUpdated(filePath);
            this.inlineViews.delete(filePath);
            const shouldNotify = hadTrackedChange || hadLineChanges || hadInlineView;
            if (shouldNotify) {
                this.emitTrackChangesEvent({
                    removedFiles: [filePath],
                    baselineChanged: options?.baselineChanged ?? false
                });
            }
            return;
        }
        const normalizedOriginal = this.serializeTextModel({ ...originalModel, dominantEol: '\n' }, '\n');
        const normalizedCurrent = this.serializeTextModel({ ...currentModel, dominantEol: '\n' }, '\n');
        const changes = Diff.diffLines(normalizedOriginal, normalizedCurrent);
        // 兼容 Windows 的反斜杠路径，避免树视图里显示完整路径
        const fileName = path.basename(filePath);
        // 变更类型：新增 / 删除 / 修改，供变更树、状态栏和差异面板区分显示
        const changeType = this.resolveChangeType(originalContent, currentContent, options);
        const isDeleted = changeType === 'deleted';
        const isNew = changeType === 'added';
        this.setTrackedChange(filePath, {
            filePath,
            fileName,
            originalContent,
            currentContent,
            changeType,
            isNew,
            isDeleted,
            changes,
            writeSource: resolvedSource,
            timestamp: new Date()
        });
        this.calculateLineChanges(filePath);
        this.emitTrackChangesEvent({
            changedFiles: [filePath],
            baselineChanged: options?.baselineChanged ?? false
        });
    }
    async revertAllChanges() {
        const changes = Array.from(this.trackedChanges.values());
        let revertedCount = 0;
        for (const change of changes) {
            const restored = await this.revertSingleChange(change);
            if (restored) {
                revertedCount++;
            }
        }
        // Clear all tracked changes after reverting
        this.clearDiffs();
        return revertedCount;
    }
    async keepAllChanges() {
        const changes = Array.from(this.trackedChanges.values());
        if (changes.length === 0) {
            return 0;
        }
        let acceptedCount = 0;
        for (const change of changes) {
            const doc = vscode.workspace.textDocuments.find(textDoc => textDoc.uri.fsPath === change.filePath);
            const currentContent = doc?.getText() ?? change.currentContent;
            this.fileSnapshots.set(change.filePath, currentContent);
            acceptedCount++;
        }
        this.clearTrackedChanges();
        this.lineChanges.clear();
        this.resetChangeBlocksCaches();
        this.inlineViews.clear();
        this.emitTrackChangesEvent({
            removedFiles: changes.map(change => change.filePath),
            baselineChanged: true
        });
        return acceptedCount;
    }
    async revertFile(filePath) {
        const change = this.trackedChanges.get(filePath);
        if (!change) {
            return false;
        }
        const restored = await this.revertSingleChange(change);
        if (!restored) {
            return false;
        }
        this.deleteTrackedChange(filePath);
        this.lineChanges.delete(filePath);
        this.markLineChangesUpdated(filePath);
        this.inlineViews.delete(filePath);
        this.emitTrackChangesEvent({ removedFiles: [filePath] });
        return true;
    }
    /**
     * 撤销单条变更：新增文件直接删掉（而不是留一个空文件），删除文件则从快照写回。
     */
    async revertSingleChange(change) {
        if (change.changeType === 'added' && !change.originalContent) {
            return this.deleteFileForRevert(change.filePath);
        }
        return this.restoreFileToContent(change.filePath, change.originalContent);
    }
    async deleteFileForRevert(filePath) {
        const uri = vscode.Uri.file(filePath);
        try {
            await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: true });
            this.fileSnapshots.delete(filePath);
            return true;
        }
        catch {
            try {
                await vscode.workspace.fs.delete(uri, { recursive: false, useTrash: false });
                this.fileSnapshots.delete(filePath);
                return true;
            }
            catch (error) {
                console.error(`Failed to delete ${filePath} while reverting:`, error);
                return false;
            }
        }
    }
    async restoreFileToContent(filePath, content) {
        const uri = vscode.Uri.file(filePath);
        try {
            const doc = await vscode.workspace.openTextDocument(uri);
            const edit = new vscode.WorkspaceEdit();
            const fullRange = this.getFullDocumentRange(doc);
            edit.replace(uri, fullRange, content);
            const success = await vscode.workspace.applyEdit(edit);
            if (!success) {
                return false;
            }
            await doc.save();
            this.fileSnapshots.set(filePath, doc.getText());
            return true;
        }
        catch {
            // File may have been deleted. Recreate it from the snapshot content.
            try {
                await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(filePath)));
                await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
                this.fileSnapshots.set(filePath, content);
                return true;
            }
            catch (error) {
                console.error(`Failed to restore ${filePath}:`, error);
                return false;
            }
        }
    }
    getIsRecording() {
        return this.isRecording;
    }
    getBaselineState() {
        if (!this.isRecording) {
            return 'idle';
        }
        return this.baselineBuilding ? 'building' : 'ready';
    }
    getTrackedChanges() {
        if (this.trackedChangesCacheVersion !== this.trackedChangesVersion) {
            this.trackedChangesCache = Array.from(this.trackedChanges.values())
                .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
            this.trackedChangesCacheVersion = this.trackedChangesVersion;
        }
        return this.trackedChangesCache.slice();
    }
    getLineChanges(filePath) {
        return this.lineChanges.get(filePath);
    }
    getOriginalContent(filePath) {
        return this.fileSnapshots.get(filePath);
    }
    getInlineContent(filePath) {
        const view = this.ensureInlineView(filePath);
        if (!view) {
            return undefined;
        }
        return view.content;
    }
    getInlineView(filePath) {
        return this.ensureInlineView(filePath);
    }
    buildInlineViewFromContents(originalContent, currentContent) {
        return this.buildDiffViewFromContents(originalContent, currentContent).inlineView;
    }
    /**
     * Revert a specific change block to its original content
     */
    async revertBlock(filePath, blockRef) {
        const originalContent = this.fileSnapshots.get(filePath);
        if (originalContent === undefined) {
            return false;
        }
        const block = this.resolveBlock(filePath, blockRef);
        if (!block) {
            return false;
        }
        try {
            const uri = vscode.Uri.file(filePath);
            const doc = await vscode.workspace.openTextDocument(uri);
            const currentModel = this.toTextLineModel(doc.getText());
            const originalModel = this.toTextLineModel(originalContent);
            const nextLines = [...currentModel.lines];
            const startIdx = Math.max(0, block.startLine - 1);
            const deleteCount = Math.max(0, block.endLine - block.startLine + 1);
            if (block.type === 'added') {
                nextLines.splice(startIdx, deleteCount);
            }
            else if (block.type === 'modified') {
                const originalBlockLines = this.getOrderedOriginalLines(block);
                nextLines.splice(startIdx, deleteCount, ...originalBlockLines);
            }
            else if (block.type === 'deleted') {
                const deletedLines = this.getOrderedOriginalLines(block);
                nextLines.splice(startIdx, 0, ...deletedLines);
            }
            const nextHasFinalEol = this.blockTouchesEof(block, currentModel.lines.length, originalModel.lines.length)
                ? originalModel.hasFinalEol
                : currentModel.hasFinalEol;
            const nextText = this.serializeTextModel({
                lines: nextLines,
                hasFinalEol: nextHasFinalEol,
                dominantEol: currentModel.dominantEol
            }, currentModel.dominantEol);
            if (nextText === doc.getText()) {
                return true;
            }
            const edit = new vscode.WorkspaceEdit();
            const fullRange = this.getFullDocumentRange(doc);
            edit.replace(uri, fullRange, nextText);
            const success = await vscode.workspace.applyEdit(edit);
            if (!success) {
                return false;
            }
            // Refresh immediately so WebView/CodeLens state does not wait for debounced document-change events.
            this.updateTrackedDiff(filePath, nextText);
            return true;
        }
        catch (error) {
            console.error(`Failed to revert block in ${filePath}:`, error);
            return false;
        }
    }
    /**
     * Keep a specific change block (accept the changes)
     * Updates the snapshot so this block's changes become the new baseline
     */
    async keepBlock(filePath, blockRef) {
        const block = this.resolveBlock(filePath, blockRef);
        if (!block) {
            return false;
        }
        const originalContent = this.fileSnapshots.get(filePath);
        const doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === filePath);
        const currentText = doc?.getText() ?? this.trackedChanges.get(filePath)?.currentContent;
        if (originalContent === undefined || currentText === undefined) {
            return false;
        }
        const originalModel = this.toTextLineModel(originalContent);
        const currentModel = this.toTextLineModel(currentText);
        const originalLines = [...originalModel.lines];
        const currentLines = currentModel.lines;
        // Get current file's lines for this block (what we want to keep)
        const currentBlockLines = currentLines.slice(block.startLine - 1, block.endLine);
        // Find original line numbers affected by this block
        const originalLineNumbers = block.changes
            .map(c => c.originalLineNumber)
            .filter((n) => n !== undefined);
        if (block.type === 'deleted') {
            // Deleted block: remove lines from original (they don't exist in current)
            // Sort descending to avoid index shifting issues
            const sortedDesc = [...new Set(originalLineNumbers)].sort((a, b) => b - a);
            for (const origLineNum of sortedDesc) {
                const idx = origLineNum - 1;
                if (idx >= 0 && idx < originalLines.length) {
                    originalLines.splice(idx, 1);
                }
            }
        }
        else if (originalLineNumbers.length > 0) {
            // Modified or mixed block: replace original lines with current block lines
            const minOrig = Math.min(...originalLineNumbers);
            const maxOrig = Math.max(...originalLineNumbers);
            const origStartIdx = minOrig - 1;
            const deleteCount = maxOrig - minOrig + 1;
            originalLines.splice(origStartIdx, deleteCount, ...currentBlockLines);
        }
        else {
            // Pure addition (no original lines): insert at block position
            // Find the closest preceding unchanged line to determine insert position
            const insertIdx = Math.max(0, block.startLine - 1);
            originalLines.splice(insertIdx, 0, ...currentBlockLines);
        }
        // Update snapshot using current editor newline style while keeping logical accepted content.
        const keepHasFinalEol = this.blockTouchesEof(block, currentModel.lines.length, originalModel.lines.length)
            ? currentModel.hasFinalEol
            : originalModel.hasFinalEol;
        const newSnapshot = this.serializeTextModel({
            lines: originalLines,
            hasFinalEol: keepHasFinalEol,
            dominantEol: currentModel.dominantEol
        }, currentModel.dominantEol);
        this.fileSnapshots.set(filePath, newSnapshot);
        // Recompute diff against updated snapshot
        this.updateTrackedDiff(filePath, currentText, { baselineChanged: true });
        return true;
    }
    /**
     * Keep all changes in a file (accept all changes)
     * Updates the snapshot to match current document content
     */
    async keepAllChangesInFile(filePath) {
        const tracked = this.trackedChanges.get(filePath);
        // 已删除的文件 currentContent 就是空串，不能按「取不到内容」处理，否则「保留删除」会失败
        let currentContent = tracked ? tracked.currentContent : undefined;
        if (currentContent === undefined) {
            let doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === filePath);
            if (!doc) {
                try {
                    doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
                }
                catch {
                    return false;
                }
            }
            currentContent = doc.getText();
        }
        // Update snapshot to current content
        this.fileSnapshots.set(filePath, currentContent);
        // Clear tracked changes for this file
        this.deleteTrackedChange(filePath);
        this.lineChanges.delete(filePath);
        this.markLineChangesUpdated(filePath);
        this.inlineViews.delete(filePath);
        this.emitTrackChangesEvent({
            removedFiles: [filePath],
            baselineChanged: true
        });
        return true;
    }
    /**
     * Get change blocks for a file (used by CodeLens)
     */
    getChangeBlocks(filePath) {
        const currentVersion = this.lineChangesVersionByFile.get(filePath) ?? 0;
        const cached = this.changeBlocksCache.get(filePath);
        if (cached && cached.version === currentVersion) {
            return cached.blocks.slice();
        }
        const lineChanges = this.lineChanges.get(filePath);
        if (!lineChanges || lineChanges.length === 0) {
            const emptyBlocks = [];
            this.changeBlocksCache.set(filePath, { version: currentVersion, blocks: emptyBlocks });
            return [];
        }
        // Keep original order from diff computation; sorting by line number can break EOF deletions.
        const changes = lineChanges
            .filter(c => c.type !== 'unchanged');
        if (changes.length === 0) {
            const emptyBlocks = [];
            this.changeBlocksCache.set(filePath, { version: currentVersion, blocks: emptyBlocks });
            return [];
        }
        const shouldMerge = (prev, next) => {
            const prevSegment = prev.segmentId;
            const nextSegment = next.segmentId;
            if (prevSegment !== undefined && nextSegment !== undefined) {
                return prevSegment === nextSegment;
            }
            if (prevSegment !== undefined || nextSegment !== undefined) {
                return false;
            }
            return next.lineNumber <= prev.lineNumber + 1;
        };
        const groupedChanges = [];
        let currentGroup = [];
        for (const change of changes) {
            if (currentGroup.length === 0) {
                currentGroup = [change];
                continue;
            }
            const prev = currentGroup[currentGroup.length - 1];
            if (shouldMerge(prev, change)) {
                currentGroup.push(change);
            }
            else {
                groupedChanges.push(currentGroup);
                currentGroup = [change];
            }
        }
        if (currentGroup.length > 0) {
            groupedChanges.push(currentGroup);
        }
        const coalescedGroups = this.coalesceChangeGroups(groupedChanges);
        const idCounter = new Map();
        const blocks = coalescedGroups.map((group, index) => {
            const startLine = Math.min(...group.map(change => change.lineNumber));
            const endLine = Math.max(...group.map(change => change.lineNumber));
            const hasAdded = group.some(change => change.type === 'added');
            const hasDeleted = group.some(change => change.type === 'deleted');
            const hasModified = group.some(change => change.type === 'modified');
            const type = hasModified || (hasAdded && hasDeleted)
                ? 'modified'
                : (hasDeleted ? 'deleted' : 'added');
            const originalLineNumbers = group
                .map(change => change.originalLineNumber)
                .filter((n) => n !== undefined)
                .sort((a, b) => a - b);
            const originalStart = originalLineNumbers.length > 0 ? originalLineNumbers[0] : 0;
            const originalEnd = originalLineNumbers.length > 0 ? originalLineNumbers[originalLineNumbers.length - 1] : 0;
            const segmentIds = [...new Set(group
                    .map(change => change.segmentId)
                    .filter((segmentId) => segmentId !== undefined))].sort((a, b) => a - b);
            const segmentKey = segmentIds.length > 0 ? segmentIds.join(',') : '0';
            const key = `${type}:${startLine}:${endLine}:${originalStart}:${originalEnd}:${segmentKey}`;
            const seen = idCounter.get(key) ?? 0;
            idCounter.set(key, seen + 1);
            return {
                startLine,
                endLine,
                type,
                changes: group,
                blockId: `${filePath}::${key}:${seen + 1}`,
                blockIndex: index
            };
        });
        this.changeBlocksCache.set(filePath, { version: currentVersion, blocks });
        return blocks.slice();
    }
    coalesceChangeGroups(groups) {
        if (groups.length <= 1) {
            return groups;
        }
        const coalesced = [];
        for (const group of groups) {
            if (group.length === 0) {
                continue;
            }
            if (coalesced.length === 0) {
                coalesced.push([...group]);
                continue;
            }
            const previous = coalesced[coalesced.length - 1];
            if (this.isSameEditCluster(previous, group)) {
                previous.push(...group);
            }
            else {
                coalesced.push([...group]);
            }
        }
        return coalesced;
    }
    isSameEditCluster(prevGroup, nextGroup) {
        const prevSegments = new Set(prevGroup
            .map(change => change.segmentId)
            .filter((segmentId) => segmentId !== undefined));
        const nextSegments = new Set(nextGroup
            .map(change => change.segmentId)
            .filter((segmentId) => segmentId !== undefined));
        if (prevSegments.size > 0 && nextSegments.size > 0) {
            for (const segmentId of prevSegments) {
                if (nextSegments.has(segmentId)) {
                    return true;
                }
            }
        }
        const prevCurrentRange = this.getLineRange(prevGroup.map(change => change.lineNumber));
        const nextCurrentRange = this.getLineRange(nextGroup.map(change => change.lineNumber));
        const currentRangesTouch = this.areRangesAdjacentOrOverlapping(prevCurrentRange, nextCurrentRange);
        const combinedTypes = new Set([...prevGroup, ...nextGroup]
            .map(change => change.type)
            .filter(type => type !== 'unchanged'));
        if (currentRangesTouch && combinedTypes.size >= 2) {
            return true;
        }
        const oneSidePureBlankAdded = this.isPureBlankAddedGroup(prevGroup) || this.isPureBlankAddedGroup(nextGroup);
        if (!oneSidePureBlankAdded) {
            return false;
        }
        const otherGroup = this.isPureBlankAddedGroup(prevGroup) ? nextGroup : prevGroup;
        const hasModifiedOrDeleted = otherGroup.some(change => change.type === 'modified' || change.type === 'deleted');
        if (!hasModifiedOrDeleted) {
            return false;
        }
        const prevOriginalRange = this.getLineRange(prevGroup
            .map(change => change.originalLineNumber)
            .filter((line) => line !== undefined));
        const nextOriginalRange = this.getLineRange(nextGroup
            .map(change => change.originalLineNumber)
            .filter((line) => line !== undefined));
        const originalRangesTouch = this.areRangesAdjacentOrOverlapping(prevOriginalRange, nextOriginalRange);
        return currentRangesTouch || originalRangesTouch;
    }
    isPureBlankAddedGroup(group) {
        if (group.length === 0) {
            return false;
        }
        return group.every(change => change.type === 'added' && (change.newText ?? '').trim().length === 0);
    }
    getLineRange(lines) {
        if (lines.length === 0) {
            return undefined;
        }
        const positiveLines = lines.filter(line => Number.isFinite(line) && line > 0);
        if (positiveLines.length === 0) {
            return undefined;
        }
        return {
            start: Math.min(...positiveLines),
            end: Math.max(...positiveLines)
        };
    }
    areRangesAdjacentOrOverlapping(first, second) {
        if (!first || !second) {
            return false;
        }
        return second.start <= first.end + 1 && first.start <= second.end + 1;
    }
    resolveBlock(filePath, blockRef) {
        const blocks = this.getChangeBlocks(filePath);
        if (typeof blockRef === 'number') {
            if (blockRef < 0 || blockRef >= blocks.length) {
                return undefined;
            }
            return blocks[blockRef];
        }
        return blocks.find(block => block.blockId === blockRef);
    }
    onDocumentChanged(event) {
        if (!this.isRecording) {
            return;
        }
        const doc = event.document;
        if (doc.uri.scheme !== 'file') {
            return;
        }
        const filePath = doc.uri.fsPath;
        const uri = doc.uri;
        if (this.isPathIgnored(uri)) {
            return;
        }
        // 文档变脏 = 用户在编辑器里输入，记录下来用于区分「编辑器写入」与「外部写入」
        this.noteEditorActivity(doc);
        // For files without snapshot (not open when recording started),
        // capture the document's current content BEFORE this change as the baseline.
        // We do this immediately (before debounce) to avoid autosave overwriting
        // the on-disk content and erasing the true baseline.
        if (!this.fileSnapshots.has(filePath)) {
            // Defensive fallback: normal path should be covered by start/open snapshot capture.
            try {
                const originalContent = fs.readFileSync(filePath, 'utf8');
                this.fileSnapshots.set(filePath, originalContent);
            }
            catch (error) {
                // File doesn't exist on disk (truly new file), use empty
                this.fileSnapshots.set(filePath, '');
            }
        }
        const existingTimer = this.documentChangeTimers.get(filePath);
        if (existingTimer) {
            clearTimeout(existingTimer);
        }
        const timer = setTimeout(() => {
            this.documentChangeTimers.delete(filePath);
            if (!this.isRecording) {
                return;
            }
            this.processDocumentChange(doc);
        }, 120);
        this.documentChangeTimers.set(filePath, timer);
    }
    processDocumentChange(doc) {
        if (!this.isRecording) {
            return;
        }
        if (doc.uri.scheme !== 'file') {
            return;
        }
        const filePath = doc.uri.fsPath;
        const uri = doc.uri;
        if (this.isPathIgnored(uri)) {
            return;
        }
        const currentContent = doc.getText();
        // 文档不脏且没有编辑器保存记录时，内容变化只可能来自磁盘重载（外部写入）
        let source;
        if (doc.isDirty || this.hasRecentEditorWrite(filePath)) {
            source = 'editor';
        }
        else if (this.hasRecentExternalWrite(filePath)) {
            source = 'external';
        }
        else {
            source = 'editor';
        }
        this.updateTrackedDiff(filePath, currentContent, { source });
    }
    ensureInlineView(filePath) {
        const cached = this.inlineViews.get(filePath);
        if (cached) {
            return cached;
        }
        const view = this.buildDiffView(filePath);
        if (!view) {
            return undefined;
        }
        this.lineChanges.set(filePath, view.lineChanges);
        this.markLineChangesUpdated(filePath);
        this.inlineViews.set(filePath, view.inlineView);
        return view.inlineView;
    }
    getCurrentContent(filePath) {
        const tracked = this.trackedChanges.get(filePath);
        if (tracked) {
            return tracked.currentContent;
        }
        const doc = vscode.workspace.textDocuments.find(textDoc => textDoc.uri.fsPath === filePath);
        return doc?.getText();
    }
    ensureSnapshotForDocument(doc) {
        if (!this.isRecording) {
            return;
        }
        if (doc.uri.scheme !== 'file') {
            return;
        }
        const filePath = doc.uri.fsPath;
        if (this.fileSnapshots.has(filePath)) {
            return;
        }
        if (this.isPathIgnored(doc.uri)) {
            return;
        }
        this.fileSnapshots.set(filePath, doc.getText());
    }
    calculateLineChanges(filePath) {
        const view = this.buildDiffView(filePath);
        if (!view) {
            this.lineChanges.delete(filePath);
            this.markLineChangesUpdated(filePath);
            this.inlineViews.delete(filePath);
            return;
        }
        this.lineChanges.set(filePath, view.lineChanges);
        this.markLineChangesUpdated(filePath);
        this.inlineViews.set(filePath, view.inlineView);
    }
    buildDiffView(filePath) {
        const originalContent = this.fileSnapshots.get(filePath);
        const currentContent = this.getCurrentContent(filePath);
        if (originalContent === undefined || currentContent === undefined) {
            return undefined;
        }
        return this.buildDiffViewFromContents(originalContent, currentContent);
    }
    buildDiffViewFromContents(originalContent, currentContent) {
        const originalModel = this.toTextLineModel(originalContent);
        const currentModel = this.toTextLineModel(currentContent);
        return this.buildDiffViewFromLines(originalModel.lines, currentModel.lines, originalModel.hasFinalEol, currentModel.hasFinalEol);
    }
    buildDiffViewFromLines(originalLines, currentLines, originalHasFinalEol, currentHasFinalEol) {
        const originalNormalized = originalLines.map(line => this.normalizeLineForMatch(line));
        const currentNormalized = currentLines.map(line => this.normalizeLineForMatch(line));
        const diffResult = Diff.diffArrays(originalLines, currentLines);
        const lineChanges = [];
        const inlineLines = [];
        const inlineTypes = [];
        let originalIndex = 0;
        let currentIndex = 0;
        let originalLineNumber = 1;
        let currentLineNumber = 1;
        let lastMatchedCurrentLine = 0;
        let nextSegmentId = 1;
        let activeSegmentId;
        const pendingRemoved = [];
        const beginSegment = () => {
            if (activeSegmentId === undefined) {
                activeSegmentId = nextSegmentId++;
            }
            return activeSegmentId;
        };
        const closeSegment = () => {
            activeSegmentId = undefined;
        };
        const flushPendingRemoved = () => {
            if (pendingRemoved.length === 0) {
                return;
            }
            const segmentId = beginSegment();
            const anchorLine = lastMatchedCurrentLine;
            pendingRemoved.forEach(removed => {
                lineChanges.push({
                    lineNumber: currentLineNumber,
                    type: 'deleted',
                    originalLineNumber: removed.originalLineNumber,
                    oldText: removed.text,
                    anchorLineNumber: anchorLine,
                    segmentId
                });
                inlineLines.push(removed.text);
                inlineTypes.push('deleted');
            });
            pendingRemoved.length = 0;
        };
        for (const change of diffResult) {
            const length = change.value.length;
            if (length === 0) {
                continue;
            }
            if (change.removed) {
                for (let i = 0; i < length; i++) {
                    const oldLine = originalLines[originalIndex] ?? '';
                    pendingRemoved.push({
                        text: oldLine,
                        normalized: originalNormalized[originalIndex] ?? this.normalizeLineForMatch(oldLine),
                        originalLineNumber
                    });
                    originalIndex++;
                    originalLineNumber++;
                }
                continue;
            }
            if (change.added) {
                const segmentId = beginSegment();
                const addedLines = currentLines.slice(currentIndex, currentIndex + length);
                const addedNormalized = currentNormalized.slice(currentIndex, currentIndex + length);
                const pairing = this.pairLinesBySimilarity(pendingRemoved, addedLines, addedNormalized);
                pairing.pairedByAdded.forEach((deletedIndex, addedIndex) => {
                    const deleted = pendingRemoved[deletedIndex];
                    const nextLine = addedLines[addedIndex] ?? '';
                    lineChanges.push({
                        lineNumber: currentLineNumber + addedIndex,
                        type: 'modified',
                        originalLineNumber: deleted.originalLineNumber,
                        oldText: deleted.text,
                        newText: nextLine,
                        segmentId
                    });
                });
                const canSuppressBlankDeletes = pendingRemoved.length > 0 &&
                    pendingRemoved.every(removed => (removed.text ?? '').trim().length === 0) &&
                    pendingRemoved.length === addedLines.length;
                pairing.unpairedDeleted.forEach(index => {
                    const deleted = pendingRemoved[index];
                    const isBlankDeleted = (deleted?.text ?? '').trim().length === 0;
                    if (canSuppressBlankDeletes && isBlankDeleted) {
                        return;
                    }
                    lineChanges.push({
                        lineNumber: currentLineNumber,
                        type: 'deleted',
                        originalLineNumber: deleted.originalLineNumber,
                        oldText: deleted.text,
                        anchorLineNumber: lastMatchedCurrentLine,
                        segmentId
                    });
                });
                pairing.unpairedAdded.forEach(index => {
                    const addedLine = addedLines[index] ?? '';
                    lineChanges.push({
                        lineNumber: currentLineNumber + index,
                        type: 'added',
                        newText: addedLine,
                        segmentId
                    });
                });
                const inlineDeleted = canSuppressBlankDeletes
                    ? pendingRemoved.filter(removed => (removed.text ?? '').trim().length !== 0)
                    : pendingRemoved;
                inlineDeleted.forEach(removed => {
                    inlineLines.push(removed.text);
                    inlineTypes.push('deleted');
                });
                addedLines.forEach(line => {
                    inlineLines.push(line ?? '');
                    inlineTypes.push('added');
                });
                pendingRemoved.length = 0;
                currentIndex += length;
                currentLineNumber += length;
                continue;
            }
            flushPendingRemoved();
            closeSegment();
            for (let i = 0; i < length; i++) {
                const newLine = currentLines[currentIndex] ?? '';
                inlineLines.push(newLine);
                inlineTypes.push('unchanged');
                lineChanges.push({
                    lineNumber: currentLineNumber,
                    type: 'unchanged',
                    originalLineNumber
                });
                originalIndex++;
                currentIndex++;
                originalLineNumber++;
                lastMatchedCurrentLine = currentLineNumber;
                currentLineNumber++;
            }
        }
        flushPendingRemoved();
        closeSegment();
        // Track metadata so final-EOL-only edits do not create phantom blocks.
        if (originalHasFinalEol !== currentHasFinalEol && lineChanges.every(change => change.type === 'unchanged')) {
            lineChanges.length = 0;
            inlineLines.length = 0;
            inlineTypes.length = 0;
            for (let i = 0; i < currentLines.length; i++) {
                inlineLines.push(currentLines[i] ?? '');
                inlineTypes.push('unchanged');
                lineChanges.push({
                    lineNumber: i + 1,
                    type: 'unchanged',
                    originalLineNumber: i + 1
                });
            }
        }
        return {
            lineChanges,
            inlineView: {
                content: inlineLines.join('\n'),
                lineTypes: inlineTypes
            }
        };
    }
    pairLinesBySimilarity(deletedLines, addedLines, addedNormalized) {
        const pairedByAdded = new Map();
        const usedDeleted = new Set();
        const usedAdded = new Set();
        // Always pair by position first (up to the minimum count).
        // This treats adjacent deleted+added as "modified" rather than separate operations,
        // which matches user expectations for edits like "# TBD" -> "# TBD123".
        const minLen = Math.min(deletedLines.length, addedLines.length);
        for (let i = 0; i < minLen; i++) {
            pairedByAdded.set(i, i);
            usedDeleted.add(i);
            usedAdded.add(i);
        }
        // If counts differ, try to pair remaining lines by similarity to keep modified hunks compact.
        const similarityThreshold = 0.3;
        const maxOffset = 5;
        for (let i = 0; i < addedLines.length; i++) {
            if (usedAdded.has(i)) {
                continue;
            }
            let bestDeleted = -1;
            let bestSimilarity = 0;
            for (let j = 0; j < deletedLines.length; j++) {
                if (usedDeleted.has(j)) {
                    continue;
                }
                if (Math.abs(j - i) > maxOffset) {
                    continue;
                }
                const similarity = this.calculatePairSimilarity(deletedLines[j], addedLines[i], addedNormalized[i]);
                if (similarity > bestSimilarity) {
                    bestSimilarity = similarity;
                    bestDeleted = j;
                }
            }
            if (bestDeleted >= 0 && bestSimilarity >= similarityThreshold) {
                pairedByAdded.set(i, bestDeleted);
                usedDeleted.add(bestDeleted);
                usedAdded.add(i);
            }
        }
        // Remaining unpaired lines stay as pure deleted or pure added
        const unpairedDeleted = deletedLines
            .map((_, index) => index)
            .filter(index => !usedDeleted.has(index));
        const unpairedAdded = addedLines
            .map((_, index) => index)
            .filter(index => !usedAdded.has(index));
        return { pairedByAdded, unpairedDeleted, unpairedAdded };
    }
    calculatePairSimilarity(deleted, addedLine, addedNormalized) {
        if (deleted.normalized.length > 0 && deleted.normalized === addedNormalized) {
            return 1;
        }
        const rawSimilarity = this.calculateSetSimilarity(deleted.text, addedLine);
        const normalizedSimilarity = this.calculateSetSimilarity(deleted.normalized, addedNormalized);
        return Math.max(rawSimilarity, normalizedSimilarity);
    }
    calculateSetSimilarity(str1, str2) {
        const tokens1 = this.tokenizeForSimilarity(str1);
        const tokens2 = this.tokenizeForSimilarity(str2);
        if (tokens1.length === 0 && tokens2.length === 0) {
            return 1;
        }
        const counts1 = new Map();
        const counts2 = new Map();
        for (const token of tokens1) {
            counts1.set(token, (counts1.get(token) ?? 0) + 1);
        }
        for (const token of tokens2) {
            counts2.set(token, (counts2.get(token) ?? 0) + 1);
        }
        let overlapCount = 0;
        for (const [token, count1] of counts1.entries()) {
            const count2 = counts2.get(token) ?? 0;
            overlapCount += Math.min(count1, count2);
        }
        const totalCount = tokens1.length + tokens2.length;
        return totalCount > 0 ? (2 * overlapCount) / totalCount : 0;
    }
    tokenizeForSimilarity(input) {
        const normalized = (input ?? '').trim().replace(/\s+/g, ' ');
        if (!normalized) {
            return [];
        }
        const tokens = normalized.match(/[A-Za-z0-9_]+/g);
        if (tokens && tokens.length > 0) {
            return tokens;
        }
        const compact = normalized.replace(/\s+/g, '');
        return [...compact];
    }
    detectDominantEol(content) {
        const matches = content.match(/\r\n|\r|\n/g);
        if (!matches || matches.length === 0) {
            return '\n';
        }
        let lf = 0;
        let crlf = 0;
        let cr = 0;
        for (const token of matches) {
            if (token === '\r\n') {
                crlf++;
            }
            else if (token === '\r') {
                cr++;
            }
            else {
                lf++;
            }
        }
        if (crlf >= lf && crlf >= cr) {
            return '\r\n';
        }
        if (lf >= cr) {
            return '\n';
        }
        return '\r';
    }
    normalizeEol(content) {
        return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    }
    toTextLineModel(content) {
        const dominantEol = this.detectDominantEol(content);
        const normalized = this.normalizeEol(content);
        if (normalized.length === 0) {
            return { lines: [], hasFinalEol: false, dominantEol };
        }
        const hasFinalEol = normalized.endsWith('\n');
        const split = normalized.split('\n');
        const lines = hasFinalEol ? split.slice(0, -1) : split;
        return { lines, hasFinalEol, dominantEol };
    }
    serializeTextModel(model, preferredEol) {
        const eol = preferredEol ?? model.dominantEol;
        let value = model.lines.join(eol);
        if (model.hasFinalEol) {
            value += eol;
        }
        return value;
    }
    getOrderedOriginalLines(block) {
        const byOriginalLine = new Map();
        for (const change of block.changes) {
            if (change.originalLineNumber === undefined || change.oldText === undefined) {
                continue;
            }
            if (!byOriginalLine.has(change.originalLineNumber)) {
                byOriginalLine.set(change.originalLineNumber, change.oldText);
            }
        }
        if (byOriginalLine.size > 0) {
            return [...byOriginalLine.entries()]
                .sort((a, b) => a[0] - b[0])
                .map((entry) => entry[1]);
        }
        const fallback = [];
        for (const change of block.changes) {
            if (change.oldText !== undefined) {
                fallback.push(change.oldText);
            }
        }
        return fallback;
    }
    blockTouchesEof(block, currentLineCount, originalLineCount) {
        const touchesCurrent = currentLineCount === 0 || block.endLine >= currentLineCount;
        const maxOriginal = block.changes
            .map(change => change.originalLineNumber ?? 0)
            .reduce((max, value) => Math.max(max, value), 0);
        const touchesOriginal = maxOriginal > 0 && maxOriginal >= originalLineCount;
        return touchesCurrent || touchesOriginal;
    }
    getFullDocumentRange(doc) {
        if (doc.lineCount === 0) {
            return new vscode.Range(0, 0, 0, 0);
        }
        const firstLine = doc.lineAt(0);
        const lastLine = doc.lineAt(doc.lineCount - 1);
        const end = lastLine.rangeIncludingLineBreak.end;
        return new vscode.Range(firstLine.range.start, end);
    }
    /**
     * Patience Diff algorithm implementation.
     *
     * Unlike LCS-based diff, this algorithm:
     * 1. Finds unique lines (appearing exactly once in both old and new)
     * 2. Uses unique lines as anchors
     * 3. Falls back to positional diff (not LCS) when no unique lines exist
     *
     * This produces more intuitive diffs when similar code blocks exist nearby.
     */
    patienceDiff(oldLines, newLines) {
        return this.patienceDiffRecursive(oldLines, 0, oldLines.length, newLines, 0, newLines.length);
    }
    patienceDiffRecursive(oldLines, oldStart, oldEnd, newLines, newStart, newEnd) {
        // Base cases
        if (oldStart >= oldEnd && newStart >= newEnd) {
            return [];
        }
        if (oldStart >= oldEnd) {
            // All remaining new lines are additions
            return [{ value: newLines.slice(newStart, newEnd), added: true }];
        }
        if (newStart >= newEnd) {
            // All remaining old lines are deletions
            return [{ value: oldLines.slice(oldStart, oldEnd), removed: true }];
        }
        // Find unique lines and their positions
        const oldUniques = this.findUniqueLineIndices(oldLines, oldStart, oldEnd);
        const newUniques = this.findUniqueLineIndices(newLines, newStart, newEnd);
        // Find matching unique lines (anchors)
        const anchors = this.findAnchors(oldLines, oldUniques, newLines, newUniques);
        if (anchors.length === 0) {
            // No anchors: fall back to positional diff
            return this.positionalDiff(oldLines, oldStart, oldEnd, newLines, newStart, newEnd);
        }
        // Process blocks between anchors
        const result = [];
        let prevOldIdx = oldStart;
        let prevNewIdx = newStart;
        for (const [oldIdx, newIdx] of anchors) {
            // Recursively process content before this anchor
            const beforeDiff = this.patienceDiffRecursive(oldLines, prevOldIdx, oldIdx, newLines, prevNewIdx, newIdx);
            result.push(...beforeDiff);
            // Add the anchor line itself (unchanged)
            result.push({ value: [oldLines[oldIdx]] });
            prevOldIdx = oldIdx + 1;
            prevNewIdx = newIdx + 1;
        }
        // Process content after the last anchor
        const afterDiff = this.patienceDiffRecursive(oldLines, prevOldIdx, oldEnd, newLines, prevNewIdx, newEnd);
        result.push(...afterDiff);
        return this.mergeConsecutiveChanges(result);
    }
    /**
     * Find indices of lines that appear exactly once in the given range.
     */
    findUniqueLineIndices(lines, start, end) {
        const counts = new Map();
        for (let i = start; i < end; i++) {
            const line = lines[i];
            const existing = counts.get(line);
            if (existing) {
                existing.count++;
            }
            else {
                counts.set(line, { count: 1, index: i });
            }
        }
        const uniques = new Map();
        for (const [line, { count, index }] of counts) {
            if (count === 1) {
                uniques.set(line, index);
            }
        }
        return uniques;
    }
    /**
     * Find matching unique lines between old and new, maintaining order.
     * Uses LCS on the unique lines only to find the longest matching sequence.
     */
    findAnchors(oldLines, oldUniques, newLines, newUniques) {
        // Find common unique lines
        const commonUniques = [];
        for (const [line, oldIdx] of oldUniques) {
            const newIdx = newUniques.get(line);
            if (newIdx !== undefined) {
                commonUniques.push({ line, oldIdx, newIdx });
            }
        }
        if (commonUniques.length === 0) {
            return [];
        }
        // Sort by position in old file
        commonUniques.sort((a, b) => a.oldIdx - b.oldIdx);
        // Find LCS by new index (patience sorting)
        // This ensures we get the longest sequence of anchors that maintains order in both files
        const lcs = this.longestIncreasingSubsequence(commonUniques.map(u => u.newIdx));
        return lcs.map(i => [commonUniques[i].oldIdx, commonUniques[i].newIdx]);
    }
    /**
     * Find the longest increasing subsequence indices.
     * Used to find the best anchor chain that maintains order.
     */
    longestIncreasingSubsequence(nums) {
        if (nums.length === 0) {
            return [];
        }
        const n = nums.length;
        const dp = new Array(n).fill(1);
        const parent = new Array(n).fill(-1);
        for (let i = 1; i < n; i++) {
            for (let j = 0; j < i; j++) {
                if (nums[j] < nums[i] && dp[j] + 1 > dp[i]) {
                    dp[i] = dp[j] + 1;
                    parent[i] = j;
                }
            }
        }
        // Find the index with maximum length
        let maxLen = 0;
        let maxIdx = 0;
        for (let i = 0; i < n; i++) {
            if (dp[i] > maxLen) {
                maxLen = dp[i];
                maxIdx = i;
            }
        }
        // Reconstruct the sequence
        const result = [];
        let idx = maxIdx;
        while (idx !== -1) {
            result.push(idx);
            idx = parent[idx];
        }
        result.reverse();
        return result;
    }
    /**
     * Positional diff: matches lines by position, not by content similarity.
     * This is the key difference from LCS - it prevents cross-matching similar lines
     * from different code blocks.
     *
     * When block sizes differ, we first check if the content aligns at the start
     * or end (indicating simple deletion), before falling back to pure removed+added.
     */
    positionalDiff(oldLines, oldStart, oldEnd, newLines, newStart, newEnd) {
        const oldLen = oldEnd - oldStart;
        const newLen = newEnd - newStart;
        const result = [];
        // If one side is empty, return pure add or remove
        if (oldLen === 0 && newLen > 0) {
            return [{ value: newLines.slice(newStart, newEnd), added: true }];
        }
        if (newLen === 0 && oldLen > 0) {
            return [{ value: oldLines.slice(oldStart, oldEnd), removed: true }];
        }
        // Check if this is a deletion at the START (old ends match new)
        // i.e., new content is a suffix of old content
        if (oldLen > newLen) {
            const diff = oldLen - newLen;
            let suffixMatch = true;
            for (let i = 0; i < newLen; i++) {
                if (oldLines[oldStart + diff + i] !== newLines[newStart + i]) {
                    suffixMatch = false;
                    break;
                }
            }
            if (suffixMatch) {
                // Lines at start were deleted, rest unchanged
                result.push({ value: oldLines.slice(oldStart, oldStart + diff), removed: true });
                result.push({ value: oldLines.slice(oldStart + diff, oldEnd) });
                return result;
            }
        }
        // Check if this is a deletion at the END (old starts match new)
        // i.e., new content is a prefix of old content
        if (oldLen > newLen) {
            const diff = oldLen - newLen;
            let prefixMatch = true;
            for (let i = 0; i < newLen; i++) {
                if (oldLines[oldStart + i] !== newLines[newStart + i]) {
                    prefixMatch = false;
                    break;
                }
            }
            if (prefixMatch) {
                // Lines at end were deleted, start unchanged
                result.push({ value: oldLines.slice(oldStart, oldStart + newLen) });
                result.push({ value: oldLines.slice(oldStart + newLen, oldEnd), removed: true });
                return result;
            }
        }
        // Check if this is an addition at the START (new ends match old)
        if (newLen > oldLen) {
            const diff = newLen - oldLen;
            let suffixMatch = true;
            for (let i = 0; i < oldLen; i++) {
                if (newLines[newStart + diff + i] !== oldLines[oldStart + i]) {
                    suffixMatch = false;
                    break;
                }
            }
            if (suffixMatch) {
                result.push({ value: newLines.slice(newStart, newStart + diff), added: true });
                result.push({ value: newLines.slice(newStart + diff, newEnd) });
                return result;
            }
        }
        // Check if this is an addition at the END (new starts match old)
        if (newLen > oldLen) {
            const diff = newLen - oldLen;
            let prefixMatch = true;
            for (let i = 0; i < oldLen; i++) {
                if (newLines[newStart + i] !== oldLines[oldStart + i]) {
                    prefixMatch = false;
                    break;
                }
            }
            if (prefixMatch) {
                result.push({ value: newLines.slice(newStart, newStart + oldLen) });
                result.push({ value: newLines.slice(newStart + oldLen, newEnd), added: true });
                return result;
            }
        }
        // No simple prefix/suffix match - fall back to finding leading/trailing unchanged
        const minLen = Math.min(oldLen, newLen);
        let leadingUnchanged = 0;
        while (leadingUnchanged < minLen &&
            oldLines[oldStart + leadingUnchanged] === newLines[newStart + leadingUnchanged]) {
            leadingUnchanged++;
        }
        if (leadingUnchanged > 0) {
            result.push({ value: oldLines.slice(oldStart, oldStart + leadingUnchanged) });
        }
        let trailingUnchanged = 0;
        while (trailingUnchanged < minLen - leadingUnchanged &&
            oldLines[oldEnd - 1 - trailingUnchanged] === newLines[newEnd - 1 - trailingUnchanged]) {
            trailingUnchanged++;
        }
        const oldMiddleStart = oldStart + leadingUnchanged;
        const oldMiddleEnd = oldEnd - trailingUnchanged;
        const newMiddleStart = newStart + leadingUnchanged;
        const newMiddleEnd = newEnd - trailingUnchanged;
        if (oldMiddleStart < oldMiddleEnd) {
            result.push({ value: oldLines.slice(oldMiddleStart, oldMiddleEnd), removed: true });
        }
        if (newMiddleStart < newMiddleEnd) {
            result.push({ value: newLines.slice(newMiddleStart, newMiddleEnd), added: true });
        }
        if (trailingUnchanged > 0) {
            result.push({ value: oldLines.slice(oldEnd - trailingUnchanged, oldEnd) });
        }
        return result;
    }
    /**
     * Merge consecutive changes of the same type for cleaner output.
     */
    mergeConsecutiveChanges(changes) {
        if (changes.length === 0) {
            return [];
        }
        const result = [];
        for (const change of changes) {
            if (change.value.length === 0) {
                continue;
            }
            const last = result[result.length - 1];
            if (last &&
                last.added === change.added &&
                last.removed === change.removed) {
                last.value.push(...change.value);
            }
            else {
                result.push({ ...change, value: [...change.value] });
            }
        }
        return result;
    }
    normalizeLineForMatch(input) {
        let value = (input ?? '').trim();
        value = value.replace(/^\/\/\s?/, '');
        value = value.replace(/^#\s?/, '');
        value = value.replace(/^--\s?/, '');
        value = value.replace(/^\/\*\s?/, '');
        value = value.replace(/\*\/\s?$/, '');
        value = value.replace(/\s+/g, ' ');
        return value.trim();
    }
    setTrackedChange(filePath, diff) {
        this.trackedChanges.set(filePath, diff);
        this.markTrackedChangesDirty();
    }
    deleteTrackedChange(filePath) {
        if (this.trackedChanges.delete(filePath)) {
            this.writeSources.delete(filePath);
            this.markTrackedChangesDirty();
        }
    }
    clearTrackedChanges() {
        if (this.trackedChanges.size === 0) {
            return;
        }
        this.trackedChanges.clear();
        this.writeSources.clear();
        this.markTrackedChangesDirty();
    }
    markTrackedChangesDirty() {
        this.trackedChangesVersion++;
    }
    bumpLineChangesVersion(filePath) {
        const current = this.lineChangesVersionByFile.get(filePath) ?? 0;
        const next = current + 1;
        this.lineChangesVersionByFile.set(filePath, next);
        return next;
    }
    invalidateChangeBlocksCache(filePath) {
        this.changeBlocksCache.delete(filePath);
    }
    resetChangeBlocksCaches() {
        this.changeBlocksCache.clear();
        this.lineChangesVersionByFile.clear();
    }
    markLineChangesUpdated(filePath) {
        this.bumpLineChangesVersion(filePath);
        this.invalidateChangeBlocksCache(filePath);
    }
    emitTrackChangesEvent(event) {
        const normalizeFiles = (files) => {
            if (!files || files.length === 0) {
                return [];
            }
            return [...new Set(files)];
        };
        this._onDidTrackChanges.fire({
            changedFiles: normalizeFiles(event.changedFiles),
            removedFiles: normalizeFiles(event.removedFiles),
            fullRefresh: event.fullRefresh === true,
            baselineChanged: event.baselineChanged === true
        });
    }
    setIgnoreResultCache(cacheKey, ignored) {
        this.ignoreResultCache.set(cacheKey, ignored);
        if (this.ignoreResultCache.size <= this.ignoreResultCacheMaxEntries) {
            return;
        }
        const oldestKey = this.ignoreResultCache.keys().next().value;
        if (oldestKey !== undefined) {
            this.ignoreResultCache.delete(oldestKey);
        }
    }
    dispose() {
        this.clearExternalChangeTimers();
        this.clearDocumentChangeTimers();
        this.disposeFileWatchers();
        this.disposables.forEach(d => d.dispose());
        this._onDidChangeRecordingState.dispose();
        this._onDidTrackChanges.dispose();
        this._onDidChangeBaselineState.dispose();
    }
}
exports.DiffTracker = DiffTracker;
//# sourceMappingURL=diffTracker.js.map