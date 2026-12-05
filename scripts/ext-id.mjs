import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function computeExtensionIdFromKey(base64Key) {
  const der = Buffer.from(base64Key, 'base64');
  const hash = crypto.createHash('sha256').update(der).digest('hex').slice(0, 32);
  let id = '';
  for (const ch of hash) {
    const val = Number.parseInt(ch, 16);
    id += String.fromCharCode(97 + val); // 'a'..'p'
  }
  return id;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const manifestPath = path.resolve(process.cwd(), 'extension/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.key) {
    console.error('No "key" field found in extension/manifest.json');
    process.exit(1);
  }
  console.log(computeExtensionIdFromKey(manifest.key));
}
