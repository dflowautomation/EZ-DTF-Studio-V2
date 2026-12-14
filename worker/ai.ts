import type { WorkerEnv } from './types.ts';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const VALID_UPSCALE_MODES = new Set(['photo', 'graphic', 'transparent', 'wonder3']);
const VALID_VECTOR_MODES = new Set(['basic', 'premium']);
const VALID_RESOLUTIONS = new Set(['1K', '2K', '4K']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_IMAGE_MODEL = 'openrouter/free';
const GEMINI_GENERATE_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent';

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

function getConfiguredOpenRouterKey(env: WorkerEnv): string | null {
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key || key === 'MY_OPENROUTER_API_KEY') return null;
  return key;
}

function getConfiguredGeminiKey(env: WorkerEnv): string | null {
  const key = env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return key;
}

function resolveAiProvider(env: WorkerEnv): { provider: AiProvider | null; error?: string } {
  const explicit = env.AI_PROVIDER?.trim().toLowerCase() || '';
  if (explicit === 'openrouter') {
    return getConfiguredOpenRouterKey(env)
      ? { provider: 'openrouter' }
      : {
          provider: null,
          error: 'AI_PROVIDER is set to "openrouter", but OPENROUTER_API_KEY is not configured.',
        };
  }
  if (explicit === 'gemini') {
    return getConfiguredGeminiKey(env)
      ? { provider: 'gemini' }
      : {
          provider: null,
          error: 'AI_PROVIDER is set to "gemini", but GEMINI_API_KEY is not configured.',
        };
  }
  if (explicit) {
    return {
      provider: null,
      error: 'Invalid AI_PROVIDER setting. Use "openrouter", "gemini", or leave blank for auto-detect.',
    };
  }
  if (getConfiguredOpenRouterKey(env)) return { provider: 'openrouter' };
  if (getConfiguredGeminiKey(env)) return { provider: 'gemini' };
  return {
    provider: null,
    error: 'No AI API key is configured. Set OPENROUTER_API_KEY or GEMINI_API_KEY in Worker secrets.',
  };
}

function requireAiProvider(env: WorkerEnv): AiProvider {
  const resolved = resolveAiProvider(env);
  if (!resolved.provider) {
    throw new AiConfigError(resolved.error || 'No AI API key is configured.');
  }
  return resolved.provider;
}

function getOpenRouterImageModel(env: WorkerEnv): string {
  return env.OPENROUTER_IMAGE_MODEL?.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL;
}

