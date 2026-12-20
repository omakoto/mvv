/**
 * @file scripts/build.js
 * @description Builds MVV by compiling TypeScript from src/ into docs/ and copying
 * static assets, vendored libraries, and local jQuery for self-contained offline operation.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const fromRoot = (...args) => path.join(rootDir, ...args);
const excludeBackupFiles = (src) => !src.endsWith('~');

console.log('Building MVV...');

try {
  // 1. Verify local TypeScript compiler is installed
  const tscScript = fromRoot('node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tscScript)) {
    throw new Error('Local TypeScript compiler not found. Run "npm install" first.');
  }

  // 2. Recreate docs directory
  const docsDir = fromRoot('docs');
  fs.rmSync(docsDir, { recursive: true, force: true });
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(fromRoot('docs', 'res'), { recursive: true });
  fs.mkdirSync(fromRoot('docs', 'src'), { recursive: true });

  // 3. Compile TypeScript
  console.log('Running TypeScript compiler (tsc)...');
  execFileSync(process.execPath, [tscScript], { stdio: 'inherit', cwd: rootDir });

  // 4. Copy static assets and library files (filtering out editor backup *~ files)
  console.log('Copying static assets...');

  fs.cpSync(fromRoot('LICENSE'), fromRoot('docs', 'LICENSE'), { force: true });

  const srcFiles = fs.readdirSync(fromRoot('src'));
  for (const file of srcFiles) {
    if ((file.endsWith('.html') || file.endsWith('.css')) && !file.endsWith('~')) {
      fs.cpSync(fromRoot('src', file), fromRoot('docs', file), { force: true });
    }
  }

  const resSrc = fromRoot('src', 'res');
  if (fs.existsSync(resSrc)) {
    fs.cpSync(resSrc, fromRoot('docs', 'res'), { recursive: true, force: true, filter: excludeBackupFiles });
  }

  const jsDir = fromRoot('js');
  if (fs.existsSync(jsDir)) {
    const jsFiles = fs.readdirSync(jsDir);
    for (const file of jsFiles) {
      if (!file.endsWith('~')) {
        fs.cpSync(path.join(jsDir, file), fromRoot('docs', file), {
          recursive: true,
          force: true,
          filter: excludeBackupFiles,
        });
      }
    }
  }

  // Bundle jQuery locally so MVV works completely offline without external CDNs
  const jqueryMin = fromRoot('node_modules', 'jquery', 'dist', 'jquery.min.js');
  if (!fs.existsSync(jqueryMin)) {
    throw new Error('jquery.min.js not found in node_modules. Run "npm install" first.');
  }
  fs.cpSync(jqueryMin, fromRoot('docs', 'jquery.min.js'), { force: true });

  // Copy source .ts files to docs/src/ and rewrite source maps to resolve under docs/ web root
  for (const file of srcFiles) {
    if (file.endsWith('.ts') && !file.endsWith('~')) {
      fs.cpSync(fromRoot('src', file), fromRoot('docs', 'src', file), { force: true });
    }
  }

  const docsFiles = fs.readdirSync(docsDir);
  for (const file of docsFiles) {
    if (file.endsWith('.js.map')) {
      const mapPath = fromRoot('docs', file);
      const mapData = JSON.parse(fs.readFileSync(mapPath, 'utf-8'));
      if (Array.isArray(mapData.sources)) {
        mapData.sources = mapData.sources.map((src) => src.replace(/^\.\.\/src\//, 'src/'));
        fs.writeFileSync(mapPath, JSON.stringify(mapData));
      }
    }
  }

  console.log('Success');
} catch (error) {
  console.error('Build failed:', error.message);
  process.exit(1);
}
