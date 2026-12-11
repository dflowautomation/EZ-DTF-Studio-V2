import {
  getActiveByokKey,
  getActiveByokModel,
  redactSecrets,
  validateModelId,
  type ByokAiConfig,
  type ByokProvider,
} from './byokSettings';

export type ByokErrorCode =
  | 'config'
  | 'auth'
  | 'billing'
  | 'permission'
  | 'not_found'
  | 'rate_limit'
  | 'bad_request'
  | 'payload_too_large'
  | 'safety'
  | 'timeout'
  | 'network_cors'
  | 'upstream';

export class ByokAiError extends Error {
  readonly code: ByokErrorCode;
  readonly shouldOpenSettings: boolean;

  constructor(
    code: ByokErrorCode,
    message: string,
    opts?: { shouldOpenSettings?: boolean; activeKey?: string }
  ) {
    super(redactSecrets(message, opts?.activeKey));
    this.name = 'ByokAiError';
    this.code = code;
    this.shouldOpenSettings = Boolean(opts?.shouldOpenSettings);
  }
}

export interface ByokStatusSummary {
  configured: boolean;
  provider: ByokProvider;
  model: string;
}

export function getByokStatus(config: ByokAiConfig): ByokStatusSummary {
  return {
    configured: getActiveByokKey(config).length > 0,
    provider: config.provider,
    model: getActiveByokModel(config),
  };
}

function createCombinedAbortController(
  userSignal?: AbortSignal,
  timeoutMs = 180_000
): { signal: AbortSignal; didTimeout: () => boolean; dispose: () => void } {
  const ctrl = new AbortController();
  let timedOut = false;

  const onUserAbort = () => {
    ctrl.abort(userSignal?.reason ?? new DOMException('Request cancelled.', 'AbortError'));
  };
  if (userSignal) {
    if (userSignal.aborted) {
      onUserAbort();
    } else {
      userSignal.addEventListener('abort', onUserAbort, { once: true });
    }
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    ctrl.abort(new DOMException('AI request timed out.', 'TimeoutError'));
  }, timeoutMs);

  return {
    signal: ctrl.signal,
    didTimeout: () => timedOut,
    dispose: () => {
      window.clearTimeout(timer);
      if (userSignal) userSignal.removeEventListener('abort', onUserAbort);
    },
  };
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new ByokAiError('bad_request', 'Invalid image encoding; expected PNG, JPEG, or WebP.');
  }
  return { mimeType: match[1].toLowerCase(), data: match[2] };
}

function isValidRasterDataUrl(url: string): boolean {
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(url);
}

function getOpenRouterReferer(): string | null {
  if (typeof window === 'undefined') return null;
  const origin = window.location.origin;
  return origin && /^https?:\/\//i.test(origin) ? origin : null;
}

function buildOpenRouterHeaders(key: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'X-Title': 'EZ DTF Studio',
  };
  const referer = getOpenRouterReferer();
  if (referer) headers['HTTP-Referer'] = referer;
  return headers;
}

function mapHttpFailure(
  provider: ByokProvider,
  status: number,
  rawMsg: string,
  activeKey: string,
  retryAfterHeader?: string | null
): ByokAiError {
  const msg = redactSecrets(rawMsg, activeKey).trim();
  const label = provider === 'gemini' ? 'Google Gemini' : 'OpenRouter';

  if (status === 401) {
    return new ByokAiError(
      'auth',
      `${label} rejected the API key (401 Unauthorized). Check your key in Settings.`,
      { shouldOpenSettings: true, activeKey }
    );
  }
  if (status === 402) {
    return new ByokAiError(
      'billing',
      `${label} returned 402 Payment Required — check account credits or billing limits.`,
      { shouldOpenSettings: true, activeKey }
    );
  }
  if (status === 403) {
    const looksLikeKeyIssue = /api key|spend|limit|quota|credit|disabled|permission|referer/i.test(
      msg
    );
    return new ByokAiError(
      looksLikeKeyIssue ? 'permission' : 'billing',
      `${label} denied access (403): ${msg || 'Check API key permissions, HTTP referrer restrictions, or spend limits.'}`,
      { shouldOpenSettings: true, activeKey }
    );
  }
  if (status === 404) {
    return new ByokAiError(
      'not_found',
      `${label} model or endpoint unavailable (404): ${msg || 'Verify the selected model supports image output.'}`,
      { shouldOpenSettings: true, activeKey }
    );
  }
  if (status === 413) {
    return new ByokAiError(
      'payload_too_large',
      'Image payload is too large for the provider API. Try fewer reference images or a smaller resolution.'
    );
  }
  if (status === 429) {
    const waitHint = retryAfterHeader ? ` Retry after ${retryAfterHeader}s.` : '';
    return new ByokAiError(
      'rate_limit',
      `${label} rate limit reached (429). Please wait a moment and try again.${waitHint}`,
      { activeKey }
    );
  }
  if (status >= 400 && status < 500) {
    return new ByokAiError('bad_request', msg || `${label} rejected the request (${status}).`, {
      activeKey,
    });
  }
  return new ByokAiError(
    'upstream',
    msg || `${label} returned server error (${status}). Please try again.`,
    { activeKey }
  );
}

