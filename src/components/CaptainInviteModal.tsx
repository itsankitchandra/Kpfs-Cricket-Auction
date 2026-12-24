import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  KeyRound,
  Mail,
  MessageSquareShare,
  QrCode,
  Share2,
  UserCheck,
  X,
} from 'lucide-react';
import { ProvisionedCaptainResult } from '../types/auction';
import { useToast } from '../context/ToastContext';
import { QrCodeBox } from './QrCodeBox';

interface CaptainInviteModalProps {
  captains: ProvisionedCaptainResult[];
  auctionName: string;
  onClose: () => void;
}

export const CaptainInviteModal: React.FC<CaptainInviteModalProps> = ({
  captains,
  auctionName,
  onClose,
}) => {
  const { showToast } = useToast();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrOpenId, setQrOpenId] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const buildInviteUrl = (token: string) => `${origin}/captain?invite=${encodeURIComponent(token)}`;

  const buildInviteMessage = (c: ProvisionedCaptainResult) => {
    const link = buildInviteUrl(c.inviteToken);
    return (
      `You are invited as Captain for ${auctionName}!\n\n` +
      `Captain: ${c.captainName} (${c.teamName})\n` +
      `Portal Invite Link: ${link}\n` +
      `Username: ${c.username}\n` +
      `Email: ${c.email}\n` +
      `Password: ${c.password}\n\n` +
      `Open the invite link and sign in with your Username & Password to bid live.`
    );
  };

  const copyText = async (id: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      showToast(`Copied ${label}!`, 'success');
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('Copy failed — please select text manually.', 'warning');
    }
  };

  const handleCopyAll = () => {
    const combined = captains.map((c) => buildInviteMessage(c)).join('\n\n------------------------------\n\n');
    void copyText('all', combined, `all ${captains.length} Captain invites`);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm">
      <div
        data-keep-dark="true"
        className="w-full max-w-3xl rounded-3xl border border-[#0DC0E8]/40 bg-[#0A1124] p-5 sm:p-6 shadow-2xl max-h-[88vh] flex flex-col text-white"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-geo text-xl font-extrabold uppercase text-white">
                Share Captain Portal Invites ({captains.length})
              </h3>
              <p className="text-xs text-slate-400">
                Invite-only access enabled. Share each Captain&apos;s personal link, username &amp; password.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3.5 py-2 text-xs font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
            >
              {copiedId === 'all' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              Copy All Invites
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {captains.map((c) => {
            const inviteUrl = buildInviteUrl(c.inviteToken);
            const msg = buildInviteMessage(c);
            const whatsappHref = `https://wa.me/?text=${encodeURIComponent(msg)}`;
            const mailtoHref = `mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(
              `Captain Portal Invite — ${auctionName}`
            )}&body=${encodeURIComponent(msg)}`;

            return (
              <div
                key={c.id}
                className="rounded-2xl border border-white/10 bg-slate-950/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <UserCheck className="h-4 w-4 text-emerald-400" />
                      <span className="font-geo text-base font-extrabold text-white">
                        {c.captainName}
                      </span>
                      <span className="rounded-full bg-[#0DC0E8]/15 border border-[#0DC0E8]/35 px-2 py-0.5 text-[10px] font-bold text-[#0DC0E8]">
                        {c.teamName}
                      </span>
                      {c.emailStatus === 'sent' && (
                        <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          Invite Email Sent
                        </span>
                      )}
                      {c.emailStatus === 'rate_limited' && (
                        <span
                          title={c.emailError}
                          className="rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold text-amber-300"
                        >
                          Email Rate-Limited — Share Link/QR
                        </span>
                      )}
                      {c.emailStatus === 'failed' && (
                        <span
                          title={c.emailError}
                          className="rounded-full bg-rose-500/15 border border-rose-500/35 px-2 py-0.5 text-[10px] font-bold text-rose-300"
                        >
                          Email Failed — Use Link/QR
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">{c.email}</div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void copyText(c.id, msg, `${c.captainName}'s invite`)}
                      className="inline-flex items-center gap-1 rounded-lg kpfs-gradient px-3 py-1.5 text-xs font-bold text-white shadow-glowKpfs hover:brightness-110"
                    >
                      {copiedId === c.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy Invite
                    </button>
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <MessageSquareShare className="h-3.5 w-3.5" />
                      WhatsApp
                    </a>
                    <a
                      href={mailtoHref}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email
                    </a>
                    <button
                      type="button"
                      onClick={() => setQrOpenId((prev) => (prev === c.id ? null : c.id))}
                      className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-bold ${
                        qrOpenId === c.id
                          ? 'border-[#0DC0E8] bg-[#0DC0E8]/20 text-[#0DC0E8]'
                          : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      QR
                    </button>
                  </div>
                </div>

                {qrOpenId === c.id && (
                  <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#0DC0E8]/30 bg-slate-900/80 p-3.5">
                    <QrCodeBox
                      value={inviteUrl}
                      size={128}
                      label={`${c.captainName} Invite`}
                      downloadName={`captain-${c.username.replace(/\s+/g, '-').toLowerCase()}-qr.png`}
                    />
                    <div className="flex-1 min-w-[200px] text-xs space-y-1">
                      <div className="font-bold text-white uppercase tracking-wider">
                        Scan To Open Captain Portal
                      </div>
                      <p className="text-slate-400">
                        {c.captainName} can scan this QR from their phone camera to open their pre-filled portal link and log in with password{' '}
                        <code className="rounded bg-white/10 px-1.5 py-0.5 text-amber-300 font-mono">{c.password}</code>.
                      </p>
                    </div>
                  </div>
                )}

                {/* Credentials & Invite Link Box */}
                <div className="grid gap-2 sm:grid-cols-3 text-xs">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Username</div>
                    <div className="font-mono font-bold text-white">{c.username}</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                    <div className="flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                      <KeyRound className="h-3 w-3 text-amber-400" /> Password
                    </div>
                    <div className="font-mono font-bold text-amber-300">{c.password}</div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase text-slate-400">Invite Link</div>
                      <div className="truncate font-mono text-[11px] text-[#0DC0E8]">{inviteUrl}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(`${c.id}_url`, inviteUrl, 'Invite URL')}
                      className="shrink-0 rounded bg-white/10 p-1 text-slate-200 hover:bg-white/20"
                      title="Copy URL only"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {c.playerNames.length > 0 && (
                  <div className="text-[11px] text-slate-400">
                    <strong className="text-slate-300">Players from Excel ({c.playerNames.length}):</strong>{' '}
                    {c.playerNames.join(', ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
};
