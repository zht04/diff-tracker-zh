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
exports.SettingsTreeDataProvider = void 0;
const vscode = __importStar(require("vscode"));
/**
 * Tree item for a setting toggle
 */
class SettingItem extends vscode.TreeItem {
    constructor(settingKey, label, isEnabled) {
        super(label, vscode.TreeItemCollapsibleState.None);
        this.settingKey = settingKey;
        this.label = label;
        this.isEnabled = isEnabled;
        // Use checkbox-style icons
        this.iconPath = new vscode.ThemeIcon(isEnabled ? 'check' : 'circle-large-outline');
        this.description = isEnabled ? '开启' : '关闭';
        this.contextValue = 'settingItem';
        this.command = {
            command: 'diffTracker.toggleSetting',
            title: '切换设置',
            arguments: [settingKey]
        };
        this.tooltip = `点击${isEnabled ? '关闭' : '开启'}`;
    }
}
/**
 * Tree item for a setting group
 */
class SettingGroupItem extends vscode.TreeItem {
    constructor(label) {
        super(label, vscode.TreeItemCollapsibleState.Expanded);
        this.label = label;
        this.iconPath = new vscode.ThemeIcon('settings');
        this.contextValue = 'settingGroup';
    }
}
/**
 * Tree item for an action entry
 */
class SettingActionItem extends vscode.TreeItem {
    constructor(label, command, iconId) {
        super(label, vscode.TreeItemCollapsibleState.None);
        this.label = label;
        this.iconPath = new vscode.ThemeIcon(iconId);
        this.command = command;
        this.contextValue = 'settingAction';
    }
}
/**
 * Provides the settings tree view in the sidebar
 */
class SettingsTreeDataProvider {
    constructor() {
        this._onDidChangeTreeData = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._onDidChangeTreeData.event;
        this.settings = [
            {
                id: 'display',
                label: '显示',
                items: [
                    { key: 'showDeletedLinesBadge', label: '删除行徽标' },
                    { key: 'showCodeLens', label: 'CodeLens 操作' },
                    { key: 'showWriteSource', label: '改动来源标记' }
                ]
            },
            {
                id: 'highlight',
                label: '高亮',
                items: [
                    { key: 'highlightAddedLines', label: '新增行' },
                    { key: 'highlightModifiedLines', label: '修改行' },
                    { key: 'highlightWordChanges', label: '单词级改动' }
                ]
            },
            {
                id: 'recording',
                label: '记录',
                items: [
                    { key: 'ignoreVcsOperations', label: '忽略版本管理操作（git/svn）' }
                ]
            },
            {
                id: 'tools',
                label: '工具',
                items: [
                    { key: 'externalOnly', label: '列表筛选：只看外部写入' }
                ]
            }
        ];
        // Refresh when settings change
        this.configurationChangeDisposable = vscode.workspace.onDidChangeConfiguration(e => {
            if (e.affectsConfiguration('diffTracker')) {
                this.refresh();
            }
        });
    }
    refresh() {
        this._onDidChangeTreeData.fire(undefined);
    }
    getTreeItem(element) {
        return element;
    }
    getChildren(element) {
        const config = vscode.workspace.getConfiguration('diffTracker');
        if (!element) {
            return this.settings.map(group => new SettingGroupItem(group.label));
        }
        const group = this.settings.find(g => g.label === element.label);
        if (!group) {
            return [];
        }
        if (group.id === 'tools') {
            const modeLabel = config.get('recordingMode', 'auto') === 'manual' ? '手动' : '自动';
            const scopeLabel = config.get('recordScope', 'external') === 'all' ? '全部改动' : '仅外部写入';
            return [
                new SettingActionItem(`记录模式：${modeLabel}`, {
                    command: 'diffTracker.selectRecordingMode',
                    title: '选择记录模式'
                }, 'record'),
                new SettingActionItem(`记录范围：${scopeLabel}`, {
                    command: 'diffTracker.selectRecordScope',
                    title: '选择记录范围'
                }, 'eye'),
                new SettingActionItem('编辑监听忽略规则', {
                    command: 'diffTracker.editWatchExcludes',
                    title: '编辑监听忽略规则'
                }, 'filter'),
                ...group.items.map(setting => {
                    const value = config.get(setting.key, false);
                    return new SettingItem(setting.key, setting.label, value);
                })
            ];
        }
        if (group.id === 'display') {
            const defaultOpenMode = config.get('defaultOpenMode', 'webview');
            const modeLabelMap = {
                webview: '网页视图',
                inline: '内联（只读）',
                sideBySide: '左右对照',
                original: '原始文件',
                splitOriginalWebview: '分屏：原始文件 | 网页视图'
            };
            const modeLabel = modeLabelMap[defaultOpenMode] ?? '网页视图';
            return [
                new SettingActionItem(`默认打开方式：${modeLabel}`, {
                    command: 'diffTracker.selectDefaultOpenMode',
                    title: '选择默认打开方式'
                }, 'preview'),
                ...group.items.map(setting => {
                    const value = config.get(setting.key, true);
                    return new SettingItem(setting.key, setting.label, value);
                })
            ];
        }
        return group.items.map(setting => {
            const value = config.get(setting.key, true);
            return new SettingItem(setting.key, setting.label, value);
        });
    }
    /**
     * Toggle a setting
     */
    async toggleSetting(settingKey) {
        const config = vscode.workspace.getConfiguration('diffTracker');
        const currentValue = config.get(settingKey, true);
        await config.update(settingKey, !currentValue, vscode.ConfigurationTarget.Global);
        this.refresh();
    }
    dispose() {
        this.configurationChangeDisposable.dispose();
        this._onDidChangeTreeData.dispose();
    }
}
exports.SettingsTreeDataProvider = SettingsTreeDataProvider;
//# sourceMappingURL=settingsTreeView.js.map