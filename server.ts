import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Background,
  GoogleGenAI,
  ImageReferenceType,
  ImageTask,
  ThinkingLevel,
  type Part,
} from '@google/genai';
import { getAuthConfig } from './server/auth/config.ts';
import type { AuthenticatedRequest } from './server/auth/middleware.ts';
import { createAuthRouters } from './server/auth/routes.ts';
import { SqliteAuthStore } from './server/auth/sqliteStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const VALID_UPSCALE_MODES = new Set(['photo', 'graphic', 'transparent', 'wonder3']);
const VALID_VECTOR_MODES = new Set(['basic', 'premium']);
const VALID_RESOLUTIONS = new Set(['1K', '2K', '4K']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const AI_RATE_WINDOW_MS = 5 * 60 * 1000;
const AI_RATE_MAX_REQUESTS = 20;
const AI_MAX_CONCURRENT = 4;

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_IMAGE_MODEL = 'openrouter/free';

type AiProvider = 'openrouter' | 'gemini';

class AiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiConfigError';
  }
}

class UpstreamAiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'UpstreamAiError';
    this.status = status;
  }
}

let cachedAiKey: string | null = null;
let cachedAiClient: GoogleGenAI | null = null;
let activeAiRequests = 0;
const aiRateLog = new Map<string, number[]>();

function getConfiguredOpenRouterKey(): string | null {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key || key === 'MY_OPENROUTER_API_KEY') return null;
  return key;
}

function getConfiguredGeminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function resolveAiProvider(): { provider: AiProvider | null; error?: string } {
  const explicit = process.env.AI_PROVIDER?.trim().toLowerCase() || '';
  if (explicit === 'openrouter') {
    return getConfiguredOpenRouterKey()
      ? { provider: 'openrouter' }
      : { provider: null, error: 'AI_PROVIDER is set to "openrouter", but OPENROUTER_API_KEY is not configured.' };
  }
  if (explicit === 'gemini') {
    return getConfiguredGeminiKey()
      ? { provider: 'gemini' }
      : { provider: null, error: 'AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured.' };
  }
  if (explicit) {
    return {
      provider: null,
      error: 'Invalid AI_PROVIDER setting. Use "openrouter", "gemini", or leave blank for auto-detect.',
    };
  }
  if (getConfiguredOpenRouterKey()) return { provider: 'openrouter' };
  if (getConfiguredGeminiKey()) return { provider: 'gemini' };
  return {
    provider: null,
    error: 'No AI API key is configured. Set OPENROUTER_API_KEY or GEMINI_API_KEY in server environment.',
  };
}

function requireAiProvider(): AiProvider {
  const resolved = resolveAiProvider();
  if (!resolved.provider) {
    throw new AiConfigError(resolved.error || 'No AI API key is configured.');
  }
  return resolved.provider;
}

function getOpenRouterImageModel(): string {
  return process.env.OPENROUTER_IMAGE_MODEL?.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL;
}

function getOpenRouterVectorModel(): string {
  return process.env.OPENROUTER_VECTOR_MODEL?.trim() || getOpenRouterImageModel();
}

function parseDataUrl(dataUrl: unknown): { mimeType: string; data: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1];
  const data = match[2];
  if (!ALLOWED_IMAGE_MIMES.has(mimeType) || data.length === 0 || data.length > 20_000_000) {
    return null;
  }
  return { mimeType, data };
}

function toDataUrl(img: { mimeType: string; data: string }): string {
  return `data:${img.mimeType};base64,${img.data}`;
}

function createImageBetaClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiKey();
  if (!apiKey) {
    throw new AiConfigError('GEMINI_API_KEY is not configured in server secrets.');
  }
  if (cachedAiClient && cachedAiKey === apiKey) {
    return cachedAiClient;
  }
  cachedAiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: 300_000,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
  return cachedAiClient;
}

function sanitizeSvg(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  const svgMatch = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) return null;
  let cleaned = svgMatch[0];
  // Strip executable/embedded active elements and inline event handlers
  cleaned = cleaned.replace(/<(script|foreignObject|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '');
  cleaned = cleaned.replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '');
  cleaned = cleaned.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  cleaned = cleaned.replace(/(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi, '');
  cleaned = cleaned.replace(/url\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, 'none');
  if (!/<svg\b/i.test(cleaned)) return null;
  return cleaned;
}

