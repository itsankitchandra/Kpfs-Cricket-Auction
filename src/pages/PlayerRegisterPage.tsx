import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Copy,
  Crop,
  Lock,
  Mail,
  Phone,
  Share2,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
} from 'lucide-react';
import { auctionBackend } from '../services/backend';
import { useToast } from '../context/ToastContext';
import { PlayerCategory, PlayerRole, RegistrationDuplicateCheck } from '../types/auction';
import { KpfsLogo } from '../components/KpfsLogo';
import { ThemeToggleButton } from '../components/ThemeToggleButton';
import { ImageCropModal } from '../components/ImageCropModal';
import { useEventProfile } from '../utils/useEventProfile';

const ROLES: PlayerRole[] = ['Batter', 'Bowler', 'All-Rounder', 'Wicketkeeper', 'None of This'];

export const PlayerRegisterPage: React.FC = () => {
  const { showToast } = useToast();
  const eventProfile = useEventProfile();

  const initialQuery = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return {
      name: params.get('name')?.trim() || '',
      email: params.get('email')?.trim() || '',
    };
  }, []);

  const shareablePortalUrl = `${window.location.origin}/player-registration`;

  const [name, setName] = useState(initialQuery.name);
  const [employeeId, setEmployeeId] = useState('');
  const [email, setEmail] = useState(initialQuery.email);
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<PlayerRole>('Batter');
  const [category, setCategory] = useState<PlayerCategory>('Boys');
  const [photoUrl, setPhotoUrl] = useState('');
  const [rawPhotoSrc, setRawPhotoSrc] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedName, setSubmittedName] = useState<string | null>(null);
  const [showWelcome, setShowWelcome] = useState(true);
  const [empDupCheck, setEmpDupCheck] = useState<RegistrationDuplicateCheck>({ exists: false });
  const [checkingEmp, setCheckingEmp] = useState(false);

  const registrationsOpen = eventProfile.registrationsOpen !== false;

  useEffect(() => {
    const clean = employeeId.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!clean || clean.length < 2) {
      setEmpDupCheck({ exists: false });
      setCheckingEmp(false);
      return undefined;
    }
    let cancelled = false;
    setCheckingEmp(true);
    const timer = window.setTimeout(() => {
      void auctionBackend
        .checkRegistrationEmployeeId(clean)
        .then((res) => {
          if (!cancelled) setEmpDupCheck(res);
        })
        .finally(() => {
          if (!cancelled) setCheckingEmp(false);
        });
    }, 380);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [employeeId]);

  useEffect(() => {
    if (!showWelcome) return undefined;
    const timer = window.setTimeout(() => {
      setShowWelcome(false);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [showWelcome]);

  useEffect(() => {
    return () => {
      if (rawPhotoSrc && rawPhotoSrc.startsWith('blob:')) {
        URL.revokeObjectURL(rawPhotoSrc);
      }
    };
  }, [rawPhotoSrc]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setRawPhotoSrc((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return objectUrl;
    });
    setCropModalOpen(true);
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
    if (!registrationsOpen) {
      showToast('Player registrations are currently closed by the Admin Host.', 'error');
      return;
    }
    if (!name.trim()) return;
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      showToast('Please enter a valid email address.', 'warning');
      return;
    }
    const cleanEmp = employeeId.trim().replace(/\s+/g, ' ').toUpperCase();
    if (cleanEmp) {
      const liveCheck = await auctionBackend.checkRegistrationEmployeeId(cleanEmp);
      setEmpDupCheck(liveCheck);
      if (liveCheck.exists) {
        const whereText =
          liveCheck.where === 'pool'
            ? 'already in the Players Pool'
            : liveCheck.where === 'approved'
              ? 'already approved'
              : 'already pending approval';
        showToast(
          `KPFS Employee ID ${cleanEmp} is ${whereText}${liveCheck.matchedName ? ` (${liveCheck.matchedName})` : ''}.`,
          'warning'
        );
        return;
      }
    }
    if (!photoUrl.trim()) {
      setPhotoError(true);
      showToast('Profile Photo is required — please upload and align your photo.', 'warning');
      return;
    }

    setPhotoError(false);
    setSubmitting(true);
    try {
      await auctionBackend.registerPublicPlayer({
        name: name.trim(),
        employeeId: employeeId.trim().toUpperCase() || undefined,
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
        photoUrl: photoUrl.trim(),
      });
      setSubmittedName(name.trim());
      setName('');
      setEmployeeId('');
      setEmail('');
      setPhone('');
      setRole('Batter');
      setCategory('Boys');
      setPhotoUrl('');
      setRawPhotoSrc((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setPhotoError(false);
      showToast('Registration submitted for Admin approval!', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Registration failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const cleanEventName = eventProfile.eventName.trim();
  const estNameEm = Math.max(10, cleanEventName.length * 0.71);
  const splashCqw = Math.min(4.2, 84 / estNameEm);

  return (
    <div className="min-h-screen stadium-bg flex flex-col justify-center px-4 py-8 relative overflow-hidden">
      <AnimatePresence mode="wait">
        {showWelcome ? (
          <motion.div
            key="player-reg-welcome-splash"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -14 }}
            transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto w-full max-w-4xl relative"
          >
            <div className="absolute right-4 top-4 z-20">
              <ThemeToggleButton />
            </div>
            <div
              style={{ containerType: 'inline-size' }}
              className="welcome-stage-card relative rounded-[28px] px-6 sm:px-10 py-14 sm:py-16 flex flex-col items-center text-center overflow-hidden"
            >
              <div className="welcome-reveal mb-5 relative flex items-center justify-center" style={{ animationDelay: '0.04s' }}>
                <div className="welcome-trophy-halo absolute w-24 h-24 rounded-full bg-gradient-to-tr from-[#C25B0A]/25 via-[#F59E0B]/30 to-[#D97706]/15 blur-xl pointer-events-none" />
                <div className="welcome-trophy-float relative flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full border border-amber-500/30 bg-white/85 dark:bg-[#0f172a]/85 shadow-lg backdrop-blur-sm">
                  <Trophy className="h-8 w-8 sm:h-10 sm:w-10 text-[#D97706] dark:text-amber-400" strokeWidth={2} />
                </div>
              </div>

              <div className="welcome-reveal mb-2.5 flex items-center justify-center gap-2.5" style={{ animationDelay: '0.12s' }}>
                <KpfsLogo logoUrl={eventProfile.logoUrl} alt={cleanEventName} heightClass="h-7" />
              </div>

              <p
                className="welcome-reveal font-geo text-[11px] sm:text-xs font-extrabold uppercase tracking-[0.28em] text-[#3248A8] dark:text-[#2CE5A8] mb-2"
                style={{ animationDelay: '0.18s' }}
              >
                WELCOME TO PLAYER REGISTRATION
              </p>

              <h1
                className="welcome-reveal welcome-gradient-title font-black uppercase w-full whitespace-nowrap px-2 mb-3"
                style={{
                  animationDelay: '0.26s',
                  fontSize: `clamp(0.8rem, ${splashCqw.toFixed(2)}cqw, 2.85rem)`,
                }}
              >
                {cleanEventName}
              </h1>

              <p
                className="welcome-reveal text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-300 mb-6"
                style={{ animationDelay: '0.34s' }}
              >
                {initialQuery.name ? (
                  <>
                    Hi <strong className="text-slate-900 dark:text-white">{initialQuery.name}</strong>, preparing your official registration form...
                  </>
                ) : (
                  <>
                    {eventProfile.subtitle} • Managed By{' '}
                    <strong className="text-[#C25B0A] dark:text-amber-300">
                      {eventProfile.managedBy}
                    </strong>
                  </>
                )}
              </p>

              <div className="welcome-reveal w-full max-w-xs space-y-4" style={{ animationDelay: '0.42s' }}>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
                  <motion.div
                    initial={{ width: '0%' }}
                    animate={{ width: '100%' }}
                    transition={{ duration: 2.75, ease: 'easeInOut' }}
                    className="h-full kpfs-gradient rounded-full"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowWelcome(false)}
                  className="welcome-cta-btn mx-auto rounded-full px-7 py-2.5 text-xs font-geo font-extrabold uppercase tracking-wider text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  Continue to Registration
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="player-reg-form-main"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto w-full max-w-3xl space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="shrink-0 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1">
                  <KpfsLogo logoUrl={eventProfile.logoUrl} alt={eventProfile.eventName} heightClass="h-8" />
                </div>
                <div className="min-w-0">
                  <h1 className="font-geo text-xl font-extrabold uppercase text-white">
                    Player Registration Portal
                  </h1>
                  <p className="text-xs text-slate-400 leading-snug break-words">
                    {eventProfile.eventName} • Open Registration Link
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
              {!registrationsOpen ? (
                <div className="py-10 text-center space-y-4">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-300">
                    <Lock className="h-8 w-8" />
                  </div>
                  <h2 className="font-geo text-2xl sm:text-3xl font-extrabold uppercase text-white">
                    Registrations Closed
                  </h2>
                  <p className="text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
                    Player self-registration for <strong>{eventProfile.eventName}</strong> has been closed by the Admin Host. Please contact the organizer if you need manual entry.
                  </p>
                  <div className="pt-2">
                    <a
                      href="/"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-bold uppercase text-slate-200 hover:bg-white/10"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back to Login
                    </a>
                  </div>
                </div>
              ) : submittedName ? (
                <div className="py-10 text-center space-y-4">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
                  <h2 className="font-geo text-3xl font-extrabold text-white">
                    Registration Submitted!
                  </h2>
                  <p className="text-sm text-slate-300 max-w-md mx-auto">
                    <strong>{submittedName}</strong> has been registered for{' '}
                    <strong>{eventProfile.eventName}</strong>. Once the Admin Host reviews and enters your entry, you will appear in the live player auction.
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
                    <div className="flex items-center gap-2 min-w-0">
                      <UserPlus className="h-5 w-5 shrink-0 text-[#0DC0E8]" />
                      <h2 className="font-geo text-lg font-extrabold uppercase text-white leading-tight break-words">
                        Register for {eventProfile.eventName}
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
                        KPFS Employee ID
                      </label>
                      <div className="relative">
                        <BadgeCheck className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          value={employeeId}
                          onChange={(e) => setEmployeeId(e.target.value.toUpperCase())}
                          placeholder="e.g. KPFS-104"
                          className={`w-full rounded-xl border bg-slate-900 pl-9 pr-3.5 py-2.5 text-sm uppercase text-white placeholder:normal-case ${
                            empDupCheck.exists
                              ? 'border-amber-500/75 focus:outline-none'
                              : 'border-white/15'
                          }`}
                        />
                      </div>
                      {checkingEmp && employeeId.trim().length >= 2 && (
                        <p className="mt-1 text-[10px] text-slate-400">
                          Checking Employee ID...
                        </p>
                      )}
                      {!checkingEmp && empDupCheck.exists && (
                        <p className="mt-1.5 inline-flex items-start gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" />
                          <span>
                            {empDupCheck.employeeId} is already registered (
                            {empDupCheck.where === 'pool'
                              ? 'in Players Pool'
                              : empDupCheck.where === 'approved'
                                ? 'Approved'
                                : 'Pending Approval'}
                            {empDupCheck.matchedName ? ` • ${empDupCheck.matchedName}` : ''}). Duplicate entries are blocked.
                          </span>
                        </p>
                      )}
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
                          onChange={(e) => setEmail(e.target.value.trimStart())}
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
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                        Profile Photo *
                      </label>
                      <label
                        className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-extrabold uppercase transition ${
                          photoError && !photoUrl
                            ? 'border-rose-500/75 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                            : 'border-[#0DC0E8]/45 bg-[#0DC0E8]/15 text-[#0DC0E8] hover:bg-[#0DC0E8]/25'
                        }`}
                      >
                        <Upload className="h-4 w-4" />
                        Upload
                        <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                      </label>
                      {photoError && !photoUrl && (
                        <p className="mt-1 text-[11px] font-semibold text-rose-400">
                          Please upload your profile photo to submit.
                        </p>
                      )}
                    </div>

                    {photoUrl && (
                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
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

                  <button
                    type="submit"
                    disabled={submitting || empDupCheck.exists}
                    className="w-full rounded-xl kpfs-gradient py-3.5 text-sm font-extrabold uppercase tracking-wider text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-50"
                  >
                    {submitting ? 'Submitting...' : empDupCheck.exists ? 'Already Registered (Duplicate ID)' : 'Submit Player Registration'}
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ImageCropModal
        open={cropModalOpen}
        imageSrc={rawPhotoSrc}
        onCancel={() => setCropModalOpen(false)}
        onConfirm={(croppedDataUrl) => {
          setPhotoUrl(croppedDataUrl);
          setPhotoError(false);
          setCropModalOpen(false);
          showToast('Profile photo cropped & set!', 'success');
        }}
      />
    </div>
  );
};
