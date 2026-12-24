import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  History,
  KeyRound,
  Laptop,
  Lock,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Unlock,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AdminSnapshot,
  DeviceSessionRecord,
  LobbyReadiness,
  Profile,
  UserRole,
} from '../types/auction';
import { auctionBackend } from '../services/backend';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { getOrCreateDeviceSessionId } from '../utils/deviceSession';
import { createEventProfile, getEffectiveCategoryRules } from '../utils/auctionLogic';
import { formatCurrency } from '../utils/formatters';
import { AdminLogsTab } from '../pages/admin/AdminLogsTab';
import { ModalPortal } from './ModalPortal';

interface AdminAccountControlPanelProps {
  open: boolean;
  onClose: () => void;
  snapshot: AdminSnapshot;
  readiness: LobbyReadiness;
  onRefreshSnapshot: () => Promise<void>;
}

type SecurityTab = 'devices' | 'accounts' | 'logs' | 'logics';

function formatTimeAgo(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function DeviceTypeIcon({ type }: { type: string }) {
  if (type === 'Mobile') return <Smartphone className="h-4 w-4 text-sky-600 dark:text-[#0DC0E8]" />;
  if (type === 'Tablet') return <Tablet className="h-4 w-4 text-amber-600 dark:text-amber-300" />;
  return <Laptop className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />;
}

export const AdminAccountControlPanel: React.FC<AdminAccountControlPanelProps> = ({
  open,
  onClose,
  snapshot,
  readiness,
  onRefreshSnapshot,
}) => {
  const { showToast } = useToast();
  const { profile: currentProfile } = useAuth();
  const currentDeviceId = useMemo(() => getOrCreateDeviceSessionId(), []);

  const [secTab, setSecTab] = useState<SecurityTab>('devices');
  const [loading, setLoading] = useState(false);
  const [devices, setDevices] = useState<DeviceSessionRecord[]>([]);
  const [accounts, setAccounts] = useState<Profile[]>(snapshot.profiles);
  const [schemaStatus, setSchemaStatus] = useState({
    deviceSessionsTable: false,
    activityLogsTable: false,
    deletedTrashTable: false,
  });
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  // Edit Account Modal state
  const [editingAccount, setEditingAccount] = useState<Profile | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [editApproved, setEditApproved] = useState(true);
  const [savingAccount, setSavingAccount] = useState(false);

  // Create Staff (Co-Admin / Roulette Handler) Modal state
  const [createStaffOpen, setCreateStaffOpen] = useState(false);
  const [staffRole, setStaffRole] = useState<Extract<UserRole, 'admin' | 'roulette'>>('admin');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState(
    () => `Kpfs@${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [creatingStaff, setCreatingStaff] = useState(false);

  const loadSecurity = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await auctionBackend.fetchAdminSecurityOverview();
        setDevices(res.devices);
        if (res.accounts.length > 0) setAccounts(res.accounts);
        setSchemaStatus(res.schemaStatus);
      } catch (err) {
        if (!silent) {
          showToast(
            err instanceof Error ? err.message : 'Failed loading security & device sessions.',
            'error'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!open) return undefined;
    void loadSecurity(false);
    const timer = window.setInterval(() => {
      void loadSecurity(true);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [open, loadSecurity]);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingAccount && !createStaffOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, editingAccount, createStaffOpen, onClose]);

  // Count how many non-revoked devices each account ID has active
  const activeDeviceCountByUser = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of devices) {
      if (!d.revoked) {
        map.set(d.userId, (map.get(d.userId) ?? 0) + 1);
      }
    }
    return map;
  }, [devices]);

  const sharedIdAdminUsers = useMemo(
    () =>
      accounts.filter(
        (a) => a.role === 'admin' && (activeDeviceCountByUser.get(a.id) ?? 0) > 1
      ),
    [accounts, activeDeviceCountByUser]
  );

  const filteredDevices = useMemo(
    () => devices.filter((d) => (roleFilter === 'all' ? true : d.role === roleFilter)),
    [devices, roleFilter]
  );

  const filteredAccounts = useMemo(
    () => accounts.filter((a) => (roleFilter === 'all' ? true : a.role === roleFilter)),
    [accounts, roleFilter]
  );

  if (!open) return null;

  const rules = getEffectiveCategoryRules(snapshot.settings);
  const eventProfile = createEventProfile(
    snapshot.settings.eventProfile,
    snapshot.settings.auctionName
  );
  const registrationsOpen = eventProfile.registrationsOpen !== false;

  const handleToggleDeviceRevoke = async (dev: DeviceSessionRecord) => {
    if (busyKey) return;
    setBusyKey(dev.deviceSessionId);
    try {
      if (dev.revoked) {
        await auctionBackend.restoreDeviceSession(dev.deviceSessionId);
        showToast(`Restored access for ${dev.displayName} (${dev.browser}/${dev.os}).`, 'success');
      } else {
        await auctionBackend.revokeDeviceSession(dev.deviceSessionId);
        showToast(
          `Revoked device ${dev.browser}/${dev.os} for ${dev.displayName}. That device will sign out automatically.`,
          'warning'
        );
      }
      await loadSecurity(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Device action failed.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRevokeAllUser = async (userId: string, label: string, suspendAccount = false) => {
    if (busyKey) return;
    setBusyKey(`all_${userId}`);
    try {
      await auctionBackend.revokeAllUserSessions(userId, suspendAccount);
      await loadSecurity(true);
      await onRefreshSnapshot();
      showToast(
        `Signed out all devices for ${label}${suspendAccount ? ' & suspended account' : ''}.`,
        'warning'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed revoking sessions.', 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openEditAccount = (acc: Profile) => {
    setEditingAccount(acc);
    setEditName(acc.displayName);
    setEditEmail(acc.email);
    setEditPassword('');
    setShowPass(false);
    setEditApproved(acc.approved);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount || savingAccount) return;
    setSavingAccount(true);
    try {
      await auctionBackend.updateAccountSecurity({
        userId: editingAccount.id,
        displayName: editName.trim(),
        email: editEmail.trim().toLowerCase(),
        password: editPassword.trim() || undefined,
        approved: editApproved,
      });
      await loadSecurity(true);
      await onRefreshSnapshot();
      showToast(`Updated account ${editName.trim()} (${editEmail.trim()})!`, 'success');
      setEditingAccount(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed updating account.', 'error');
    } finally {
      setSavingAccount(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingStaff) return;
    setCreatingStaff(true);
    try {
      await auctionBackend.createStaffAccount({
        displayName: staffName.trim(),
        email: staffEmail.trim().toLowerCase(),
        password: staffPassword.trim(),
        role: staffRole,
      });
      await loadSecurity(true);
      await onRefreshSnapshot();
      showToast(
        `Created ${staffRole === 'admin' ? 'Co-Admin' : 'Roulette Handler'} account (${staffEmail.trim()})!`,
        'success'
      );
      setCreateStaffOpen(false);
      setStaffName('');
      setStaffEmail('');
      setStaffPassword(`Kpfs@${Math.floor(1000 + Math.random() * 9000)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed creating account.', 'error');
    } finally {
      setCreatingStaff(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-[#F5F5F7] text-slate-900 dark:bg-[#060A14] dark:text-slate-100">
      {/* Top Bar */}
      <div className="border-b border-slate-200 bg-white/90 backdrop-blur-xl px-4 py-3 sm:px-8 flex flex-wrap items-center justify-between gap-3 dark:border-white/10 dark:bg-[#080E1E]">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-geo text-lg sm:text-xl font-extrabold uppercase text-slate-900 dark:text-white">
              Account Control, Devices &amp; System Logics
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Monitor shared-ID logins across devices, revoke specific device or user access, manage passwords &amp; inspect live rules.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadSecurity(false)}
            aria-label="Refresh"
            title="Refresh"
            className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-700 hover:bg-slate-200/80 disabled:opacity-50 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
          >
            <RefreshCw className={`h-4 w-4 text-sky-600 dark:text-[#0DC0E8] ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            title="Close"
            className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-rose-300 bg-rose-50 text-rose-600 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200 dark:hover:bg-rose-500/25"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-8 space-y-5 max-w-[1440px] w-full mx-auto">
        {/* Shared-ID Multi-Device Alert Banner */}
        {sharedIdAdminUsers.length > 0 && (
          <div className="rounded-2xl border border-amber-400/60 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:border-amber-500/45 dark:bg-amber-500/10 dark:text-amber-100">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <strong>Shared Admin ID Active:</strong>{' '}
                {sharedIdAdminUsers
                  .map(
                    (u) =>
                      `${u.displayName} (${u.email}) — ${activeDeviceCountByUser.get(u.id)} devices logged in`
                  )
                  .join(' • ')}
              </span>
            </div>
            <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-amber-800 dark:text-amber-300">
              Multi-Device Login Detected
            </span>
          </div>
        )}

        {/* Section Switcher + Role Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white shadow-sm p-1 dark:border-white/10 dark:bg-slate-950/80 dark:shadow-none">
            <button
              type="button"
              onClick={() => setSecTab('devices')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                secTab === 'devices'
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <MonitorSmartphone className="h-3.5 w-3.5" />
              Logged-In Devices ({devices.filter((d) => !d.revoked).length})
            </button>
            <button
              type="button"
              onClick={() => setSecTab('accounts')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                secTab === 'accounts'
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              All Accounts ({accounts.length})
            </button>
            <button
              type="button"
              onClick={() => setSecTab('logs')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                secTab === 'logs'
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Logs &amp; Trash
            </button>
            <button
              type="button"
              onClick={() => setSecTab('logics')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                secTab === 'logics'
                  ? 'kpfs-gradient text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              System Logics &amp; DB
            </button>
          </div>

          {(secTab === 'devices' || secTab === 'accounts') && (
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'All Roles' },
                  { id: 'admin', label: 'Admins' },
                  { id: 'roulette', label: 'Roulette' },
                  { id: 'user', label: 'Captains' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRoleFilter(r.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    roleFilter === r.id
                      ? 'bg-[#0DC0E8] text-slate-950'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {r.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setCreateStaffOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-3.5 py-1.5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Co-Admin / Roulette
              </button>
            </div>
          )}
        </div>

        {/* 1. DEVICES & GRANULAR SESSION REVOCATION */}
        {secTab === 'devices' && (
          <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0B1222]/90 dark:shadow-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-white/10 dark:bg-slate-950/70 dark:text-slate-400">
                    <th className="py-3 px-4">Account &amp; Role</th>
                    <th className="py-3 px-3">Device / Browser / OS</th>
                    <th className="py-3 px-3">IP &amp; Portal</th>
                    <th className="py-3 px-3">Last Active</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4 text-right">Device Access Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                  {filteredDevices.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                        No device sessions recorded yet. Active Admin, Roulette &amp; Captain browsers report in every 12 seconds.
                      </td>
                    </tr>
                  ) : (
                    filteredDevices.map((dev) => {
                      const isThisDevice = dev.deviceSessionId === currentDeviceId;
                      const sameUserCount = activeDeviceCountByUser.get(dev.userId) ?? 0;
                      const busy = busyKey === dev.deviceSessionId;
                      return (
                        <tr
                          key={dev.deviceSessionId}
                          className={`hover:bg-slate-50 dark:hover:bg-white/[0.02] ${dev.revoked ? 'opacity-65' : ''}`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 dark:text-white">{dev.displayName || dev.email}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold uppercase ${
                                  dev.role === 'admin'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                    : dev.role === 'roulette'
                                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                      : 'bg-sky-100 text-sky-700 dark:bg-[#0DC0E8]/20 dark:text-[#0DC0E8]'
                                }`}
                              >
                                {dev.role === 'user' ? 'Captain' : dev.role}
                              </span>
                              {sameUserCount > 1 && !dev.revoked && (
                                <span className="rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-800 dark:bg-amber-500/25 dark:border-amber-500/40 dark:text-amber-200">
                                  Shared ID ({sameUserCount} Devices)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {dev.email}
                              {dev.teamName ? ` • ${dev.teamName}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                              <DeviceTypeIcon type={dev.deviceType} />
                              <span>
                                {dev.os} • {dev.browser}
                              </span>
                              {isThisDevice && (
                                <span className="rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[9px] font-extrabold uppercase text-emerald-700 dark:border-emerald-500/45 dark:bg-emerald-500/15 dark:text-emerald-300">
                                  This Device
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              {dev.deviceType} • ID {dev.deviceSessionId.slice(0, 8)}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <div className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-300">
                              <Globe className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                              {dev.ipAddress || 'Unknown IP'}
                            </div>
                            <div className="text-[10px] text-sky-700 dark:text-[#0DC0E8] font-mono">
                              {dev.portal || '/'}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums-strict">
                            {formatTimeAgo(dev.lastActiveAt)}
                          </td>
                          <td className="py-3 px-3">
                            {dev.revoked ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300">
                                <Lock className="h-3 w-3" /> Revoked
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" /> Active
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {!isThisDevice && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleDeviceRevoke(dev)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold uppercase disabled:opacity-50 ${
                                    dev.revoked
                                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                                      : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25'
                                  }`}
                                >
                                  {dev.revoked ? (
                                    <>
                                      <Unlock className="h-3 w-3" /> Restore
                                    </>
                                  ) : (
                                    <>
                                      <ShieldAlert className="h-3 w-3" /> Revoke Device
                                    </>
                                  )}
                                </button>
                              )}
                              {isThisDevice && (
                                <span className="text-[11px] font-semibold text-slate-500">
                                  Current Session
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 2. ALL ACCOUNTS CONTROL */}
        {secTab === 'accounts' && (
          <div className="rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0B1222]/90 dark:shadow-none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-white/10 dark:bg-slate-950/70 dark:text-slate-400">
                    <th className="py-3 px-4">User &amp; Email</th>
                    <th className="py-3 px-3">Role / Team</th>
                    <th className="py-3 px-3">Active Devices</th>
                    <th className="py-3 px-3">Access</th>
                    <th className="py-3 px-4 text-right">Account Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                  {filteredAccounts.map((acc) => {
                    const activeDevs = activeDeviceCountByUser.get(acc.id) ?? 0;
                    const isSelf = acc.id === currentProfile?.id;
                    return (
                      <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                            <span>{acc.displayName}</span>
                            {isSelf && (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{acc.email}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                              acc.role === 'admin'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                : acc.role === 'roulette'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                  : 'bg-sky-100 text-sky-700 dark:bg-[#0DC0E8]/20 dark:text-[#0DC0E8]'
                            }`}
                          >
                            {acc.role === 'user' ? 'Captain' : acc.role}
                          </span>
                          {acc.teamName && (
                            <span className="ml-2 text-xs text-slate-600 dark:text-slate-300">{acc.teamName}</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-bold tabular-nums-strict">
                          <span
                            className={
                              activeDevs > 1
                                ? 'text-amber-600 dark:text-amber-300'
                                : activeDevs === 1
                                  ? 'text-emerald-600 dark:text-emerald-300'
                                  : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {activeDevs} device(s)
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {acc.approved ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                              Approved
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                              Suspended
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditAccount(acc)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
                            >
                              <Edit3 className="h-3 w-3" /> Edit / Password
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                disabled={busyKey === `all_${acc.id}`}
                                onClick={() =>
                                  void handleRevokeAllUser(acc.id, acc.displayName, false)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-[11px] font-extrabold uppercase text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
                              >
                                <ShieldAlert className="h-3 w-3" /> Sign Out All Devices
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. SYSTEM LOGICS & DATABASE READINESS */}
        {secTab === 'logics' && (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-3 dark:border-white/10 dark:bg-[#0B1222]/90 dark:shadow-none">
              <div className="flex items-center gap-2 text-sm font-extrabold uppercase text-slate-900 dark:text-white">
                <Shield className="h-4 w-4 text-sky-600 dark:text-[#0DC0E8]" />
                Active Purse &amp; Bidding Reserve Logics
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Team Budget</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatCurrency(rules.teamBudget, snapshot.settings.currencyLabel)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Total Squad Size</span>
                  <span className="font-bold text-slate-900 dark:text-white">{rules.squadSize} Players</span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Boys Quota &amp; Reserve</span>
                  <span className="font-bold text-sky-700 dark:text-[#0DC0E8]">
                    {rules.categories.Boys.slots} slots @{' '}
                    {formatCurrency(rules.categories.Boys.basePrice, snapshot.settings.currencyLabel)}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Girls Quota &amp; Reserve</span>
                  <span className="font-bold text-fuchsia-700 dark:text-fuchsia-300">
                    {rules.categories.Girls.slots} slots @{' '}
                    {formatCurrency(rules.categories.Girls.basePrice, snapshot.settings.currencyLabel)}
                  </span>
                </div>
                <div className="rounded-xl bg-slate-100 p-3 font-mono text-[11px] text-slate-700 leading-relaxed dark:bg-slate-950/70 dark:text-slate-300">
                  maxBidNextPlayer[c] = (teamBudget − usedAmount − remainingReserve) + basePrice[c]
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5 space-y-3 dark:border-white/10 dark:bg-[#0B1222]/90 dark:shadow-none">
              <div className="flex items-center gap-2 text-sm font-extrabold uppercase text-slate-900 dark:text-white">
                <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Portal Guardrails &amp; Live Infrastructure
              </div>
              <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Player Registration Portal</span>
                  <span
                    className={`font-extrabold uppercase ${
                      registrationsOpen ? 'text-emerald-600 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {registrationsOpen ? 'Open' : 'Closed (Cutoff Active)'}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">Captains Online Readiness</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {readiness.activeCaptains} / {readiness.totalCaptains} Online
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">SQL Activity Logs Table</span>
                  <span
                    className={`font-bold ${
                      schemaStatus.activityLogsTable ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'
                    }`}
                  >
                    {schemaStatus.activityLogsTable ? 'Native Table Active' : 'Fallback Mode (Working)'}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-200 dark:border-white/10 pb-1.5">
                  <span className="text-slate-500 dark:text-slate-400">SQL Deleted Players Trash Table</span>
                  <span
                    className={`font-bold ${
                      schemaStatus.deletedTrashTable ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'
                    }`}
                  >
                    {schemaStatus.deletedTrashTable ? 'Native Table Active' : 'Fallback Mode (Working)'}
                  </span>
                </div>
                <div className="flex justify-between pb-1">
                  <span className="text-slate-500 dark:text-slate-400">SQL Device Sessions Table</span>
                  <span
                    className={`font-bold ${
                      schemaStatus.deviceSessionsTable ? 'text-emerald-600 dark:text-emerald-300' : 'text-amber-600 dark:text-amber-300'
                    }`}
                  >
                    {schemaStatus.deviceSessionsTable ? 'Native Table Active' : 'Fallback Mode (Working)'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4. ACTIVITY LOGS & SOFT-DELETE TRASH BIN */}
        {secTab === 'logs' && (
          <AdminLogsTab snapshot={snapshot} onRefresh={onRefreshSnapshot} />
        )}
      </div>

      {/* Edit Any Account Modal */}
      <ModalPortal
        open={Boolean(editingAccount)}
        onClose={() => {
          if (!savingAccount) setEditingAccount(null);
        }}
        title={editingAccount ? `Edit Account — ${editingAccount.displayName}` : 'Edit Account'}
        subtitle={editingAccount ? `${editingAccount.role.toUpperCase()} account details & portal access` : undefined}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={savingAccount}
              onClick={() => setEditingAccount(null)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-account-form"
              disabled={savingAccount}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {savingAccount ? 'Saving...' : 'Save Account'}
            </button>
          </>
        }
      >
        {editingAccount && (
          <form id="edit-account-form" onSubmit={handleSaveAccount} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
                  Display Name *
                </label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
                  Email *
                </label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-bold uppercase text-slate-600 dark:text-slate-400">New Password</label>
                <button
                  type="button"
                  onClick={() => {
                    setEditPassword(`Kpfs@${Math.floor(1000 + Math.random() * 9000)}`);
                    setShowPass(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0DC0E8] hover:underline"
                >
                  <KeyRound className="h-3 w-3" /> Generate
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder="Leave blank to keep existing password"
                  className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 pr-9 font-mono text-sm text-amber-700 dark:text-amber-300 placeholder:font-sans placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            {editingAccount.id !== currentProfile?.id && (
              <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editApproved}
                  onChange={(e) => setEditApproved(e.target.checked)}
                  className="h-4 w-4 accent-[#0DC0E8]"
                />
                Account Approved (uncheck to suspend portal access)
              </label>
            )}
          </form>
        )}
      </ModalPortal>

      {/* Create Co-Admin / Roulette Handler Modal */}
      <ModalPortal
        open={createStaffOpen}
        onClose={() => {
          if (!creatingStaff) setCreateStaffOpen(false);
        }}
        title="Add Co-Admin / Roulette Handler"
        subtitle="Create a named host or spin-only operator account"
        icon={<UserPlus className="h-5 w-5 text-[#0DC0E8]" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={creatingStaff}
              onClick={() => setCreateStaffOpen(false)}
              className="rounded-xl border border-slate-300 dark:border-white/15 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="create-staff-form"
              disabled={creatingStaff}
              className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
            >
              {creatingStaff ? 'Creating...' : 'Create Account'}
            </button>
          </>
        }
      >
        <form id="create-staff-form" onSubmit={handleCreateStaff} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">Role *</label>
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as 'admin' | 'roulette')}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="admin">Co-Admin (Full Host Access + Named in Logs)</option>
              <option value="roulette">Roulette Handler (Spin-Only Portal)</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
                Name *
              </label>
              <input
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="e.g. Ankit Chandra"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
                Email *
              </label>
              <input
                type="email"
                required
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="host@kpfs.com"
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-600 dark:text-slate-400">
              Password *
            </label>
            <input
              required
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-sm text-amber-700 dark:text-amber-300"
            />
          </div>
        </form>
      </ModalPortal>
    </div>,
    document.body
  );
};