function handleFetchException(err: unknown, didTimeout: () => boolean, activeKey: string): never {
  if (err instanceof ByokAiError) throw err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    if (didTimeout()) {
      throw new ByokAiError('timeout', 'AI request timed out after 3 minutes. Please retry.');
    }
    throw err;
  }
  if (err instanceof TypeError) {
    throw new ByokAiError(
      'network_cors',
      'Network or CORS error contacting the AI provider. Check your internet connection or API key referrer rules.',
      { activeKey }
    );
  }
  const msg = err instanceof Error ? err.message : 'Unexpected error calling AI provider.';
  throw new ByokAiError('upstream', msg, { activeKey });
}

/** Validates the active BYOK key at zero generation cost. */
export async function testByokApiKey(
  config: ByokAiConfig,
  signal?: AbortSignal
): Promise<{ ok: boolean; message: string }> {
  const key = getActiveByokKey(config);
  const model = getActiveByokModel(config);

  if (!key) {
    return { ok: false, message: 'Enter an API key first.' };
  }
  if (!validateModelId(model)) {
    return { ok: false, message: 'Invalid model ID format.' };
  }

  const combined = createCombinedAbortController(signal, 20_000);
  try {
    if (config.provider === 'gemini') {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
        {
          method: 'GET',
          headers: { 'x-goog-api-key': key },
          signal: combined.signal,
        }
      );
      if (resp.ok) {
        return { ok: true, message: `Verified Google Gemini key (${model}).` };
      }
      const errJson = (await resp.json().catch(() => ({}))) as { error?: { message?: string } };
      if (resp.status === 404) {
        // Distinguish bad key vs unknown custom model via /models?pageSize=1
        const listResp = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
          {
            method: 'GET',
            headers: { 'x-goog-api-key': key },
            signal: combined.signal,
          }
        );
        if (listResp.ok) {
          return {
            ok: false,
            message: `Key is valid, but model "${model}" was not found (404).`,
          };
        }
      }
      throw mapHttpFailure(
        'gemini',
        resp.status,
        errJson.error?.message || `HTTP ${resp.status}`,
        key,
        resp.headers.get('Retry-After')
      );
    }

    const resp = await fetch('https://openrouter.ai/api/v1/key', {
      method: 'GET',
      headers: buildOpenRouterHeaders(key),
      signal: combined.signal,
    });
    const json = (await resp.json().catch(() => ({}))) as {
      data?: { limit_remaining?: number | null; label?: string };
      error?: { message?: string };
    };
    if (!resp.ok) {
      throw mapHttpFailure(
        'openrouter',
        resp.status,
        json.error?.message || `HTTP ${resp.status}`,
        key,
        resp.headers.get('Retry-After')
      );
    }
    if (typeof json.data?.limit_remaining === 'number' && json.data.limit_remaining <= 0) {
      return {
        ok: false,
        message: 'OpenRouter key is valid, but remaining credit limit is $0.',
      };
    }
    return { ok: true, message: `Verified OpenRouter key (${model}).` };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && !combined.didTimeout()) {
      return { ok: false, message: 'Verification cancelled.' };
    }
    const mapped =
      err instanceof ByokAiError
        ? err
        : new ByokAiError(
            'network_cors',
            err instanceof Error ? err.message : 'Key verification failed.',
            { activeKey: key }
          );
    return { ok: false, message: mapped.message };
  } finally {
    combined.dispose();
  }
}

interface GeminiResponseJson {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        thought?: boolean;
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }>;
    };
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string; status?: string };
}

