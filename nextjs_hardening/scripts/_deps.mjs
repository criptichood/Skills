// Resolves npm dependencies from the project under test, not from this file.
//
// These scripts live in a shared skills folder outside any project. A bare
// `import '@supabase/supabase-js'` resolves by walking up from this directory,
// which never reaches the project's node_modules, and fails with
// ERR_MODULE_NOT_FOUND. Rooting createRequire at the working directory makes the
// scripts location-independent.
//
// Keep this file beside the scripts. Relative imports resolve against the file,
// so `./_deps.mjs` works no matter where the folder lives.

import { createRequire } from 'node:module';
import { join } from 'node:path';

const requireFromProject = createRequire(join(process.cwd(), 'package.json'));

export function load(name) {
    try {
        return requireFromProject(name);
    } catch {
        console.error(
            `Cannot load '${name}' from ${process.cwd()}.\n` +
                `Run this script with the project root as the working directory, ` +
                `and make sure '${name}' is installed there.`
        );
        process.exit(1);
    }
}

export function readEnv() {
    const { readFileSync, existsSync } = requireFromProject('node:fs');
    if (!existsSync('.env.local')) return {};
    return Object.fromEntries(
        readFileSync('.env.local', 'utf8')
            .split(/\r?\n/)
            .filter((line) => line && !line.startsWith('#') && line.includes('='))
            .map((line) => {
                const at = line.indexOf('=');
                return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^["']|["']$/g, '')];
            })
    );
}
