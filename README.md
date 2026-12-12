<p><img src="public/logo.png" alt="EZ DTF Studio" width="180" /></p>

# EZ DTF Studio

Direct-to-Film (DTF) garment transfer preparation and proofing studio. Separate artwork into transparent ink layers, apply soft-hand dark-area halftone ventilation, clean and edit graphics with local or AI prep tools (OpenRouter or Gemini), preview transfers on realistic apparel mockups, and export exact 300 DPI production files.

---

## Features

- **DTF Halftone & Layer Separation**
  - Configurable screen frequency (**24–54 LPI**), screen angle (`45°`, `22.5°`, `30°`, `0°`), dot geometry (`circle`, `ellipse`, `diamond`), darkness threshold (**35–85%**), and soft-hand ventilation (**12–55%**).
  - Fine-edge protection for crisp typography and linework, plus **Hard 1-bit DTF Alpha** (`Remove Semi-Transparent Pixels`) to prevent white-underbase edge halos.
  - Independent **White Shirt** and **Black Shirt** variations with optional outer separation contour keyline.
  - Studio inspection modes (**Garment**, **Transparency**, **Underbase Map**, **Original**), floating **4× Loupe**, **3× / 5× / 8× Macro Halftone Loupe**, and **White vs Black** side-by-side comparison.

- **Artwork Prep Tools (18 Tools)**
  - **AI-powered tools** (server-side OpenRouter preferred or Gemini fallback): **AI Upscale** (`photo`, `graphic`, `transparent`, `wonder3`), **AI Image Edit** (full artwork or masked region with up to 4 reference images at `1K` / `2K` / `4K`), **AI Vector** (layered `.svg` output), and **AI Background Remove**.
  - **Local pixel tools**: **Background Remove** (by color, auto edge flood-fill, outer choke), **Eraser** (`design`, `halftones`, `border`), **Crop & Margin**, **Brighten**, **Saturation / Contrast / B&W**, **Recolor** (`anything`, `pixels`, `layer-behind`, `click`), **Levels** (luminance histogram, Auto Levels, live Before/After RGB readout), **Stray Pixel Finder** (island detection with toggle/brush/box/circle/lasso selection), **Defringe**, **Cleanup Edges**, **Smooth Edge**, **17 Visual Effects**, **Add Mark** (`©`, `®`, `™`, `℠`, `℗`), **Move Element**, **Undo / Redo**, and **Flatten to Color**.

- **Apparel Mockups**
  - 8 apparel templates: **T-Shirt**, **Hoodie**, **Long Sleeve**, **Sleeveless**, **Basketball Jersey**, **Polo**, **Beanie**, and **Cap**, across multiple placement zones (`full-front`, `left-chest`, `full-back`, sleeves, side panels, headwear).
  - 10 light and 10 dark calibrated cotton fabric swatches.
  - **Standard** and **Oversized** `XS–3XL` garment sizing synced to physical print widths (`in` / `cm`), plus interactive **Maximize** modal with drag/resize/rotate handles, **Fabric Fold Lighting**, **4.5× Fabric Loupe**, and single or dual proof PNG exports.

- **Workspace Startup & Session Persistence**
  - Always launches into an empty **Studio** without auto-loading sample files.
  - Auto-saves uploaded artwork blobs, halftone/layer settings, print dimensions, garment specs, and workspace state in browser **IndexedDB** (`ez-dtf-studio-db`).
  - Prompts on the next live session (**Resume previous work?**) with saved design count, artwork names, and timestamp so you can choose **Open Previous Work** or **Start with Empty Studio**.

- **300 DPI Production Exports**
  - Transparent PNGs with embedded PNG `pHYs` physical density metadata (`11811 px/m` at 300 DPI).
  - Editable multi-layer PSDs (`ag-psd`) with preserved ink layers and 300 PPI resolution info.
  - Single-layer 300 DPI transparent PNGs, per-design White + Black Shirt ZIP bundles with `DTF_Print_Specifications.txt` (`jszip`), and **Export All 300 DPI** batch ZIPs.

