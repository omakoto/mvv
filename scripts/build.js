const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

// Helper to resolve paths from root
const fromRoot = (...args) => path.join(rootDir, ...args);
const notBackupFile = (src) => !src.endsWith('~');

console.log('Building MVV...');

try {
  // 1. Recreate docs directory
  const docsDir = fromRoot('docs');
  fs.rmSync(docsDir, { recursive: true, force: true });
  fs.mkdirSync(docsDir, { recursive: true });
  fs.mkdirSync(fromRoot('docs', 'res'), { recursive: true });
  fs.mkdirSync(fromRoot('docs', 'src'), { recursive: true });

  // 2. Compile TypeScript and typecheck tests using the project-local tsc binary
  const tscBin = fromRoot('node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc');
  if (!fs.existsSync(tscBin)) {
    throw new Error(`Local TypeScript compiler not found at ${tscBin}. Run "npm ci" first.`);
  }
  console.log('Running TypeScript compiler (tsc)...');
  execFileSync(tscBin, [], { stdio: 'inherit', cwd: rootDir });

  // Verify compiled browser modules emit pure ESM with explicit .js extensions on relative imports.
  const compiledJsFiles = fs.readdirSync(docsDir).filter((f) => f.endsWith('.js'));
  for (const file of compiledJsFiles) {
    const content = fs.readFileSync(fromRoot('docs', file), 'utf-8');
    if (content.includes('Object.defineProperty(exports, "__esModule"')) {
      throw new Error(`Compiled file docs/${file} emitted CommonJS instead of ES module syntax.`);
    }
    const importRegex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
    let match;
    while ((match = importRegex.exec(content)) !== null) {
      if (!match[1].endsWith('.js')) {
        throw new Error(`Relative import "${match[1]}" in docs/${file} is missing a .js extension.`);
      }
    }
  }

  console.log('Typechecking test suite (tsc -p tsconfig.test.json)...');
  execFileSync(tscBin, ['-p', 'tsconfig.test.json'], { stdio: 'inherit', cwd: rootDir });

  // 3. Copy static assets and library files
  console.log('Copying static assets...');

  // Copy LICENSE
  fs.cpSync(fromRoot('LICENSE'), fromRoot('docs', 'LICENSE'), { force: true });

  // Copy HTML and CSS files from src/
  const srcFiles = fs.readdirSync(fromRoot('src'));
  for (const file of srcFiles) {
    if ((file.endsWith('.html') || file.endsWith('.css')) && notBackupFile(file)) {
      fs.cpSync(fromRoot('src', file), fromRoot('docs', file), { force: true });
    }
  }

  // Copy res (filtering out editor backup files without mutating src/res/)
  const resSrc = fromRoot('src', 'res');
  if (fs.existsSync(resSrc)) {
    fs.cpSync(resSrc, fromRoot('docs', 'res'), { recursive: true, force: true, filter: notBackupFile });
  }

  // Copy js/* files to docs/
  const jsDir = fromRoot('js');
  if (fs.existsSync(jsDir)) {
    const jsFiles = fs.readdirSync(jsDir);
    for (const file of jsFiles) {
      if (notBackupFile(file)) {
        fs.cpSync(path.join(jsDir, file), fromRoot('docs', file), { recursive: true, force: true, filter: notBackupFile });
      }
    }
  }

  // Copy locally installed jQuery for offline support (eliminating CDN dependency)
  const jqueryMinPath = fromRoot('node_modules', 'jquery', 'dist', 'jquery.min.js');
  if (!fs.existsSync(jqueryMinPath)) {
    throw new Error(`jQuery bundle not found at ${jqueryMinPath}. Run "npm ci" first.`);
  }
  fs.cpSync(jqueryMinPath, fromRoot('docs', 'jquery.min.js'), { force: true });

  // Copy source .ts files to docs/src/ and rewrite source maps to resolve under docs/ web root
  for (const file of srcFiles) {
    if (file.endsWith('.ts')) {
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
