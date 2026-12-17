#!/usr/bin/env node
/**
 * Baseline architecture, stack, and hygiene scanner for production-audit.
 * Writes full structured JSON to --output and prints a concise summary.
 */

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import process from 'node:process';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  '.open-next',
  '.wrangler',
  'dist',
  'build',
  'out',
  'coverage',
  '.turbo',
  '.vercel',
]);

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const MAX_SAMPLES = 50;

function parseArgs(argv) {
  const args = { root: '', output: '', maxLines: 500 };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--root' && argv[i + 1]) {
      args.root = argv[++i];
    } else if (flag === '--output' && argv[i + 1]) {
      args.output = argv[++i];
    } else if (flag === '--max-lines' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        args.maxLines = parsed;
      }
    }
  }
  return args;
}

function isSafeSourceFile(fileName) {
  if (fileName.startsWith('.env')) return false;
  return true;
}

function walkFiles(dir, rootDir, outFiles) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkFiles(fullPath, rootDir, outFiles);
      }
      continue;
    }
    if (!entry.isFile() || !isSafeSourceFile(entry.name)) continue;

    const ext = extname(entry.name).toLowerCase();
    if (CODE_EXTENSIONS.has(ext) || ext === '.sql') {
      outFiles.push({
        fullPath,
        relPath: relative(rootDir, fullPath).replaceAll('\\', '/'),
        ext,
      });
    }
  }
}

/**
 * Masks comments (and optionally string literals) with spaces while keeping
 * newlines intact so regex scans never falsely match comments or prose and
 * still report exact 1-based line numbers.
 */
function maskSource(source, { stripStrings }) {
  let out = '';
  let i = 0;
  const len = source.length;
  let state = 'code'; // code | line_comment | block_comment | sq | dq | bt

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block_comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        state = ch === "'" ? 'sq' : ch === '"' ? 'dq' : 'bt';
        out += stripStrings ? ' ' : ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    if (state === 'line_comment') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      } else {
        out += ' ';
      }
      i += 1;
      continue;
    }

    if (state === 'block_comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        out += '  ';
        i += 2;
      } else {
        out += ch === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }

    // String literal state
    if (ch === '\\' && i + 1 < len) {
      out += stripStrings ? (next === '\n' ? ' \n' : '  ') : ch + next;
      i += 2;
      continue;
    }

    const closing = state === 'sq' ? "'" : state === 'dq' ? '"' : '`';
    if (ch === closing) {
      state = 'code';
      out += stripStrings ? ' ' : ch;
      i += 1;
      continue;
    }

    out += stripStrings ? (ch === '\n' ? '\n' : ' ') : ch;
    i += 1;
  }

  return out;
}

function collectPatternMatches(text, rawLines, relPath, regex, collector) {
  const lines = text.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    regex.lastIndex = 0;
    if (regex.test(lines[idx])) {
      collector.count += 1;
      if (collector.samples.length < MAX_SAMPLES) {
        collector.samples.push({
          file: relPath,
          line: idx + 1,
          snippet: (rawLines[idx] ?? '').trim().slice(0, 140),
        });
      }
    }
  }
}