function extractImageAndSvgParts(response: {
  promptFeedback?: { blockReason?: string; blockReasonMessage?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        thought?: boolean;
        text?: string;
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
  }>;
}): {
  imageDataUrl: string | null;
  svgCode: string | null;
  noteText: string | null;
  blockDetail: string | null;
} {
  let imageDataUrl: string | null = null;
  let svgCode: string | null = null;
  let noteText: string | null = null;

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.thought) continue;
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      if (mime === 'image/svg+xml') {
        const decoded = Buffer.from(part.inlineData.data, 'base64').toString('utf-8');
        const sanitized = sanitizeSvg(decoded);
        if (sanitized && !svgCode) svgCode = sanitized;
      } else if (ALLOWED_IMAGE_MIMES.has(mime) && !imageDataUrl) {
        imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
      }
    } else if (part.text) {
      if (!svgCode) {
        const extracted = sanitizeSvg(part.text);
        if (extracted) svgCode = extracted;
      }
      if (!noteText) {
        noteText = part.text.trim();
      }
    }
  }

  let blockDetail: string | null = null;
  const blockReason = response.promptFeedback?.blockReason;
  const finishReason = response.candidates?.[0]?.finishReason;
  if (blockReason) {
    blockDetail = `Request was blocked by AI safety filters (${blockReason}).`;
  } else if (finishReason && finishReason !== 'STOP') {
    blockDetail = `AI generation stopped early (${finishReason}).`;
  }

  return { imageDataUrl, svgCode, noteText, blockDetail };
}

type OpenRouterContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

type OpenRouterImageEntry =
  | string
  | {
    type?: string;
    url?: string;
    b64_json?: string;
    image_url?: string | { url?: string };
  };

type OpenRouterResponseContentItem = {
  type?: string;
  text?: string;
  image_url?: string | { url?: string };
};

interface OpenRouterChatResponse {
  error?: { message?: string; code?: number | string };
  choices?: Array<{
    finish_reason?: string | null;
    native_finish_reason?: string | null;
    message?: {
      content?: string | OpenRouterResponseContentItem[] | null;
      images?: OpenRouterImageEntry[];
    };
  }>;
}

const OPENROUTER_BLOCKED_REASONS = new Set([
  'SAFETY',
  'PROHIBITED_CONTENT',
  'RECITATION',
  'IMAGE_SAFETY',
  'BLOCKLIST',
]);

function extractOpenRouterParts(payload: OpenRouterChatResponse): {
  imageDataUrl: string | null;
  svgCode: string | null;
  noteText: string | null;
  blockDetail: string | null;
} {
  let imageDataUrl: string | null = null;
  let svgCode: string | null = null;
  let noteText: string | null = null;

  const acceptDataUrl = (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return;
    const rasterMatch = trimmed.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (rasterMatch) {
      const mime = rasterMatch[1];
      const cleanedB64 = rasterMatch[2].replace(/\s+/g, '');
      if (ALLOWED_IMAGE_MIMES.has(mime) && cleanedB64.length > 0 && !imageDataUrl) {
        imageDataUrl = `data:${mime};base64,${cleanedB64}`;
      }
      return;
    }
    const svgMatch = trimmed.match(/^data:image\/svg\+xml;base64,([A-Za-z0-9+/=\s]+)$/);
    if (svgMatch) {
      const decoded = Buffer.from(svgMatch[1].replace(/\s+/g, ''), 'base64').toString('utf-8');
      const sanitized = sanitizeSvg(decoded);
      if (sanitized && !svgCode) svgCode = sanitized;
      return;
    }
    if (!trimmed.startsWith('data:')) {
      console.warn('[OpenRouter] Ignoring non-data image URL returned by model.');
    }
  };

  const choice = payload.choices?.[0];
  const images = choice?.message?.images ?? [];
  for (const entry of images) {
    if (typeof entry === 'string') {
      acceptDataUrl(entry);
    } else if (entry && typeof entry === 'object') {
      if (typeof entry.image_url === 'string') {
        acceptDataUrl(entry.image_url);
      } else if (entry.image_url && typeof entry.image_url.url === 'string') {
        acceptDataUrl(entry.image_url.url);
      } else if (typeof entry.url === 'string') {
        acceptDataUrl(entry.url);
      } else if (typeof entry.b64_json === 'string' && !imageDataUrl) {
        const cleaned = entry.b64_json.replace(/\s+/g, '');
        if (cleaned) imageDataUrl = `data:image/png;base64,${cleaned}`;
      }
    }
  }

  const content = choice?.message?.content;
  if (typeof content === 'string') {
    const sanitized = sanitizeSvg(content);
    if (sanitized && !svgCode) svgCode = sanitized;
    if (!imageDataUrl) {
      const inlineMatch = content.match(/data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+/);
      if (inlineMatch) acceptDataUrl(inlineMatch[0]);
    }
    if (content.trim() && !noteText) {
      noteText = content.trim();
    }
  } else if (Array.isArray(content)) {
    for (const part of content) {
      if (!part || typeof part !== 'object') continue;
      if (typeof part.image_url === 'string') {
        acceptDataUrl(part.image_url);
      } else if (part.image_url && typeof part.image_url.url === 'string') {
        acceptDataUrl(part.image_url.url);
      } else if (typeof part.text === 'string') {
        if (!svgCode) {
          const sanitized = sanitizeSvg(part.text);
          if (sanitized) svgCode = sanitized;
        }
        if (part.text.trim() && !noteText) {
          noteText = part.text.trim();
        }
      }
    }
  }

  let blockDetail: string | null = null;
  const finishReason = choice?.finish_reason ?? undefined;
  const nativeReason = choice?.native_finish_reason?.toUpperCase() ?? undefined;
  if (finishReason === 'content_filter' || (nativeReason && OPENROUTER_BLOCKED_REASONS.has(nativeReason))) {
    blockDetail = `Request was blocked by AI safety filters (${nativeReason || finishReason}).`;
  } else if (finishReason && finishReason.toLowerCase() !== 'stop') {
    blockDetail = `AI generation stopped early (${finishReason}).`;
  }

  return { imageDataUrl, svgCode, noteText, blockDetail };
}