function extractGeminiImageOrThrow(json: GeminiResponseJson): {
  imageDataUrl: string;
  noteText?: string;
} {
  if (json.promptFeedback?.blockReason) {
    throw new ByokAiError(
      'safety',
      `Prompt blocked by Gemini safety filter (${json.promptFeedback.blockReason}).`
    );
  }
  const cand = json.candidates?.[0];
  const parts = cand?.content?.parts ?? [];
  const texts: string[] = [];

  for (const part of parts) {
    if (part.thought) continue;
    const inline = part.inlineData;
    const inlineSnake = part.inline_data;
    const mime = (inline?.mimeType || inlineSnake?.mime_type || '').toLowerCase();
    const b64 = inline?.data || inlineSnake?.data || '';
    if (b64 && /^image\/(?:png|jpeg|webp)$/i.test(mime)) {
      const candidateUrl = `data:${mime};base64,${b64}`;
      if (isValidRasterDataUrl(candidateUrl)) {
        return { imageDataUrl: candidateUrl, noteText: texts.join(' ').trim() || undefined };
      }
    }
    if (typeof part.text === 'string' && part.text.trim()) {
      texts.push(part.text.trim());
    }
  }

  if (cand?.finishReason && cand.finishReason !== 'STOP') {
    throw new ByokAiError(
      cand.finishReason === 'SAFETY' ? 'safety' : 'upstream',
      `Gemini stopped early (${cand.finishReason}). ${texts.join(' ')}`.trim()
    );
  }

  throw new ByokAiError(
    'upstream',
    texts[0]
      ? `Model returned text instead of an image: "${texts[0].slice(0, 180)}". Try a Gemini image model like gemini-2.5-flash-image.`
      : 'Gemini did not return an edited image. Check that the selected model supports image output.',
    { shouldOpenSettings: true }
  );
}

interface OpenRouterResponseJson {
  choices?: Array<{
    message?: {
      content?:
        | string
        | Array<{
            type?: string;
            text?: string;
            image_url?: { url?: string } | string;
            imageUrl?: { url?: string } | string;
          }>;
      images?: Array<{ image_url?: { url?: string } | string; url?: string }>;
    };
  }>;
  error?: { message?: string };
}

function extractOpenRouterImageOrThrow(json: OpenRouterResponseJson): {
  imageDataUrl: string;
  noteText?: string;
} {
  const msg = json.choices?.[0]?.message;
  const candidateUrls: string[] = [];
  const texts: string[] = [];

  const pushUrl = (raw: unknown) => {
    if (typeof raw === 'string' && raw.trim()) {
      candidateUrls.push(raw.trim());
    }
  };

  if (Array.isArray(msg?.images)) {
    for (const img of msg.images) {
      if (typeof img.image_url === 'string') pushUrl(img.image_url);
      else if (img.image_url?.url) pushUrl(img.image_url.url);
      else if (img.url) pushUrl(img.url);
    }
  }

  if (Array.isArray(msg?.content)) {
    for (const item of msg.content) {
      if (item.type === 'text' && typeof item.text === 'string') {
        texts.push(item.text);
      }
      if (typeof item.image_url === 'string') pushUrl(item.image_url);
      else if (item.image_url?.url) pushUrl(item.image_url.url);
      if (typeof item.imageUrl === 'string') pushUrl(item.imageUrl);
      else if (item.imageUrl?.url) pushUrl(item.imageUrl.url);
    }
  } else if (typeof msg?.content === 'string') {
    const inlineMatch = msg.content.match(
      /data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+/i
    );
    if (inlineMatch) {
      candidateUrls.push(inlineMatch[0]);
    } else if (msg.content.trim()) {
      texts.push(msg.content.trim());
    }
  }

  for (const url of candidateUrls) {
    if (isValidRasterDataUrl(url)) {
      return { imageDataUrl: url, noteText: texts.join(' ').trim() || undefined };
    }
  }

  throw new ByokAiError(
    'upstream',
    texts[0]
      ? `Model returned text instead of an image: "${texts[0].slice(0, 180)}". Choose an image-output model in Settings.`
      : 'OpenRouter did not return a raster image data URL. Verify your selected model supports image generation.',
    { shouldOpenSettings: true }
  );
}

