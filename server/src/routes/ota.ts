import { Router, Request, Response } from 'express';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';

const router = Router();

interface OtaAsset {
  hash: string;
  key: string;
  contentType: string;
  fileExtension?: string;
  url: string;
}

interface StoredOtaManifest {
  id: string;
  createdAt: string;
  runtimeVersion: string;
  appVersion?: string;
  platform?: string;
  launchAsset: OtaAsset;
  assets: OtaAsset[];
  metadata?: Record<string, any>;
  extra?: Record<string, any>;
}

const DEFAULT_PUBLIC_ORIGIN = 'https://pronounceit-sand.vercel.app';
const ALLOWED_PLATFORMS = new Set(['android', 'ios']);

function resolvePublicOrigin(req: Request): string {
  const configured = (process.env.OTA_PUBLIC_ORIGIN || '').trim().replace(/\/+$/, '');
  if (configured) return configured;

  const forwardedHost = req.headers['x-forwarded-host'];
  const hostHeader =
    (typeof forwardedHost === 'string' && forwardedHost.split(',')[0]?.trim()) ||
    (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');

  if (hostHeader) {
    const forwardedProto = req.headers['x-forwarded-proto'];
    const proto =
      (typeof forwardedProto === 'string' && forwardedProto.split(',')[0]?.trim()) ||
      (hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1') ? 'http' : 'https');
    return `${proto}://${hostHeader}`;
  }

  return DEFAULT_PUBLIC_ORIGIN;
}

function toAbsoluteUrl(urlOrPath: string, origin: string): string {
  if (/^https?:\/\//i.test(urlOrPath)) {
    return urlOrPath;
  }
  const normalizedPath = urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`;
  return `${origin}${normalizedPath}`;
}

async function loadOtaManifest(platform: string, origin: string): Promise<StoredOtaManifest | null> {
  // 1. Intentar lectura directa del disco local (útil en desarrollo local o despliegues no serverless)
  const localCandidates = [
    path.resolve(process.cwd(), 'client', 'dist', '_ota', platform, 'ota-manifest.json'),
    path.resolve(process.cwd(), '..', 'client', 'dist', '_ota', platform, 'ota-manifest.json'),
  ];

  for (const candidate of localCandidates) {
    try {
      const raw = await fs.readFile(candidate, 'utf-8');
      return JSON.parse(raw) as StoredOtaManifest;
    } catch {
      // No existe en disco local; continuar
    }
  }

  // 2. En Vercel serverless, el contenido de client/dist/_ota se sirve como estático desde el CDN
  const manifestUrl = `${origin}/_ota/${platform}/ota-manifest.json?ts=${Date.now()}`;
  try {
    const response = await fetch(manifestUrl, {
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) {
      return null;
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return null;
    }
    return (await response.json()) as StoredOtaManifest;
  } catch (err) {
    console.warn(`[OTA] No se pudo obtener ota-manifest.json desde ${manifestUrl}:`, err);
    return null;
  }
}

function buildProtocolManifest(stored: StoredOtaManifest, origin: string) {
  return {
    id: stored.id,
    createdAt: stored.createdAt,
    runtimeVersion: stored.runtimeVersion,
    launchAsset: {
      ...stored.launchAsset,
      url: toAbsoluteUrl(stored.launchAsset.url, origin),
    },
    assets: (stored.assets || []).map((asset) => ({
      ...asset,
      url: toAbsoluteUrl(asset.url, origin),
    })),
    metadata: stored.metadata || {},
    extra: stored.extra || {},
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/ota/manifest
// Implementa el protocolo oficial Expo Updates v1 (self-hosted en Vercel)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/manifest', async (req: Request, res: Response) => {
  res.setHeader('expo-protocol-version', '1');
  res.setHeader('expo-sfv-version', '0');
  res.setHeader('cache-control', 'private, max-age=0, no-store');

  try {
    const rawPlatform = String(
      req.headers['expo-platform'] || req.query.platform || 'android'
    )
      .trim()
      .toLowerCase();

    if (!ALLOWED_PLATFORMS.has(rawPlatform)) {
      return res.status(400).json({ error: 'Plataforma no soportada. Usa android o ios.' });
    }

    const requestedRuntime = String(
      req.headers['expo-runtime-version'] || req.query['runtime-version'] || ''
    ).trim();

    const currentUpdateId = String(req.headers['expo-current-update-id'] || '')
      .trim()
      .toLowerCase();

    const origin = resolvePublicOrigin(req);
    const stored = await loadOtaManifest(rawPlatform, origin);

    if (!stored || !stored.id || !stored.launchAsset?.url) {
      return res.status(204).end();
    }

    // Seguridad ABI: solo entregar el bundle OTA si coincide el runtimeVersion nativo
    if (requestedRuntime && stored.runtimeVersion !== requestedRuntime) {
      return res.status(204).end();
    }

    // Si el dispositivo ya tiene aplicada esta misma versión OTA, responder 204 (sin cambios)
    if (currentUpdateId && currentUpdateId === stored.id.toLowerCase()) {
      return res.status(204).end();
    }

    const manifestPayload = buildProtocolManifest(stored, origin);
    const manifestJson = JSON.stringify(manifestPayload);
    const acceptHeader = String(req.headers.accept || '').toLowerCase();

    if (acceptHeader.includes('multipart/mixed')) {
      const boundary = `expo-ota-${crypto.randomBytes(12).toString('hex')}`;
      const multipartBody =
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="manifest"\r\n` +
        `Content-Type: application/json; charset=utf-8\r\n` +
        `\r\n` +
        `${manifestJson}\r\n` +
        `--${boundary}--\r\n`;

      res.setHeader('Content-Type', `multipart/mixed; boundary=${boundary}`);
      return res.status(200).send(multipartBody);
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(manifestJson);
  } catch (error) {
    console.error('[OTA] Error sirviendo /api/ota/manifest:', error);
    return res.status(500).json({ error: 'Error interno al consultar actualizaciones OTA.' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/ota/status
// Resumen de diagnóstico público del estado OTA publicado para Android
// ─────────────────────────────────────────────────────────────────────────────
router.get('/status', async (req: Request, res: Response) => {
  try {
    const origin = resolvePublicOrigin(req);
    const stored = await loadOtaManifest('android', origin);

    if (!stored) {
      return res.json({
        available: false,
        platform: 'android',
        message: 'No hay ningún paquete OTA publicado todavía.',
      });
    }

    return res.json({
      available: true,
      platform: 'android',
      updateId: stored.id,
      runtimeVersion: stored.runtimeVersion,
      appVersion: stored.appVersion || stored.extra?.expoClient?.version || null,
      createdAt: stored.createdAt,
      assetsCount: (stored.assets || []).length,
      launchAssetUrl: toAbsoluteUrl(stored.launchAsset.url, origin),
    });
  } catch (error) {
    console.error('[OTA] Error en /api/ota/status:', error);
    return res.status(500).json({ error: 'Error consultando el estado OTA.' });
  }
});

export default router;