function getOpenRouterVectorModel(env: WorkerEnv): string {
  return env.OPENROUTER_VECTOR_MODEL?.trim() || getOpenRouterImageModel(env);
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

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function sanitizeSvg(rawSvg: string): string | null {
  const trimmed = rawSvg.trim();
  const svgMatch = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!svgMatch) return null;
  let cleaned = svgMatch[0];
  cleaned = cleaned.replace(/<(script|foreignObject|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '');
  cleaned = cleaned.replace(/<(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '');
  cleaned = cleaned.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  cleaned = cleaned.replace(
    /(?:href|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
    ''
  );
  cleaned = cleaned.replace(/url\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, 'none');
  if (!/<svg\b/i.test(cleaned)) return null;
  return cleaned;
}

interface GeminiGenerateResponse {
  error?: { message?: string; code?: number };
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
}

function extractImageAndSvgParts(response: GeminiGenerateResponse): {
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
        const decoded = decodeBase64Utf8(part.inlineData.data);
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

async function callGeminiGenerate(
  env: WorkerEnv,
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<GeminiGenerateResponse> {
  const apiKey = getConfiguredGeminiKey(env);
  if (!apiKey) {
    throw new AiConfigError('GEMINI_API_KEY is not configured in Worker secrets.');
  }

  const resp = await fetch(`${GEMINI_GENERATE_URL}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'aistudio-build',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!resp.ok) {
    let upstreamMessage = `Gemini returned HTTP ${resp.status}`;
    try {
      const text = await resp.text();
      if (text) {
        const parsed = JSON.parse(text) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          upstreamMessage = parsed.error.message;
        }
      }
    } catch {
      // ignore non-JSON error
    }
    throw new UpstreamAiError(resp.status, upstreamMessage);
  }

  const json = (await resp.json()) as GeminiGenerateResponse;
  if (json.error) {
    const code = typeof json.error.code === 'number' ? json.error.code : 502;
    throw new UpstreamAiError(code, json.error.message || 'Gemini API error.');
  }
  return json;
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
      const decoded = decodeBase64Utf8(svgMatch[1].replace(/\s+/g, ''));
      const sanitized = sanitizeSvg(decoded);
      if (sanitized && !svgCode) svgCode = sanitized;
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
  if (
    finishReason === 'content_filter' ||
    (nativeReason && OPENROUTER_BLOCKED_REASONS.has(nativeReason))
  ) {
    blockDetail = `Request was blocked by AI safety filters (${nativeReason || finishReason}).`;
  } else if (finishReason && finishReason.toLowerCase() !== 'stop') {
    blockDetail = `AI generation stopped early (${finishReason}).`;
  }

  return { imageDataUrl, svgCode, noteText, blockDetail };
}

async function callOpenRouterChat(params: {
  env: WorkerEnv;
  model: string;
  contentParts: OpenRouterContentPart[];
  modalities?: Array<'image' | 'text'>;
  imageSize?: '1K' | '2K' | '4K';
  signal?: AbortSignal;
}) {
  const apiKey = getConfiguredOpenRouterKey(params.env);
  if (!apiKey) {
    throw new AiConfigError('OPENROUTER_API_KEY is not configured in Worker secrets.');
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-Title': params.env.OPENROUTER_APP_NAME?.trim() || 'EZ DTF Studio',
  };
  const siteUrl = params.env.OPENROUTER_SITE_URL?.trim();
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

    const resp = await fetch(OPENROUTER_CHAT_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: params.signal,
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
        // ignore non-JSON error
      }
      if (
        resp.status === 400 &&
        sizeAttempt !== undefined &&
        i < sizeAttempts.length - 1 &&
        /image_size|image_config/i.test(upstreamMessage)
      ) {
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

function aiErrorJson(
  err: unknown,
  env: WorkerEnv,
  fallback: string,
  jsonFn: (data: unknown, status?: number) => Response
): Response {
  if (err instanceof AiConfigError) {
    return jsonFn({ error: err.message }, 503);
  }
  const msg = err instanceof Error ? err.message : '';
  if (msg.includes('GEMINI_API_KEY') || msg.includes('OPENROUTER_API_KEY')) {
    return jsonFn({ error: 'AI API key is not configured in Worker secrets.' }, 503);
  }
  if (err instanceof Error && err.name === 'AbortError') {
    return jsonFn({ error: 'Request was cancelled.' }, 499);
  }
  if (err instanceof Error && err.name === 'TimeoutError') {
    return jsonFn({ error: 'AI service timed out. Please retry.' }, 504);
  }

  const upstreamStatus = getUpstreamErrorStatus(err);
  if (upstreamStatus === 400) {
    return jsonFn({ error: 'The AI service rejected the request inputs.' }, 400);
  }
  if (upstreamStatus === 403 && /limit exceeded|credit|quota/i.test(msg)) {
    return jsonFn(
      {
        error:
          'AI API key spend limit exceeded. Increase or clear the key limit in your provider dashboard.',
      },
      402
    );
  }
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    return jsonFn(
      { error: 'AI service authentication failed. Check server API key configuration.' },
      502
    );
  }
  if (upstreamStatus === 402) {
    return jsonFn({ error: 'AI service account has insufficient credits or quota.' }, 402);
  }
  if (upstreamStatus === 404) {
    return jsonFn(
      {
        error: /modalit/i.test(msg)
          ? `Configured model "${getOpenRouterImageModel(env)}" does not support image output.`
          : 'Configured AI model or endpoint was not found. Check your Worker model variable.',
      },
      404
    );
  }
  if (upstreamStatus === 429) {
    return jsonFn(
      { error: 'AI service rate limit reached. Please wait a moment and retry.' },
      429
    );
  }
  if (upstreamStatus === 504 || /timeout|timed out/i.test(msg)) {
    return jsonFn({ error: 'AI service timed out. Please retry.' }, 504);
  }
  if (upstreamStatus === 503) {
    return jsonFn({ error: 'AI service is temporarily unavailable. Please retry.' }, 503);
  }

  return jsonFn({ error: fallback }, 500);
}

export async function handleAiRequest(params: {
  request: Request;
  pathname: string;
  env: WorkerEnv;
  readJsonBody: (req: Request, maxBytes: number) => Promise<Record<string, unknown> | null>;
  jsonResponse: (data: unknown, status?: number) => Response;
}): Promise<Response | null> {
  const { request, pathname, env, readJsonBody, jsonResponse } = params;
  const method = request.method.toUpperCase();

  if (pathname === '/api/ai/status' && method === 'GET') {
    const resolved = resolveAiProvider(env);
    return jsonResponse({
      configured: resolved.provider !== null,
      provider: resolved.provider,
    });
  }

  if (method !== 'POST') {
    return null;
  }

  const MAX_AI_BYTES = 25 * 1024 * 1024;

  if (pathname === '/api/ai/upscale') {
    try {
      const body = await readJsonBody(request, MAX_AI_BYTES);
      if (!body) {
        return jsonResponse({ error: 'Invalid or oversized JSON request body.' }, 400);
      }
      const parsed = parseDataUrl(body.imageDataUrl);
      if (!parsed) {
        return jsonResponse({ error: 'Valid base64 PNG/JPEG/WebP artwork is required.' }, 400);
      }

      const rawMode = body.mode === undefined ? 'graphic' : body.mode;
      if (typeof rawMode !== 'string' || !VALID_UPSCALE_MODES.has(rawMode)) {
        return jsonResponse({ error: 'Invalid upscale mode.' }, 400);
      }
      const mode = rawMode;

      const backgroundHex =
        typeof body.backgroundHex === 'string' && HEX_COLOR_RE.test(body.backgroundHex)
          ? body.backgroundHex
          : '#ffffff';

      const provider = requireAiProvider(env);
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
          env,
          model: getOpenRouterImageModel(env),
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(parsed) } },
            { type: 'text', text: promptByMode[mode] },
          ],
          modalities: ['image', 'text'],
          imageSize,
          signal: request.signal,
        });
        if (!imageDataUrl) {
          return jsonResponse(
            { error: blockDetail || 'AI Upscale did not return an image. Please retry.' },
            502
          );
        }
        return jsonResponse({ imageDataUrl });
      }

      let payload: Record<string, unknown>;
      if (mode === 'photo' || mode === 'graphic') {
        payload = {
          contents: [
            {
              parts: [{ inlineData: { data: parsed.data, mimeType: parsed.mimeType } }],
            },
          ],
          generationConfig: {
            imageConfig: { task: 'UPSCALE', imageSize: '4K' },
          },
        };
      } else if (mode === 'transparent') {
        payload = {
          contents: [
            {
              parts: [
                { inlineData: { data: parsed.data, mimeType: parsed.mimeType } },
                {
                  text: 'Upscale and sharpen this DTF print artwork to crisp ultra-high-resolution detail. Preserve exact shapes, typography, and colors cleanly on a fully transparent background with crisp edges and zero halo artifacts.',
                },
              ],
            },
          ],
          generationConfig: {
            imageConfig: { imageSize: '2K', background: 'TRANSPARENT' },
          },
        };
      } else {
        payload = {
          contents: [
            {
              parts: [
                { inlineData: { data: parsed.data, mimeType: parsed.mimeType } },
                {
                  text: `Restore, sharpen, and upscale this apparel print graphic to crisp 4K print-ready clarity. Enhance fine textures, clean jagged lines and compression artifacts while faithfully preserving exact lettering, layout, and colors on a solid ${backgroundHex} background.`,
                },
              ],
            },
          ],
          generationConfig: {
            imageConfig: { imageSize: '4K' },
          },
        };
      }

      const response = await callGeminiGenerate(env, payload, request.signal);
      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        return jsonResponse(
          { error: blockDetail || 'AI Upscale did not return an image. Please retry.' },
          502
        );
      }
      return jsonResponse({ imageDataUrl });
    } catch (err) {
      return aiErrorJson(err, env, 'AI Upscale failed.', jsonResponse);
    }
  }

  if (pathname === '/api/ai/edit') {
    try {
      const body = await readJsonBody(request, MAX_AI_BYTES);
      if (!body) {
        return jsonResponse({ error: 'Invalid or oversized JSON request body.' }, 400);
      }

      const baseImg = parseDataUrl(body.imageDataUrl);
      if (!baseImg) {
        return jsonResponse({ error: 'Valid base64 artwork image is required.' }, 400);
      }

      const rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!rawPrompt || rawPrompt.length > 2000) {
        return jsonResponse({ error: 'Please enter an edit prompt (1 to 2000 characters).' }, 400);
      }

      const resolution =
        typeof body.resolution === 'string' && VALID_RESOLUTIONS.has(body.resolution)
          ? (body.resolution as '1K' | '2K' | '4K')
          : '2K';

      const transparentBg = body.transparentBg === true;

      let maskImg: { mimeType: string; data: string } | null = null;
      if (body.maskDataUrl !== undefined && body.maskDataUrl !== null && body.maskDataUrl !== '') {
        maskImg = parseDataUrl(body.maskDataUrl);
        if (!maskImg) {
          return jsonResponse({ error: 'Invalid mask image data URL.' }, 400);
        }
      }

      const refList: Array<{ mimeType: string; data: string }> = [];
      if (body.referenceImages !== undefined) {
        if (!Array.isArray(body.referenceImages) || body.referenceImages.length > 4) {
          return jsonResponse(
            { error: 'referenceImages must be an array of at most 4 images.' },
            400
          );
        }
        for (const refItem of body.referenceImages) {
          const parsedRef = parseDataUrl(refItem);
          if (!parsedRef) {
            return jsonResponse(
              { error: 'Every reference image must be a valid base64 PNG/JPEG/WebP data URL.' },
              400
            );
          }
          refList.push(parsedRef);
        }
      }

      const provider = requireAiProvider(env);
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
          env,
          model: getOpenRouterImageModel(env),
          contentParts,
          modalities: ['image', 'text'],
          imageSize: resolution,
          signal: request.signal,
        });
        if (!imageDataUrl) {
          return jsonResponse(
            { error: blockDetail || 'AI Image Edit did not return an edited image.' },
            502
          );
        }
        return jsonResponse({ imageDataUrl });
      }

      const parts: Array<Record<string, unknown>> = [];
      if (maskImg) {
        parts.push({
          inlineData: { data: baseImg.data, mimeType: baseImg.mimeType },
          imageMetadata: { referenceType: 'BASE_IMAGE' },
        });
        parts.push({
          inlineData: { data: maskImg.data, mimeType: maskImg.mimeType },
          imageMetadata: { referenceType: 'MASK' },
        });
      } else {
        parts.push({
          inlineData: { data: baseImg.data, mimeType: baseImg.mimeType },
        });
      }

      for (const ref of refList) {
        parts.push({ inlineData: { data: ref.data, mimeType: ref.mimeType } });
      }

      parts.push({
        text: maskImg
          ? `Edit ONLY the masked region of this DTF print design according to these instructions while keeping all unmasked areas completely unchanged: ${rawPrompt}`
          : `Edit this DTF apparel graphic according to these instructions while keeping clean, print-ready artwork edges: ${rawPrompt}`,
      });

      const response = await callGeminiGenerate(
        env,
        {
          contents: [{ parts }],
          generationConfig: {
            imageConfig: {
              imageSize: resolution,
              ...(transparentBg ? { background: 'TRANSPARENT' } : {}),
            },
          },
        },
        request.signal
      );

      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        return jsonResponse(
          { error: blockDetail || 'AI Image Edit did not return an edited image.' },
          502
        );
      }
      return jsonResponse({ imageDataUrl });
    } catch (err) {
      return aiErrorJson(err, env, 'AI Image Edit failed.', jsonResponse);
    }
  }

  if (pathname === '/api/ai/vector') {
    try {
      const body = await readJsonBody(request, MAX_AI_BYTES);
      if (!body) {
        return jsonResponse({ error: 'Invalid or oversized JSON request body.' }, 400);
      }

      const baseImg = parseDataUrl(body.imageDataUrl);
      if (!baseImg) {
        return jsonResponse({ error: 'Valid base64 artwork image is required.' }, 400);
      }

      const rawVectorMode = body.vectorizerMode === undefined ? 'basic' : body.vectorizerMode;
      if (typeof rawVectorMode !== 'string' || !VALID_VECTOR_MODES.has(rawVectorMode)) {
        return jsonResponse(
          { error: 'Invalid vectorizerMode. Expected "basic" or "premium".' },
          400
        );
      }
      const vectorizerMode = rawVectorMode as 'basic' | 'premium';

      const provider = requireAiProvider(env);
      if (provider === 'openrouter') {
        const model = getOpenRouterVectorModel(env);
        const vectorPrompt =
          vectorizerMode === 'premium'
            ? 'Convert this apparel artwork into a clean, razor-sharp, layered vector graphic. Output a complete, self-contained `<svg xmlns="http://www.w3.org/2000/svg" ...>...</svg>` with crisp color shapes, smooth Bezier paths, and accurate typography ready for DTF printing (no scripts or external links).'
            : 'Vectorize this artwork into a clean layered graphic preserving smooth gradients, crisp edges, and exact shapes. Return a self-contained `<svg xmlns="http://www.w3.org/2000/svg" ...>...</svg>` (no scripts or external links).';
        const { imageDataUrl, svgCode, blockDetail } = await callOpenRouterChat({
          env,
          model,
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(baseImg) } },
            { type: 'text', text: vectorPrompt },
          ],
          signal: request.signal,
        });
        if (!svgCode && !imageDataUrl) {
          return jsonResponse(
            { error: blockDetail || 'AI Vectorizer did not return vector output.' },
            502
          );
        }
        return jsonResponse({ svgCode, imageDataUrl });
      }

      const response = await callGeminiGenerate(
        env,
        {
          contents: [
            {
              parts: [
                { inlineData: { data: baseImg.data, mimeType: baseImg.mimeType } },
                {
                  text:
                    vectorizerMode === 'premium'
                      ? 'Convert this apparel artwork into a clean, razor-sharp, layered vector SVG graphic with crisp color shapes, smooth Bezier paths, and accurate typography ready for DTF printing.'
                      : 'Vectorize this artwork into a clean layered SVG preserving smooth gradients, crisp edges, and exact shapes.',
                },
              ],
            },
          ],
          generationConfig: {
            imageConfig: { task: 'SVG_LAYERING' },
            thinkingConfig: {
              thinkingLevel: vectorizerMode === 'premium' ? 'HIGH' : 'MEDIUM',
            },
          },
        },
        request.signal
      );

      const { imageDataUrl, svgCode, blockDetail } = extractImageAndSvgParts(response);
      if (!svgCode && !imageDataUrl) {
        return jsonResponse(
          { error: blockDetail || 'AI Vectorizer did not return vector output.' },
          502
        );
      }
      return jsonResponse({ svgCode, imageDataUrl });
    } catch (err) {
      return aiErrorJson(err, env, 'AI Vector conversion failed.', jsonResponse);
    }
  }

  if (pathname === '/api/ai/remove-bg') {
    try {
      const body = await readJsonBody(request, MAX_AI_BYTES);
      if (!body) {
        return jsonResponse({ error: 'Invalid or oversized JSON request body.' }, 400);
      }

      const baseImg = parseDataUrl(body.imageDataUrl);
      if (!baseImg) {
        return jsonResponse({ error: 'Valid base64 artwork image is required.' }, 400);
      }

      const provider = requireAiProvider(env);
      if (provider === 'openrouter') {
        const { imageDataUrl, blockDetail } = await callOpenRouterChat({
          env,
          model: getOpenRouterImageModel(env),
          contentParts: [
            { type: 'image_url', image_url: { url: toDataUrl(baseImg) } },
            {
              type: 'text',
              text: 'Remove the background completely and isolate the foreground graphic design on a 100% transparent background. Keep every edge, letter, and fine detail razor sharp for DTF garment transfer printing with zero white or colored fringe halo.',
            },
          ],
          modalities: ['image', 'text'],
          imageSize: '2K',
          signal: request.signal,
        });
        if (!imageDataUrl) {
          return jsonResponse(
            {
              error:
                blockDetail || 'AI Background Remove did not return a transparent image.',
            },
            502
          );
        }
        return jsonResponse({ imageDataUrl });
      }

      const response = await callGeminiGenerate(
        env,
        {
          contents: [
            {
              parts: [
                { inlineData: { data: baseImg.data, mimeType: baseImg.mimeType } },
                {
                  text: 'Remove the background completely and isolate the foreground graphic design on a 100% transparent background. Keep every edge, letter, and fine detail razor sharp for DTF garment transfer printing with zero white or colored fringe halo.',
                },
              ],
            },
          ],
          generationConfig: {
            imageConfig: { background: 'TRANSPARENT', imageSize: '2K' },
          },
        },
        request.signal
      );

      const { imageDataUrl, blockDetail } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        return jsonResponse(
          { error: blockDetail || 'AI Background Remove did not return a transparent image.' },
          502
        );
      }
      return jsonResponse({ imageDataUrl });
    } catch (err) {
      return aiErrorJson(err, env, 'AI Background Remove failed.', jsonResponse);
    }
  }

  return null;
}