---

## Tech Stack

- **Frontend:** React 19, TypeScript (`strict`), Vite 8, Tailwind CSS v4, Lucide React
- **Backend:** Express 4, OpenRouter Chat Completions API / `@google/genai`, `dotenv`, `tsx`
- **Export / Imaging:** HTML5 Canvas 2D, `ag-psd`, `jszip`

---

## Prerequisites

- **Node.js `>= 22.18.0`** (uses native TypeScript stripping for production `npm start`) and **npm**
- **Optional `OPENROUTER_API_KEY` or `GEMINI_API_KEY`**: required only for the 4 `/api/ai/*` endpoints (OpenRouter is preferred when `OPENROUTER_API_KEY` is configured; Gemini is used as a fallback). All local DTF separation, halftone screening, pixel prep tools, apparel mockups, and 300 DPI PNG/PSD/ZIP exports run offline in the browser without an API key.

---

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables** (optional, required for AI tools)

   ```bash
   cp .env.example .env
   ```

   Set `OPENROUTER_API_KEY` (recommended) or `GEMINI_API_KEY` inside `.env` if you plan to use AI Upscale, AI Image Edit, AI Vector, or AI Background Remove.

3. **Run in development** (Express API + Vite HMR middleware)

   ```bash
   npm run dev
   ```

   Serves at `http://127.0.0.1:3000`. The app starts with an empty Studio and prompts before restoring any previously saved session.

4. **Build and run in production**

   ```bash
   npm run build
   npm start
   ```

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `AI_PROVIDER` | — | Optional explicit provider (`"openrouter"` or `"gemini"`). Auto-detects OpenRouter first, then Gemini when blank. |
| `OPENROUTER_API_KEY` | — | Preferred API key for server-side `/api/ai/*` endpoints via OpenRouter (`https://openrouter.ai/keys`). |
| `OPENROUTER_IMAGE_MODEL` | `google/gemini-2.5-flash-image` | OpenRouter multimodal image model (e.g., `google/gemini-2.5-flash-image` or `google/gemini-3.1-flash-image`). |
| `OPENROUTER_VECTOR_MODEL` | `OPENROUTER_IMAGE_MODEL` | Optional OpenRouter model override specifically for `/api/ai/vector`. |
| `OPENROUTER_SITE_URL` | `http://127.0.0.1:3000` | Optional `HTTP-Referer` header sent to OpenRouter for app attribution. |
| `OPENROUTER_APP_NAME` | `EZ DTF Studio` | Optional `X-Title` header sent to OpenRouter for app attribution. |
| `GEMINI_API_KEY` | — | Fallback Google Gemini API key used when `OPENROUTER_API_KEY` is unset (or `AI_PROVIDER="gemini"`). |
| `PORT` | `3000` | HTTP server port (`1–65535`). |
| `HOST` | `127.0.0.1` | Bind interface. Only set `0.0.0.0` behind authentication or a trusted reverse proxy. |
| `DISABLE_HMR` | `false` | Set `"true"` to disable Vite HMR and file watching in automated environments. |

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server (`tsx server.ts`). |
| `npm run build` | Build production client bundle into `dist/` (`vite build`). |
| `npm start` | Serve `dist/` and `/api/*` in production mode (`NODE_ENV=production`). |
| `npm run preview` | Preview the `dist/` Vite build locally. |
| `npm run lint` | Run TypeScript typechecking (`tsc --noEmit`). |
| `npm run clean` | Remove the `dist/` build directory. |

---

## Server API

All AI routes enforce a **25 MB** JSON payload limit, a per-IP sliding-window rate limit (**20 requests / 5 minutes**), a concurrency limit (**4 in-flight AI requests**), client-disconnect `AbortController` cancellation, and SVG active-content sanitization.

