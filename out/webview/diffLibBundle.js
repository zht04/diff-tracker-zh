"use strict";
// This file bundles @pierre/diffs for use in webview
// It will be bundled by esbuild and loaded as a script in the webview
Object.defineProperty(exports, "__esModule", { value: true });
const diffs_1 = require("@pierre/diffs");
// Expose on window for use in inline scripts
window.PierreDiffs = {
    FileDiff: diffs_1.FileDiff,
    parseDiffFromFile: diffs_1.parseDiffFromFile,
    diffAcceptRejectHunk: diffs_1.diffAcceptRejectHunk
};
//# sourceMappingURL=diffLibBundle.js.map