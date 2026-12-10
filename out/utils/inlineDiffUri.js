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
exports.toInlineVirtualPath = toInlineVirtualPath;
exports.createInlineDiffUri = createInlineDiffUri;
exports.toTrackedFilePath = toTrackedFilePath;
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const INLINE_PREFIX = '(Diff) ';
function toInlineVirtualPath(filePath) {
    const dir = path.dirname(filePath);
    const fileName = path.basename(filePath);
    return path.join(dir, `${INLINE_PREFIX}${fileName}`);
}
function createInlineDiffUri(filePath) {
    return vscode.Uri.file(toInlineVirtualPath(filePath)).with({ scheme: 'diff-tracker-inline' });
}
function toTrackedFilePath(inlinePathOrFilePath) {
    const dir = path.dirname(inlinePathOrFilePath);
    const fileName = path.basename(inlinePathOrFilePath);
    if (fileName.startsWith(INLINE_PREFIX)) {
        return path.join(dir, fileName.substring(INLINE_PREFIX.length));
    }
    return inlinePathOrFilePath;
}
//# sourceMappingURL=inlineDiffUri.js.map