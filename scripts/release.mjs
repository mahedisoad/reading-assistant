import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeExtensionIdFromKey } from './ext-id.mjs';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const distDir = path.join(root, 'dist');
const releaseDir = path.join(root, 'release');
const zipName = `reading-assistant-v${version}.zip`;
const zipPath = path.join(releaseDir, zipName);

execSync('npm run build', { stdio: 'inherit' });

// Strip any source maps if generated
for (const entry of fs.readdirSync(distDir, { recursive: true })) {
  const full = path.join(distDir, String(entry));
  if (full.endsWith('.map') && fs.statSync(full).isFile()) {
    fs.unlinkSync(full);
  }
}

const distManifestPath = path.join(distDir, 'manifest.json');
if (!fs.existsSync(distManifestPath)) {
  throw new Error('dist/manifest.json missing after build');
}
const distManifest = JSON.parse(fs.readFileSync(distManifestPath, 'utf8'));
if (distManifest.version !== version) {
  throw new Error(`Version mismatch: package.json=${version}, manifest.json=${distManifest.version}`);
}
if (!distManifest.key) {
  throw new Error('dist/manifest.json is missing fixed "key"');
}

fs.mkdirSync(releaseDir, { recursive: true });
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

if (process.platform === 'win32') {
  execSync(
    `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${distDir}', '${zipPath}', [System.IO.Compression.CompressionLevel]::Optimal, $false)"`,
    { stdio: 'inherit' },
  );
} else {
  execSync(`cd "${distDir}" && zip -r "${zipPath}" .`, { stdio: 'inherit' });
}

// Verify zip contents by extracting to a temp folder
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-release-check-'));
try {
  if (process.platform === 'win32') {
    execSync(
      `powershell -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath}', '${tmpDir}')"`,
      { stdio: 'inherit' },
    );
  } else {
    execSync(`unzip -q "${zipPath}" -d "${tmpDir}"`, { stdio: 'inherit' });
  }

  const unzippedManifestPath = path.join(tmpDir, 'manifest.json');
  if (!fs.existsSync(unzippedManifestPath)) {
    throw new Error('manifest.json is not at the root of the release zip');
  }
  const unzippedManifest = JSON.parse(fs.readFileSync(unzippedManifestPath, 'utf8'));
  if (unzippedManifest.version !== version) {
    throw new Error(`Unzipped manifest version (${unzippedManifest.version}) !== ${version}`);
  }
  const extId = computeExtensionIdFromKey(unzippedManifest.key);
  console.log(`Release verified: ${zipPath}`);
  console.log(`Manifest version: ${unzippedManifest.version}`);
  console.log(`Extension ID: ${extId}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
