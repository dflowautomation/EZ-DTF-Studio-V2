import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Lock,
  Mail,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { AppTheme } from '../dtf/types';

export type LegalPageType = 'privacy' | 'terms';

export function resolveLegalRoute(pathname: string): LegalPageType | null {
  const normalized = pathname.trim().toLowerCase().replace(/\/+$/, '') || '/';
  if (normalized === '/privacy' || normalized === '/privacy-policy') {
    return 'privacy';
  }
  if (normalized === '/terms' || normalized === '/terms-of-service' || normalized === '/tos') {
    return 'terms';
  }
  return null;
}

interface LegalPageProps {
  page: LegalPageType;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
  isAuthenticated: boolean;
  onNavigate: (path: string) => void;
}

interface LegalSection {
  id: string;
  title: string;
  content: React.ReactNode;
}

const EFFECTIVE_DATE = 'December 14, 2026';
const CONTACT_EMAIL = 'dflowautomation@gmail.com';

const PRIVACY_SECTIONS: LegalSection[] = [
  {
    id: 'overview',
    title: '1. Overview & Scope',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          This Privacy Policy explains how <strong className="text-[var(--text-primary)]">EZ DTF Studio</strong> collects,
          uses, processes, and protects information when you visit or sign in to our Direct-to-Film (DTF) pre-press and
          apparel mockup web application.
        </p>
        <p>
          EZ DTF Studio is designed with a <strong className="text-[var(--text-primary)]">local-first artwork architecture</strong>:
          your core DTF preparation tools—image cropping, background transparency handling, color knockout, dark-area halftone
          softening, 300 DPI export, and garment mockup rendering—run directly inside your web browser rather than uploading
          every design to our servers.
        </p>
      </div>
    ),
  },
  {
    id: 'information-collected',
    title: '2. Information We Collect',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          EZ DTF Studio is a <strong className="text-[var(--text-primary)]">private, subscriber-only service</strong> with public
          self-signup disabled. We collect only the minimum information required to verify active subscriptions, authenticate
          authorized users, and protect the service:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">Subscriber Account Information:</strong> Email address, display
            name, profile avatar URL (when provided via Google Sign-In), account role (subscriber or administrator),
            subscription status, and subscription expiration timestamp.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Authentication Credentials:</strong> For password-based accounts,
            a salted <code className="font-mono-tabular text-xs text-[var(--text-primary)]">scrypt</code> cryptographic
            password hash (we never store plaintext passwords). For Google Sign-In accounts, your verified Google account
            subject identifier (<code className="font-mono-tabular text-xs text-[var(--text-primary)]">sub</code>).
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Session &amp; Security Metadata:</strong> Cryptographically
            hashed session token identifiers, session expiration timestamps, and temporary in-memory rate-limiting counters
            (such as IP address or authenticated user ID) to prevent brute-force login or API abuse.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'google-sign-in',
    title: '3. Google Sign-In & Identity Data',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          If you choose to sign in using Google Credential Sign-In (Google Identity Services), EZ DTF Studio verifies your
          signed Google ID token on our server and receives only basic identity fields:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Your verified email address and email verification status</li>
          <li>Your Google display name and profile picture URL</li>
          <li>Your unique Google account identifier (<code className="font-mono-tabular text-xs text-[var(--text-primary)]">sub</code>)</li>
        </ul>
        <div className="rounded-xl border border-[#3B82F6]/30 bg-[#2563EB]/10 p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">Limited Use Commitment:</strong> EZ DTF Studio does not request
          access to your Gmail, Google Drive, Contacts, Calendar, or other Google Workspace data. Information received from
          Google authentication is used strictly to verify subscriber eligibility and display your account profile inside the
          Studio, in accordance with the Google API Services User Data Policy, including Limited Use requirements.
        </div>
      </div>
    ),
  },
  {
    id: 'artwork-local-storage',
    title: '4. Artwork Processing & Local Browser Storage',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          We distinguish strictly between your <strong className="text-[var(--text-primary)]">authentication account</strong> and
          your <strong className="text-[var(--text-primary)]">design files</strong>:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">In-Browser Processing:</strong> Local 4K upscaling, SVG vectorization,
            eraser masks, halftone softening, print sheet sizing, PNG/TIFF/ZIP exports, and apparel mockups execute locally
            on your device.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Session Resume (IndexedDB):</strong> To ask whether you want to resume
            your previous workspace on your next live session, EZ DTF Studio stores recent project canvases locally in your
            browser&apos;s IndexedDB (<code className="font-mono-tabular text-xs text-[var(--text-primary)]">ez-dtf-studio-db</code>),
            isolated per signed-in user ID. These project files remain on your device until you discard or clear them.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Workspace Preferences:</strong> Theme mode (light/dark), measurement
            units (inches/centimeters), and RIP software export profiles are saved in your browser&apos;s{' '}
            <code className="font-mono-tabular text-xs text-[var(--text-primary)]">localStorage</code>.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Local RIP Hot-Folders:</strong> If you optionally grant browser File
            System Access permission to a local RIP hot-folder, directory handles stay solely in your browser and are never
            uploaded to our servers.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'ai-and-byok',
    title: '5. AI Image Tools & Bring Your Own Key (BYOK)',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>EZ DTF Studio supports optional AI image editing, background removal, upscaling, and vectorization:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">BYOK Mode (Browser-Direct):</strong> When you enter your own Google
            Gemini or OpenRouter API key in Settings, your key is stored exclusively in your browser (either{' '}
            <code className="font-mono-tabular text-xs text-[var(--text-primary)]">sessionStorage</code> for the current tab or{' '}
            <code className="font-mono-tabular text-xs text-[var(--text-primary)]">localStorage</code> if you select &ldquo;Remember in
            browser&rdquo;). Your BYOK key is never transmitted to or stored on EZ DTF Studio servers; AI requests go directly
            from your browser to your selected provider.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Server-Assisted AI Mode:</strong> When using server-configured AI
            routes as an active subscriber, the submitted artwork data URL and prompt are relayed over HTTPS to the configured
            AI provider (Google Gemini or OpenRouter) solely to generate and return your processed asset. EZ DTF Studio does not
            permanently archive your submitted images on disk or use your designs to train AI models.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'cookies-security',
    title: '6. Cookies, Security & Data Protection',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          EZ DTF Studio uses a single strictly necessary session cookie (
          <code className="font-mono-tabular text-xs text-[var(--text-primary)]">ezdtf_sid</code>) configured with{' '}
          <code className="font-mono-tabular text-xs text-[var(--text-primary)]">HttpOnly</code> and{' '}
          <code className="font-mono-tabular text-xs text-[var(--text-primary)]">SameSite=Lax</code> flags to maintain your
          authenticated subscriber session. We do <strong className="text-[var(--text-primary)]">not</strong> use advertising,
          behavioral analytics, or third-party tracking cookies.
        </p>
        <p>
          Technical safeguards include strict origin/CSRF verification on state-changing requests, SHA-256 session token
          hashing before database persistence, salted <code className="font-mono-tabular text-xs text-[var(--text-primary)]">scrypt</code>{' '}
          password storage, constant-time signature comparisons, and security headers such as{' '}
          <code className="font-mono-tabular text-xs text-[var(--text-primary)]">X-Frame-Options: DENY</code> and{' '}
          <code className="font-mono-tabular text-xs text-[var(--text-primary)]">X-Content-Type-Options: nosniff</code>.
        </p>
      </div>
    ),
  },
  {
    id: 'retention-rights',
    title: '7. Data Retention & Your Rights',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          We retain subscriber account records for as long as your account or subscription remains active, or as needed to
          enforce access controls and resolve disputes. Expired session tokens are pruned automatically.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">Access, Correction &amp; Deletion:</strong> You may request access to,
            correction of, or deletion of your subscriber record at any time by contacting{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#3B82F6] hover:underline">
              {CONTACT_EMAIL}
            </a>
            .
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Clear Local Workspace Data:</strong> You can clear your saved session
            artwork, RIP profiles, and any stored BYOK API key directly using Settings (&ldquo;Clear Key&rdquo;), the session
            resume discard option, or your browser&apos;s site data controls.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Revoke Google Access:</strong> You may disconnect Google Sign-In for
            EZ DTF Studio at any time from your Google Account Third-Party Connections settings.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'contact',
    title: '8. Contact Us',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          If you have questions about this Privacy Policy, data handling, or account deletion requests, please contact the EZ
          DTF Studio administrator team at{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#3B82F6] hover:underline font-medium">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>
    ),
  },
];

