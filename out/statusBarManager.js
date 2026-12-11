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
exports.StatusBarManager = void 0;
const vscode = __importStar(require("vscode"));
class StatusBarManager {
    constructor(diffTracker) {
        this.diffTracker = diffTracker;
        this.baselineState = 'idle';
        // Create status bar item on the right side
        this.statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
        this.statusBarItem.command = 'diffTracker.toggleRecording';
        this.statusBarItem.tooltip = '切换差异记录（Shift+Alt+D）';
        // Listen to recording state changes
        this.diffTracker.onDidChangeRecordingState(isRecording => {
            this.updateStatusBar(isRecording);
        });
        this.diffTracker.onDidChangeBaselineState(state => {
            this.updateBaselineStatus(state);
        });
        // 变更数量/来源变化时刷新状态栏
        this.trackChangesListener = this.diffTracker.onDidTrackChanges(() => {
            if (this.baselineState === 'building' || this.baselineState === 'ready') {
                return;
            }
            this.updateStatusBar(this.diffTracker.getIsRecording());
        });
        // Initialize
        this.updateStatusBar(this.diffTracker.getIsRecording());
        this.statusBarItem.show();
        // 当前文件的变更入口：常驻在状态栏，不受编辑区宽度影响。
        // 点一下弹出「上一处 / 下一处 / 全部保留 / 全部撤销」，不用再去翻编辑器标题栏。
        this.changeNavItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
        this.changeNavItem.command = 'diffTracker.showFileActions';
        this.changeNavItem.text = '$(diff) 处理变更';
        this.changeNavItem.tooltip = '点击选择：下一处 / 上一处 / 全部保留 / 全部撤销\nF7 直接跳到下一处，Shift+F7 上一处\n只在当前文件有未处理变更时出现';
        // 文件顶部的 CodeLens 工具条会跟着代码一起滚动，滚到下面时就看不见了。
        // CodeLens / 装饰层都做不到「悬浮固定」，所以把三个整文件动作再放一份到状态栏：
        // 状态栏不随编辑区滚动，任何时候都是一次点击。
        this.nextItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
        this.nextItem.command = 'diffTracker.goToNextChange';
        this.nextItem.text = '$(arrow-down) 下一处';
        this.nextItem.tooltip = '跳到下一处变更（F7）';
        this.keepAllItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 97);
        this.keepAllItem.command = 'diffTracker.keepAllBlocksInFile';
        this.keepAllItem.text = '$(check) 全部保留';
        this.keepAllItem.tooltip = '接受当前文件的全部变更';
        this.revertAllItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 96);
        this.revertAllItem.command = 'diffTracker.revertAllBlocksInFile';
        this.revertAllItem.text = '$(discard) 全部撤销';
        this.revertAllItem.tooltip = '把当前文件的全部变更还原为基线内容';
    }
    getFileActionItems() {
        return [this.changeNavItem, this.nextItem, this.keepAllItem, this.revertAllItem].filter(Boolean);
    }
    updateChangeNav(hasChanges, blockCount) {
        const items = this.getFileActionItems();
        if (items.length === 0) {
            return;
        }
        if (!hasChanges || !blockCount) {
            items.forEach(item => item.hide());
            return;
        }
        this.changeNavItem.text = `$(diff) ${blockCount} 处变更`;
        this.changeNavItem.tooltip = `当前文件有 ${blockCount} 处未处理的变更\n点击展开：上一处 / 下一处 / 全部保留 / 全部撤销\nF7 下一处 · Shift+F7 上一处`;
        this.nextItem.tooltip = `跳到下一处变更（F7）· 本文件共 ${blockCount} 处`;
        this.keepAllItem.tooltip = `接受当前文件的全部 ${blockCount} 处变更`;
        this.revertAllItem.tooltip = `把当前文件的全部 ${blockCount} 处变更还原为基线内容`;
        items.forEach(item => item.show());
    }
    /** 只在「当前文件有变更」时提供状态栏动作，供快捷键 when 条件使用 */
    buildChangeSummary() {
        if (!this.diffTracker.getIsRecording()) {
            return '';
        }
        const stats = this.diffTracker.getWriteSourceStats();
        if (!stats || stats.total === 0) {
            return '';
        }
        const typeStats = typeof this.diffTracker.getChangeTypeStats === 'function'
            ? this.diffTracker.getChangeTypeStats()
            : undefined;
        const marks = [];
        if (typeStats?.added) {
            marks.push(`新增 ${typeStats.added}`);
        }
        if (typeStats?.deleted) {
            marks.push(`删除 ${typeStats.deleted}`);
        }
        const suffix = marks.length > 0 ? `（${marks.join(' · ')}）` : '';
        if (stats.external > 0) {
            return ` · 外部写入 ${stats.external}${suffix}`;
        }
        return ` · ${stats.total} 个文件${suffix}`;
    }
    updateBaselineStatus(state) {
        this.baselineState = state;
        if (this.baselineReadyTimer) {
            clearTimeout(this.baselineReadyTimer);
            this.baselineReadyTimer = undefined;
        }
        if (state === 'building') {
            this.statusBarItem.text = '$(sync~spin) 正在建立基线…';
            this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
            return;
        }
        if (state === 'ready') {
            this.statusBarItem.text = '$(check) 基线就绪';
            this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
            this.baselineReadyTimer = setTimeout(() => {
                this.baselineReadyTimer = undefined;
                this.baselineState = 'active';
                this.updateStatusBar(this.diffTracker.getIsRecording());
            }, 3000);
            return;
        }
        this.updateStatusBar(this.diffTracker.getIsRecording());
    }
    updateStatusBar(isRecording) {
        if (this.baselineState === 'building' || this.baselineState === 'ready') {
            return;
        }
        const vcsSuppressed = typeof this.diffTracker.getVcsSuppressedCount === 'function'
            ? this.diffTracker.getVcsSuppressedCount()
            : 0;
        this.statusBarItem.tooltip = vcsSuppressed > 0
            ? `切换差异记录（Shift+Alt+D）\n本次会话已忽略 ${vcsSuppressed} 次版本管理操作（git/svn）的写入`
            : '切换差异记录（Shift+Alt+D）';
        if (isRecording) {
            this.statusBarItem.text = `$(circle-filled) 记录中${this.buildChangeSummary()}`;
            this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        }
        else {
            this.statusBarItem.text = '$(circle-outline) 未记录';
            this.statusBarItem.backgroundColor = undefined;
        }
    }
    dispose() {
        if (this.baselineReadyTimer) {
            clearTimeout(this.baselineReadyTimer);
            this.baselineReadyTimer = undefined;
        }
        if (this.trackChangesListener) {
            this.trackChangesListener.dispose();
            this.trackChangesListener = undefined;
        }
        this.statusBarItem.dispose();
        this.getFileActionItems().forEach(item => item.dispose());
        this.changeNavItem = undefined;
        this.nextItem = undefined;
        this.keepAllItem = undefined;
        this.revertAllItem = undefined;
    }
}
exports.StatusBarManager = StatusBarManager;
//# sourceMappingURL=statusBarManager.js.map