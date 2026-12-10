# 差异追踪 中文版 (Diff Tracker CN)

> 本扩展是 [Wizyoung/DiffTracker](https://github.com/wizyoung/DiffTracker)（MIT 协议）的**非官方中文修改版**，
> 在原作者版本基础上做了汉化与功能增强，详见下方「与原版的差异」。原作者不参与本版本维护。

安装：[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=zht.diff-tracker-zh) ｜ [GitHub Releases](https://github.com/zht04/diff-tracker-zh/releases) ｜ 源码：<https://github.com/zht04/diff-tracker-zh>

Diff Tracker 是一款 VS Code 插件，用于记录文件改动，并提供三种查看方式：

- 内联只读差异文档
- VS Code 左右对照差异编辑器
- 类似 Cursor 的网页视图差异面板，带悬浮的“撤销 / 保留”按钮

## 与原版的差异

- **全中文界面**：命令、侧边栏、状态栏、CodeLens、悬停提示、网页差异面板、设置项说明、README 全部汉化
- **自动开始记录**：`diffTracker.recordingMode` 默认 `auto`，打开工作区即建立基线，不必手动点「开始记录」
- **只显示外部写入**：`diffTracker.recordScope` 默认 `external`，自己在编辑器里敲的代码自动并入基线、不产生变更记录，只有 AI 等外部工具写盘才显示（识别依据：保存事件 + 文档是否变脏 + 文件监听时间窗）
- **改动来源标记**：每个文件标注「外部写入 / 编辑器 / 编辑器+外部」，状态栏显示 `记录中 · 外部写入 N`
- **新增 / 删除一目了然**：AI 新建的文件标 `[新增]`（绿 + 图标），被删掉的文件标 `[已删除]`（红 - 图标），普通修改为蓝色 ~ 图标；状态栏同时给出「新增 N · 删除 N」计数
- **忽略版本管理操作**：`git pull` / `git checkout` / `git switch` / `svn update` / `hg update` 整片写盘的代码不算外部改动，自动并入基线（`diffTracker.ignoreVcsOperations`，默认开启）；`.svn` / `.hg` 内部文件也默认排除
- **网页差异面板工具栏改两行**：文件名独占一行，按钮另起一行并自动换行，窄面板下按钮不再被裁切
- 修复 Windows 下变更树显示完整路径的问题（`split('/')` → `path.basename()`）

## 界面截图

| 网页视图（统一） | 网页视图（分栏） |
|:---------------:|:--------------:|
| ![单词级差异](resources/webview1.png) | ![设置](resources/webview2.png) |

| 编辑器内联视图 | 编辑器内联视图（悬停效果） |
| :---------------------------------------------: | :-------------------------------------: |
| ![编辑器高亮](resources/inline1.png) | ![内联差异](resources/inline2.png) |

| 内联视图 2 | 左右对照差异 |
|:---------------:|:--------------:|
| ![单词级差异](resources/diff2.png) | ![设置](resources/diff3.png) |

## 功能特性

- 活动栏中的 **变更记录** 树视图，按目录分组展示文件
- 记录模式（开始/停止），启动时对工作区做基线快照
- 全工作区文件监听（包括外部工具造成的文件改动）
- 内联只读差异视图，支持行级与单词级高亮
- 左右对照差异（`原始版本 ↔ 当前版本`），基于 VS Code 内置差异编辑器
- 类似 Cursor 的网页视图差异（分栏/统一、自动换行、展开全部、全部保留、全部撤销）
- 按变更块操作：对每个变更块单独“撤销 / 保留”
- 文件级操作：撤销本文件、撤销全部、保留本文件全部更改
- 删除行徽标、CodeLens 操作、悬停查看改动详情
- 设置面板 + 监听忽略规则编辑器（`.gitignore` 风格）

## 自动记录与改动来源识别

如果你习惯用外部 AI 编程工具（例如 WorkBuddy、DSH 等）直接改文件，再回到编辑器里看结果，这套默认配置就是为你准备的：

1. **自动开始记录**：`diffTracker.recordingMode` 默认 `auto`，打开工作区后自动抓取基线并开始记录，不需要手动点「开始记录」。想恢复手动模式就改成 `manual`，或在侧边栏 **工具 → 记录模式** 里切换。
2. **只显示外部写入**：`diffTracker.recordScope` 默认 `external` —— 你在编辑器里自己敲的代码不会出现在变更列表里，只有外部工具（AI）写盘留下的改动才会显示。想连自己的改动一起看，改成 `all`，或执行命令「选择记录范围」。
   - 编辑器里打字、保存 → 该文件的基线自动跟随，**不产生**变更记录
   - 外部工具改写文件 → 立刻出现在列表里，并标注 **外部写入**
   - 外部工具改过、你又在这个文件里手动改 → 仍然保留（标注 **编辑器+外部**），不会把 AI 的改动吞掉
3. **状态栏**显示 `记录中 · 外部写入 N`，扫一眼就知道这一轮 AI 动了几个文件。
4. 列表里还有 **列表筛选：只看外部写入**（`diffTracker.externalOnly`），在 `recordScope = all` 时可用来临时隐藏自己改的文件。
5. **版本管理操作不算外部改动**：`diffTracker.ignoreVcsOperations` 默认开启。执行 `git pull` / `git checkout` / `git switch` / `svn update` / `hg update` 时，整片写盘的文件会被识别为版本管理操作、直接并入基线，不会在列表里冒出一堆「外部写入」。
   - 判定依据：仓库元数据在最近几秒内被改写（git 的 `HEAD`、`logs/HEAD`、`ORIG_HEAD`、`FETCH_HEAD`、`index.lock`、merge/rebase 标记；svn 的 `wc.db` 及其事务日志、`tmp/`；hg 的 `dirstate`、`wlock`）
   - 故意不看 git 的 `index`：编辑器里的 Git 扩展频繁跑 `git status` 会刷新它的时间，用它判断会把 AI 的真实写入一起误伤
   - `.git` / `.svn` / `.hg` 目录本身默认被排除，不会在列表里出现
   - 想恢复旧行为（版本管理写入也记录），把这一项关掉，或在侧边栏 **设置 → 记录** 里取消勾选

> 说明：来源判定结合了「编辑器保存事件」「文档是否变脏」「文件监听时间窗」三个信号。编辑器保存会同时触发文件监听，插件用保存事件把这类写入归为「编辑器」；没有任何保存事件、只由文件监听捕获的写入才归为「外部写入」。外部写入导致编辑器自动重载时不会让文档变脏，因此不会误判成编辑器改动。

## 使用方法

1. 从活动栏打开 **差异追踪**。
2. 点击 **开始记录**。
3. 在工作区中正常修改文件。
4. 在 **变更记录** 中点击某个已变更文件，即可打开内联差异。
5. 通过右键菜单或编辑器标题栏按钮打开：
   - 内联差异（当前文件）
   - 左右对照差异
   - 网页视图差异
6. 在网页视图差异中，可使用块级 **撤销 / 保留**，或文件级 **全部保留 / 全部撤销**。
7. 需要时使用 **撤销本文件** / **撤销全部更改**。
8. 完成后停止记录。

## 工作原理

开始记录时，Diff Tracker 会：

1. 为工作区文件抓取基线快照（分批进行）
2. 跟踪文件/文档改动，并重建行级、块级差异
3. 提供虚拟的内联、原始文档
4. 让树视图、装饰高亮、CodeLens 与网页视图保持同步

## 安装

### 从 GitHub Releases 安装（推荐）

1. 打开 [Releases](https://github.com/zht04/diff-tracker-zh/releases) 页面，下载最新版 `diff-tracker-zh-x.y.z.vsix`
2. 打开 VS Code / Trae / Cursor
3. 扩展面板（`Ctrl+Shift+X`）→ 右上角 `...` → **从 VSIX 安装…** → 选中下载的文件
4. 装完执行一次 `Ctrl+Shift+P` → **开发人员: 重新加载窗口**

> ⚠️ 如果之前装过原版 `Wizyoung.diff-tracker`，请先卸载。两者的命令 ID 完全相同，同时安装会互相抢注册，变更列表也会重复高亮。

命令行安装（等价）：

```bash
code --install-extension diff-tracker-zh-0.6.1.vsix      # VS Code
# 按 ID 从市场安装（无需下载文件）
code --install-extension zht.diff-tracker-zh
# Trae：把 code 换成 trae 的可执行文件，或直接用图形界面安装
```

### 从源码构建（本仓库）

本仓库直接包含**已编译产物**（`out/`、`webview/`），不依赖 TypeScript 源码即可打包：

```bash
npm install                 # 只装 diff / ignore 两个运行时依赖
npx @vscode/vsce package    # 产出 diff-tracker-zh-x.y.z.vsix
```

若需要改源码（`.ts`），请基于上游仓库 <https://github.com/wizyoung/DiffTracker> 拉源码编译，
再把编译结果放回本仓库 —— 本仓库发行的是编译产物，与上游源码可能不同步。

## 环境要求

- VS Code ^1.80.0

## 插件设置

本插件提供以下设置项：

| 设置项 | 默认值 | 说明 |
|---------|---------|-------------|
| `diffTracker.showDeletedLinesBadge` | `true` | 在行尾显示已删除行数的徽标 |
| `diffTracker.showCodeLens` | `true` | 在变更块上方显示 CodeLens 操作（撤销/保留） |
| `diffTracker.highlightAddedLines` | `true` | 用绿色背景高亮新增行 |
| `diffTracker.highlightModifiedLines` | `true` | 用蓝色背景高亮修改行 |
| `diffTracker.highlightWordChanges` | `true` | 在修改行内高亮单词级改动 |
| `diffTracker.watchExclude` | `[]` | 额外的监听忽略规则（`.gitignore` 风格） |
| `diffTracker.recordingMode` | `auto` | 记录模式：`auto` 打开工作区后自动开始记录；`manual` 需手动点击开始 |
| `diffTracker.showWriteSource` | `true` | 在变更列表中标记改动来源（编辑器 / 外部写入） |
| `diffTracker.externalOnly` | `false` | 变更列表只显示外部写入（如 AI 编程工具）的改动 |
| `diffTracker.recordScope` | `external` | 记录范围：`external` 只记录外部写入（自己的修改并入基线，不显示）；`all` 全部记录 |
| `diffTracker.ignoreVcsOperations` | `true` | 忽略版本管理操作（git / svn / hg 的检出、拉取、切分支）产生的写入，自动并入基线 |

你可以在侧边栏的 **设置** 面板中开关显示/高亮选项，并通过 **编辑监听忽略规则** 维护忽略规则。

## 已知问题

- 仅行尾换行符不同（CRLF/LF）的改动，目前会被视为没有实际内容变化。
- 如遇到可稳定复现的差异/渲染异常，欢迎附带最小示例文件提交 issue。

## 更新日志

### 0.1.0

- 活动栏入口
- 用于改动跟踪的记录模式
- 内联差异高亮
- 左右对照差异
- 多文件跟踪与时间戳
- 撤销单文件与全部撤销
- 清空差异

### 0.2.0

- 从基于 LCS 的差异算法改为 Patience Diff，差异展示更直观

### 0.3.0

- 新增局部“撤销/保留”按钮，体验类似 Cursor
- 左侧面板新增“打开原始文件”按钮

### 0.3.1

- 新增文件级“全部撤销” / “全部保留”按钮（文件顶部的 CodeLens）
- 侧边栏新增设置面板，可开关显示选项
- 修复块级保留/撤销会作用于全部块而非单块的问题
- 修复悬停在已删除空行时显示 “unknown” 的问题

### 0.3.2

- 小问题修复

### 0.3.3

- 为修改行新增单词级差异高亮
- 新增“单词级改动”设置项，可开关单词级高亮

### 0.4.0

- 类似 Cursor 的网页视图差异：悬浮撤销/保留、默认统一视图、换行/展开、工具栏全部保留/全部撤销
- 离线网页视图渲染（内置 @pierre/diffs）
- 全工作区文件监听（不再局限于已打开的文件）
- 新增监听忽略规则面板，支持 `.gitignore`
- 大型工作区跟踪更快（改动去抖 + 监听器优化）
- 大型仓库启动记录更平滑（分批构建基线，跳过超大文件）

### 0.4.1

- 重构差异处理流程，改用统一的逻辑行模型
- 稳定大批量粘贴/删除与文件末尾场景下的块分组
- 修复网页视图在文件被全部删除后可能隐藏块操作的问题
- 统一内联虚拟 URI 映射与刷新流程，避免内联只读内容过期
- 改进保留/撤销块操作对混合换行符（LF/CRLF/CR）的处理

### 0.5.0

- 记录状态下新增资源管理器文件右键操作，名称为 **用差异追踪打开**
- 新增可配置的默认打开方式（网页视图 / 内联 / 左右对照 / 原始文件 / 分屏原始文件+网页视图）
- 新增 `分屏显示` 模式（左侧原始文件 + 右侧网页视图差异）
- 新增全局记录开关快捷键：`Shift+Alt+D`
- 变更树改为工作区相对路径的嵌套目录分组
- 变更树使用 VS Code 原生文件图标
- 在差异追踪活动栏图标上显示已变更文件数量徽标
- 在变更视图中补充并梳理全局文件操作（全部保留 / 全部撤销）
- 新增 `清空差异`，将基线重置为当前工作区状态
- 大量优化与修复

### 0.5.1

- 改进变更记录中的记录控制：内联的开始入口、启动状态提示、标题栏开始/停止操作

### 0.5.2

- 修复部分记录状态下监听忽略规则不刷新的问题
- 监听更新复用快照过滤，避免跟踪二进制/超大文件
- 修复监听流程中为不可跟踪的新建文件预置空基线的问题

### 0.6.2

- 变更类型可视化：新增文件标 `[新增]`（绿 +）、删除文件标 `[已删除]`（红 -），普通修改为蓝色 ~，悬停有说明
- 状态栏与批量操作按钮补上「新增 N · 删除 N」计数
- 修复外部新建的文件被当成普通修改、看不出是新增的问题
- 修复外部新建的空文件完全不进列表的问题
- 「撤销」新增文件时直接删除文件，不再留下空文件
- 新增 `diffTracker.ignoreVcsOperations`（默认开启）：`git pull` / `git checkout` / `svn update` / `hg update` 拉下来的代码不再算作外部改动，依据 `.git` 的 HEAD、reflog、FETCH_HEAD、index.lock 与 `.svn` 的 wc.db 事务日志判定
- 默认排除 `.svn` / `.hg` 内部文件，SVN 工作副本不再产生噪音

### 0.6.1

- 修正 `repository` / `homepage` / `bugs` 链接（发布 0.6.0 时误留占位地址）
- README 安装章节更新为 GitHub Releases

### 0.6.0（本中文修改版）

- 全中文界面
- 自动开始记录（`diffTracker.recordingMode`）
- 只记录/显示外部写入（`diffTracker.recordScope`），编辑器内的自有修改自动并入基线
- 改动来源标记与「只看外部写入」筛选
- 网页差异面板工具栏改为两行布局，窄面板下按钮不再被裁切
- 修复 Windows 下变更树显示完整路径

## 许可证

本扩展遵循 **MIT** 协议，原始版权归原作者所有：

```
MIT License
Copyright (c) 2025 Wizyoung
Copyright (c) 2026 zht (modifications)
```

本版本基于 <https://github.com/wizyoung/DiffTracker> 修改而成，属于非官方中文版，原作者不提供支持。
完整许可文本见 `LICENSE.txt`；随包分发的第三方开源组件许可见 `THIRD-PARTY-NOTICES.md`。
