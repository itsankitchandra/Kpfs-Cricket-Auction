import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  Copy,
  Crop,
  MonitorPlay,
  Palette,
  QrCode,
  Radio,
  RotateCcw,
  Save,
  Sparkles,
  Trophy,
  Upload,
  UserPlus,
} from 'lucide-react';
import { AdminSnapshot, EventProfile } from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import {
  DEFAULT_EVENT_PROFILE,
  createEventProfile,
  syncDocumentTitle,
} from '../../utils/auctionLogic';
import { KpfsLogo } from '../../components/KpfsLogo';
import { ImageCropModal } from '../../components/ImageCropModal';
import { QrCodeBox } from '../../components/QrCodeBox';
import {
  ProjectorThemePanel,
  RouletteThemePanel,
  WELCOME_STYLES,
  WelcomeThemePanel,
} from './AdminThemePanels';

interface AdminEventProfileTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

type StudioSection = 'identity' | 'welcome' | 'themes';

export const AdminEventProfileTab: React.FC<AdminEventProfileTabProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings } = snapshot;

  const currentResolved = createEventProfile(settings.eventProfile, settings.auctionName);

  const [section, setSection] = useState<StudioSection>('identity');
  const [eventName, setEventName] = useState(currentResolved.eventName);
  const [subtitle, setSubtitle] = useState(currentResolved.subtitle);
  const [managedBy, setManagedBy] = useState(currentResolved.managedBy);
  const [logoUrl, setLogoUrl] = useState<string | undefined>(currentResolved.logoUrl);

  const [rawLogoSrc, setRawLogoSrc] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [openQrLabel, setOpenQrLabel] = useState<string | null>(null);
  const lastSigRef = useRef(JSON.stringify(currentResolved));

  useEffect(() => {
    const incoming = createEventProfile(settings.eventProfile, settings.auctionName);
    const sig = JSON.stringify(incoming);
    if (!isDirty && sig !== lastSigRef.current) {
      lastSigRef.current = sig;
      setEventName(incoming.eventName);
      setSubtitle(incoming.subtitle);
      setManagedBy(incoming.managedBy);
      setLogoUrl(incoming.logoUrl);
    }
  }, [settings.eventProfile, settings.auctionName, isDirty]);

  const handleLogoFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawLogoSrc(reader.result);
        setCropModalOpen(true);
      }
    };
    reader.onerror = () => {
      showToast('Failed to read image file.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanProfile: EventProfile = createEventProfile({
      ...currentResolved,
      eventName: eventName.trim() || DEFAULT_EVENT_PROFILE.eventName,
      subtitle: subtitle.trim() || DEFAULT_EVENT_PROFILE.subtitle,
      managedBy: managedBy.trim() || DEFAULT_EVENT_PROFILE.managedBy,
      logoUrl: logoUrl?.trim() || undefined,
    });

    setSaving(true);
    try {
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: cleanProfile.eventName,
        eventProfile: cleanProfile,
      });
      lastSigRef.current = JSON.stringify(cleanProfile);
      setIsDirty(false);
      setEventName(cleanProfile.eventName);
      setSubtitle(cleanProfile.subtitle);
      setManagedBy(cleanProfile.managedBy);
      setLogoUrl(cleanProfile.logoUrl);
      syncDocumentTitle(cleanProfile);
      await onRefresh();
      showToast(
        `Saved Event Profile (${cleanProfile.eventName}) and synced across every portal!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed saving Event Profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const nextDefault: EventProfile = {
        ...currentResolved,
        eventName: DEFAULT_EVENT_PROFILE.eventName,
        subtitle: DEFAULT_EVENT_PROFILE.subtitle,
        managedBy: DEFAULT_EVENT_PROFILE.managedBy,
        logoUrl: undefined,
      };
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: nextDefault.eventName,
        eventProfile: nextDefault,
      });
      lastSigRef.current = JSON.stringify(nextDefault);
      setIsDirty(false);
      setEventName(nextDefault.eventName);
      setSubtitle(nextDefault.subtitle);
      setManagedBy(nextDefault.managedBy);
      setLogoUrl(undefined);
      syncDocumentTitle(nextDefault);
      await onRefresh();
      showToast('Restored default KPFS Event Profile.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyLink = async (label: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Copied ${label} link!`, 'success');
    } catch {
      showToast(url, 'info');
    }
  };

  const previewName = eventName.trim() || DEFAULT_EVENT_PROFILE.eventName;
  const previewSub = subtitle.trim() || DEFAULT_EVENT_PROFILE.subtitle;
  const previewOrg = managedBy.trim() || DEFAULT_EVENT_PROFILE.managedBy;
  const liveDraftProfile: EventProfile = {
    ...currentResolved,
    eventName: previewName,
    subtitle: previewSub,
    managedBy: previewOrg,
    logoUrl,
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const projectorUrl = `${origin}/projector`;
  const registerUrl = `${origin}/player-registration`;
  const activeWelcomeBadge =
    currentResolved.welcomeStyle === 'auto'
      ? `AUTO • ${currentResolved.welcomeAutoIntervalMinutes ?? 10}m`
      : (
          WELCOME_STYLES.find((s) => s.id === (currentResolved.welcomeStyle ?? 'stadium'))?.name ??
          'Stadium'
        ).split(' ')[0];

  return (
    <div className="w-full max-w-[1400px] mx-auto flex-1 flex flex-col gap-5 min-h-0">
      {/* Unified Event Profile & Themes Studio Header */}
      <div className="glass-card rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
            <Award className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-geo text-lg sm:text-xl font-extrabold uppercase text-white">
              Event Profile &amp; Stage Themes
            </h2>
            <p className="text-xs text-slate-400">
              Manage league branding, portal links, Welcome Stage, Projector &amp; Roulette Wheel themes.
            </p>
          </div>
        </div>

        {/* Clean Balanced 3-Way Studio Switcher */}
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-slate-950/75 p-1">
          <button
            type="button"
            onClick={() => setSection('identity')}
            className={`h-9 inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition ${
              section === 'identity'
                ? 'kpfs-gradient text-white shadow-sm'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Award className="h-3.5 w-3.5" />
            Identity &amp; Links
          </button>
          <button
            type="button"
            onClick={() => setSection('welcome')}
            className={`h-9 inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition ${
              section === 'welcome'
                ? 'kpfs-gradient text-white shadow-sm'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Welcome Stage
            <span className="hidden sm:inline rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase">
              {activeWelcomeBadge}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSection('themes')}
            className={`h-9 inline-flex items-center gap-1.5 rounded-lg px-3.5 text-xs font-bold transition ${
              section === 'themes'
                ? 'kpfs-gradient text-white shadow-sm'
                : 'text-slate-300 hover:bg-white/5 hover:text-white'
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            Stage &amp; Roulette Themes
            <span className="hidden sm:inline rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase">
              {settings.auctionTheme} • {currentResolved.rouletteTheme === 'classic' ? 'Classic' : 'KPFS'}
            </span>
          </button>
        </div>
      </div>

      {/* SECTION 1: Identity, Logo & Shareable Portal Links (Balanced 7 : 5 Grid) */}
      {section === 'identity' && (
        <div className="grid gap-5 lg:grid-cols-12 items-start">
          {/* Left Column (7 cols): Live Synced Preview + Identity Form */}
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 glass-card rounded-2xl p-5 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
              <div>
                <h3 className="font-geo text-base font-extrabold uppercase text-white">
                  League Details
                </h3>
                <p className="text-[11px] text-slate-400">
                  Syncs across Admin, Captain, Roulette, Projector &amp; Invite Emails.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetDefault()}
                  className="h-9 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-slate-300 hover:bg-white/10 disabled:opacity-45"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore Default
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-4 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-45"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </div>

            {/* Compact Live Multi-Portal Preview Strip */}
            <div className="rounded-xl border border-[#0DC0E8]/35 bg-slate-950/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-11 shrink-0 flex items-center rounded-xl border border-white/10 bg-white/[0.04] px-3">
                  <KpfsLogo logoUrl={logoUrl} alt={previewName} heightClass="h-7" />
                </div>
                <div className="min-w-0">
                  <div className="font-geo text-sm font-extrabold uppercase text-white truncate">
                    {previewName}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {previewSub} • <strong className="text-amber-300">{previewOrg}</strong>
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-300 shrink-0">
                <Trophy className="h-3 w-3" />
                Synced Live
              </span>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-400">
                  Event Name *
                </label>
                <input
                  required
                  maxLength={80}
                  value={eventName}
                  onChange={(e) => {
                    setIsDirty(true);
                    setEventName(e.target.value);
                  }}
                  placeholder="e.g. KPFS PREMIERE LEAGUE - SEASON 2"
                  className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-400">
                    Subtitle / Tagline
                  </label>
                  <input
                    maxLength={80}
                    value={subtitle}
                    onChange={(e) => {
                      setIsDirty(true);
                      setSubtitle(e.target.value);
                    }}
                    placeholder="e.g. Live Cricket Player Auction"
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-400">
                    Managed By / Organizer
                  </label>
                  <input
                    maxLength={80}
                    value={managedBy}
                    onChange={(e) => {
                      setIsDirty(true);
                      setManagedBy(e.target.value);
                    }}
                    placeholder="e.g. Kalpa Prisha Fund Services (KPFS)"
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </form>

          {/* Right Column (5 cols): Event Logo Studio + Shareable Live Links */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            {/* Logo Studio Card */}
            <div className="glass-card rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                    Event Logo
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Upload &amp; crop custom logo or use the KPFS emblem.
                  </p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  {logoUrl ? 'Custom' : 'Default'}
                </span>
              </div>

              <div className="flex items-center justify-center rounded-xl border border-dashed border-white/15 bg-slate-950/60 p-5 min-h-[120px]">
                <KpfsLogo logoUrl={logoUrl} alt={previewName} heightClass="h-14" />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex-1 min-w-[130px] cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3 py-2 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25 transition">
                  <Upload className="h-3.5 w-3.5" />
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleLogoFileSelect}
                    className="hidden"
                  />
                </label>

                {logoUrl && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRawLogoSrc(rawLogoSrc || logoUrl);
                        setCropModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
                    >
                      <Crop className="h-3.5 w-3.5" />
                      Crop
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDirty(true);
                        setLogoUrl(undefined);
                        setRawLogoSrc(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                    >
                      Reset
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Shareable Live Links Card */}
            <div className="glass-card rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-[#0DC0E8]" />
                <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                  Shareable Live Links
                </h3>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    label: 'Projector Big-Screen',
                    url: projectorUrl,
                    icon: MonitorPlay,
                    color: 'text-amber-300',
                  },
                  {
                    label: 'Player Registration Portal',
                    url: registerUrl,
                    icon: UserPlus,
                    color: 'text-[#0DC0E8]',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.label}
                      className="rounded-xl border border-white/10 bg-slate-950/70 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold text-white">
                          <Icon className={`h-4 w-4 ${item.color}`} />
                          {item.label}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void copyLink(item.label, item.url)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/10"
                          >
                            <Copy className="h-3 w-3" />
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenQrLabel((prev) => (prev === item.label ? null : item.label))
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                              openQrLabel === item.label
                                ? 'border-amber-400 bg-amber-400/20 text-amber-300'
                                : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                            }`}
                            title="Toggle QR Code"
                          >
                            <QrCode className="h-3 w-3" />
                            QR
                          </button>
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center rounded-lg border border-[#0DC0E8]/40 bg-[#0DC0E8]/15 px-2.5 py-1 text-[11px] font-bold text-[#0DC0E8] hover:bg-[#0DC0E8]/25"
                          >
                            Open
                          </a>
                        </div>
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400">
                        {item.url}
                      </div>
                      {openQrLabel === item.label && (
                        <div className="pt-2 border-t border-white/10 flex justify-center">
                          <QrCodeBox
                            value={item.url}
                            size={120}
                            label={item.label}
                            downloadName={`kpfs-${item.label
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '-')}-qr.png`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 2: Welcome Stage Animation Controls & Live Preview */}
      {section === 'welcome' && (
        <WelcomeThemePanel
          snapshot={snapshot}
          livePreviewEventProfile={liveDraftProfile}
          onRefresh={onRefresh}
        />
      )}

      {/* SECTION 3: Roulette Wheel Themes + 5 Auction / Projector Screen Themes */}
      {section === 'themes' && (
        <div className="space-y-5">
          <RouletteThemePanel snapshot={snapshot} onRefresh={onRefresh} />
          <ProjectorThemePanel snapshot={snapshot} onRefresh={onRefresh} />
        </div>
      )}

      <ImageCropModal
        open={cropModalOpen}
        imageSrc={rawLogoSrc}
        title="Crop & Align Event Logo"
        subtitle="Drag to center your league logo, zoom or rotate, then confirm."
        transparent
        fitMode="contain"
        outputSize={320}
        onCancel={() => setCropModalOpen(false)}
        onConfirm={(croppedUrl) => {
          setIsDirty(true);
          setLogoUrl(croppedUrl);
          setCropModalOpen(false);
          showToast('Event logo aligned! Click Save Profile to publish.', 'info');
        }}
      />
    </div>
  );
};
