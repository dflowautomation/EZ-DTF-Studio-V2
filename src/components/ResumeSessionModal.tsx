import React, { useEffect, useId } from 'react';
import { FolderOpen, History, Sparkles } from 'lucide-react';
import type { PersistedStudioSession } from '../dtf/sessionStorage';

interface ResumeSessionModalProps {
  session: PersistedStudioSession;
  onOpenPreviousWork: () => void;
  onStartEmpty: () => void;
}

export const ResumeSessionModal: React.FC<ResumeSessionModalProps> = ({
  session,
  onOpenPreviousWork,
  onStartEmpty,
}) => {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onStartEmpty();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartEmpty]);

  const count = session.designs.length;
  const previewNames = session.designs.slice(0, 3).map((d) => d.shortName || d.name);
  const extraCount = Math.max(0, count - previewNames.length);
  const savedTimeText = new Date(session.savedAt).toLocaleString();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="w-full max-w-md max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl">
        <div className="p-4 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#2563EB]/15 border border-[#3B82F6]/30 text-[#3B82F6] flex items-center justify-center shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 id={titleId} className="text-base font-semibold text-[var(--text-primary)]">
                Resume previous work?
              </h2>
              <p id={descId} className="text-xs leading-relaxed text-[var(--text-secondary)]">
                The studio starts empty. Would you like to open the last work saved from your previous session?
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">
                {count} saved {count === 1 ? 'design' : 'designs'}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Saved {savedTimeText}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {previewNames.map((name, idx) => (
                <span
                  key={`${name}-${idx}`}
                  className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--bg-btn)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] max-w-full truncate"
                >
                  {name}
                </span>
              ))}
              {extraCount > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded bg-[var(--bg-btn)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  +{extraCount} more
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onStartEmpty}
              className="h-9 px-3.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Start with Empty Studio
            </button>
            <button
              type="button"
              autoFocus
              onClick={onOpenPreviousWork}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Open Previous Work
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
