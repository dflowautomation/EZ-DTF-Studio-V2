import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  Background,
  GoogleGenAI,
  ImageReferenceType,
  ImageTask,
  ThinkingLevel,
  type Part,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const VALID_RESOLUTIONS = new Set(['1K', '2K', '4K']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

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

function createImageBetaClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      timeout: 300_000,
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function extractImageAndSvgParts(response: {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        thought?: boolean;
        text?: string;
        inlineData?: { data?: string; mimeType?: string };
      }>;
    };
  }>;
}): { imageDataUrl: string | null; svgCode: string | null; noteText: string | null } {
  let imageDataUrl: string | null = null;
  let svgCode: string | null = null;
  let noteText: string | null = null;

  const parts = response.candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    if (part.thought) continue;
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      if (mime === 'image/svg+xml') {
        svgCode = Buffer.from(part.inlineData.data, 'base64').toString('utf-8');
      } else if (!imageDataUrl) {
        imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
      }
    } else if (part.text && !noteText) {
      noteText = part.text.trim();
    }
  }

  return { imageDataUrl, svgCode, noteText };
}

function sendAiError(res: Response, err: unknown, fallback: string) {
  const message =
    err instanceof Error && err.message
      ? err.message
      : fallback;
  const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
  res.status(status).json({ error: message });
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  // Lightweight capability check (never exposes credentials)
  app.get('/api/ai/status', (_req: Request, res: Response) => {
    const key = process.env.GEMINI_API_KEY;
    res.json({ configured: Boolean(key && key !== 'MY_GEMINI_API_KEY') });
  });

  // 1. AI Upscale
  app.post('/api/ai/upscale', async (req: Request, res: Response) => {
    try {
      const parsed = parseDataUrl(req.body?.imageDataUrl);
      if (!parsed) {
        res.status(400).json({ error: 'Valid base64 PNG/JPEG/WebP artwork is required.' });
        return;
      }

      const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'graphic';
      const backgroundHex =
        typeof req.body?.backgroundHex === 'string' && HEX_COLOR_RE.test(req.body.backgroundHex)
          ? req.body.backgroundHex
          : '#ffffff';

      const ai = createImageBetaClient();

      if (mode === 'photo' || mode === 'graphic') {
        // Direct native upscale via ImageTask.UPSCALE (image part only, no text part, no aspectRatio)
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
            imageConfig: {
              task: ImageTask.UPSCALE,
              imageSize: '4K',
            },
          },
        });
        const { imageDataUrl } = extractImageAndSvgParts(response);
        if (!imageDataUrl) {
          res.status(502).json({ error: 'AI Upscale did not return an image. Please retry.' });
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
            imageConfig: {
              imageSize: '2K',
              background: Background.TRANSPARENT,
            },
          },
        });
        const { imageDataUrl } = extractImageAndSvgParts(response);
        if (!imageDataUrl) {
          res.status(502).json({ error: 'Transparent AI Upscale did not return an image.' });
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
          imageConfig: {
            imageSize: '4K',
          },
        },
      });
      const { imageDataUrl } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: 'Wonder 3 Upscale did not return an image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Upscale failed.');
    }
  });

  // 2. AI Image Edit (Entire design OR Hard-Mask Region + optional up to 4 reference images)
  app.post('/api/ai/edit', async (req: Request, res: Response) => {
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
      const maskImg = req.body?.maskDataUrl ? parseDataUrl(req.body.maskDataUrl) : null;

      const refList: Array<{ mimeType: string; data: string }> = [];
      if (Array.isArray(req.body?.referenceImages)) {
        for (const refItem of req.body.referenceImages.slice(0, 4)) {
          const parsedRef = parseDataUrl(refItem);
          if (parsedRef) refList.push(parsedRef);
        }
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
          imageConfig: {
            imageSize: resolution,
            ...(transparentBg ? { background: Background.TRANSPARENT } : {}),
          },
        },
      });

      const { imageDataUrl } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: 'AI Image Edit did not return an edited image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Image Edit failed.');
    }
  });

  // 3. AI Vector (Layered SVG generation via ImageTask.SVG_LAYERING)
  app.post('/api/ai/vector', async (req: Request, res: Response) => {
    try {
      const baseImg = parseDataUrl(req.body?.imageDataUrl);
      if (!baseImg) {
        res.status(400).json({ error: 'Valid base64 artwork image is required.' });
        return;
      }

      const vectorizerMode = req.body?.vectorizerMode === 'premium' ? 'premium' : 'basic';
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
          imageConfig: {
            task: ImageTask.SVG_LAYERING,
          },
          thinkingConfig: {
            thinkingLevel:
              vectorizerMode === 'premium' ? ThinkingLevel.HIGH : ThinkingLevel.MEDIUM,
          },
        },
      });

      const { imageDataUrl, svgCode } = extractImageAndSvgParts(response);
      if (!svgCode && !imageDataUrl) {
        res.status(502).json({ error: 'AI Vectorizer did not return vector output.' });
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
  app.post('/api/ai/remove-bg', async (req: Request, res: Response) => {
    try {
      const baseImg = parseDataUrl(req.body?.imageDataUrl);
      if (!baseImg) {
        res.status(400).json({ error: 'Valid base64 artwork image is required.' });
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
          imageConfig: {
            background: Background.TRANSPARENT,
            imageSize: '2K',
          },
        },
      });

      const { imageDataUrl } = extractImageAndSvgParts(response);
      if (!imageDataUrl) {
        res.status(502).json({ error: 'AI Background Remove did not return a transparent image.' });
        return;
      }
      res.json({ imageDataUrl });
    } catch (err) {
      sendAiError(res, err, 'AI Background Remove failed.');
    }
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
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`EZ DTF Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start EZ DTF Studio server:', err);
  process.exit(1);
});
