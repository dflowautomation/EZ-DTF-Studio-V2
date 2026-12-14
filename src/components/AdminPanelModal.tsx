import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  AuthApiError,
  adminCreateSubscriber,
  adminDeleteSubscriber,
  adminListSubscribers,
  adminRevokeSubscriberSessions,
  adminUpdateSubscriber,
  type AdminSubscriberRecord,
  type AuthUser,
  type AuthUserStatus,
} from '../auth/authClient';

interface AdminPanelModalProps {
  currentUser: AuthUser;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function formatDateShort(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Invalid';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  currentUser,
  onClose,
  onNotify,
}) => {
  const titleId = useId();
  const [users, setUsers] = useState<AdminSubscriberRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<AuthUserStatus | 'all'>('all');

  // Add subscriber form
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newStatus, setNewStatus] = useState<AuthUserStatus>('active');
  const [newExpiry, setNewExpiry] = useState('');
  const [creating, setCreating] = useState(false);

  // Per-row edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadSubscribers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await adminListSubscribers({ q: searchQuery, status: statusFilter });
      setUsers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load subscribers.');
    } finally {
      setLoading(false);
    }
  }, [searchQuery, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadSubscribers();
    }, 120);
    return () => window.clearTimeout(t);
  }, [loadSubscribers]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setError(null);
    setCreating(true);
    try {
      const created = await adminCreateSubscriber({
        email: newEmail.trim(),
        displayName: newName.trim() || null,
        password: newPassword || null,
        status: newStatus,
        subscriptionExpiresAt: newExpiry || null,
      });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setNewStatus('active');
      setNewExpiry('');
      onNotify(`Added subscriber ${created.email}`);
      await loadSubscribers();
    } catch (err) {
      setError(err instanceof AuthApiError ? err.message : 'Could not create subscriber.');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleStatus = async (sub: AdminSubscriberRecord) => {
    setBusyId(sub.id);
    setError(null);
    try {
      const nextStatus: AuthUserStatus = sub.effectiveStatus === 'active' ? 'inactive' : 'active';
      await adminUpdateSubscriber(sub.id, { status: nextStatus });
      onNotify(
        nextStatus === 'active'
          ? `Activated ${sub.email}`
          : `Deactivated ${sub.email} and revoked active sessions`
      );
      await loadSubscribers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBeginEdit = (sub: AdminSubscriberRecord) => {
    if (editingId === sub.id) {
      setEditingId(null);
      return;
    }
    setEditingId(sub.id);
    setEditName(sub.displayName ?? '');
    setEditExpiry(toDateInputValue(sub.subscriptionExpiresAt));
    setEditPassword('');
  };

  const handleSaveEdit = async (sub: AdminSubscriberRecord) => {
    setBusyId(sub.id);
    setError(null);
    try {
      await adminUpdateSubscriber(sub.id, {
        displayName: editName.trim() || null,
        subscriptionExpiresAt: editExpiry || null,
        ...(editPassword ? { password: editPassword } : {}),
      });
      setEditingId(null);
      setEditPassword('');
      onNotify(`Updated ${sub.email}`);
      await loadSubscribers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update subscriber.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSessions = async (sub: AdminSubscriberRecord) => {
    setBusyId(sub.id);
    setError(null);
    try {
      const count = await adminRevokeSubscriberSessions(sub.id);
      onNotify(`Revoked ${count} active session${count === 1 ? '' : 's'} for ${sub.email}`);
      await loadSubscribers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke sessions.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (sub: AdminSubscriberRecord) => {
    if (!window.confirm(`Permanently remove subscriber "${sub.email}"?`)) return;
    setBusyId(sub.id);
    setError(null);
    try {
      await adminDeleteSubscriber(sub.id);
      onNotify(`Removed subscriber ${sub.email}`);
      await loadSubscribers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete subscriber.');
    } finally {
      setBusyId(null);
    }
  };

  const statusBadgeClass = (eff: AuthUserStatus) => {
    if (eff === 'active') {
      return 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400';
    }
    if (eff === 'expired') {
      return 'bg-amber-500/15 border-amber-500/40 text-amber-400';
    }
    return 'bg-red-500/15 border-red-500/40 text-red-400';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
    >
      <div className="w-full max-w-4xl max-h-[calc(100dvh-16px)] sm:max-h-[calc(100dvh-32px)] rounded-xl sm:rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--text-primary)] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subbar)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#2563EB]/15 border border-[#3B82F6]/30 text-[#3B82F6] flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-sm font-semibold text-[var(--text-primary)] truncate">
                Admin · Subscriber Access Manager
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Signed in as {currentUser.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadSubscribers()}
              aria-label="Refresh subscriber list"
              className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Admin Panel"
              className="h-8 w-8 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2.5 flex items-start gap-2 text-xs text-red-400"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Add New Subscriber Form */}
          <form
            onSubmit={handleCreate}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Add Active Subscriber
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">
                Leave password blank for Google Sign-In only
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Subscriber email *"
                aria-label="Subscriber email"
                className="h-9 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none"
              />
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Shop / Name (optional)"
                aria-label="Subscriber display name"
                className="h-9 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none"
              />
              <input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Password (min 8, opt.)"
                aria-label="Optional password"
                className="h-9 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none"
              />
              <input
                type="date"
                value={newExpiry}
                onChange={(e) => setNewExpiry(e.target.value)}
                aria-label="Subscription expiry date"
                title="Optional expiration date"
                className="h-9 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] outline-none"
              />
              <div className="flex items-center gap-2">
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as AuthUserStatus)}
                  aria-label="Initial subscription status"
                  className="h-9 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] outline-none cursor-pointer"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                <button
                  type="submit"
                  disabled={creating}
                  className="flex-1 h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {creating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Add</span>
                </button>
              </div>
            </div>
          </form>

          {/* Search + Status Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-[var(--text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by email or name..."
                aria-label="Search subscribers"
                className="w-full h-9 pl-8 pr-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] focus:border-[#3B82F6] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-faint)] outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-subtle)] self-start sm:self-auto">
              {(['all', 'active', 'inactive', 'expired'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Subscriber List */}
          <div className="space-y-2">
            {loading && users.length === 0 ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading subscribers...</span>
              </div>
            ) : users.length === 0 ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] py-8 px-4 text-center text-xs text-[var(--text-muted)]">
                No matching accounts found. Add an active subscriber above to grant access.
              </div>
            ) : (
              users.map((sub) => {
                const isBusy = busyId === sub.id;
                const isProtected = sub.isProtectedAdmin || sub.role === 'admin';
                const isEditing = editingId === sub.id;

                return (
                  <div
                    key={sub.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 space-y-3"
                  >
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {sub.displayName || sub.email}
                          </span>
                          {sub.displayName && (
                            <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
                              {sub.email}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold uppercase tracking-wide ${
                              isProtected
                                ? 'bg-[#2563EB]/15 border-[#3B82F6]/40 text-[#60A5FA]'
                                : statusBadgeClass(sub.effectiveStatus)
                            }`}
                          >
                            {isProtected ? 'Admin' : sub.effectiveStatus}
                          </span>
                          {sub.hasPassword && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-btn)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                              Password
                            </span>
                          )}
                          {sub.hasGoogle && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-btn)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-muted)]">
                              Google
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                          <span>
                            Expires:{' '}
                            {sub.subscriptionExpiresAt
                              ? formatDateShort(sub.subscriptionExpiresAt)
                              : 'No expiry'}
                          </span>
                          <span>Last login: {formatDateShort(sub.lastLoginAt)}</span>
                          <span>Active sessions: {sub.activeSessionCount}</span>
                        </div>
                      </div>

                      {/* Row Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!isProtected ? (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleStatus(sub)}
                              className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                                sub.effectiveStatus === 'active'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                              }`}
                            >
                              {sub.effectiveStatus === 'active' ? (
                                <>
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Deactivate</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Activate</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleBeginEdit(sub)}
                              className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              <span>{isEditing ? 'Cancel' : 'Edit'}</span>
                            </button>

                            {sub.activeSessionCount > 0 && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRevokeSessions(sub)}
                                title="Sign out all active sessions for this user"
                                className="h-8 px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <LogOut className="w-3.5 h-3.5" />
                                <span>Revoke</span>
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDelete(sub)}
                              aria-label={`Delete ${sub.email}`}
                              className="h-8 w-8 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-red-400 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] px-2">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                            Protected Owner Admin
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Inline Edit Drawer */}
                    {isEditing && !isProtected && (
                      <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder="Display name"
                          aria-label="Edit display name"
                          className="h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none"
                        />
                        <input
                          type="date"
                          value={editExpiry}
                          onChange={(e) => setEditExpiry(e.target.value)}
                          aria-label="Edit expiry date"
                          className="h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none"
                        />
                        <input
                          type="password"
                          minLength={8}
                          value={editPassword}
                          onChange={(e) => setEditPassword(e.target.value)}
                          placeholder="New password (optional)"
                          aria-label="Reset password"
                          className="h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] outline-none"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveEdit(sub)}
                            className="flex-1 h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            Save Changes
                          </button>
                          {editExpiry && (
                            <button
                              type="button"
                              onClick={() => setEditExpiry('')}
                              className="h-8 px-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              No Expiry
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
