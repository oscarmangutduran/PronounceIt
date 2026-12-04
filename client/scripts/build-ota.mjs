import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDir = path.resolve(__dirname, '..');
const otaRelDir = 'dist/_ota/android';
const otaAbsDir = path.join(clientDir, otaRelDir);

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  json: 'application/json',
  js: 'application/javascript',
  hbc: 'application/javascript',
  bundle: 'application/javascript',
};

function getMimeType(ext) {
  const clean = String(ext || '').replace(/^\./, '').toLowerCase();
  return MIME_BY_EXT[clean] || 'application/octet-stream';
}

function sha256Base64Url(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('base64url');
}

function md5Hex(buffer) {
  return crypto.createHash('md5').update(buffer).digest('hex');
}

function deterministicUuidFromString(input) {
  const hex = crypto.createHash('sha256').update(input).digest('hex');
  // Formatear como UUID v4 válido (RFC 4122) aceptado por java.util.UUID.fromString()
  const p1 = hex.slice(0, 8);
  const p2 = hex.slice(8, 12);
  const p3 = '4' + hex.slice(13, 16);
  const variantNibble = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, '0');
  const p4 = variantNibble + hex.slice(18, 20);
  const p5 = hex.slice(20, 32);
  return `${p1}-${p2}-${p3}-${p4}-${p5}`;
}

function toPosixPath(p) {
  return String(p || '').replace(/\\/g, '/').replace(/^\/+/, '');
}

function main() {
  const appJsonPath = path.join(clientDir, 'app.json');
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf-8'));
  const expoConfig = appJson.expo || {};
  const runtimeVersion =
    typeof expoConfig.runtimeVersion === 'string' && expoConfig.runtimeVersion.trim()
      ? expoConfig.runtimeVersion.trim()
      : '1.0.0';

  console.log(`\n📦 [OTA] Exportando bundle nativo Android (runtimeVersion=${runtimeVersion}, appVersion=${expoConfig.version || 'unknown'})...`);

  // Limpiar salida OTA previa
  fs.rmSync(otaAbsDir, { recursive: true, force: true });
  fs.mkdirSync(otaAbsDir, { recursive: true });

  const expoBin = path.resolve(clientDir, '..', 'node_modules', 'expo', 'bin', 'cli');
  const exportCmd = fs.existsSync(expoBin)
    ? `node "${expoBin}" export --platform android --output-dir "${otaRelDir}" --clear`
    : `npx expo export --platform android --output-dir "${otaRelDir}" --clear`;

  execSync(exportCmd, {
    cwd: clientDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      EXPO_NO_TELEMETRY: '1',
    },
  });

  const metadataPath = path.join(otaAbsDir, 'metadata.json');
  if (!fs.existsSync(metadataPath)) {
    throw new Error(`[OTA] No se generó ${metadataPath} tras expo export.`);
  }

  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
  const androidMeta = metadata?.fileMetadata?.android;
  if (!androidMeta || !androidMeta.bundle) {
    throw new Error('[OTA] metadata.json no contiene fileMetadata.android.bundle.');
  }

  const bundleRelPath = toPosixPath(androidMeta.bundle);
  const bundleAbsPath = path.join(otaAbsDir, bundleRelPath);
  if (!fs.existsSync(bundleAbsPath)) {
    throw new Error(`[OTA] No se encontró el bundle en ${bundleAbsPath}`);
  }

  const bundleBuffer = fs.readFileSync(bundleAbsPath);
  const launchAssetHash = sha256Base64Url(bundleBuffer);
  const launchAssetKey = md5Hex(bundleBuffer);

  const launchAsset = {
    hash: launchAssetHash,
    key: launchAssetKey,
    contentType: 'application/javascript',
    fileExtension: '.bundle',
    url: `/_ota/android/${bundleRelPath}`,
  };

  const assets = [];
  const seenKeys = new Set();

  for (const item of androidMeta.assets || []) {
    const assetRelPath = toPosixPath(item.path);
    const assetAbsPath = path.join(otaAbsDir, assetRelPath);
    if (!fs.existsSync(assetAbsPath)) {
      console.warn(`[OTA] Aviso: asset omitido (no existe): ${assetAbsPath}`);
      continue;
    }

    const assetBuffer = fs.readFileSync(assetAbsPath);
    const assetHash = sha256Base64Url(assetBuffer);
    const rawExt = String(item.ext || path.extname(assetRelPath) || '').replace(/^\./, '').toLowerCase();
    const fileExtension = rawExt ? `.${rawExt}` : '.bin';
    // Clave segura sin barras ni caracteres especiales (requerida por UpdatesUtils.isSafeFilename)
    const baseName = path.basename(assetRelPath).replace(/[^a-zA-Z0-9._-]/g, '');
    const assetKey = baseName || md5Hex(assetBuffer);

    const dedupId = `${assetKey}:${fileExtension}`;
    if (seenKeys.has(dedupId)) continue;
    seenKeys.add(dedupId);

    assets.push({
      hash: assetHash,
      key: assetKey,
      contentType: getMimeType(rawExt),
      fileExtension,
      url: `/_ota/android/${assetRelPath}`,
    });
  }

  // UUID determinista: solo cambia si cambia el bundle, algún asset o el runtimeVersion
  const fingerprintInput = [
    runtimeVersion,
    launchAsset.hash,
    ...assets.map((a) => `${a.key}:${a.hash}`).sort(),
  ].join('|');

  const updateId = deterministicUuidFromString(fingerprintInput);

  const otaManifest = {
    id: updateId,
    createdAt: new Date().toISOString(),
    runtimeVersion,
    appVersion: expoConfig.version || '1.7.4',
    platform: 'android',
    launchAsset,
    assets,
    metadata: {},
    extra: {
      expoClient: {
        name: expoConfig.name || 'PronounceIt',
        slug: expoConfig.slug || 'pronounceit',
        version: expoConfig.version || '1.7.4',
        runtimeVersion,
        orientation: expoConfig.orientation || 'default',
        userInterfaceStyle: expoConfig.userInterfaceStyle || 'dark',
      },
    },
  };

  const manifestOutPath = path.join(otaAbsDir, 'ota-manifest.json');
  fs.writeFileSync(manifestOutPath, JSON.stringify(otaManifest, null, 2), 'utf-8');

  console.log(`✅ [OTA] Manifiesto generado correctamente en ${manifestOutPath}`);
  console.log(`   - Update ID:      ${updateId}`);
  console.log(`   - RuntimeVersion: ${runtimeVersion}`);
  console.log(`   - Bundle:         ${launchAsset.url} (${(bundleBuffer.length / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`   - Assets:         ${assets.length} archivos\n`);
}

main();
