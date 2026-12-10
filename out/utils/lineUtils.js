"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeEol = normalizeEol;
exports.splitLinesWithTrailing = splitLinesWithTrailing;
exports.joinLinesWithTrailing = joinLinesWithTrailing;
function normalizeEol(input) {
    return input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}
function splitLinesWithTrailing(input) {
    const normalized = normalizeEol(input);
    const hasTrailingNewline = normalized.endsWith('\n');
    const parts = normalized.split('\n');
    if (hasTrailingNewline) {
        parts.pop();
    }
    return {
        lines: parts,
        hasTrailingNewline
    };
}
function joinLinesWithTrailing(lines, addTrailingNewline) {
    if (lines.length === 0) {
        return addTrailingNewline ? '\n' : '';
    }
    const joined = lines.join('\n');
    return addTrailingNewline ? `${joined}\n` : joined;
}
//# sourceMappingURL=lineUtils.js.map