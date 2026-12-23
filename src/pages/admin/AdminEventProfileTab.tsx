import React, { useEffect, useRef, useState } from 'react';
import { Award, Crop, RotateCcw, Save, Sparkles, Trophy, Upload } from 'lucide-react';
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

interface AdminEventProfileTabProps {
  snapshot: AdminSnapshot;
  onRefresh: () => Promise<void>;
}

export const AdminEventProfileTab: React.FC<AdminEventProfileTabProps> = ({
  snapshot,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { settings } = snapshot;

  const currentResolved = createEventProfile(settings.eventProfile, settings.auctionName);

  const [eventName, setEventName] = useState(currentResolved.eventName);
  const [subtitle, setSubtitle] = useState(currentResolved.subtitle);
  const [managedBy, setManagedBy] = useState(currentResolved.managedBy);
  const [logoUrl, setLogoUrl] = useState<string | undefined>(currentResolved.logoUrl);

  const [rawLogoSrc, setRawLogoSrc] = useState<string | null>(null);
  const [cropModalOpen, setCropModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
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
      eventName: eventName.trim() || DEFAULT_EVENT_PROFILE.eventName,
      subtitle: subtitle.trim() || DEFAULT_EVENT_PROFILE.subtitle,
      managedBy: managedBy.trim() || DEFAULT_EVENT_PROFILE.managedBy,
      logoUrl: logoUrl?.trim() || undefined,
      welcomeStyle: currentResolved.welcomeStyle,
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
      await auctionBackend.updateSettings({
        ...settings,
        auctionName: DEFAULT_EVENT_PROFILE.eventName,
        eventProfile: DEFAULT_EVENT_PROFILE,
      });
      lastSigRef.current = JSON.stringify(DEFAULT_EVENT_PROFILE);
      setIsDirty(false);
      setEventName(DEFAULT_EVENT_PROFILE.eventName);
      setSubtitle(DEFAULT_EVENT_PROFILE.subtitle);
      setManagedBy(DEFAULT_EVENT_PROFILE.managedBy);
      setLogoUrl(undefined);
      syncDocumentTitle(DEFAULT_EVENT_PROFILE);
      await onRefresh();
      showToast('Restored default KPFS Event Profile.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reset failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const previewName = eventName.trim() || DEFAULT_EVENT_PROFILE.eventName;
  const previewSub = subtitle.trim() || DEFAULT_EVENT_PROFILE.subtitle;
  const previewOrg = managedBy.trim() || DEFAULT_EVENT_PROFILE.managedBy;

  return (
    <div className="flex-1 flex flex-col gap-5 min-h-0">
      <form onSubmit={handleSave} className="glass-card rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl kpfs-gradient text-white shadow-glowKpfs">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-geo text-xl font-extrabold uppercase text-white">
                Event Profile
              </h2>
              <p className="text-xs text-slate-400">
                Customize Event Name, Tagline, Organizer &amp; Logo across all portals, emails &amp; browser tabs.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleResetDefault()}
              className="h-10 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 text-xs font-bold text-slate-300 hover:bg-white/10 disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restore Default
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 inline-flex items-center gap-1.5 rounded-xl kpfs-gradient px-5 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110 disabled:opacity-45"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : 'Save Event Profile'}
            </button>
          </div>
        </div>

        {/* Live Portal Header & Welcome Preview Strip */}
        <div className="rounded-2xl border border-[#0DC0E8]/35 bg-slate-950/60 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest text-[#0DC0E8]">
            <Sparkles className="h-3.5 w-3.5" />
            Live Multi-Portal Branding Preview
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#060A14]/90 p-3.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-11 shrink-0 flex items-center rounded-xl border border-white/10 bg-white/[0.04] px-3">
                <KpfsLogo logoUrl={logoUrl} alt={previewName} heightClass="h-8" />
              </div>
              <div className="min-w-0">
                <div className="font-geo text-sm sm:text-base font-extrabold uppercase text-white leading-snug break-words">
                  {previewName}
                </div>
                <div className="text-[11px] text-slate-400 leading-snug">
                  {previewSub} • Managed by <strong className="text-amber-300">{previewOrg}</strong>
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-[10px] font-bold uppercase text-emerald-300 shrink-0">
              <Trophy className="h-3 w-3" />
              Synced Live
            </span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left: Event Details */}
          <div className="lg:col-span-7 space-y-4">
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
                placeholder="e.g. KPFS PREMIERE LEAGUE 2027 - Season 2"
                className="w-full rounded-xl border border-white/15 bg-slate-900 px-3.5 py-2.5 text-sm font-semibold text-white placeholder:text-slate-500 focus:border-[#0DC0E8] focus:outline-none"
              />
            </div>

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

          {/* Right: Event Logo Upload & Crop or Default KPFS Logo */}
          <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
            <div>
              <h3 className="font-geo text-sm font-extrabold uppercase text-white">
                Event Logo
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Upload &amp; crop a custom league logo or use the default KPFS emblem.
              </p>
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-slate-950/60 p-6 min-h-[150px] gap-3">
              <KpfsLogo logoUrl={logoUrl} alt={previewName} heightClass="h-16" />
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                {logoUrl ? 'Custom Event Logo Active' : 'Default KPFS Logo'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex-1 min-w-[140px] cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0DC0E8]/45 bg-[#0DC0E8]/15 px-3.5 py-2.5 text-xs font-extrabold uppercase text-[#0DC0E8] hover:bg-[#0DC0E8]/25 transition">
                <Upload className="h-4 w-4" />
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-bold text-slate-200 hover:bg-white/10"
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
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/15 px-3 py-2.5 text-xs font-bold text-rose-300 hover:bg-rose-500/25"
                  >
                    Use KPFS Logo
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </form>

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
          showToast('Event logo aligned! Click Save Event Profile to publish.', 'info');
        }}
      />
    </div>
  );
};
