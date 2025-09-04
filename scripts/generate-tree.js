#!/usr/bin/env node
/**
 * Project Tree Generator
 * Renders directory trees for multiple subprojects and saves to a .txt file.
 *
 * Usage:
 *   node scripts/generate-tree.js
 *   node scripts/generate-tree.js --out project-tree.txt --max-depth 10 --hidden false
 *   node scripts/generate-tree.js --roots backend-api Ui-Application
 *
 * Defaults target subprojects:
 *   backend-api/, Cypress-Auto-Test-Generator/, Template_Cypress_Framwork/, Ui-Application/
 */

const fs = require('fs');
const path = require('path');

// ---------- CLI ARGS ----------
const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.findIndex(a => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i === -1) return fallback;
  const val = args[i].includes('=') ? args[i].split('=').slice(1).join('=') : args[i + 1];
  return val === undefined ? true : val;
};

const OUT_FILE = arg('out', 'project-tree.txt');
const MAX_DEPTH = Number(arg('max-depth', 20));
const SHOW_HIDDEN = String(arg('hidden', 'false')).toLowerCase() === 'true';
const ROOTS_FROM_CLI = (() => {
  const idx = args.findIndex(a => a === '--roots');
  if (idx !== -1) {
    return args.slice(idx + 1).filter(x => !x.startsWith('--'));
  }
  // Also support --roots=a,b,c
  const eq = args.find(a => a.startsWith('--roots='));
  if (eq) return eq.replace('--roots=', '').split(',').map(s => s.trim()).filter(Boolean);
  return null;
})();

// Default subprojects (relative to current working directory)
const DEFAULT_ROOTS = [
  'backend-api',
  'Cypress-Auto-Test-Generator',
  'Template_Cypress_Framwork',
  'Ui-Application',
];

const ROOTS = (ROOTS_FROM_CLI && ROOTS_FROM_CLI.length ? ROOTS_FROM_CLI : DEFAULT_ROOTS)
  .map(r => r.replace(/[\\\/]+$/, '')) // strip trailing slash
  .map(r => path.resolve(process.cwd(), r));

// Common ignores
const DEFAULT_IGNORE = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  'coverage',
  '.cache',
  '.turbo',
  '.pnpm-store',
  '.idea',
  '.vscode',
  '.DS_Store',
  'Thumbs.db',
]);

// Optional: load patterns from a local ".treeignore" file (one entry per line)
function loadTreeIgnore(cwd) {
  const file = path.join(cwd, '.treeignore');
  const patterns = [];
  try {
    if (fs.existsSync(file)) {
      const text = fs.readFileSync(file, 'utf8');
      text.split(/\r?\n/).forEach(line => {
        const l = line.trim();
        if (!l || l.startsWith('#')) return;
        patterns.push(l);
      });
    }
  } catch {}
  return patterns;
}

function matchPattern(name, patterns) {
  // very light glob-ish: supports "*" wildcard
  return patterns.some(p => {
    if (p === name) return true;
    if (p.includes('*')) {
      const esc = s => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('^' + p.split('*').map(esc).join('.*') + '$');
      return re.test(name);
    }
    return false;
  });
}

// Natural-ish sort: directories first, then files; case-insensitive
function sortEntries(a, b) {
  if (a.isDirectory() && !b.isDirectory()) return -1;
  if (!a.isDirectory() && b.isDirectory()) return 1;
  const an = a.name.toLowerCase();
  const bn = b.name.toLowerCase();
  return an.localeCompare(bn, undefined, { numeric: true, sensitivity: 'base' });
}

// Core walk function
function buildTreeLines(root, options) {
  const {
    maxDepth = 20,
    showHidden = false,
    ignoreNames = DEFAULT_IGNORE,
    extraIgnore = [],
  } = options;

  const lines = [];
  const rootName = path.basename(root);
  const start = Date.now();

  function walk(currentPath, prefix = '', depth = 0) {
    if (depth > maxDepth) return;

    let entries;
    try {
      entries = fs.readdirSync(currentPath, { withFileTypes: true });
    } catch (e) {
      lines.push(`${prefix}└── [Error reading: ${e.message}]`);
      return;
    }

    // Filter
    entries = entries.filter(d => {
      const name = d.name;
      if (!showHidden && name.startsWith('.')) return false;
      if (ignoreNames.has(name)) return false;
      if (matchPattern(name, extraIgnore)) return false;
      return true;
    });

    // Sort
    entries.sort(sortEntries);

    entries.forEach((dirent, index) => {
      const isLast = index === entries.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      const full = path.join(currentPath, dirent.name);

      // Line
      lines.push(`${prefix}${branch}${dirent.name}${dirent.isDirectory() ? '/' : ''}`);

      // Recurse
      if (dirent.isDirectory()) {
        walk(full, nextPrefix, depth + 1);
      }
    });
  }

  lines.push(`${rootName}/`);
  walk(root, '', 1);

  const elapsed = ((Date.now() - start) / 1000).toFixed(2);
  lines.push('');
  lines.push(`(Generated on ${new Date().toISOString()} in ${elapsed}s)`);
  return lines;
}

// Main
(function main() {
  const cwd = process.cwd();
  const extraIgnore = loadTreeIgnore(cwd);

  const header = [];
  header.push('============================');
  header.push(' Monorepo Project Structure ');
  header.push('============================');
  header.push(`Roots:`);
  ROOTS.forEach(r => header.push(`  - ${path.relative(cwd, r)}`));
  header.push('');
  header.push(`Settings:`);
  header.push(`  - maxDepth: ${MAX_DEPTH}`);
  header.push(`  - showHidden: ${SHOW_HIDDEN}`);
  header.push(`  - outFile: ${OUT_FILE}`);
  if (extraIgnore.length) {
    header.push(`  - .treeignore patterns: ${extraIgnore.join(', ')}`);
  }
  header.push('');
  header.push('----------------------------------------');
  header.push('');

  const allLines = [...header];

  let foundAny = false;
  ROOTS.forEach(rootAbs => {
    if (!fs.existsSync(rootAbs) || !fs.statSync(rootAbs).isDirectory()) {
      allLines.push(`${path.basename(rootAbs)}/`);
      allLines.push('└── [Not Found]');
      allLines.push('');
      return;
    }
    foundAny = true;
    const lines = buildTreeLines(rootAbs, {
      maxDepth: MAX_DEPTH,
      showHidden: SHOW_HIDDEN,
      extraIgnore,
    });
    allLines.push(...lines, '', '----------------------------------------', '');
  });

  // Ensure output folder exists
  const outPath = path.resolve(process.cwd(), OUT_FILE);
  const outDir = path.dirname(outPath);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(outPath, allLines.join('\n'), 'utf8');

  const relOut = path.relative(process.cwd(), outPath);
  if (foundAny) {
    console.log(`✅ Project tree generated -> ${relOut}`);
  } else {
    console.log(`⚠️ No roots found. Still wrote a report to ${relOut}`);
  }
})();