async function callGeminiWithFallbacks(params: {
  key: string;
  model: string;
  instruction: string;
  baseImageDataUrl: string;
  maskDataUrl?: string;
  referenceImages: string[];
  resolution: '1K' | '2K' | '4K';
  transparentBg: boolean;
  signal: AbortSignal;
}): Promise<{ imageDataUrl: string; noteText?: string }> {
  const {
    key,
    model,
    instruction,
    baseImageDataUrl,
    maskDataUrl,
    referenceImages,
    resolution,
    transparentBg,
    signal,
  } = params;

  const baseParsed = parseDataUrl(baseImageDataUrl);
  const maskParsed = maskDataUrl ? parseDataUrl(maskDataUrl) : null;
  const refParsed = referenceImages.slice(0, 4).map(parseDataUrl);

  let useImageMetadata = true;
  let allowTransparentConfig = transparentBg;
  const sizeSteps: Array<'4K' | '2K' | '1K' | null> =
    resolution === '4K'
      ? ['4K', '2K', '1K', null]
      : resolution === '2K'
      ? ['2K', '1K', null]
      : ['1K', null];
  let sizeIdx = 0;

  for (let attempt = 0; attempt < 6; attempt++) {
    const parts: Array<Record<string, unknown>> = [
      {
        inlineData: baseParsed,
        ...(useImageMetadata ? { imageMetadata: { referenceType: 'BASE_IMAGE' } } : {}),
      },
    ];

    if (maskParsed) {
      parts.push({
        inlineData: maskParsed,
        ...(useImageMetadata ? { imageMetadata: { referenceType: 'MASK' } } : {}),
      });
    }

    for (const ref of refParsed) {
      parts.push({ inlineData: ref });
    }

    const maskFallbackNote =
      maskParsed && !useImageMetadata
        ? ' Image 1 is the base artwork. Image 2 is a binary mask (white = area to edit, black = preserve exact original pixels).'
        : '';
    parts.push({ text: `${instruction}${maskFallbackNote}` });

    const currentSize = sizeSteps[sizeIdx];
    const imageConfig: Record<string, string> = {};
    if (currentSize) imageConfig.imageSize = currentSize;
    if (allowTransparentConfig) imageConfig.background = 'TRANSPARENT';

    const generationConfig: Record<string, unknown> = {
      responseModalities: ['TEXT', 'IMAGE'],
      ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
    };

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig,
        }),
      }
    );

    const json = (await resp.json().catch(() => ({}))) as GeminiResponseJson;
    if (resp.ok) {
      return extractGeminiImageOrThrow(json);
    }

    const errMsg = json.error?.message || `HTTP ${resp.status}`;
    if (resp.status === 400) {
      if (useImageMetadata && /imageMetadata|referenceType|unknown name|invalid json/i.test(errMsg)) {
        useImageMetadata = false;
        continue;
      }
      if (allowTransparentConfig && /background|transparent/i.test(errMsg)) {
        allowTransparentConfig = false;
        continue;
      }
      if (sizeIdx < sizeSteps.length - 1 && /imageSize|image_size|imageConfig|size/i.test(errMsg)) {
        sizeIdx++;
        continue;
      }
    }

    throw mapHttpFailure('gemini', resp.status, errMsg, key, resp.headers.get('Retry-After'));
  }

  throw new ByokAiError('bad_request', 'Gemini rejected all parameter combinations for this model.', {
    activeKey: key,
  });
}

async function callOpenRouterWithFallbacks(params: {
  key: string;
  model: string;
  instruction: string;
  baseImageDataUrl: string;
  maskDataUrl?: string;
  referenceImages: string[];
  resolution: '1K' | '2K' | '4K';
  signal: AbortSignal;
}): Promise<{ imageDataUrl: string; noteText?: string }> {
  const {
    key,
    model,
    instruction,
    baseImageDataUrl,
    maskDataUrl,
    referenceImages,
    resolution,
    signal,
  } = params;

  parseDataUrl(baseImageDataUrl);
  if (maskDataUrl) parseDataUrl(maskDataUrl);
  const refs = referenceImages.slice(0, 4);
  for (const r of refs) parseDataUrl(r);

  const content: Array<Record<string, unknown>> = [
    { type: 'image_url', image_url: { url: baseImageDataUrl } },
  ];
  if (maskDataUrl) {
    content.push({ type: 'image_url', image_url: { url: maskDataUrl } });
  }
  for (const r of refs) {
    content.push({ type: 'image_url', image_url: { url: r } });
  }
  const maskNote = maskDataUrl
    ? ' Image 1 is the base artwork. Image 2 is a binary mask: edit ONLY the white masked regions and leave black areas completely unchanged.'
    : '';
  content.push({ type: 'text', text: `${instruction}${maskNote}` });

  const sizeSteps: Array<'4K' | '2K' | '1K' | null> =
    resolution === '4K'
      ? ['4K', '2K', '1K', null]
      : resolution === '2K'
      ? ['2K', '1K', null]
      : ['1K', null];

  for (let i = 0; i < sizeSteps.length; i++) {
    const size = sizeSteps[i];
    const body: Record<string, unknown> = {
      model,
      modalities: ['image', 'text'],
      messages: [{ role: 'user', content }],
      ...(size ? { image_config: { image_size: size } } : {}),
    };

    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: buildOpenRouterHeaders(key),
      signal,
      body: JSON.stringify(body),
    });

    const json = (await resp.json().catch(() => ({}))) as OpenRouterResponseJson;
    if (resp.ok) {
      return extractOpenRouterImageOrThrow(json);
    }

    const errMsg = json.error?.message || `HTTP ${resp.status}`;
    if (
      resp.status === 400 &&
      i < sizeSteps.length - 1 &&
      /image_size|image_config/i.test(errMsg)
    ) {
      continue;
    }

    throw mapHttpFailure(
      'openrouter',
      resp.status,
      errMsg,
      key,
      resp.headers.get('Retry-After')
    );
  }

  throw new ByokAiError('bad_request', 'OpenRouter rejected image size parameters for this model.', {
    activeKey: key,
  });
}