| Method & Path | Purpose | Request / Notes |
| --- | --- | --- |
| `GET /api/ai/status` | Check AI key availability | Returns `{ configured: boolean, provider: "openrouter" \| "gemini" \| null }`. |
| `POST /api/ai/upscale` | Upscale / restore artwork | `{ imageDataUrl, mode: "photo" \| "graphic" \| "transparent" \| "wonder3", backgroundHex? }` |
| `POST /api/ai/edit` | Full or masked AI image edit | `{ imageDataUrl, prompt (1–2000 chars), maskDataUrl?, referenceImages? (<= 4), resolution?, transparentBg? }` |
| `POST /api/ai/vector` | Layered SVG vectorization | `{ imageDataUrl, vectorizerMode: "basic" \| "premium" }` |
| `POST /api/ai/remove-bg` | Transparent cutout generation | `{ imageDataUrl }` |

Unknown `/api/*` paths return JSON `404` (`{ "error": "API endpoint not found." }`), and oversized or malformed JSON bodies return JSON `413` / `400`.

---

## Project Structure

```text
├── server.ts                  # Express server, security middleware, OpenRouter/Gemini AI endpoints, SPA serving
├── index.html                 # App entry HTML, favicon links, Open Graph metadata & font links
├── package.json               # Scripts, Node engine requirement, and dependencies
├── tsconfig.json              # Strict TypeScript configuration
├── vite.config.ts             # Vite + React + Tailwind v4 configuration
├── public/
│   ├── logo.png               # Cropped EZ DTF Studio brand logo (header, Settings, Open Graph)
│   ├── favicon.png            # 512×512 square transparent browser & Apple touch icon
│   └── assets/aistudio/       # Legacy sample artwork images (not auto-loaded on startup)
└── src/
    ├── main.tsx               # React root wrapped in ErrorBoundary
    ├── App.tsx                # Empty studio startup, IndexedDB auto-save/resume, history/blob lifecycle & export orchestration
    ├── index.css              # Theme CSS variables, @layer utilities, slider styles
    ├── dtf/
    │   ├── types.ts           # Core DTF types, sizing charts, unit helpers, built-in designs
    │   ├── sessionStorage.ts  # IndexedDB session persistence & blob URL rehydration
    │   ├── dtfEngine.ts       # Layer separation, distance-field protection, halftone screening
    │   ├── prepEngine.ts      # Local pixel prep tools, selection masks, stray islands, 17 visual effects
    │   ├── prepStateTypes.ts  # Interactive prep tool state & background presets
    │   ├── pngDpi.ts          # Spec-compliant PNG pHYs 300 DPI chunk injector
    │   ├── exporters.ts       # 300 DPI PNG, layered PSD (ag-psd), and production ZIP (jszip) exporters
    │   └── apparelCatalog.ts  # 8 apparel templates, fabric swatches, garment masking & mockup renderer
    ├── assets/images/         # High-resolution apparel blank photographs bundled via import.meta.glob
    └── components/
        ├── ErrorBoundary.tsx          # Crash recovery boundary
        ├── ResumeSessionModal.tsx     # Startup prompt to open previous work or start with an empty studio
        ├── LeftSidebar.tsx            # Design list, prep launcher, shirt variation, print size controls
        ├── RightInspector.tsx         # Halftone controls, layer stack, solo/opacity, export dock
        ├── CanvasStage.tsx            # Interactive Studio proof bed, Compare, and Macro Loupe views
        ├── PrepToolPopover.tsx        # Controls & AI callers for all 18 prep tools
        ├── MockupPreviewStage.tsx     # Dual garment mockup studio & fabric swatch selector
        ├── MockupMaximizeModal.tsx    # Full-screen transform/resize/rotate mockup editor
        ├── PrintSpecsView.tsx         # Production print specification table & batch exports
        ├── SettingsMenu.tsx           # Brand logo header, Light/Dark theme, Inch/Centimeter & AI key settings popover
        └── ButtonHoverTooltip.tsx     # Delayed accessible hover/focus button descriptions
```