const TERMS_SECTIONS: LegalSection[] = [
  {
    id: 'acceptance',
    title: '1. Acceptance of Terms',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          By accessing, signing into, or using <strong className="text-[var(--text-primary)]">EZ DTF Studio</strong>, you agree to
          be bound by these Terms of Service (&ldquo;Terms&rdquo;) and our{' '}
          <span className="text-[var(--text-primary)] font-medium">Privacy Policy</span>. If you do not agree to these Terms, do
          not access or use the application.
        </p>
        <p>
          If you access EZ DTF Studio on behalf of a print shop, apparel business, or other legal entity, you represent that you
          have authority to bind that organization to these Terms.
        </p>
      </div>
    ),
  },
  {
    id: 'subscriptions-access',
    title: '2. Subscriber-Only Access & Accounts',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          EZ DTF Studio is provided exclusively as an online, subscription-gated web application. Public self-registration is
          disabled; access is granted solely to authorized subscribers and administrators provisioned by EZ DTF Studio.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">Active Subscription Requirement:</strong> Workspace access and server
            endpoints require a valid, active subscription and an active internet connection for live session verification.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Expiration &amp; Deactivation:</strong> If your subscription expires or
            is marked inactive by an administrator, access to the Studio and protected AI endpoints is suspended immediately
            until renewed.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Account Security:</strong> You are responsible for safeguarding your
            login credentials and any BYOK API keys you enter. Credentials are for the assigned subscriber only and may not be
            shared, resold, or transferred without authorization.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'acceptable-use',
    title: '3. Acceptable Use',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          You may use EZ DTF Studio for lawful personal and commercial DTF artwork preparation, pre-press halftoning, garment
          mockup visualization, and RIP print output. You agree <strong className="text-[var(--text-primary)]">not</strong> to:
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>Bypass, probe, tamper with, or circumvent authentication, session cookies, rate limits, or subscription gates.</li>
          <li>Reverse-engineer, decompile, scrape, or automate bulk requests against the service or its AI endpoints.</li>
          <li>
            Upload, process, or generate unlawful, abusive, malicious, or infringing material, or content that violates third-party
            copyrights, trademarks, or publicity rights.
          </li>
          <li>Interfere with server stability, security headers, or other subscribers&apos; use of the application.</li>
        </ul>
      </div>
    ),
  },
  {
    id: 'intellectual-property',
    title: '4. Artwork Ownership & Intellectual Property',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs leading-relaxed text-[var(--text-secondary)]">
          <strong className="text-[var(--text-primary)]">You Own Your Designs:</strong> EZ DTF Studio claims zero ownership over
          any artwork, logos, raster files, SVGs, or print-ready transfers you upload, edit, or export.
        </div>
        <p>
          You represent and warrant that you own or hold valid commercial print licenses for every image, font, and trademark
          you load into EZ DTF Studio. You remain solely responsible for copyright and trademark clearance of your printed
          merchandise.
        </p>
        <p>
          The EZ DTF Studio name, logo, brand assets, user interface, pre-press algorithms, and underlying source code remain
          the intellectual property of EZ DTF Studio and its licensors.
        </p>
      </div>
    ),
  },
  {
    id: 'ai-third-party',
    title: '5. AI Features & Third-Party Services',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          Optional AI features (such as AI Upscale, AI Image Edit, AI Vectorize, and AI Background Removal) integrate with
          third-party providers including Google Gemini and OpenRouter, and authentication may use Google Sign-In.
        </p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-[var(--text-primary)]">BYOK Responsibility:</strong> When using Bring Your Own Key (BYOK),
            any API fees, usage quotas, model availability, and content policies are governed directly by your agreement with
            Google AI Studio or OpenRouter.
          </li>
          <li>
            <strong className="text-[var(--text-primary)]">Human Review Required:</strong> Generative AI outputs may introduce
            visual artifacts, altered typography, or unintended transparency edges. Always inspect generated designs at 100%
            zoom before exporting or committing to DTF film and garments.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: 'print-disclaimer',
    title: '6. Pre-Press Accuracy & Limitation of Liability',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          EZ DTF Studio provides pre-press tooling (300 DPI sizing, halftone dot simulation, white/black shirt previews, and
          garment mockups) as production aids. Actual physical print outcomes depend on monitor color calibration, ICC
          profiles, RIP software configuration, DTF film, ink, adhesive powder, curing, and heat-press settings.
        </p>
        <p>
          <strong className="text-[var(--text-primary)]">Test Prints Recommended:</strong> Always verify dimensions, knockout
          edges, and halftone density with a test transfer before running full apparel production batches.
        </p>
        <p>
          To the maximum extent permitted by applicable law, EZ DTF Studio is provided on an &ldquo;as is&rdquo; and &ldquo;as
          available&rdquo; basis without warranties of uninterrupted availability or specific print outcomes. EZ DTF Studio shall
          not be liable for indirect, incidental, consequential, or special damages, including wasted film, ink, blanks, or
          lost profits resulting from misprints, user error, or third-party AI/network outages.
        </p>
      </div>
    ),
  },
  {
    id: 'termination-changes',
    title: '7. Suspension, Termination & Changes',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          We may suspend or terminate access immediately if an account breaches these Terms, attempts unauthorized access, or
          ceases to hold an active subscription.
        </p>
        <p>
          We may update these Terms from time to time to reflect product improvements, subscription policies, or legal
          requirements. The updated &ldquo;Last Updated&rdquo; date at the top of this page indicates the current version;
          continued use of EZ DTF Studio after changes take effect constitutes acceptance of the revised Terms.
        </p>
      </div>
    ),
  },
  {
    id: 'contact',
    title: '8. Contact Information',
    content: (
      <div className="space-y-3 text-sm leading-relaxed text-[var(--text-secondary)]">
        <p>
          For questions regarding subscriptions, licensing, or these Terms of Service, contact us at{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#3B82F6] hover:underline font-medium">
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </div>
    ),
  },
];