/** Runs BYOK AI Image Edit directly from the browser against Gemini or OpenRouter. */
export async function runByokAiEdit(params: {
  config: ByokAiConfig;
  imageDataUrl: string;
  maskDataUrl?: string;
  referenceImages?: string[];
  prompt: string;
  resolution: '1K' | '2K' | '4K';
  transparentBg: boolean;
  signal?: AbortSignal;
}): Promise<{ imageDataUrl: string; noteText?: string }> {
  const key = getActiveByokKey(params.config);
  const model = getActiveByokModel(params.config);

  if (!key) {
    throw new ByokAiError(
      'config',
      'No API key configured. Open Settings to add your Google Gemini or OpenRouter key.',
      { shouldOpenSettings: true }
    );
  }
  if (!validateModelId(model)) {
    throw new ByokAiError('config', 'Invalid model ID in Settings.', {
      shouldOpenSettings: true,
    });
  }

  const trimmedPrompt = params.prompt.trim().slice(0, 2000);
  if (!trimmedPrompt) {
    throw new ByokAiError('bad_request', 'Describe what you want to change first.');
  }

  const bgNote = params.transparentBg
    ? ' Return the artwork on a clean transparent background with crisp DTF print-ready edges.'
    : '';
  const instruction = `Edit this DTF t-shirt transfer artwork cleanly at high print quality: ${trimmedPrompt}.${bgNote}`;

  const combined = createCombinedAbortController(params.signal, 180_000);
  try {
    if (params.config.provider === 'gemini') {
      return await callGeminiWithFallbacks({
        key,
        model,
        instruction,
        baseImageDataUrl: params.imageDataUrl,
        maskDataUrl: params.maskDataUrl,
        referenceImages: params.referenceImages ?? [],
        resolution: params.resolution,
        transparentBg: params.transparentBg,
        signal: combined.signal,
      });
    }
    return await callOpenRouterWithFallbacks({
      key,
      model,
      instruction,
      baseImageDataUrl: params.imageDataUrl,
      maskDataUrl: params.maskDataUrl,
      referenceImages: params.referenceImages ?? [],
      resolution: params.resolution,
      signal: combined.signal,
    });
  } catch (err) {
    handleFetchException(err, combined.didTimeout, key);
  } finally {
    combined.dispose();
  }
}

/** Runs BYOK AI Background Removal directly from the browser using the configured provider key. */
export async function runByokAiRemoveBg(params: {
  config: ByokAiConfig;
  imageDataUrl: string;
  signal?: AbortSignal;
}): Promise<{ imageDataUrl: string }> {
  const key = getActiveByokKey(params.config);
  const model = getActiveByokModel(params.config);

  if (!key) {
    throw new ByokAiError(
      'config',
      'AI Background Remove requires your API key. Add one in Settings, or use the free local removal modes above.',
      { shouldOpenSettings: true }
    );
  }

  const instruction =
    'Remove the background completely from this DTF artwork. Preserve 100% of the foreground subject colors, text, shadows intended as ink, and fine details intact with crisp anti-aliased edges on a completely transparent alpha background.';

  const combined = createCombinedAbortController(params.signal, 180_000);
  try {
    if (params.config.provider === 'gemini') {
      return await callGeminiWithFallbacks({
        key,
        model,
        instruction,
        baseImageDataUrl: params.imageDataUrl,
        referenceImages: [],
        resolution: '2K',
        transparentBg: true,
        signal: combined.signal,
      });
    }
    return await callOpenRouterWithFallbacks({
      key,
      model,
      instruction,
      baseImageDataUrl: params.imageDataUrl,
      referenceImages: [],
      resolution: '2K',
      signal: combined.signal,
    });
  } catch (err) {
    handleFetchException(err, combined.didTimeout, key);
  } finally {
    combined.dispose();
  }
}