async function callOpenRouterChat(params: {
  model: string;
  contentParts: OpenRouterContentPart[];
  modalities?: Array<'image' | 'text'>;
  imageSize?: '1K' | '2K' | '4K';
  signal: AbortSignal;
}) {
  const apiKey = getConfiguredOpenRouterKey();
  if (!apiKey) {
    throw new AiConfigError('OPENROUTER_API_KEY is not configured in server secrets.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-Title': process.env.OPENROUTER_APP_NAME?.trim() || 'EZ DTF Studio',
  };
  const siteUrl = process.env.OPENROUTER_SITE_URL?.trim();
  if (siteUrl) {
    headers['HTTP-Referer'] = siteUrl;
  }

  const sizeAttempts: Array<'1K' | '2K' | '4K' | undefined> =
    params.imageSize === '4K'
      ? ['4K', '2K', undefined]
      : params.imageSize === '2K'
        ? ['2K', undefined]
        : params.imageSize === '1K'
          ? ['1K', undefined]
          : [undefined];

  for (let i = 0; i < sizeAttempts.length; i++) {
    const sizeAttempt = sizeAttempts[i];
    const body: Record<string, unknown> = {
      model: params.model,
      messages: [
        {
          role: 'user',
          content: params.contentParts,
        },
      ],
    };
    if (params.modalities) {
      body.modalities = params.modalities;
    }
    if (sizeAttempt) {
      body.image_config = { image_size: sizeAttempt };
    }

    const combinedSignal = AbortSignal.any([params.signal, AbortSignal.timeout(300_000)]);
    const resp = await fetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers,
      signal: combinedSignal,
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      let upstreamMessage = `OpenRouter returned HTTP ${resp.status}`;
      try {
        const errText = await resp.text();
        if (errText) {
          const parsed = JSON.parse(errText) as { error?: { message?: string } };
          if (parsed?.error?.message) {
            upstreamMessage = parsed.error.message;
          }
        }
      } catch {
        // Ignore parse failures on non-JSON error responses
      }
      if (
        resp.status === 400 &&
        sizeAttempt !== undefined &&
        i < sizeAttempts.length - 1 &&
        /image_size|image_config/i.test(upstreamMessage)
      ) {
        console.warn(
          `[OpenRouter] Model "${params.model}" rejected image_size "${sizeAttempt}"; falling back to ${sizeAttempts[i + 1] ?? 'model default'}.`
        );
        continue;
      }
      throw new UpstreamAiError(resp.status, upstreamMessage);
    }

    const json = (await resp.json()) as OpenRouterChatResponse;
    if (json.error) {
      const code = typeof json.error.code === 'number' ? json.error.code : 502;
      throw new UpstreamAiError(code, json.error.message || 'OpenRouter API error.');
    }

    return extractOpenRouterParts(json);
  }

  throw new UpstreamAiError(500, 'OpenRouter request failed after image_size fallback.');
}

function getUpstreamErrorStatus(err: unknown): number | null {
  if (err instanceof UpstreamAiError) return err.status;
  if (!err || typeof err !== 'object') return null;
  const candidate = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  for (const val of [candidate.status, candidate.statusCode, candidate.code]) {
    if (typeof val === 'number' && val >= 400 && val <= 599) return val;
  }
  return null;
}