export const LegalPage: React.FC<LegalPageProps> = ({
  page,
  theme,
  onChangeTheme,
  isAuthenticated,
  onNavigate,
}) => {
  const isPrivacy = page === 'privacy';
  const sections = isPrivacy ? PRIVACY_SECTIONS : TERMS_SECTIONS;

  const handleRouteClick = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <div className="min-h-[100dvh] w-full bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Brand Lockup */}
          <a
            href="/"
            onClick={(e) => handleRouteClick(e, '/')}
            className="inline-flex items-center gap-2 shrink-0 group focus:outline-none"
          >
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="h-7 w-auto block rounded-[4px] object-contain"
            />
            <span className="font-display text-sm sm:text-base font-bold tracking-tight whitespace-nowrap leading-none">
              <span className="text-[var(--brand-red)]">E</span>
              <span className="text-[var(--brand-blue)]">Z</span>
              <span className="text-[var(--text-primary)] group-hover:opacity-85 transition-opacity"> DTF Studio</span>
            </span>
          </a>

          {/* Navigation Controls */}
          <div className="flex items-center gap-2">
            {/* Privacy / Terms Switcher */}
            <nav
              aria-label="Legal documents"
              className="hidden sm:inline-flex items-center p-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)]"
            >
              <a
                href="/privacy"
                onClick={(e) => handleRouteClick(e, '/privacy')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  isPrivacy
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(e) => handleRouteClick(e, '/terms')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  !isPrivacy
                    ? 'bg-[#2563EB] text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Terms of Service
              </a>
            </nav>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => onChangeTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span className="hidden md:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            {/* Back to App / Login */}
            <a
              href="/"
              onClick={(e) => handleRouteClick(e, '/')}
              className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isAuthenticated ? 'Back to Studio' : 'Back to Sign In'}</span>
            </a>
          </div>
        </div>

        {/* Mobile Switcher Row */}
        <div className="sm:hidden border-t border-[var(--border-subtle)] px-4 py-2 bg-[var(--bg-subbar)] flex items-center gap-1.5">
          <a
            href="/privacy"
            onClick={(e) => handleRouteClick(e, '/privacy')}
            className={`flex-1 py-1.5 rounded-md text-center text-xs font-medium transition-colors ${
              isPrivacy
                ? 'bg-[#2563EB] text-white'
                : 'bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
            }`}
          >
            Privacy Policy
          </a>
          <a
            href="/terms"
            onClick={(e) => handleRouteClick(e, '/terms')}
            className={`flex-1 py-1.5 rounded-md text-center text-xs font-medium transition-colors ${
              !isPrivacy
                ? 'bg-[#2563EB] text-white'
                : 'bg-[var(--bg-app)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
            }`}
          >
            Terms of Service
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Document Hero Card */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 sm:p-8 shadow-sm">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-subbar)] text-[11px] font-medium text-[var(--text-secondary)] mb-3">
            {isPrivacy ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[#3B82F6]" />
            ) : (
              <Scale className="w-3.5 h-3.5 text-[#3B82F6]" />
            )}
            <span>EZ DTF Studio Legal Documentation</span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
          </h1>

          <p className="mt-2 text-sm text-[var(--text-muted)] max-w-2xl leading-relaxed">
            {isPrivacy
              ? 'How EZ DTF Studio handles subscriber authentication, Google Sign-In credentials, local browser artwork storage, and optional AI image processing.'
              : 'Rules, subscriber licensing, artwork ownership, AI tool guidelines, and pre-press responsibilities for using EZ DTF Studio.'}
          </p>

          <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>
                Effective: <strong className="text-[var(--text-secondary)] font-medium">{EFFECTIVE_DATE}</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
              <span>
                Last Updated: <strong className="text-[var(--text-secondary)] font-medium">{EFFECTIVE_DATE}</strong>
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[var(--text-faint)]" />
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-[#3B82F6] hover:underline">
                {CONTACT_EMAIL}
              </a>
            </span>
          </div>
        </div>

        {/* Mobile Quick Jump Pills */}
        <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-panel)] hover:bg-[var(--bg-row-hover)] text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
            >
              {section.title}
            </a>
          ))}
        </div>

        {/* Two-Column Body: Sticky TOC + Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-6 lg:gap-8 items-start">
          <aside className="hidden lg:block sticky top-20 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)] mb-2.5 px-2">
              On This Page
            </div>
            <nav aria-label="Section navigation" className="space-y-1">
              {sections.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="block px-2 py-1.5 rounded-md text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-row-hover)] transition-colors"
                >
                  {section.title}
                </a>
              ))}
            </nav>

            <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] px-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Lock className="w-3 h-3 text-[#3B82F6]" />
                <span>Subscriber-only app</span>
              </div>
            </div>
          </aside>

          <article className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 sm:p-8 divide-y divide-[var(--border-subtle)]">
            {sections.map((section, idx) => (
              <section
                key={section.id}
                id={section.id}
                className={`scroll-mt-24 ${idx === 0 ? 'pb-7' : idx === sections.length - 1 ? 'pt-7' : 'py-7'}`}
              >
                <h2 className="font-display text-lg font-semibold text-[var(--text-primary)] mb-3">
                  {section.title}
                </h2>
                {section.content}
              </section>
            ))}
          </article>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-panel)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <span>&copy; {new Date().getFullYear()} EZ DTF Studio. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <a
              href="/privacy"
              onClick={(e) => handleRouteClick(e, '/privacy')}
              className={`hover:text-[var(--text-primary)] transition-colors ${
                isPrivacy ? 'text-[#3B82F6] font-medium' : ''
              }`}
            >
              Privacy Policy
            </a>
            <span aria-hidden="true" className="text-[var(--border-strong)]">
              &middot;
            </span>
            <a
              href="/terms"
              onClick={(e) => handleRouteClick(e, '/terms')}
              className={`hover:text-[var(--text-primary)] transition-colors ${
                !isPrivacy ? 'text-[#3B82F6] font-medium' : ''
              }`}
            >
              Terms of Service
            </a>
            <span aria-hidden="true" className="text-[var(--border-strong)]">
              &middot;
            </span>
            <a
              href="/"
              onClick={(e) => handleRouteClick(e, '/')}
              className="hover:text-[var(--text-primary)] transition-colors"
            >
              {isAuthenticated ? 'Open Studio' : 'Sign In'}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
