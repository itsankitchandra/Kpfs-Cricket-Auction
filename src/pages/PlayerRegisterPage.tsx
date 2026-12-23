import React, { useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Copy, Crop, Mail, Phone, Share2, Trash2, Upload, UserPlus } from 'lucide-react';
import { auctionBackend } from '../services/backend';
import { useToast } from '../context/ToastContext';
import { PlayerCategory, PlayerRole } from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { ImageCropModal } from '../components/ImageCropModal';

const ROLES: PlayerRole[] = ['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper'];

export const PlayerRegisterPage: React.FC = () => {
  const { showToast } = useToast();

  const initialQuery = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      name: params.get('name')?.trim() || '',
      email: params.get('email')?.trim() || '',
    };
  }, []);

  const shareablePortalUrl = `${window.location.origin}/?view=register`;

  const [name, setName] = useState(initialQuery.name);
  const [email, setEmail] = useState(initialQuery.email);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<PlayerRole>('Batter');
  const [category, setCategory] = useState<PlayerCategory>('Boys');
  const [photoUrl, setPhotoUrl] = useState('');
  const [rawPhotoSrc, setRawPhotoSrc] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedName, setSubmittedName] = useState<string | null>(null);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawPhotoSrc(reader.result);
        setCropModalOpen(true);
      }
    };
    reader.onerror = () => {
      showToast('Failed to read image file.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(shareablePortalUrl);
      showToast('Shareable Player Portal link copied!', 'success');
    } catch {
      showToast('Copy failed — copy the URL from your browser bar.', 'info');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      showToast('Please enter a valid email address.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      await auctionBackend.registerPublicPlayer({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        role,
        category,
        tier: 'Set 1',
        country: 'India',
        matches: 0,
        runs: 0,
        wickets: 0,
        strikeRate: 0,
        economy: 0,
        photoUrl: photoUrl.trim() || undefined,
      });
      setSubmittedName(name.trim());
      setName('');
      setEmail('');
      setPhone('');
      setPhotoUrl('');
      setRawPhotoSrc(null);
      showToast('Registration submitted for Admin approval!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Registration failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen stadium-bg flex flex-col justify-center px-4 py-8">
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1">
              <KpfsLogo heightClass="h-8" />
            </div>
            <div>
              <h1 className="font-geo text-xl font-extrabold uppercase text-white">
                Player Registration Portal
              </h1>
              <p className="text-xs text-slate-400">
                KPFS Premiere League 2027 • Open Registration Link
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPortalLink()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-2 text-xs font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share Link
            </button>
            <ThemeToggleButton />
            <a
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Login
            </a>
          </div>
        </div>

        <div className="glass-card rounded-3xl p-6 sm:p-8 shadow-2xl">
          {submittedName ? (
            <div className="py-10 text-center space-y-4">
              <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
              <h2 className="font-geo text-3xl font-extrabold text-white">
                Registration Submitted!
              </h2>
              <p className="text-sm text-slate-300 max-w-md mx-auto">
                <strong>{submittedName}</strong> has been registered for{' '}
                <strong>KPFS Premiere League 2027</strong>. Once the Admin Host reviews and enters your entry, you will appear in the live player auction.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSubmittedName(null)}
                  className="rounded-xl kpfs-gradient px-6 py-2.5 text-xs font-extrabold uppercase text-white"
                >
                  Register Another Player
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyPortalLink()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5 text-[#0DC0E8]" />
                  Copy Portal Link
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <UserPlus className="h-5 w-5 text-[#0DC0E8]" />
                  <h2 className="font-geo text-lg font-extrabold uppercase text-white">
                    Register for KPFS Premiere League 2027
                  </h2>
                </div>
                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[10px] font-bold uppercase text-emerald-300">
                  Admin Verified Entry
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Full Name *
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Verma"
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="player@email.com"
                      className="w-full rounded-xl border border-white/15 bg-slate-900 pl-9 pr-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Phone / WhatsApp
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="w-full rounded-xl border border-white/15 bg-slate-900 pl-9 pr-3.5 py-2.5 text-sm text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Playing Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as PlayerRole)}
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PlayerCategory)}
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
                  >
                    <option value="Boys">Boys</option>
                    <option value="Girls">Girls</option>
                  </select>
                </div>
                <div className="sm:col-span-2 space-y-3">
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Profile Photo URL or Upload &amp; Crop
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={photoUrl}
                      onChange={(e) => setPhotoUrl(e.target.value)}
                      placeholder="https://... or upload picture to crop & align"
                      className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-4 py-2.5 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25">
                      <Upload className="h-4 w-4" />
                      Upload &amp; Crop
                      <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                    </label>
                  </div>

                  {photoUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={photoUrl}
                          alt="Cropped player preview"
                          className="h-16 w-16 rounded-2xl border-2 border-[#0DC0E8]/60 object-cover bg-slate-900 shadow-lg"
                        />
                        <div>
                          <div className="text-xs font-extrabold uppercase text-emerald-300">
                            Photo Aligned &amp; Ready
                          </div>
                          <div className="text-[11px] text-slate-400">
                            Verify framing or adjust crop before submitting.
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRawPhotoSrc(rawPhotoSrc || photoUrl);
                            setCropModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-3 py-1.5 text-xs font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                        >
                          <Crop className="h-3.5 w-3.5" />
                          Adjust Crop
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoUrl('');
                            setRawPhotoSrc(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-1.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl kpfs-gradient py-3.5 text-sm font-extrabold uppercase tracking-wider text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
              >
                {submitting ? 'Submitting...' : 'Submit Player Registration'}
              </button>
            </form>
          )}
        </div>
      </div>

      <ImageCropModal
        open={cropModalOpen}
        imageSrc={rawPhotoSrc}
        onCancel={() => setCropModalOpen(false)}
        onConfirm={(croppedDataUrl) => {
          setPhotoUrl(croppedDataUrl);
          setCropModalOpen(false);
          showToast('Profile photo cropped & set!', 'success');
        }}
      />
    </div>
  );
};
