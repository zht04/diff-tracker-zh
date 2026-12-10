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
exports.DiffTreeDataProvider = void 0;
const vscode = __importStar(require("vscode"));
const path = __importStar(require("path"));
class DiffTreeDataProvider {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    }
    refresh() {
        this._onDidChangeTreeData.fire();
    }
    getTreeItem(element) {
        return element;
    }
    getChildren(element) {
        const items = [];
        // Root level - show files
        if (!element) {
            const config = vscode.workspace.getConfiguration('diffTracker');
            const externalOnly = config.get('externalOnly', false);
            const allChanges = this.diffTracker.getTrackedChanges();
            const changes = externalOnly
                ? allChanges.filter(change => change.writeSource === 'external' || change.writeSource === 'mixed')
                : allChanges;
            items.push(this.createRecordingItem());
            if (externalOnly) {
                const filterItem = new TreeItem('仅显示外部写入', vscode.TreeItemCollapsibleState.None);
                filterItem.description = `${changes.length}/${allChanges.length}`;
                filterItem.iconPath = new vscode.ThemeIcon('filter');
                filterItem.tooltip = '当前只显示外部工具（如 AI）写入的变更，点击可切换为显示全部';
                filterItem.command = {
                    command: 'diffTracker.toggleExternalOnly',
                    title: '切换筛选：只看外部写入'
                };
                items.push(filterItem);
            }
            if (changes.length === 0) {
                if (externalOnly && allChanges.length > 0) {
                    const emptyItem = new TreeItem('暂无外部写入的变更', vscode.TreeItemCollapsibleState.None);
                    emptyItem.description = '关闭「只显示外部写入」可查看全部';
                    emptyItem.iconPath = new vscode.ThemeIcon('info');
                    return Promise.resolve([...items, emptyItem]);
                }
                const onlyExternal = typeof this.diffTracker.isOnlyExternalScope === 'function'
                    ? this.diffTracker.isOnlyExternalScope()
                    : false;
                const emptyItem = new TreeItem(onlyExternal ? '暂无外部写入的变更' : '暂无跟踪的变更', vscode.TreeItemCollapsibleState.None);
                emptyItem.description = !this.diffTracker.getIsRecording()
                    ? '开始记录以跟踪变更'
                    : (onlyExternal ? '等待外部工具（如 AI）写入…' : '随便改点代码…');
                return Promise.resolve([...items, emptyItem]);
            }
            const revertButton = new TreeItem('撤销全部更改', vscode.TreeItemCollapsibleState.None);
            revertButton.command = {
                command: 'diffTracker.revertAllChanges',
                title: '撤销全部更改'
            };
            revertButton.iconPath = new vscode.ThemeIcon('discard');
            revertButton.tooltip = `将全部 ${changes.length} 个文件恢复为原始状态（新增的文件会被删除）`;
            revertButton.description = this.describeChanges(changes);
            items.push(revertButton);
            const keepButton = new TreeItem('接受全部更改', vscode.TreeItemCollapsibleState.None);
            keepButton.command = {
                command: 'diffTracker.keepAllChanges',
                title: '接受全部更改'
            };
            keepButton.iconPath = new vscode.ThemeIcon('check');
            keepButton.tooltip = `将全部 ${changes.length} 个文件接受为新基线`;
            keepButton.description = this.describeChanges(changes);
            items.push(keepButton);
            const actionsHeader = new TreeItem('操作', vscode.TreeItemCollapsibleState.None);
            actionsHeader.tooltip = '操作快捷入口';
            actionsHeader.iconPath = new vscode.ThemeIcon('tools');
            actionsHeader.description = '';
            items.push(actionsHeader);
            const rootNode = {
                name: '',
                childrenDirs: new Map(),
                files: []
            };
            for (const change of changes) {
                const relativePath = this.toWorkspaceRelative(change.filePath);
                this.insertFileIntoTree(rootNode, relativePath, change);
            }
            items.push(...this.buildTreeItemsFromNode(rootNode, true));
        }
        else if (element.children) {
            return Promise.resolve(element.children);
        }
        return Promise.resolve(items);
    }
    createRecordingItem() {
        const state = this.diffTracker.getBaselineState();
        if (state === 'idle') {
            const item = new TreeItem('开始记录', vscode.TreeItemCollapsibleState.None);
            item.command = {
                command: 'diffTracker.startRecording',
                title: '开始记录'
            };
            item.iconPath = new vscode.ThemeIcon('record');
            item.tooltip = '开始跟踪文件变更';
            return item;
        }
        const item = new TreeItem('记录中', vscode.TreeItemCollapsibleState.None);
        item.command = {
            command: 'diffTracker.stopRecording',
            title: '停止记录'
        };
        item.iconPath = state === 'building'
            ? new vscode.ThemeIcon('sync~spin')
            : new vscode.ThemeIcon('circle-filled');
        item.description = state === 'building' ? '启动中…' : '开启';
        item.tooltip = state === 'building'
            ? '已开始记录，正在初始化基线…'
            : '正在记录中，点击可停止记录。';
        return item;
    }
    createFileItem(fileDiff) {
        const typeInfo = this.getChangeTypeInfo(fileDiff);
        const displayName = typeInfo.suffix ? `${fileDiff.fileName} ${typeInfo.suffix}` : fileDiff.fileName;
        const item = new TreeItem(displayName, vscode.TreeItemCollapsibleState.None);
        item.filePath = fileDiff.filePath;
        item.isDeleted = fileDiff.isDeleted;
        item.changeType = typeInfo.type;
        item.resourceUri = vscode.Uri.file(fileDiff.filePath);
        // 图标用三套形状 + 颜色区分：新增（绿 +）/ 删除（红 -）/ 修改（蓝 ~）
        item.iconPath = new vscode.ThemeIcon(typeInfo.icon, new vscode.ThemeColor(typeInfo.color));
        const showWriteSource = vscode.workspace.getConfiguration('diffTracker').get('showWriteSource', true);
        const sourceLabel = showWriteSource ? this.getWriteSourceLabel(fileDiff.writeSource) : '';
        const tooltipLines = [fileDiff.filePath];
        if (typeInfo.tooltip) {
            tooltipLines.push(typeInfo.tooltip);
        }
        const descriptionParts = [];
        if (sourceLabel) {
            descriptionParts.push(sourceLabel);
            tooltipLines.push(`改动来源：${this.getWriteSourceTooltip(fileDiff.writeSource)}`);
        }
        if (descriptionParts.length > 0) {
            item.description = descriptionParts.join(' · ');
        }
        item.tooltip = tooltipLines.join('\n');
        // Open with configured default mode
        item.command = {
            command: 'diffTracker.openDiffDefault',
            title: '打开差异',
            arguments: [item]
        };
        // Add side-by-side button in context menu
        item.contextValue = 'changedFile';
        return item;
    }
    /**
     * 变更类型展示信息。老版本的记录没有 changeType 字段，这里按内容兜底判断。
     */
    /**
     * 「N 个文件」+ 新增/删除拆分，挂在批量操作按钮右侧。
     */
    describeChanges(changes) {
        const added = changes.filter(change => {
            const type = change.changeType ?? (change.isDeleted ? 'deleted' : (change.isNew ? 'added' : 'modified'));
            return type === 'added';
        }).length;
        const deleted = changes.filter(change => {
            const type = change.changeType ?? (change.isDeleted ? 'deleted' : (change.isNew ? 'added' : 'modified'));
            return type === 'deleted';
        }).length;
        const parts = [`${changes.length} 个文件`];
        if (added > 0) {
            parts.push(`新增 ${added}`);
        }
        if (deleted > 0) {
            parts.push(`删除 ${deleted}`);
        }
        return parts.join(' · ');
    }
    getChangeTypeInfo(fileDiff) {
        const type = fileDiff.changeType ?? (fileDiff.isDeleted ? 'deleted' : (fileDiff.isNew ? 'added' : 'modified'));
        switch (type) {
            case 'added':
                return {
                    type: 'added',
                    suffix: '[新增]',
                    badge: '新增',
                    icon: 'diff-added',
                    color: 'gitDecoration.addedResourceForeground',
                    tooltip: '新增文件：基线里没有这个文件，整份内容都是后来加的（点「撤销」会删除该文件）'
                };
            case 'deleted':
                return {
                    type: 'deleted',
                    suffix: '[已删除]',
                    badge: '已删除',
                    icon: 'diff-removed',
                    color: 'gitDecoration.deletedResourceForeground',
                    tooltip: '已从磁盘删除（点「撤销」会按基线内容把文件写回来）'
                };
            default:
                return {
                    type: 'modified',
                    suffix: '',
                    badge: '',
                    icon: 'diff-modified',
                    color: 'gitDecoration.modifiedResourceForeground',
                    tooltip: ''
                };
        }
    }
    getWriteSourceLabel(source) {
        switch (source) {
            case 'external':
                return '外部写入';
            case 'mixed':
                return '编辑器+外部';
            case 'editor':
                return '编辑器';
            default:
                return '';
        }
    }
    getWriteSourceTooltip(source) {
        switch (source) {
            case 'external':
                return '磁盘被其他程序写入（例如 AI 编程工具改的文件）';
            case 'mixed':
                return '既有编辑器内的改动，也有外部程序写入';
            case 'editor':
                return '在编辑器内修改或保存';
            default:
                return '未知';
        }
    }
    toWorkspaceRelative(filePath) {
        const uri = vscode.Uri.file(filePath);
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
        if (!workspaceFolder) {
            return path.basename(filePath);
        }
        const relativePath = path.relative(workspaceFolder.uri.fsPath, filePath);
        const normalizedRelative = relativePath.split(path.sep).join('/');
        // Avoid collisions across workspace folders in multi-root workspaces.
        const workspaceFolders = vscode.workspace.workspaceFolders ?? [];
        if (workspaceFolders.length > 1) {
            return `${workspaceFolder.name}/${normalizedRelative}`;
        }
        return normalizedRelative;
    }
    insertFileIntoTree(rootNode, relativePath, fileDiff) {
        const normalized = relativePath.replace(/\\/g, '/');
        const parts = normalized.split('/').filter(Boolean);
        if (parts.length === 0) {
            rootNode.files.push(fileDiff);
            return;
        }
        let current = rootNode;
        for (let i = 0; i < parts.length - 1; i++) {
            const dirName = parts[i];
            let next = current.childrenDirs.get(dirName);
            if (!next) {
                next = {
                    name: dirName,
                    childrenDirs: new Map(),
                    files: []
                };
                current.childrenDirs.set(dirName, next);
            }
            current = next;
        }
        current.files.push(fileDiff);
    }
    buildTreeItemsFromNode(node, isRoot = false) {
        const items = [];
        const sortedDirNames = [...node.childrenDirs.keys()].sort((a, b) => a.localeCompare(b));
        for (const dirName of sortedDirNames) {
            const childNode = node.childrenDirs.get(dirName);
            if (!childNode) {
                continue;
            }
            const dirItem = new TreeItem(childNode.name, vscode.TreeItemCollapsibleState.Expanded);
            dirItem.iconPath = new vscode.ThemeIcon('folder');
            dirItem.children = this.buildTreeItemsFromNode(childNode);
            dirItem.description = `${this.countFilesInNode(childNode)} 个文件`;
            items.push(dirItem);
        }
        const sortedFiles = [...node.files].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.filePath.localeCompare(b.filePath));
        for (const file of sortedFiles) {
            items.push(this.createFileItem(file));
        }
        if (isRoot) {
            return items;
        }
        return items;
    }
    countFilesInNode(node) {
        let count = node.files.length;
        for (const childNode of node.childrenDirs.values()) {
            count += this.countFilesInNode(childNode);
        }
        return count;
    }
    dispose() {
        this._onDidChangeTreeData.dispose();
    }
}
exports.DiffTreeDataProvider = DiffTreeDataProvider;
class TreeItem extends vscode.TreeItem {
    constructor(label, collapsibleState) {
        super(label, collapsibleState);
        this.label = label;
        this.collapsibleState = collapsibleState;
    }
}
//# sourceMappingURL=diffTreeView.js.map