function sendAiError(res: Response, err: unknown, fallback: string) {
  if (res.headersSent || res.writableEnded) return;
  console.error('[AI Route Error]', err);

  if (err instanceof AiConfigError) {
    res.status(503).json({ error: err.message });
    return;
  }

  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('GEMINI_API_KEY') || msg.includes('OPENROUTER_API_KEY')) {
    res.status(503).json({ error: 'AI API key is not configured in server secrets.' });
    return;
  }

  if (err instanceof Error && err.name === 'AbortError') {
    res.status(499).json({ error: 'Request was cancelled.' });
    return;
  }

  if (err instanceof Error && err.name === 'TimeoutError') {
    res.status(504).json({ error: 'AI service timed out. Please retry.' });
    return;
  }

  const upstreamStatus = getUpstreamErrorStatus(err);
  if (upstreamStatus === 400) {
    res.status(400).json({ error: 'The AI service rejected the request inputs.' });
    return;
  }
  if (upstreamStatus === 403 && /limit exceeded|credit|quota/i.test(msg)) {
    res.status(402).json({ error: 'AI API key spend limit exceeded. Increase or clear the key limit in your provider dashboard.' });
    return;
  }
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    res.status(502).json({ error: 'AI service authentication failed. Check server API key configuration.' });
    return;
  }
  if (upstreamStatus === 402) {
    res.status(402).json({ error: 'AI service account has insufficient credits or quota.' });
    return;
  }
  if (upstreamStatus === 404) {
    res.status(404).json({
      error: /modalit/i.test(msg)
        ? `Configured model "${getOpenRouterImageModel()}" does not support image output. Set OPENROUTER_IMAGE_MODEL in .env to an image-output model (e.g., google/gemini-3.1-flash-lite-image, google/gemini-2.5-flash-image, or google/gemini-nano-banana-3).`
        : 'Configured AI model or endpoint was not found. Check your model ID in .env.',
    });
    return;
  }
  if (upstreamStatus === 429) {
    res.status(429).json({ error: 'AI service rate limit reached. Please wait a moment and retry.' });
    return;
  }
  if (upstreamStatus === 504 || /timeout|timed out/i.test(msg)) {
    res.status(504).json({ error: 'AI service timed out. Please retry.' });
    return;
  }
  if (upstreamStatus === 503) {
    res.status(503).json({ error: 'AI service is temporarily unavailable. Please retry.' });
    return;
  }

  res.status(500).json({ error: fallback });
}

function attachAbortController(_req: Request, res: Response): AbortController {
  const controller = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) {
      controller.abort();
    }
  };
  res.once('close', onClose);
  res.once('finish', () => {
    res.off('close', onClose);
  });
  return controller;
}