function readPackageJson(rootDir) {
  const pkgPath = resolve(rootDir, 'package.json');
  try {
    return JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch {
    return null;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.root || !args.output) {
    console.error(
      'Usage: node scan-baseline.mjs --root <repo-path> --output <report.json> [--max-lines 500]'
    );
    process.exit(1);
  }

  const rootDir = resolve(args.root);
  const outPath = resolve(args.output);

  let rootStat;
  try {
    rootStat = statSync(rootDir);
  } catch {
    rootStat = null;
  }
  if (!rootStat || !rootStat.isDirectory()) {
    console.error(`Error: --root directory does not exist: ${rootDir}`);
    process.exit(1);
  }

  const files = [];
  walkFiles(rootDir, rootDir, files);

  const pkg = readPackageJson(rootDir);
  const allDeps = {
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
  };
  const scripts = pkg?.scripts ?? {};

  const oversizedFiles = [];
  const explicitAny = { count: 0, samples: [] };
  const relativeParentImports = { count: 0, samples: [] };
  const selectStarCalls = { count: 0, samples: [] };
  const routeErrorFiles = [];
  const testFiles = [];
  const migrations = [];
  let hasErrorBoundaryComponent = false;
  let hasMcpRoutes = false;
  let hasAiRoutes = false;

  for (const file of files) {
    if (file.ext === '.sql') {
      migrations.push(file.relPath);
      continue;
    }

    if (file.relPath.endsWith('.d.ts')) {
      continue;
    }

    const content = readFileSync(file.fullPath, 'utf8');
    const rawLines = content.split(/\r?\n/);

    if (/\.(test|spec)\.(t|j)sx?$/i.test(file.relPath)) {
      testFiles.push(file.relPath);
    }

    if (/(^|\/)error\.(t|j)sx$/i.test(file.relPath)) {
      routeErrorFiles.push(file.relPath);
    }

    if (
      /componentDidCatch|getDerivedStateFromError/.test(content)
    ) {
      hasErrorBoundaryComponent = true;
    }

    if (/(^|\/)mcp(\/|$)/i.test(file.relPath)) {
      hasMcpRoutes = true;
    }

    if (/(^|\/)(bot|ai|chat|transcribe)(\/|$)/i.test(file.relPath)) {
      hasAiRoutes = true;
    }

    if (rawLines.length > args.maxLines) {
      oversizedFiles.push({ file: file.relPath, lines: rawLines.length });
    }

    const codeOnly = maskSource(content, { stripStrings: true });
    collectPatternMatches(
      codeOnly,
      rawLines,
      file.relPath,
      /:\s*any\b|\bas\s+any\b|<any>|Array<\s*any\s*>/,
      explicitAny
    );

    const noComments = maskSource(content, { stripStrings: false });
    collectPatternMatches(
      noComments,
      rawLines,
      file.relPath,
      /\bfrom\s+['"]\.\.\//,
      relativeParentImports
    );
    collectPatternMatches(
      noComments,
      rawLines,
      file.relPath,
      /\.select\(\s*['"]\*['"]/,
      selectStarCalls
    );
  }

  oversizedFiles.sort((a, b) => b.lines - a.lines);

  const depNames = Object.keys(allDeps);
  const hasDep = (name) => Boolean(allDeps[name]);
  const hasDepPrefix = (prefix) => depNames.some((d) => d.startsWith(prefix));

  const report = {
    meta: {
      root: rootDir,
      scannedAt: new Date().toISOString(),
      totalSourceFiles: files.length,
      maxLinesThreshold: args.maxLines,
    },
    detectedStack: {
      nextjs: hasDep('next'),
      typescript: hasDep('typescript') || files.some((f) => f.ext === '.ts' || f.ext === '.tsx'),
      supabase: hasDep('@supabase/supabase-js') || hasDep('@supabase/ssr'),
      cloudflare: hasDep('@opennextjs/cloudflare') || hasDep('wrangler'),
      mcp: hasMcpRoutes || hasDepPrefix('@modelcontextprotocol'),
      ai:
        hasAiRoutes ||
        hasDep('@google/genai') ||
        hasDep('openai') ||
        hasDep('@anthropic-ai/sdk') ||
        hasDep('ai') ||
        hasDepPrefix('@ai-sdk/'),
      tanstackQuery: hasDep('@tanstack/react-query'),
      zod: hasDep('zod'),
      reactHookForm: hasDep('react-hook-form'),
      prisma: hasDep('prisma') || hasDep('@prisma/client'),
      drizzle: hasDep('drizzle-orm'),
    },
    packageScripts: {
      hasTypecheck: Boolean(scripts.typecheck),
      hasLint: Boolean(scripts.lint),
      hasTest: Boolean(scripts.test),
      hasBuild: Boolean(scripts.build),
      scripts,
    },
    codeQuality: {
      oversizedFiles,
      explicitAny,
      relativeParentImports,
      selectStarCalls,
      errorBoundaries: {
        hasErrorBoundaryComponent,
        routeErrorFiles,
        count: routeErrorFiles.length + (hasErrorBoundaryComponent ? 1 : 0),
      },
      testFiles: {
        count: testFiles.length,
        files: testFiles,
      },
      migrations: {
        count: migrations.length,
        files: migrations,
      },
    },
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log(`Baseline scan written to: ${outPath}`);
  console.log(
    `Files: ${files.length} | Oversized (>${args.maxLines}): ${oversizedFiles.length} | any: ${explicitAny.count} | ../: ${relativeParentImports.count} | select('*'): ${selectStarCalls.count}`
  );
  console.log(
    `Tests: ${testFiles.length} file(s) (script=${report.packageScripts.hasTest}) | ErrorBoundaries: ${report.codeQuality.errorBoundaries.count} | Migrations: ${migrations.length}`
  );
}

main();
