// Keep absolute runtime paths opaque to the build's standalone tracing.
//
// Next.js traces server files with @vercel/nft, whose static evaluator folds
// os.homedir()/os.tmpdir()/process.cwd() into absolute paths at build time and
// then emits every constant string that looks like an absolute path as a file
// asset. On machines whose profile directory contains protected folders this
// makes the tracer walk the entire AppData tree and die with EPERM. Routing the
// same values through these cross-module functions defeats the folder (the
// tracer only folds in-module expressions), with zero runtime difference.

import os from "node:os";

export const homeDir = () => os.homedir();
export const tmpDir = () => os.tmpdir();
export const cwd = () => process.cwd();