function aiGuardMiddleware(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const authReq = req as AuthenticatedRequest;
  const rateKey = authReq.authUser?.id
    ? `user:${authReq.authUser.id}`
    : req.ip || req.socket.remoteAddress || 'unknown';
  const prev = aiRateLog.get(rateKey) ?? [];
  const recent = prev.filter((ts) => now - ts < AI_RATE_WINDOW_MS);
  if (recent.length >= AI_RATE_MAX_REQUESTS) {
    aiRateLog.set(rateKey, recent);
    res.status(429).json({ error: 'Too many AI requests. Please wait a few minutes and try again.' });
    return;
  }
  recent.push(now);
  aiRateLog.set(rateKey, recent);
  if (aiRateLog.size > 1000) {
    for (const [k, list] of aiRateLog.entries()) {
      if (list.every((ts) => now - ts >= AI_RATE_WINDOW_MS)) {
        aiRateLog.delete(k);
      }
    }
  }

  if (activeAiRequests >= AI_MAX_CONCURRENT) {
    res.status(503).json({ error: 'Server is busy processing other AI requests. Please retry shortly.' });
    return;
  }

  activeAiRequests += 1;
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      activeAiRequests = Math.max(0, activeAiRequests - 1);
    }
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  const rawPort = process.env.PORT ? Number(process.env.PORT) : 3000;
  if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
    throw new Error(`Invalid PORT "${process.env.PORT}". Must be an integer between 1 and 65535.`);
  }
  const PORT = rawPort;
  const HOST = process.env.HOST?.trim() || '127.0.0.1';
  const authConfig = getAuthConfig(PORT);

  if (authConfig.trustProxyHops > 0) {
    app.set('trust proxy', authConfig.trustProxyHops);
  }

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  const authStore = new SqliteAuthStore(authConfig.authDbPath);
  const { authRouter, adminRouter, requireActiveUser, csrfOriginCheck } = createAuthRouters(
    authStore,
    authConfig
  );

  // Scope JSON body size limits cleanly per route group
  app.use('/api/auth', express.json({ limit: '100kb' }), authRouter);
  app.use('/api/admin', express.json({ limit: '100kb' }), adminRouter);
  app.use('/api/ai', express.json({ limit: '25mb' }));

  // Periodically prune expired/revoked sessions
  const sessionPruneTimer = setInterval(() => {
    void authStore.pruneExpiredSessions().catch((err) => {
      console.error('Failed to prune expired sessions:', err);
    });
  }, 60 * 60 * 1000);
  sessionPruneTimer.unref();

  // Lightweight capability check (requires active subscriber/admin session)
  app.get('/api/ai/status', requireActiveUser, (_req: Request, res: Response) => {
    const resolved = resolveAiProvider();
    res.json({
      configured: resolved.provider !== null,
      provider: resolved.provider,
    });
  });

  // 1. AI Upscale
  app.post('/api/ai/upscale', requireActiveUser, csrfOriginCheck, aiGuardMiddleware, async (req: Request, res: Response) => {
    const controller = attachAbortController(req, res);
    try {
      const parsed = parseDataUrl(req.body?.imageDataUrl);
      if (!parsed) {
        res.status(400).json({ error: 'Valid base64 PNG/JPEG/WebP artwork is required.' });
        return;
      }

      const rawMode = req.body?.mode === undefined ? 'graphic' : req.body.mode;
      if (typeof rawMode !== 'string' || !VALID_UPSCALE_MODES.has(rawMode)) {
        res.status(400).json({ error: 'Invalid upscale mode.' });
        return;
      }
      const mode = rawMode;

      const backgroundHex =
        typeof req.body?.backgroundHex === 'string' && HEX_COLOR_RE.test(req.body.backgroundHex)
          ? req.body.backgroundHex
          : '#ffffff';

      const provider = requireAiProvider();
      if (provider === 'openrouter') {
        const imageSize: '2K' | '4K' = mode === 'transparent' ? '2K' : '4K';
        const promptByMode: Record<string, string> = {
          photo:
            'Upscale and enhance this photographic DTF print artwork to crisp 4K print-ready resolution while faithfully preserving fine details, textures, colors, and clean edges.',
          graphic:
            'Upscale and sharpen this vector/graphic DTF print design to crisp 4K print-ready clarity with smooth edges, accurate flat colors, and sharp typography.',
          transparent:
            'Upscale and sharpen this DTF print artwork to crisp ultra-high-resolution detail. Preserve exact shapes, typography, and colors cleanly on a fully transparent background with crisp edges and zero halo artifacts.',
          wonder3: `Restore, sharpen, and upscale this apparel print graphic to crisp 4K print-ready clarity. Enhance fine textures, clean jagged lines and compression artifacts while faithfully preserving exact lettering, layout, and colors on a solid ${backgroundHex} background.`,
        };
        const { imageDataUrl, blockDetail } = await callOpenRouterChat({
          model: getOpenRouterImageModel(),
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(parsed) } },
            { type: 'text', text: promptByMode[mode] },
          ],
          modalities: ['image', 'text'],
          imageSize,
          signal: controller.signal,
        });
        if (controller.signal.aborted || res.writableEnded) return;
        if (!imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'AI Upscale did not return an image. Please retry.' });
          return;
        }
        res.json({ imageDataUrl });
        return;
      }

      const ai = createImageBetaClient();

      if (mode === 'photo' || mode === 'graphic') {
        const response = await ai.models.generateContent({
          model: 'gemini-nano-banana-3',
          contents: {
            parts: [
              {
                inlineData: {
                  data: parsed.data,
                  mimeType: parsed.mimeType,
                },
              },
            ],
          },
          config: {
            abortSignal: controller.signal,
            imageConfig: {
              task: ImageTask.UPSCALE,
              imageSize: '4K',
            },
          },
        });
        if (controller.signal.aborted || res.writableEnded) return;
        const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
        if (!imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'AI Upscale did not return an image. Please retry.' });
          return;
        }
        res.json({ imageDataUrl });
        return;
      }

      if (mode === 'transparent') {
        const response = await ai.models.generateContent({
          model: 'gemini-nano-banana-3',
          contents: {
            parts: [
              {
                inlineData: {
                  data: parsed.data,
                  mimeType: parsed.mimeType,
                },
              },
              {
                text: 'Upscale and sharpen this DTF print artwork to crisp ultra-high-resolution detail. Preserve exact shapes, typography, and colors cleanly on a fully transparent background with crisp edges and zero halo artifacts.',
              },
            ],
          },
          config: {
            abortSignal: controller.signal,
            imageConfig: {
              imageSize: '2K',
              background: Background.TRANSPARENT,
            },
          },
        });
        if (controller.signal.aborted || res.writableEnded) return;
        const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
        if (!imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'Transparent AI Upscale did not return an image.' });
          return;
        }
        res.json({ imageDataUrl });
        return;
      }

      // Wonder 3 creative detail restoration & print polish
      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-3',
        contents: {
          parts: [
            {
              inlineData: {
                data: parsed.data,
                mimeType: parsed.mimeType,
              },
            },
            {
              text: `Restore, sharpen, and upscale this apparel print graphic to crisp 4K print-ready clarity. Enhance fine textures, clean jagged lines and compression artifacts while faithfully preserving exact lettering, layout, and colors on a solid ${backgroundHex} background.`,
            },
          ],
        },
        config: {
          abortSignal: controller.signal,
          imageConfig: {
            imageSize: '4K',
          },
        },
      });
      if (controller.signal.aborted || res.writableEnded) return;
      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: blockDetail || 'Wonder 3 Upscale did not return an image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Upscale failed.');
    }
  });

  // 2. AI Image Edit (Entire design OR Hard-Mask Region + optional up to 4 reference images)
  app.post('/api/ai/edit', requireActiveUser, csrfOriginCheck, aiGuardMiddleware, async (req: Request, res: Response) => {
    const controller = attachAbortController(req, res);
    try {
      const baseImg = parseDataUrl(req.body?.imageDataUrl);
      if (!baseImg) {
        res.status(400).json({ error: 'Valid base64 artwork image is required.' });
        return;
      }

      const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!rawPrompt || rawPrompt.length > 2000) {
        res.status(400).json({ error: 'Please enter an edit prompt (1 to 2000 characters).' });
        return;
      }

      const resolution =
        typeof req.body?.resolution === 'string' && VALID_RESOLUTIONS.has(req.body.resolution)
          ? (req.body.resolution as '1K' | '2K' | '4K')
          : '2K';

      const transparentBg = req.body?.transparentBg === true;

      let maskImg: { mimeType: string; data: string } | null = null;
      if (req.body?.maskDataUrl !== undefined && req.body?.maskDataUrl !== null && req.body?.maskDataUrl !== '') {
        maskImg = parseDataUrl(req.body.maskDataUrl);
        if (!maskImg) {
          res.status(400).json({ error: 'Invalid mask image data URL.' });
          return;
        }
      }

      const refList: Array<{ mimeType: string; data: string }> = [];
      if (req.body?.referenceImages !== undefined) {
        if (!Array.isArray(req.body.referenceImages) || req.body.referenceImages.length > 4) {
          res.status(400).json({ error: 'referenceImages must be an array of at most 4 images.' });
          return;
        }
        for (const refItem of req.body.referenceImages) {
          const parsedRef = parseDataUrl(refItem);
          if (!parsedRef) {
            res.status(400).json({ error: 'Every reference image must be a valid base64 PNG/JPEG/WebP data URL.' });
            return;
          }
          refList.push(parsedRef);
        }
      }

      const provider = requireAiProvider();
      if (provider === 'openrouter') {
        const contentParts: OpenRouterContentPart[] = [
          { type: 'image_url', image_url: { url: toDataUrl(baseImg) } },
        ];
        if (maskImg) {
          contentParts.push({ type: 'image_url', image_url: { url: toDataUrl(maskImg) } });
        }
        for (const ref of refList) {
          contentParts.push({ type: 'image_url', image_url: { url: toDataUrl(ref) } });
        }

        const bgInstruction = transparentBg
          ? ' Output the final artwork on a 100% transparent background with crisp DTF print-ready edges and zero halo.'
          : '';
        const editPrompt = maskImg
          ? `Image 1 is the base DTF print artwork and Image 2 is the black-and-white edit mask (white = area to edit, black = preserve unchanged)${refList.length > 0 ? '; subsequent images are style/element references' : ''}. Edit ONLY the masked white region according to these instructions while keeping all unmasked areas completely unchanged:${bgInstruction} ${rawPrompt}`
          : `Edit this DTF apparel graphic according to these instructions while keeping clean, print-ready artwork edges${refList.length > 0 ? ' (incorporating the attached reference images as guided)' : ''}:${bgInstruction} ${rawPrompt}`;
        contentParts.push({ type: 'text', text: editPrompt });

        const { imageDataUrl, blockDetail } = await callOpenRouterChat({
          model: getOpenRouterImageModel(),
          contentParts,
          modalities: ['image', 'text'],
          imageSize: resolution,
          signal: controller.signal,
        });
        if (controller.signal.aborted || res.writableEnded) return;
        if (!imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'AI Image Edit did not return an edited image.' });
          return;
        }
        res.json({ imageDataUrl });
        return;
      }

      const parts: Part[] = [];
      if (maskImg) {
        parts.push({
          inlineData: { data: baseImg.data, mimeType: baseImg.mimeType },
          imageMetadata: { referenceType: ImageReferenceType.BASE_IMAGE },
        });
        parts.push({
          inlineData: { data: maskImg.data, mimeType: maskImg.mimeType },
          imageMetadata: { referenceType: ImageReferenceType.MASK },
        });
      } else {
        parts.push({
          inlineData: { data: baseImg.data, mimeType: baseImg.mimeType },
        });
      }

      for (const ref of refList) {
        parts.push({
          inlineData: { data: ref.data, mimeType: ref.mimeType },
        });
      }

      parts.push({
        text: maskImg
          ? `Edit ONLY the masked region of this DTF print design according to these instructions while keeping all unmasked areas completely unchanged: ${rawPrompt}`
          : `Edit this DTF apparel graphic according to these instructions while keeping clean, print-ready artwork edges: ${rawPrompt}`,
      });

      const ai = createImageBetaClient();
      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-3',
        contents: { parts },
        config: {
          abortSignal: controller.signal,
          imageConfig: {
            imageSize: resolution,
            ...(transparentBg ? { background: Background.TRANSPARENT } : {}),
          },
        },
      });

      if (controller.signal.aborted || res.writableEnded) return;
      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: blockDetail || 'AI Image Edit did not return an edited image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Image Edit failed.');
    }
  });

  // 3. AI Vector (Layered SVG generation via ImageTask.SVG_LAYERING)
  app.post('/api/ai/vector', requireActiveUser, csrfOriginCheck, aiGuardMiddleware, async (req: Request, res: Response) => {
    const controller = attachAbortController(req, res);
    try {
      const baseImg = parseDataUrl(req.body?.imageDataUrl);
      if (!baseImg) {
        res.status(400).json({ error: 'Valid base64 artwork image is required.' });
        return;
      }

      const rawVectorMode = req.body?.vectorizerMode === undefined ? 'basic' : req.body.vectorizerMode;
      if (typeof rawVectorMode !== 'string' || !VALID_VECTOR_MODES.has(rawVectorMode)) {
        res.status(400).json({ error: 'Invalid vectorizerMode. Expected "basic" or "premium".' });
        return;
      }
      const vectorizerMode = rawVectorMode as 'basic' | 'premium';

      const provider = requireAiProvider();
      if (provider === 'openrouter') {
        const model = getOpenRouterVectorModel();
        const vectorPrompt =
          vectorizerMode === 'premium'
            ? 'Convert this apparel artwork into a clean, razor-sharp, layered vector graphic. Output a complete, self-contained `<svg xmlns="http://www.w3.org/2000/svg" ...>...</svg>` with crisp color shapes, smooth Bezier paths, and accurate typography ready for DTF printing (no scripts or external links).'
            : 'Vectorize this artwork into a clean layered graphic preserving smooth gradients, crisp edges, and exact shapes. Return a self-contained `<svg xmlns="http://www.w3.org/2000/svg" ...>...</svg>` (no scripts or external links).';
        const { imageDataUrl, svgCode, blockDetail } = await callOpenRouterChat({
          model,
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(baseImg) } },
            { type: 'text', text: vectorPrompt },
          ],
          signal: controller.signal,
        });
        if (controller.signal.aborted || res.writableEnded) return;
        if (!svgCode && !imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'AI Vectorizer did not return vector output.' });
          return;
        }
        res.json({ svgCode, imageDataUrl });
        return;
      }

      const ai = createImageBetaClient();

      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-3',
        contents: {
          parts: [
            {
              inlineData: {
                data: baseImg.data,
                mimeType: baseImg.mimeType,
              },
            },
            {
              text:
                vectorizerMode === 'premium'
                  ? 'Convert this apparel artwork into a clean, razor-sharp, layered vector SVG graphic with crisp color shapes, smooth Bezier paths, and accurate typography ready for DTF printing.'
                  : 'Vectorize this artwork into a clean layered SVG preserving smooth gradients, crisp edges, and exact shapes.',
            },
          ],
        },
        config: {
          abortSignal: controller.signal,
          imageConfig: {
            task: ImageTask.SVG_LAYERING,
          },
          thinkingConfig: {
            thinkingLevel:
              vectorizerMode === 'premium' ? ThinkingLevel.HIGH : ThinkingLevel.MEDIUM,
          },
        },
      });

      if (controller.signal.aborted || res.writableEnded) return;
      const { imageDataUrl, svgCode, blockDetail } = extractImageAndSvgParts(response);
      if (!svgCode && !imageDataUrl) {
        res.status(502).json({ error: blockDetail || 'AI Vectorizer did not return vector output.' });
        return;
      }

      res.json({
        svgCode,
        imageDataUrl,
      });
    } catch (err) {
      sendAiError(res, err, 'AI Vector conversion failed.');
    }
  });

  // 4. AI Background Remove (Transparent RGBA PNG cutout)
  app.post('/api/ai/remove-bg', requireActiveUser, csrfOriginCheck, aiGuardMiddleware, async (req: Request, res: Response) => {
    const controller = attachAbortController(req, res);
    try {
      const baseImg = parseDataUrl(req.body?.imageDataUrl);
      if (!baseImg) {
        res.status(400).json({ error: 'Valid base64 artwork image is required.' });
        return;
      }

      const provider = requireAiProvider();
      if (provider === 'openrouter') {
        const { imageDataUrl, blockDetail } = await callOpenRouterChat({
          model: getOpenRouterImageModel(),
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(baseImg) } },
            {
              type: 'text',
              text: 'Remove the background completely and isolate the foreground graphic design on a 100% transparent background. Keep every edge, letter, and fine detail razor sharp for DTF garment transfer printing with zero white or colored fringe halo.',
            },
          ],
          modalities: ['image', 'text'],
          imageSize: '2K',
          signal: controller.signal,
        });
        if (controller.signal.aborted || res.writableEnded) return;
        if (!imageDataUrl) {
          res.status(502).json({ error: blockDetail || 'AI Background Remove did not return a transparent image.' });
          return;
        }
        res.json({ imageDataUrl });
        return;
      }

      const ai = createImageBetaClient();
      const response = await ai.models.generateContent({
        model: 'gemini-nano-banana-3',
        contents: {
          parts: [
            {
              inlineData: {
                data: baseImg.data,
                mimeType: baseImg.mimeType,
              },
            },
            {
              text: 'Remove the background completely and isolate the foreground graphic design on a 100% transparent background. Keep every edge, letter, and fine detail razor sharp for DTF garment transfer printing with zero white or colored fringe halo.',
            },
          ],
        },
        config: {
          abortSignal: controller.signal,
          imageConfig: {
            background: Background.TRANSPARENT,
            imageSize: '2K',
          },
        },
      });

      if (controller.signal.aborted || res.writableEnded) return;
      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: blockDetail || 'AI Background Remove did not return a transparent image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Background Remove failed.');
    }
  });

  // Return JSON 404 for unknown API endpoints before SPA/Vite fallback
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Handle JSON/body-parser errors (413 payload too large, 400 malformed JSON) as JSON
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err || typeof err !== 'object') {
      next(err);
      return;
    }
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr.type === 'entity.too.large' || bodyErr.status === 413) {
      res.status(413).json({ error: 'Upload exceeds the 25 MB request limit. Try smaller or fewer reference images.' });
      return;
    }
    if (bodyErr.type === 'entity.parse.failed' || bodyErr.status === 400) {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('[Unhandled Server Error]', err);
    if (!res.headersSent && !res.writableEnded) {
      res.status(500).json({ error: 'Internal server error.' });
    }
    void next;
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      console.warn('Production build missing dist/index.html. Run "npm run build" before "npm start".');
    }
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).json({ error: 'Production assets are not built yet. Run "npm run build".' });
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`EZ DTF Studio server listening on http://${HOST}:${PORT}`);
  });
  server.requestTimeout = 360_000;
  server.on('error', (err) => {
    console.error('EZ DTF Studio server error:', err);
    process.exit(1);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down EZ DTF Studio server...`);
    clearInterval(sessionPruneTimer);
    server.close(() => {
      try {
        authStore.close();
      } catch {
        // ignore close errors
      }
      process.exit(0);
    });
    setTimeout(() => {
      try {
        authStore.close();
      } catch {
        // ignore close errors
      }
      process.exit(1);
    }, 5000).unref();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start EZ DTF Studio server:', err);
  process.exit(1);
});
