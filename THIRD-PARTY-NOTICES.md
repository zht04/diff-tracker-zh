# 第三方开源组件声明（THIRD-PARTY NOTICES）

本扩展（`diff-tracker-zh`，发布者 `zht`）基于 [Wizyoung/DiffTracker](https://github.com/wizyoung/DiffTracker)（MIT）修改，
并随扩展一起分发下列第三方开源组件。这些组件仍归其各自作者所有，适用各自的许可证。

## 随包分发的组件

| 组件 | 版本 | 许可证 | 在包中的位置 | 是否修改 |
|---|---|---|---|---|
| `@pierre/diffs` | ^1.0.10（上游 package.json 声明） | **Apache-2.0** | `webview/diffs-bundle.js`（已打包为单个文件） | 否，原样打包 |
| `shiki` | 随 `@pierre/diffs` 打包 | MIT | 同上（打包产物内） | 否 |
| `diff`（jsdiff） | 8.0.3 | BSD-3-Clause | `node_modules/diff/` | 否 |
| `ignore` | 5.3.2 | MIT | `node_modules/ignore/` | 否 |

## 许可证全文

- Apache-2.0：见 [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt)
- MIT（本扩展自身及上述 MIT 组件）：见 [`LICENSE.txt`](LICENSE.txt)
- BSD-3-Clause：见 `node_modules/diff/LICENSE`

## 说明

- `@pierre/diffs` 采用 Apache-2.0 协议，本扩展以**未修改**的形式随包分发其打包产物，
  并在此处附带许可证全文与组件清单（Apache-2.0 第 4 条 (a)(b)(d) 的要求）。
  该组件的任何 NOTICE 文件内容（若上游存在）随其发布物一并遵循。
- 本扩展对自身代码的修改仅涉及 MIT 部分的扩展逻辑与界面文案，未改动 `webview/diffs-bundle.js`。
- 如需替换或升级上述组件，请保留本文件与相应许可证全文。
