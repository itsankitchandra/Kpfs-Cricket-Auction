import { generatePassword } from '../utils/password';
import {
  ActivityLogCategory,
  ActivityLogEntry,
  AdminSnapshot,
  AuctionAdminState,
  AuctionPublicState,
  AuctionSettings,
  BidRecord,
  DeletedPlayerTrashItem,
  DeviceSessionRecord,
  EventProfile,
  InvitedPlayerResult,
  InvitePreview,
  LobbyReadiness,
  MyBidStatus,
  Player,
  PlayerCategory,
  PlayerRegistration,
  PlayerRole,
  Profile,
  ProvisionedCaptainResult,
  PublicBroadcastSnapshot,
  RegistrationDuplicateCheck,
  RouletteOperatorSnapshot,
  RouletteSlotItem,
  UserRole,
  UserSnapshot,
  WelcomeAutoCycleResult,
} from '../types/auction';
import {
  DEFAULT_EVENT_PROFILE,
  DEFAULT_SETTINGS,
  cacheEventProfile,
  createEventProfile,
} from '../utils/auctionLogic';
import { createBudgetConfig, DEFAULT_BUDGET_CONFIG } from '../utils/calc';
import { chunkItems } from '../utils/batching';
import {
  HistoricalCaptainRow,
  HistoricalPlayerRow,
  HistoricalRegistrationRow,
  synthesizeAndMergeActivityLogs,
} from '../utils/activityLogs';
import { getOrCreateDeviceSessionId, parseDeviceMetadata } from '../utils/deviceSession';
import {
  AdminRealtimeHandlers,
  AuctionBackendAdapter,
  CreateBidderInput,
  LiveRealtimeHandlers,
  ProvisionCaptainsInput,
  PublicPlayerRegistrationInput,
  RoulettePreviewSyncPayload,
  UpdateCaptainInput,
} from './auctionBackend';
import { supabase } from './supabaseClient';

function mapProfile(row: Record<string, unknown>): Profile {
  return {
    id: String(row.id),
    email: String(row.email ?? ''),
    username: row.username ? String(row.username) : undefined,
    inviteToken: row.invite_token ? String(row.invite_token) : undefined,
    displayName: String(row.display_name ?? ''),
    teamName: String(row.team_name ?? ''),
    teamCode: String(row.team_code ?? 'TEAM'),
    teamColor: String(row.team_color ?? '#0DC0E8'),
    teamLogoUrl: row.team_logo_url ? String(row.team_logo_url) : undefined,
    role: row.role === 'admin' ? 'admin' : row.role === 'roulette' ? 'roulette' : 'user',
    approved: Boolean(row.approved ?? true),
    profileCompleted: row.profile_completed !== undefined ? Boolean(row.profile_completed) : true,
    totalPurse: Number(row.total_purse ?? 0),
    remainingPurse: Number(row.remaining_purse ?? 0),
    createdAt: row.created_at ? String(row.created_at) : undefined,
  };
}

const VALID_ROLES: readonly Player['role'][] = [
  'Batter',
  'Bowler',
  'All-Rounder',
  'Wicketkeeper',
  'None of This',
];

function mapPlayer(row: Record<string, unknown>): Player {
  const rawRole = String(row.role ?? '').trim() as Player['role'];
  const safeRole = VALID_ROLES.includes(rawRole) ? rawRole : 'Batter';
  return {
    id: String(row.id),
    name: String(row.name),
    employeeId: row.employee_id ? String(row.employee_id).trim() : undefined,
    role: safeRole,
    category: row.category === 'Girls' ? 'Girls' : 'Boys',
    tier: String(row.tier ?? 'Set 1'),
    country: row.country ? String(row.country) : undefined,
    basePrice: Number(row.base_price ?? 500),
    photoUrl: row.photo_url ? String(row.photo_url) : undefined,
    stats: {
      matches: Number(row.matches ?? 0),
      runs: Number(row.runs ?? 0),
      wickets: Number(row.wickets ?? 0),
      strikeRate: Number(row.strike_rate ?? 0),
      economy: Number(row.economy ?? 0),
    },
    status: (row.status as Player['status']) ?? 'available',
    soldToUserId: row.sold_to_user_id ? String(row.sold_to_user_id) : null,
    soldPrice: row.sold_price !== null && row.sold_price !== undefined ? Number(row.sold_price) : null,
    soldAt: row.sold_at ? String(row.sold_at) : null,
  };
}

const CATEGORY_RULES_MARKER_ID = '__kpfs_category_rules__';
const EVENT_PROFILE_MARKER_ID = '__kpfs_event_profile__';
const ACTIVITY_LOGS_MARKER_ID = '__kpfs_activity_logs__';
const TRASH_MARKER_ID = '__kpfs_deleted_players__';
const DEVICES_MARKER_ID = '__kpfs_device_sessions__';
const INTERNAL_SPONSOR_MARKERS = new Set([
  CATEGORY_RULES_MARKER_ID,
  EVENT_PROFILE_MARKER_ID,
  ACTIVITY_LOGS_MARKER_ID,
  TRASH_MARKER_ID,
  DEVICES_MARKER_ID,
]);

function mapSettings(row: Record<string, unknown> | null): AuctionSettings {
  if (!row) return DEFAULT_SETTINGS;
  const rawSponsors = Array.isArray(row.sponsors)
    ? (row.sponsors as AuctionSettings['sponsors'])
    : DEFAULT_SETTINGS.sponsors;
  const visibleSponsors = rawSponsors.filter((s) => !INTERNAL_SPONSOR_MARKERS.has(s.id));
  const markerSponsor = rawSponsors.find((s) => s.id === CATEGORY_RULES_MARKER_ID);
  const eventMarker = rawSponsors.find((s) => s.id === EVENT_PROFILE_MARKER_ID);

  let parsedRules = DEFAULT_BUDGET_CONFIG;
  if (row.category_rules && typeof row.category_rules === 'object') {
    parsedRules = createBudgetConfig(row.category_rules as Record<string, unknown>);
  } else if (markerSponsor?.name) {
    try {
      parsedRules = createBudgetConfig(JSON.parse(markerSponsor.name));
    } catch {
      parsedRules = DEFAULT_BUDGET_CONFIG;
    }
  } else if (row.max_squad_size) {
    parsedRules = createBudgetConfig({ squadSize: Number(row.max_squad_size) });
  }

  let parsedEventProfile: EventProfile = createEventProfile(
    DEFAULT_EVENT_PROFILE,
    row.auction_name ? String(row.auction_name) : undefined
  );
  if (eventMarker?.name) {
    try {
      parsedEventProfile = createEventProfile(
        JSON.parse(eventMarker.name) as Partial<EventProfile>,
        row.auction_name ? String(row.auction_name) : undefined
      );
    } catch {
      // Keep fallback event profile
    }
  }
  cacheEventProfile(parsedEventProfile);

  return {
    auctionName: parsedEventProfile.eventName,
    currencyLabel: '₹',
    timerDuration: Number(row.timer_duration ?? 30),
    autoResetLast5s: Boolean(row.auto_reset_last_5s ?? true),
    autoResetSeconds: Number(row.auto_reset_seconds ?? 10),
    defaultBasePrice: Number(row.default_base_price ?? parsedRules.categories.Boys.basePrice),
    minSquadSize: Number(row.min_squad_size ?? DEFAULT_SETTINGS.minSquadSize),
    maxSquadSize: Number(row.max_squad_size ?? parsedRules.squadSize),
    auctionTheme: (row.auction_theme as AuctionSettings['auctionTheme']) ?? 'classic',
    overlayTheme: (row.overlay_theme as AuctionSettings['overlayTheme']) ?? 'ribbon',
    orderMode: (row.order_mode as AuctionSettings['orderMode']) ?? 'random',
    autoNextPlayer: Boolean(row.auto_next_player ?? false),
    showSponsor: Boolean(row.show_sponsor ?? true),
    sponsors: visibleSponsors,
    slabs: Array.isArray(row.slabs)
      ? (row.slabs as AuctionSettings['slabs'])
      : DEFAULT_SETTINGS.slabs,
    categoryRules: parsedRules,
    eventProfile: parsedEventProfile,
  };
}

function mapPublicStage(row: Record<string, unknown> | null): AuctionPublicState {
  if (!row) {
    return {
      activePlayerId: null,
      status: 'waiting',
      currentBid: 0,
      bidCount: 0,
      roundStartedAt: null,
      roundEndsAt: null,
      pausedRemainingSeconds: null,
      rouletteSpinId: null,
      roulettePlayerId: null,
      roulettePocketColor: null,
      rouletteSlots: [],
      rouletteStartedAt: null,
      rouletteOpen: false,
      rouletteCueAt: null,
      highestBidderId: null,
      highestBidderName: null,
      highestBidderTeam: null,
      highestBidderColor: null,
    };
  }
  return {
    activePlayerId: row.active_player_id ? String(row.active_player_id) : null,
    status: (row.status as AuctionPublicState['status']) ?? 'waiting',
    currentBid: Number(row.current_bid ?? 0),
    bidCount: Number(row.bid_count ?? 0),
    roundStartedAt: row.round_started_at ? String(row.round_started_at) : null,
    roundEndsAt: row.round_ends_at ? String(row.round_ends_at) : null,
    pausedRemainingSeconds:
      row.paused_remaining_seconds !== null && row.paused_remaining_seconds !== undefined
        ? Number(row.paused_remaining_seconds)
        : null,
    rouletteSpinId: row.roulette_spin_id ? String(row.roulette_spin_id) : null,
    roulettePlayerId: row.roulette_player_id ? String(row.roulette_player_id) : null,
    roulettePocketColor:
      row.roulette_pocket_color === 'red' || row.roulette_pocket_color === 'black'
        ? row.roulette_pocket_color
        : null,
    rouletteSlots: Array.isArray(row.roulette_slots)
      ? (row.roulette_slots as RouletteSlotItem[])
      : [],
    rouletteStartedAt: row.roulette_started_at ? String(row.roulette_started_at) : null,
    rouletteOpen: Boolean(row.roulette_open ?? false),
    rouletteCueAt: row.roulette_cue_at ? String(row.roulette_cue_at) : null,
    highestBidderId: row.highest_bidder_id ? String(row.highest_bidder_id) : null,
    highestBidderName: row.highest_bidder_name ? String(row.highest_bidder_name) : null,
    highestBidderTeam: row.highest_bidder_team ? String(row.highest_bidder_team) : null,
    highestBidderColor: row.highest_bidder_color ? String(row.highest_bidder_color) : null,
  };
}

function mapAdminStage(row: Record<string, unknown> | null): AuctionAdminState {
  return {
    ...mapPublicStage(row),
    highestBidderId: row?.highest_bidder_id ? String(row.highest_bidder_id) : null,
  };
}

function mapBid(row: Record<string, unknown>): BidRecord {
  return {
    id: String(row.id),
    playerId: String(row.player_id),
    userId: String(row.user_id),
    amount: Number(row.amount),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapReadiness(raw: Record<string, unknown> | null): LobbyReadiness {
  const captainsRaw = Array.isArray(raw?.captains)
    ? (raw.captains as Record<string, unknown>[])
    : [];
  return {
    totalCaptains: Number(raw?.total_captains ?? 0),
    activeCaptains: Number(raw?.active_captains ?? 0),
    pendingCaptains: Number(raw?.pending_captains ?? 0),
    allReady: Boolean(raw?.all_ready ?? false),
    captains: captainsRaw.map((c) => ({
      id: String(c.id),
      displayName: String(c.display_name ?? ''),
      teamName: String(c.team_name ?? ''),
      teamCode: String(c.team_code ?? ''),
      teamColor: String(c.team_color ?? '#0DC0E8'),
      isOnline: Boolean(c.is_online ?? false),
      lastSeenAt: c.last_seen_at ? String(c.last_seen_at) : null,
    })),
  };
}

function mapRegistration(row: Record<string, unknown>): PlayerRegistration {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    employeeId: row.employee_id ? String(row.employee_id).trim() : null,
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    role: (row.role as PlayerRole) ?? 'Batter',
    category: row.category === 'Girls' ? 'Girls' : 'Boys',
    tier: String(row.tier ?? 'Set 1'),
    country: String(row.country ?? 'India'),
    matches: Number(row.matches ?? 0),
    runs: Number(row.runs ?? 0),
    wickets: Number(row.wickets ?? 0),
    strikeRate: Number(row.strike_rate ?? 130),
    economy: Number(row.economy ?? 0),
    photoUrl: row.photo_url ? String(row.photo_url) : null,
    status: (row.status as PlayerRegistration['status']) ?? 'pending',
    source: (row.source as PlayerRegistration['source']) ?? 'self',
    inviteSentAt: row.invite_sent_at ? String(row.invite_sent_at) : null,
    approvedPlayerId: row.approved_player_id ? String(row.approved_player_id) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapMyStatus(raw: unknown): MyBidStatus {
  const statusObj = (raw ?? {}) as Record<string, unknown>;
  return {
    isHighestBidder: Boolean(statusObj.is_highest_bidder),
    didIWin: Boolean(statusObj.did_i_win),
    remainingPurse: Number(statusObj.remaining_purse ?? 0),
    serverNow: String(statusObj.server_now ?? new Date().toISOString()),
  };
}

const PLAYER_LIGHT_COLS =
  'id, name, employee_id, role, category, tier, country, base_price, matches, runs, wickets, strike_rate, economy, status, sold_to_user_id, sold_price, sold_at, created_at';
const REG_LIGHT_COLS =
  'id, name, employee_id, email, phone, role, category, tier, country, matches, runs, wickets, strike_rate, economy, status, source, invite_sent_at, approved_player_id, approved_at, created_at';
const SETTINGS_LIGHT_COLS =
  'id, auction_name, currency_label, timer_duration, auto_reset_last_5s, auto_reset_seconds, default_base_price, slabs, updated_at, min_squad_size, max_squad_size, auction_theme, overlay_theme, order_mode, auto_next_player, show_sponsor, category_rules';
const PHOTO_BATCH_SIZE = 25;

class SupabaseBackend implements AuctionBackendAdapter {
  readonly mode = 'supabase' as const;

  private readonly localSenderId = `kpfs_${Math.random().toString(36).slice(2, 10)}`;
  private rouletteMirrorChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
  private rouletteMirrorJoined = false;
  private rouletteReconnectTimer: number | null = null;
  private rouletteLocalChannel: BroadcastChannel | null = null;
  private pendingRoulettePayload: RoulettePreviewSyncPayload | null = null;
  private rouletteSyncListeners = new Set<(payload: RoulettePreviewSyncPayload) => void>();
  private settingsRowCache: { updatedAt: string; row: Record<string, unknown> } | null = null;

  /**
   * The settings row carries the uploaded team logos inside `sponsors` (over 1 MB), so check the small
   * columns first and only download `sponsors` again when `updated_at` shows the row really changed.
   */
  private pendingSettings?: ReturnType<SupabaseBackend['readSettingsRow']>;

  private fetchSettingsRow() {
    return this.pendingSettings ??= this.readSettingsRow().finally(() => {
      this.pendingSettings = undefined;
    });
  }

  private async readSettingsRow(): Promise<{
    data: Record<string, unknown> | null;
    error: { message: string } | null;
  }> {
    const client = this.requireClient();
    if (this.settingsRowCache?.updatedAt) {
      const light = await client.from('auction_settings').select(SETTINGS_LIGHT_COLS).eq('id', 1).single();
      if (!light.error && light.data?.updated_at === this.settingsRowCache.updatedAt) {
        return { data: { ...this.settingsRowCache.row, ...light.data }, error: null };
      }
    }
    const full = await client.from('auction_settings').select('*').eq('id', 1).single();
    const fullRow = full.data as Record<string, unknown> | null;
    if (!full.error && fullRow) {
      this.settingsRowCache = { updatedAt: String(fullRow.updated_at ?? ''), row: fullRow };
    }
    return { data: fullRow, error: full.error };
  }

  private playerPhotoCache = new Map<string, string | null>();
  private playerPhotoBytesCache = new Map<string, number>();
  private playerPhotoInFlight = new Map<string, Promise<void>>();
  private regPhotoCache = new Map<string, string | null>();
  private regPhotoInFlight = new Map<string, Promise<void>>();
  private playerPhotoListeners = new Set<() => void>();

  private syncPlayerRealtimeCache(payload: { new?: unknown; old?: unknown }) {
    const newRow = (payload.new && typeof payload.new === 'object' ? payload.new : null) as
      | Record<string, unknown>
      | null;
    if (newRow?.id) {
      const pid = String(newRow.id);
      if ('photo_url' in newRow) {
        this.playerPhotoCache.set(pid, newRow.photo_url ? String(newRow.photo_url) : null);
      } else {
        this.playerPhotoCache.delete(pid);
      }
      this.playerPhotoBytesCache.delete(pid);
      return;
    }
    const oldRow = (payload.old && typeof payload.old === 'object' ? payload.old : null) as
      | Record<string, unknown>
      | null;
    if (oldRow?.id) {
      const pid = String(oldRow.id);
      this.playerPhotoCache.delete(pid);
      this.playerPhotoBytesCache.delete(pid);
    }
  }

  private async fetchPhotoBatches(kind: 'players' | 'registrations', ids: string[]): Promise<void> {
    const client = supabase;
    if (!client || ids.length === 0) return;
    const pending = kind === 'players' ? this.playerPhotoInFlight : this.regPhotoInFlight;
    // A new tab or filter may need photos already requested by the previous view.
    const waiting = new Set<Promise<void>>();
    const queued = ids.filter((id) => {
      const request = pending.get(id);
      if (request) waiting.add(request);
      return id && !request;
    });
    if (queued.length) {
      const request = this.loadPhotoRows(kind, queued).finally(() => {
        for (const id of queued) pending.delete(id);
      });
      for (const id of queued) pending.set(id, request);
      waiting.add(request);
    }
    await Promise.all(waiting);
  }

  private async loadPhotoRows(kind: 'players' | 'registrations', queued: string[]): Promise<void> {
    if (!supabase) return;
    try {
      for (const chunk of chunkItems(queued, PHOTO_BATCH_SIZE)) {
        if (kind === 'registrations') {
          const { data, error } = await supabase
            .from('player_registrations')
            .select('id, photo_url')
            .in('id', chunk);
          if (error || !Array.isArray(data)) continue;
          for (const item of data) {
            if (item.id) this.regPhotoCache.set(String(item.id), item.photo_url ? String(item.photo_url) : null);
          }
          continue;
        }
        const { data, error } = await supabase.rpc('get_player_photos', { p_ids: chunk });
        if (error || !Array.isArray(data)) continue;
        const seenInChunk = new Set<string>();
        for (const item of data as Record<string, unknown>[]) {
          const pid = String(item.id ?? '');
          if (!pid) continue;
          seenInChunk.add(pid);
          const url = item.photo_url ? String(item.photo_url) : null;
          this.playerPhotoCache.set(pid, url);
          if (item.photo_bytes !== undefined && item.photo_bytes !== null) {
            this.playerPhotoBytesCache.set(pid, Number(item.photo_bytes));
          }
        }
        for (const pid of chunk) {
          if (!seenInChunk.has(pid) && !this.playerPhotoCache.has(pid)) {
            this.playerPhotoCache.set(pid, null);
          }
        }
        for (const listener of this.playerPhotoListeners) listener();
      }
    } catch {
      // Non-critical background hydration; next snapshot poll retries
    }
  }

  private hydratePlayerRows(rawRows: Record<string, unknown>[]): Player[] {
    const missingIds: string[] = [];
    const hydrated: Player[] = rawRows.map((row) => {
      const mapped = mapPlayer(row);
      const bytes =
        row.photo_bytes !== undefined && row.photo_bytes !== null
          ? Number(row.photo_bytes)
          : undefined;
      if (mapped.photoUrl) {
        this.playerPhotoCache.set(mapped.id, mapped.photoUrl);
        if (bytes !== undefined) this.playerPhotoBytesCache.set(mapped.id, bytes);
        return mapped;
      }
      if (bytes === 0) {
        this.playerPhotoCache.set(mapped.id, null);
        this.playerPhotoBytesCache.set(mapped.id, 0);
        return mapped;
      }
      const cachedUrl = this.playerPhotoCache.get(mapped.id);
      const cachedBytes = this.playerPhotoBytesCache.get(mapped.id);
      const stale = bytes !== undefined && cachedBytes !== bytes;
      if (!this.playerPhotoCache.has(mapped.id) || stale) {
        missingIds.push(mapped.id);
      }
      return cachedUrl ? { ...mapped, photoUrl: cachedUrl } : mapped;
    });

    if (missingIds.length > 0) {
      void this.fetchPhotoBatches('players', missingIds);
    }
    return hydrated;
  }

  onPlayerPhotosLoaded(listener: () => void): () => void {
    this.playerPhotoListeners.add(listener);
    return () => {
      this.playerPhotoListeners.delete(listener);
    };
  }

  withPlayerPhotos(players: Player[]): Player[] {
    let changed = false;
    const next = players.map((player) => {
      const url = this.playerPhotoCache.get(player.id);
      if (!url || url === player.photoUrl) return player;
      changed = true;
      return { ...player, photoUrl: url };
    });
    return changed ? next : players;
  }

  async fetchAdminPhotos(kind: 'players' | 'registrations', ids: string[]): Promise<Map<string, string>> {
    const cache = kind === 'players' ? this.playerPhotoCache : this.regPhotoCache;
    const missing = ids.filter((id) => !cache.has(id));
    await this.fetchPhotoBatches(kind, missing);
    const photos = new Map<string, string>();
    for (const id of ids) {
      const url = cache.get(id);
      if (url) photos.set(id, url);
    }
    return photos;
  }

  private normalizePreviewPayload(raw: Partial<RoulettePreviewSyncPayload>): RoulettePreviewSyncPayload {
    return {
      senderId: raw.senderId,
      pocketFilter: raw.pocketFilter ?? 'all',
      roleFilter: raw.roleFilter ?? 'All',
      dragDeg: Number(raw.dragDeg ?? 0),
      baseWheelDeg: raw.baseWheelDeg !== undefined ? Number(raw.baseWheelDeg) : undefined,
      wheelAngle: raw.wheelAngle !== undefined ? Number(raw.wheelAngle) : undefined,
      ballAngle: raw.ballAngle !== undefined ? Number(raw.ballAngle) : undefined,
      isDragging: Boolean(raw.isDragging),
      idleAnchorWheel: raw.idleAnchorWheel !== undefined ? Number(raw.idleAnchorWheel) : undefined,
      idleAnchorBall: raw.idleAnchorBall !== undefined ? Number(raw.idleAnchorBall) : undefined,
      anchorServerMs: raw.anchorServerMs !== undefined ? Number(raw.anchorServerMs) : undefined,
      armSpin: raw.armSpin ?? null,
      cancelArm: Boolean(raw.cancelArm),
      funSpin: raw.funSpin ?? null,
      liveSpin: raw.liveSpin ?? null,
    };
  }

  private dispatchMirrorPayload(payload: RoulettePreviewSyncPayload) {
    if (payload.senderId && payload.senderId === this.localSenderId) return;
    for (const listener of this.rouletteSyncListeners) {
      listener(payload);
    }
  }

  private ensureLocalBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return null;
    if (this.rouletteLocalChannel) return this.rouletteLocalChannel;
    try {
      const bc = new BroadcastChannel('kpfs_roulette_mirror');
      bc.onmessage = (ev: MessageEvent) => {
        if (!ev.data || typeof ev.data !== 'object') return;
        this.dispatchMirrorPayload(this.normalizePreviewPayload(ev.data as Partial<RoulettePreviewSyncPayload>));
      };
      this.rouletteLocalChannel = bc;
      return bc;
    } catch {
      return null;
    }
  }

  private ensureRouletteMirrorChannel() {
    const client = this.requireClient();
    this.ensureLocalBroadcastChannel();
    if (this.rouletteMirrorChannel) return this.rouletteMirrorChannel;

    if (this.rouletteReconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.rouletteReconnectTimer);
      this.rouletteReconnectTimer = null;
    }

    this.rouletteMirrorJoined = false;
    const channel = client
      .channel('kpfs_roulette_live_mirror', {
        config: { broadcast: { self: false, ack: false } },
      })
      .on('broadcast', { event: 'wheel_sync' }, ({ payload }) => {
        if (!payload || typeof payload !== 'object') return;
        this.dispatchMirrorPayload(this.normalizePreviewPayload(payload as Partial<RoulettePreviewSyncPayload>));
      })
      .subscribe((status) => {
        if (this.rouletteMirrorChannel !== channel) return;
        if (status === 'SUBSCRIBED') {
          this.rouletteMirrorJoined = true;
          if (this.pendingRoulettePayload) {
            const toSend = this.pendingRoulettePayload;
            this.pendingRoulettePayload = null;
            void channel.send({
              type: 'broadcast',
              event: 'wheel_sync',
              payload: toSend,
            });
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          this.rouletteMirrorJoined = false;
          this.rouletteMirrorChannel = null;
          void client.removeChannel(channel);
          if (this.rouletteSyncListeners.size > 0 && typeof window !== 'undefined') {
            this.rouletteReconnectTimer = window.setTimeout(() => {
              this.rouletteReconnectTimer = null;
              if (this.rouletteSyncListeners.size > 0) {
                this.ensureRouletteMirrorChannel();
              }
            }, 650);
          }
        }
      });

    this.rouletteMirrorChannel = channel;
    return channel;
  }

  private requireClient() {
    if (!supabase) throw new Error('Supabase is not configured.');
    return supabase;
  }

  async getSessionProfile(onSessionUser?: (userId: string) => void): Promise<Profile | null> {
    const client = this.requireClient();
    const { data: sessionData } = await client.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) return null;
    onSessionUser?.(user.id);

    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    // A failed request must not sign the user out; only a missing profile row does.
    if (error) throw new Error(error.message);
    // The captain header already falls back to the team logo in its auction snapshot.
    return data ? mapProfile(data) : null;
  }

  async signIn(identifier: string, password: string): Promise<Profile> {
    const client = this.requireClient();
    const cleanedId = identifier.trim().replace(/^@+/, '');
    let loginEmail = cleanedId.toLowerCase();
    if (!cleanedId.includes('@')) {
      const { data: resolvedEmail, error } = await client.rpc('resolve_login_email', {
        p_identifier: cleanedId,
      });
      loginEmail = !error && resolvedEmail ? String(resolvedEmail) : '';
    }

    if (!loginEmail) {
      throw new Error('No invited Captain or Admin account matches that Username or Email.');
    }

    const { data, error } = await client.auth.signInWithPassword({
      email: loginEmail,
      password,
    });
    if (error || !data.user) {
      throw new Error(error?.message ?? 'Invalid login credentials.');
    }
    const { data: profileRow, error: profileErr } = await client
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .single();
    if (profileErr || !profileRow) {
      throw new Error(profileErr?.message ?? 'Profile record missing.');
    }
    return mapProfile(profileRow);
  }

  async getInvitePreview(token: string): Promise<InvitePreview> {
    const client = this.requireClient();
    const { data, error } = await client.rpc('get_invite_preview', { p_token: token });
    if (error || !data) return { valid: false };
    const row = data as Record<string, unknown>;
    return {
      valid: Boolean(row.valid),
      displayName: row.display_name ? String(row.display_name) : undefined,
      teamName: row.team_name ? String(row.team_name) : undefined,
      username: row.username ? String(row.username) : undefined,
      email: row.email ? String(row.email) : undefined,
      approved: row.approved !== undefined ? Boolean(row.approved) : undefined,
    };
  }

  async signOut(): Promise<void> {
    const client = this.requireClient();
    await client.auth.signOut();
  }

  private async fetchAllPagedRows<T = Record<string, unknown>>(
    buildPage: (
      from: number,
      to: number
    ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
  ): Promise<T[]> {
    const pageSize = 1000;
    const allRows: T[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await buildPage(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      const batch = data ?? [];
      allRows.push(...batch);
      if (batch.length < pageSize) break;
    }
    return allRows;
  }

  async fetchAdminRegistrations(): Promise<PlayerRegistration[]> {
    const client = this.requireClient();
    const rows = await this.fetchAllPagedRows((from, to) =>
      client
        .from('player_registrations')
        .select(REG_LIGHT_COLS)
        .order('created_at', { ascending: false })
        .range(from, to)
    );
    return rows.map(mapRegistration);
  }

  async fetchAdminSnapshot(): Promise<Omit<AdminSnapshot, 'registrations'>> {
    const client = this.requireClient();
    const [settingsRes, live, playerRows, profileRows] = await Promise.all([
      this.fetchSettingsRow(),
      this.fetchAdminLiveFeed(),
      this.fetchAllPagedRows((from, to) =>
        client
          .from('players')
          .select(PLAYER_LIGHT_COLS)
          .order('created_at', { ascending: false })
          .range(from, to)
      ),
      this.fetchAllPagedRows((from, to) =>
        client.from('profiles').select('*').order('created_at', { ascending: true }).range(from, to)
      ),
    ]);

    if (settingsRes.error) throw new Error(settingsRes.error.message);
    const parsedSettings = mapSettings(settingsRes.data as Record<string, unknown> | null);
    const fallbackLogos = parsedSettings.eventProfile?.teamLogos;

    return {
      settings: parsedSettings,
      ...live,
      players: playerRows.map(mapPlayer),
      profiles: (profileRows as Record<string, unknown>[]).map((u) => {
        const mapped = mapProfile(u);
        if (!mapped.teamLogoUrl && fallbackLogos?.[mapped.id]) {
          mapped.teamLogoUrl = fallbackLogos[mapped.id];
        }
        return mapped;
      }),
    };
  }

  private async recordActivityLog(entry: {
    actionType: string;
    category: ActivityLogCategory;
    title: string;
    details: string;
    targetName?: string;
  }): Promise<void> {
    try {
      const client = this.requireClient();
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return;
      await fetch('/api/activity-logs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(entry),
      });
    } catch {
      // Non-fatal background audit write
    }
  }

  async fetchActivityLogs(): Promise<ActivityLogEntry[]> {
    try {
      const json = await this.callAdminApiGet<{
        auditLogs?: ActivityLogEntry[];
        registrations?: HistoricalRegistrationRow[];
        players?: HistoricalPlayerRow[];
        captains?: HistoricalCaptainRow[];
      }>('/api/activity-logs');
      return synthesizeAndMergeActivityLogs({
        auditLogs: Array.isArray(json.auditLogs) ? json.auditLogs : [],
        registrations: Array.isArray(json.registrations) ? json.registrations : [],
        players: Array.isArray(json.players) ? json.players : [],
        captains: Array.isArray(json.captains) ? json.captains : [],
      });
    } catch {
      // Local dev fallback when serverless /api/activity-logs is unavailable
      const client = this.requireClient();
      const [registrations, players, captains] = await Promise.all([
        this.fetchAllPagedRows<HistoricalRegistrationRow>((from, to) =>
          client
            .from('player_registrations')
            .select(
              'id, name, employee_id, email, role, category, status, source, invite_sent_at, approved_player_id, approved_at, created_at'
            )
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        this.fetchAllPagedRows<HistoricalPlayerRow>((from, to) =>
          client
            .from('players')
            .select('id, name, employee_id, role, category, tier, created_at')
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
        this.fetchAllPagedRows<HistoricalCaptainRow>((from, to) =>
          client
            .from('profiles')
            .select('id, display_name, team_name, team_code, email, role, invited_at, created_at')
            .eq('role', 'user')
            .order('created_at', { ascending: false })
            .range(from, to)
        ),
      ]);
      return synthesizeAndMergeActivityLogs({
        auditLogs: [],
        registrations,
        players,
        captains,
      });
    }
  }

  private async callAdminApiGet<T>(endpoint: string): Promise<T> {
    const client = this.requireClient();
    const { data } = await client.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error('Admin session expired.');
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  async fetchAdminLiveFeed(): Promise<{ stage: AuctionAdminState; bids: BidRecord[] }> {
    const client = this.requireClient();
    const [stateRes, bidsRes] = await Promise.all([
      client.from('auction_state').select('*').eq('id', 1).single(),
      client.from('bids').select('*').order('created_at', { ascending: false }).limit(300),
    ]);
    if (stateRes.error) throw new Error(stateRes.error.message);
    if (bidsRes.error) throw new Error(bidsRes.error.message);
    return {
      stage: mapAdminStage((stateRes.data as Record<string, unknown> | null) ?? null),
      bids: (bidsRes.data ?? []).map((b) => mapBid(b as Record<string, unknown>)),
    };
  }

  subscribeAdmin(onUpdate: () => void, handlers?: AdminRealtimeHandlers): () => void {
    const client = this.requireClient();
    const channel = client
      .channel('kpfs_admin_live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'auction_state' },
        (payload) => {
          if (handlers?.onStageChange && payload.eventType !== 'DELETE') {
            handlers.onStageChange(mapAdminStage(payload.new as Record<string, unknown>));
            return;
          }
          onUpdate();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'bids' },
        (payload) => {
          if (handlers?.onBidInsert && payload.new) {
            handlers.onBidInsert(mapBid(payload.new as Record<string, unknown>));
            return;
          }
          onUpdate();
        }
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'bids' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, (payload) => {
        this.syncPlayerRealtimeCache(payload);
        onUpdate();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload) => {
        if (handlers?.onProfileUpdate && payload.eventType === 'UPDATE') {
          handlers.onProfileUpdate(mapProfile(payload.new), 'team_logo_url' in payload.new);
        } else {
          onUpdate();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, onUpdate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'player_registrations' }, (payload) => {
        const regNew = (payload.new && typeof payload.new === 'object' ? payload.new : null) as
          | Record<string, unknown>
          | null;
        if (regNew?.id) {
          const rid = String(regNew.id);
          if ('photo_url' in regNew) {
            this.regPhotoCache.set(rid, regNew.photo_url ? String(regNew.photo_url) : null);
          } else {
            this.regPhotoCache.delete(rid);
          }
        }
        (handlers?.onRegistrationChange ?? onUpdate)();
      })
      .subscribe((status) => handlers?.onConnectionChange?.(status === 'SUBSCRIBED'));

    return () => {
      void client.removeChannel(channel);
    };
  }

  async startBidding(): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_start_bidding');
    if (error) throw new Error(error.message);
  }

  async pauseBidding(): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_pause_bidding');
    if (error) throw new Error(error.message);
  }

  async resumeBidding(): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_resume_bidding');
    if (error) throw new Error(error.message);
  }

  async undoLastBid(): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_undo_last_bid');
    if (error) throw new Error(error.message);
  }

  async markVerdictNow(verdict: 'sold' | 'unsold'): Promise<void> {
    const client = this.requireClient();
    if (verdict === 'sold') {
      const { error } = await client.rpc('finalize_expired_round');
      if (error) throw new Error(error.message);
      return;
    }
    const { data: stateRow, error: stateErr } = await client
      .from('auction_state')
      .select('*')
      .eq('id', 1)
      .single();
    if (stateErr) throw new Error(stateErr.message);

    if (stateRow?.active_player_id) {
      const { error: pErr } = await client
        .from('players')
        .update({ status: 'unsold', sold_to_user_id: null, sold_price: null, sold_at: null })
        .eq('id', stateRow.active_player_id);
      if (pErr) throw new Error(pErr.message);

      const { error: sErr } = await client
        .from('auction_state')
        .update({
          status: 'unsold',
          highest_bidder_id: null,
          current_bid: 0,
          bid_count: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
      if (sErr) throw new Error(sErr.message);
    }
  }

  async finalizeExpiredRound(): Promise<void> {
    await this.requireClient().rpc('finalize_expired_round');
  }

  async addPlayer(player: Omit<Player, 'id' | 'status'>): Promise<void> {
    const cleanEmpId = player.employeeId?.trim().toUpperCase() || null;
    const baseRow = {
      name: player.name,
      employee_id: cleanEmpId,
      role: player.role,
      tier: player.tier,
      country: player.country ?? 'India',
      base_price: player.basePrice,
      matches: player.stats.matches,
      runs: player.stats.runs,
      wickets: player.stats.wickets,
      strike_rate: player.stats.strikeRate,
      economy: player.stats.economy,
      photo_url: player.photoUrl ?? null,
      status: 'available',
    };
    const client = this.requireClient();
    const { error } = await client
      .from('players')
      .insert({ ...baseRow, category: player.category ?? 'Boys' });
    if (error && /category/i.test(error.message)) {
      const { error: retryErr } = await client.from('players').insert(baseRow);
      if (retryErr) throw new Error(retryErr.message);
    } else if (error) {
      throw new Error(error.message);
    }
    const targetName = `${player.name}${cleanEmpId ? ` [${cleanEmpId}]` : ''}`;
    void this.recordActivityLog({
      actionType: 'PLAYER_ADDED',
      category: 'player',
      title: 'Player Added to Pool',
      details: `${targetName} added manually (${player.category ?? 'Boys'} • ${player.role} • ${player.tier}).`,
      targetName,
    });
  }

  private buildPlayerUpdatePayload(updates: Partial<Player>): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.employeeId !== undefined) {
      payload.employee_id = updates.employeeId.trim().toUpperCase() || null;
    }
    if (updates.role !== undefined) payload.role = updates.role;
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.tier !== undefined) payload.tier = updates.tier;
    if (updates.country !== undefined) payload.country = updates.country;
    if (updates.basePrice !== undefined) payload.base_price = updates.basePrice;
    if (updates.photoUrl !== undefined) payload.photo_url = updates.photoUrl ?? null;
    if (updates.status !== undefined) payload.status = updates.status;
    if (updates.stats) {
      payload.matches = updates.stats.matches;
      payload.runs = updates.stats.runs;
      payload.wickets = updates.stats.wickets;
      payload.strike_rate = updates.stats.strikeRate;
      payload.economy = updates.stats.economy;
    }
    return payload;
  }

  async updatePlayer(playerId: string, updates: Partial<Player>): Promise<void> {
    const payload = this.buildPlayerUpdatePayload(updates);
    const client = this.requireClient();
    const { error } = await client.from('players').update(payload).eq('id', playerId);
    if (error && /category/i.test(error.message) && 'category' in payload) {
      delete payload.category;
      const { error: retryErr } = await client.from('players').update(payload).eq('id', playerId);
      if (retryErr) throw new Error(retryErr.message);
    } else if (error) {
      throw new Error(error.message);
    }
    if (updates.photoUrl !== undefined) {
      this.playerPhotoCache.set(playerId, updates.photoUrl || null);
      this.playerPhotoBytesCache.delete(playerId);
    }
    const label = updates.name || playerId;
    void this.recordActivityLog({
      actionType: 'PLAYER_EDITED',
      category: 'player',
      title: 'Player Updated',
      details: `Updated player ${label}${updates.employeeId ? ` [${updates.employeeId.trim().toUpperCase()}]` : ''}${updates.role ? ` • ${updates.role}` : ''}${updates.category ? ` • ${updates.category}` : ''}.`,
      targetName: label,
    });
  }

  async bulkUpdatePlayers(playerIds: string[], updates: Partial<Player>): Promise<void> {
    if (playerIds.length === 0) return;
    const payload = this.buildPlayerUpdatePayload(updates);
    if (Object.keys(payload).length === 0) return;
    const client = this.requireClient();
    for (const chunk of chunkItems(playerIds)) {
      const { error } = await client.from('players').update(payload).in('id', chunk);
      if (error && /category/i.test(error.message) && 'category' in payload) {
        delete payload.category;
        if (Object.keys(payload).length === 0) return;
        const { error: retryErr } = await client.from('players').update(payload).in('id', chunk);
        if (retryErr) throw new Error(retryErr.message);
      } else if (error) {
        throw new Error(error.message);
      }
    }
    if (updates.photoUrl !== undefined) {
      for (const pid of playerIds) {
        this.playerPhotoCache.set(pid, updates.photoUrl || null);
        this.playerPhotoBytesCache.delete(pid);
      }
    }
    const changedFields = Object.keys(payload).join(', ');
    void this.recordActivityLog({
      actionType: 'PLAYERS_BULK_EDITED',
      category: 'player',
      title: `Bulk Edited ${playerIds.length} Player(s)`,
      details: `Updated fields (${changedFields}) across ${playerIds.length} selected player(s).`,
      targetName: `${playerIds.length} players`,
    });
  }

  async fetchDeletedPlayersTrash(): Promise<DeletedPlayerTrashItem[]> {
    try {
      const json = await this.callAdminApiGet<{ items?: DeletedPlayerTrashItem[] }>('/api/player-trash');
      return Array.isArray(json.items) ? json.items : [];
    } catch {
      return [];
    }
  }

  async restoreDeletedPlayer(trashId: string): Promise<void> {
    await this.callAdminApi('/api/player-trash', { action: 'restore', trashId });
  }

  async purgeDeletedPlayer(trashId: string): Promise<void> {
    await this.callAdminApi('/api/player-trash', { action: 'purge', trashId });
  }

  async emptyDeletedPlayersTrash(): Promise<void> {
    await this.callAdminApi('/api/player-trash', { action: 'empty' });
  }

  async heartbeatDeviceSession(portal: string): Promise<{ revoked: boolean }> {
    try {
      const client = this.requireClient();
      const { data } = await client.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return { revoked: false };

      const deviceSessionId = getOrCreateDeviceSessionId();
      const meta = parseDeviceMetadata(typeof navigator !== 'undefined' ? navigator.userAgent : '');
      const res = await fetch('/api/admin-security', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'heartbeat',
          deviceSessionId,
          browser: meta.browser,
          os: meta.os,
          deviceType: meta.deviceType,
          portal,
        }),
      });
      if (!res.ok) return { revoked: false };
      const json = (await res.json()) as { revoked?: boolean };
      return { revoked: Boolean(json?.revoked) };
    } catch {
      return { revoked: false };
    }
  }

  async fetchAdminSecurityOverview(): Promise<{
    devices: DeviceSessionRecord[];
    accounts: Profile[];
    schemaStatus: {
      deviceSessionsTable: boolean;
      activityLogsTable: boolean;
      deletedTrashTable: boolean;
    };
  }> {
    const json = await this.callAdminApiGet<{
      devices?: DeviceSessionRecord[];
      accounts?: Profile[];
      schemaStatus?: {
        deviceSessionsTable: boolean;
        activityLogsTable: boolean;
        deletedTrashTable: boolean;
      };
    }>('/api/admin-security');
    return {
      devices: Array.isArray(json.devices) ? json.devices : [],
      accounts: Array.isArray(json.accounts) ? json.accounts : [],
      schemaStatus: json.schemaStatus ?? {
        deviceSessionsTable: false,
        activityLogsTable: false,
        deletedTrashTable: false,
      },
    };
  }

  async revokeDeviceSession(deviceSessionId: string): Promise<void> {
    await this.callAdminApi('/api/admin-security', { action: 'revoke_device', deviceSessionId });
  }

  async restoreDeviceSession(deviceSessionId: string): Promise<void> {
    await this.callAdminApi('/api/admin-security', { action: 'restore_device', deviceSessionId });
  }

  async revokeAllUserSessions(userId: string, suspendAccount = false): Promise<void> {
    await this.callAdminApi('/api/admin-security', {
      action: 'revoke_user_all',
      userId,
      suspendAccount,
    });
  }

  async updateAccountSecurity(input: {
    userId: string;
    displayName: string;
    email: string;
    password?: string;
    approved: boolean;
  }): Promise<void> {
    await this.callAdminApi('/api/admin-security', { action: 'update_account', ...input });
  }

  async createStaffAccount(input: {
    displayName: string;
    email: string;
    password: string;
    role: Extract<UserRole, 'admin' | 'roulette'>;
  }): Promise<void> {
    await this.callAdminApi('/api/admin-security', { action: 'create_staff_account', ...input });
  }

  private async stashPlayersInTrash(rawRows: Record<string, unknown>[]): Promise<void> {
    if (rawRows.length === 0) return;
    try {
      const payload = rawRows.map((r) => ({
        id: String(r.id),
        name: String(r.name ?? ''),
        employeeId: r.employee_id ? String(r.employee_id) : undefined,
        role: String(r.role ?? 'Batter'),
        category: r.category === 'Girls' ? 'Girls' : 'Boys',
        tier: String(r.tier ?? 'Set 1'),
        basePrice: Number(r.base_price ?? 5000),
        photoUrl: r.photo_url ? String(r.photo_url) : null,
        country: String(r.country ?? 'India'),
        stats: {
          matches: Number(r.matches ?? 0),
          runs: Number(r.runs ?? 0),
          wickets: Number(r.wickets ?? 0),
          strikeRate: Number(r.strike_rate ?? 0),
          economy: Number(r.economy ?? 0),
        },
      }));
      await this.callAdminApi('/api/player-trash', { action: 'stash', players: payload });
    } catch {
      // Non-blocking trash stash
    }
  }

  async deletePlayer(playerId: string): Promise<void> {
    const client = this.requireClient();
    const { data: existing } = await client
      .from('players')
      .select('*')
      .eq('id', playerId)
      .maybeSingle();
    if (existing) {
      await this.stashPlayersInTrash([existing as Record<string, unknown>]);
    }
    await client.rpc('admin_revert_sold_player', { p_player_id: playerId });
    const { error } = await client.from('players').delete().eq('id', playerId);
    if (error) throw new Error(error.message);
    this.playerPhotoCache.delete(playerId);
    this.playerPhotoBytesCache.delete(playerId);
    const label = existing?.name
      ? `${existing.name}${existing.employee_id ? ` [${existing.employee_id}]` : ''}`
      : playerId;
    void this.recordActivityLog({
      actionType: 'PLAYER_DELETED',
      category: 'player',
      title: `Player Deleted — ${existing?.name || 'Pool Player'}`,
      details: `Moved ${label} to Deleted Players Trash and removed from pool.`,
      targetName: label,
    });
  }

  async bulkDeletePlayers(playerIds: string[], soldPlayerIds: string[] = []): Promise<void> {
    if (playerIds.length === 0) return;
    const client = this.requireClient();
    const deletedRows: Record<string, unknown>[] = [];
    const deletedLabels: string[] = [];
    for (const chunk of chunkItems(playerIds)) {
      const { data: rows } = await client.from('players').select('*').in('id', chunk);
      for (const r of rows ?? []) {
        deletedRows.push(r as Record<string, unknown>);
        deletedLabels.push(`${r.name}${r.employee_id ? ` [${r.employee_id}]` : ''}`);
      }
    }
    if (deletedRows.length > 0) {
      await this.stashPlayersInTrash(deletedRows);
    }
    for (const soldId of soldPlayerIds) {
      await client.rpc('admin_revert_sold_player', { p_player_id: soldId });
    }
    for (const chunk of chunkItems(playerIds)) {
      const { error } = await client.from('players').delete().in('id', chunk);
      if (error) throw new Error(error.message);
    }
    for (const pid of playerIds) {
      this.playerPhotoCache.delete(pid);
      this.playerPhotoBytesCache.delete(pid);
    }
    const preview = deletedLabels.slice(0, 6).join(', ');
    void this.recordActivityLog({
      actionType: 'PLAYERS_BULK_DELETED',
      category: 'player',
      title: `Deleted ${playerIds.length} Player(s)`,
      details: `Moved ${playerIds.length} player(s) to Trash${preview ? `: ${preview}${deletedLabels.length > 6 ? ` +${deletedLabels.length - 6} more` : ''}` : '.'}`,
      targetName: `${playerIds.length} players`,
    });
  }

  async bulkImportPlayers(players: Omit<Player, 'id' | 'status'>[]): Promise<void> {
    const rows = players.map((p) => ({
      name: p.name,
      employee_id: p.employeeId?.trim().toUpperCase() || null,
      role: p.role,
      tier: p.tier,
      country: p.country ?? 'India',
      base_price: p.basePrice,
      matches: p.stats.matches,
      runs: p.stats.runs,
      wickets: p.stats.wickets,
      strike_rate: p.stats.strikeRate,
      economy: p.stats.economy,
      photo_url: p.photoUrl ?? null,
      status: 'available',
    }));
    const { error } = await this.requireClient().from('players').insert(rows);
    if (error) throw new Error(error.message);
    void this.recordActivityLog({
      actionType: 'PLAYERS_IMPORTED',
      category: 'player',
      title: `Imported ${players.length} Player(s)`,
      details: `Bulk imported ${players.length} player(s) into the Available pool.`,
      targetName: `${players.length} players`,
    });
  }

  async reAuctionUnsold(playerIds?: string[]): Promise<void> {
    const client = this.requireClient();
    if (playerIds && playerIds.length > 0) {
      for (const chunk of chunkItems(playerIds)) {
        const { error } = await client
          .from('players')
          .update({ status: 'available' })
          .eq('status', 'unsold')
          .in('id', chunk);
        if (error) throw new Error(error.message);
      }
      void this.recordActivityLog({
        actionType: 'UNSOLD_REOPENED',
        category: 'player',
        title: `Re-opened ${playerIds.length} Unsold Player(s)`,
        details: `Returned ${playerIds.length} unsold player(s) back to Available pool.`,
        targetName: `${playerIds.length} players`,
      });
      return;
    }
    const { error } = await client.from('players').update({ status: 'available' }).eq('status', 'unsold');
    if (error) throw new Error(error.message);
    void this.recordActivityLog({
      actionType: 'UNSOLD_REOPENED',
      category: 'player',
      title: 'All Unsold Players Re-opened',
      details: 'Returned all Unsold players back to the Available pool.',
      targetName: 'All unsold players',
    });
  }

  async createBidderAccount(input: CreateBidderInput): Promise<void> {
    await this.provisionCaptains({
      captains: [
        {
          captainName: input.displayName,
          email: input.email,
          username: input.email.split('@')[0],
          password: generatePassword(),
          teamName: input.teamName,
          teamColor: input.teamColor,
          startingPurse: input.startingPurse,
          playerNames: [],
        },
      ],
      playerAssignmentMode: 'pool',
    });
  }

  private async callAdminApi<T>(endpoint: string, payload: unknown): Promise<T> {
    const client = this.requireClient();

    const getFreshToken = async (forceRefresh: boolean): Promise<string | null> => {
      if (forceRefresh) {
        const { data } = await client.auth.refreshSession();
        if (data.session?.access_token) return data.session.access_token;
      }
      const { data: sessionData } = await client.auth.getSession();
      const session = sessionData.session;
      if (!session) return null;
      const expiresAtMs = (session.expires_at ?? 0) * 1000;
      if (!expiresAtMs || expiresAtMs - Date.now() < 60_000) {
        const { data: refreshed } = await client.auth.refreshSession();
        if (refreshed.session?.access_token) return refreshed.session.access_token;
      }
      return session.access_token;
    };

    const accessToken = await getFreshToken(false);
    if (!accessToken) {
      throw new Error('Admin session expired. Please Sign Out and sign in again.');
    }

    const doFetch = (token: string) =>
      fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

    let response = await doFetch(accessToken);
    if (response.status === 401) {
      const retryToken = await getFreshToken(true);
      if (retryToken) {
        response = await doFetch(retryToken);
      }
    }

    const rawText = await response.text();
    let json: (T & { ok?: boolean; error?: string }) | null = null;
    try {
      json = rawText ? (JSON.parse(rawText) as T & { ok?: boolean; error?: string }) : null;
    } catch {
      json = null;
    }
    if (!response.ok || json?.ok === false) {
      if (response.status === 401) {
        throw new Error('Session expired — please Sign Out and sign back in as Admin.');
      }
      throw new Error(json?.error ?? (rawText.trim() || `Admin request failed (HTTP ${response.status}).`));
    }
    return (json ?? {}) as T;
  }

  async provisionCaptains(input: ProvisionCaptainsInput): Promise<ProvisionedCaptainResult[]> {
    const json = await this.callAdminApi<{ ok?: boolean; captains?: ProvisionedCaptainResult[] }>(
      '/api/provision-captains',
      input
    );
    if (!json.captains) {
      throw new Error('Failed to provision Captain accounts.');
    }
    return json.captains;
  }

  async invitePlayers(
    players: { name: string; email: string; role?: string; tier?: string }[]
  ): Promise<InvitedPlayerResult[]> {
    const json = await this.callAdminApi<{ ok?: boolean; players?: InvitedPlayerResult[] }>(
      '/api/invite-players',
      { players }
    );
    if (!json.players) {
      throw new Error('Failed to send Player invitations.');
    }
    return json.players;
  }

  private transferApprovedPhotos(pairs: unknown): void {
    if (!Array.isArray(pairs)) return;
    for (const item of pairs) {
      if (!item || typeof item !== 'object') continue;
      const regId = String((item as Record<string, unknown>).reg_id ?? '');
      const playerId = String((item as Record<string, unknown>).player_id ?? '');
      if (regId && playerId && this.regPhotoCache.has(regId)) {
        this.playerPhotoCache.set(playerId, this.regPhotoCache.get(regId) ?? null);
        this.playerPhotoBytesCache.delete(playerId);
      }
    }
  }

  private async runBatchApproval(regIds: string[] | null): Promise<number> {
    if (regIds !== null && regIds.length === 0) return 0;
    const client = this.requireClient();
    if (regIds === null) {
      const { data, error } = await client.rpc('admin_approve_player_registrations_batch', {
        p_reg_ids: null,
      });
      if (error) throw new Error(error.message);
      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      this.transferApprovedPhotos(payload.pairs);
      return Number(payload.count ?? 0);
    }

    let totalApproved = 0;
    for (const chunk of chunkItems(regIds, 100)) {
      const { data, error } = await client.rpc('admin_approve_player_registrations_batch', {
        p_reg_ids: chunk,
      });
      if (error) throw new Error(error.message);
      const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      this.transferApprovedPhotos(payload.pairs);
      totalApproved += Number(payload.count ?? 0);
    }
    return totalApproved;
  }

  async approvePlayerRegistration(regId: string): Promise<string> {
    const client = this.requireClient();
    const { data: regInfo } = await client
      .from('player_registrations')
      .select('name, employee_id')
      .eq('id', regId)
      .maybeSingle();
    const { data, error } = await client.rpc('admin_approve_player_registration', {
      p_reg_id: regId,
    });
    if (error) throw new Error(error.message);
    const playerId = String(data ?? '');
    if (playerId && this.regPhotoCache.has(regId)) {
      this.playerPhotoCache.set(playerId, this.regPhotoCache.get(regId) ?? null);
      this.playerPhotoBytesCache.delete(playerId);
    }
    const label = regInfo?.name
      ? `${regInfo.name}${regInfo.employee_id ? ` [${regInfo.employee_id}]` : ''}`
      : 'Registered player';
    void this.recordActivityLog({
      actionType: 'PLAYER_APPROVED',
      category: 'registration',
      title: `Player Approved — ${regInfo?.name || 'Pool Entry'}`,
      details: `${label} approved from Player Registration Queue into the Auction Pool.`,
      targetName: label,
    });
    return playerId;
  }

  async approveSelectedPlayerRegistrations(regIds: string[]): Promise<number> {
    const count = await this.runBatchApproval(regIds);
    if (count > 0) {
      void this.recordActivityLog({
        actionType: 'PLAYER_APPROVED',
        category: 'registration',
        title: `Approved ${count} Selected Registration(s)`,
        details: `Entered ${count} selected player registration(s) into the live Auction Pool.`,
        targetName: `${count} players`,
      });
    }
    return count;
  }

  async approveAllPlayerRegistrations(): Promise<number> {
    const count = await this.runBatchApproval(null);
    if (count > 0) {
      void this.recordActivityLog({
        actionType: 'PLAYER_APPROVED',
        category: 'registration',
        title: `Approved All Pending (${count} Player(s))`,
        details: `Entered ${count} pending player registration(s) into the live Auction Pool.`,
        targetName: `${count} players`,
      });
    }
    return count;
  }

  async rejectPlayerRegistration(regId: string): Promise<void> {
    const client = this.requireClient();
    const { data: regInfo } = await client
      .from('player_registrations')
      .select('name, employee_id')
      .eq('id', regId)
      .maybeSingle();
    const { error } = await client.rpc('admin_reject_player_registration', {
      p_reg_id: regId,
    });
    if (error) throw new Error(error.message);
    const label = regInfo?.name
      ? `${regInfo.name}${regInfo.employee_id ? ` [${regInfo.employee_id}]` : ''}`
      : regId;
    void this.recordActivityLog({
      actionType: 'REGISTRATION_REJECTED',
      category: 'registration',
      title: `Registration Rejected — ${regInfo?.name || 'Player'}`,
      details: `Marked ${label} registration as rejected.`,
      targetName: label,
    });
  }

  async deletePlayerRegistrations(regIds: string[]): Promise<void> {
    if (regIds.length === 0) return;
    const client = this.requireClient();
    const labels: string[] = [];
    for (const chunk of chunkItems(regIds)) {
      const { data: rows } = await client
        .from('player_registrations')
        .select('name, employee_id')
        .in('id', chunk);
      for (const r of rows ?? []) {
        labels.push(`${r.name}${r.employee_id ? ` [${r.employee_id}]` : ''}`);
      }
    }
    for (const chunk of chunkItems(regIds)) {
      const { error } = await client.from('player_registrations').delete().in('id', chunk);
      if (error) throw new Error(error.message);
    }
    for (const id of regIds) {
      this.regPhotoCache.delete(id);
    }
    const preview = labels.slice(0, 6).join(', ');
    void this.recordActivityLog({
      actionType: 'REGISTRATION_DELETED',
      category: 'registration',
      title: `Deleted ${regIds.length} Registration(s)`,
      details: `Removed ${regIds.length} player registration record(s)${preview ? `: ${preview}${labels.length > 6 ? ` +${labels.length - 6} more` : ''}` : '.'}`,
      targetName: `${regIds.length} registrations`,
    });
  }

  async deleteCaptain(userId: string): Promise<void> {
    await this.callAdminApi('/api/delete-captain', { userId });
  }

  async updateCaptain(input: UpdateCaptainInput | { userId: string; password: string }): Promise<Profile> {
    const json = await this.callAdminApi<{ ok?: boolean; profile?: Record<string, unknown> }>(
      '/api/update-captain',
      input
    );
    if (!json.profile) {
      throw new Error('Failed updating Captain profile.');
    }
    return mapProfile(json.profile);
  }

  async updateCaptainLogo(userId: string, teamLogoUrl: string): Promise<void> {
    await this.callAdminApi('/api/update-captain', { userId, teamLogoUrl });
  }

  async updateBidderProfile(userId: string, updates: Partial<Profile>): Promise<void> {
    const payload: Record<string, unknown> = {};
    if (updates.approved !== undefined) payload.approved = updates.approved;
    if (updates.totalPurse !== undefined) payload.total_purse = updates.totalPurse;
    if (updates.remainingPurse !== undefined) payload.remaining_purse = updates.remainingPurse;
    if (updates.teamName !== undefined) payload.team_name = updates.teamName;
    if (updates.displayName !== undefined) payload.display_name = updates.displayName;
    const { error } = await this.requireClient().from('profiles').update(payload).eq('id', userId);
    if (error) throw new Error(error.message);
    if (updates.approved !== undefined) {
      void this.recordActivityLog({
        actionType: 'CAPTAIN_STATUS_CHANGED',
        category: 'captain',
        title: `Captain ${updates.approved ? 'Approved' : 'Suspended'}`,
        details: `Updated portal access status (${updates.approved ? 'Approved' : 'Suspended'}) for captain ID ${userId.slice(0, 8)}.`,
        targetName: userId,
      });
    }
  }

  async revertSoldPlayer(playerId: string): Promise<void> {
    const client = this.requireClient();
    const { data: existing } = await client
      .from('players')
      .select('name, sold_price')
      .eq('id', playerId)
      .maybeSingle();
    const { error } = await client.rpc('admin_revert_sold_player', {
      p_player_id: playerId,
    });
    if (error) throw new Error(error.message);
    void this.recordActivityLog({
      actionType: 'PLAYER_REVERTED',
      category: 'captain',
      title: `Player Reverted to Pool — ${existing?.name || 'Player'}`,
      details: `Reverted ${existing?.name || playerId}${existing?.sold_price ? ` (₹${Number(existing.sold_price).toLocaleString('en-IN')} refunded)` : ''} back to Available pool.`,
      targetName: existing?.name || playerId,
    });
  }

  async assignManualPurchase(input: {
    teamId: string;
    playerName: string;
    category: PlayerCategory;
    price: number;
  }): Promise<void> {
    const client = this.requireClient();
    const { data: teamProfile, error: profErr } = await client
      .from('profiles')
      .select('id, remaining_purse')
      .eq('id', input.teamId)
      .single();
    if (profErr || !teamProfile) {
      throw new Error(profErr?.message ?? 'Target team/captain not found.');
    }

    const baseRow = {
      name: input.playerName.trim(),
      role: 'All-Rounder' as const,
      tier: 'Set 1',
      country: 'India',
      base_price: input.price,
      matches: 0,
      runs: 0,
      wickets: 0,
      strike_rate: 130,
      economy: 0,
      status: 'sold' as const,
      sold_to_user_id: input.teamId,
      sold_price: input.price,
      sold_at: new Date().toISOString(),
    };

    const { error: insErr } = await client
      .from('players')
      .insert({ ...baseRow, category: input.category });
    if (insErr && /category/i.test(insErr.message)) {
      const { error: retryErr } = await client.from('players').insert(baseRow);
      if (retryErr) throw new Error(retryErr.message);
    } else if (insErr) {
      throw new Error(insErr.message);
    }

    const nextRem = Math.max(0, Number(teamProfile.remaining_purse ?? 0) - input.price);
    const { error: updErr } = await client
      .from('profiles')
      .update({ remaining_purse: nextRem })
      .eq('id', input.teamId);
    if (updErr) throw new Error(updErr.message);
  }

  async updateSoldPurchase(
    playerId: string,
    updates: { playerName: string; category: PlayerCategory; price: number }
  ): Promise<void> {
    const client = this.requireClient();
    const { data: existing, error: fetchErr } = await client
      .from('players')
      .select('id, sold_to_user_id, sold_price')
      .eq('id', playerId)
      .single();
    if (fetchErr || !existing) {
      throw new Error(fetchErr?.message ?? 'Sold player record not found.');
    }

    const oldPrice = Number(existing.sold_price ?? 0);
    const delta = updates.price - oldPrice;
    const ownerId = existing.sold_to_user_id ? String(existing.sold_to_user_id) : null;

    const patch: Record<string, unknown> = {
      name: updates.playerName.trim(),
      sold_price: updates.price,
      category: updates.category,
    };
    const { error: updErr } = await client.from('players').update(patch).eq('id', playerId);
    if (updErr && /category/i.test(updErr.message)) {
      delete patch.category;
      const { error: retryErr } = await client.from('players').update(patch).eq('id', playerId);
      if (retryErr) throw new Error(retryErr.message);
    } else if (updErr) {
      throw new Error(updErr.message);
    }

    if (ownerId && delta !== 0) {
      const { data: owner } = await client
        .from('profiles')
        .select('remaining_purse')
        .eq('id', ownerId)
        .single();
      if (owner) {
        await client
          .from('profiles')
          .update({ remaining_purse: Math.max(0, Number(owner.remaining_purse ?? 0) - delta) })
          .eq('id', ownerId);
      }
    }
  }

  async applyTeamBudget(teamBudget: number): Promise<void> {
    const client = this.requireClient();
    const cleanBudget = Math.max(0, Number(teamBudget) || 0);
    const { error: rpcErr } = await client.rpc('admin_apply_team_budget', {
      p_team_budget: cleanBudget,
    });
    if (!rpcErr) return;

    // Fallback when RPC migration hasn't run yet: recalculate remaining_purse cleanly per team
    const [captains, soldRows] = await Promise.all([
      this.fetchAllPagedRows((from, to) =>
        client.from('profiles').select('id').eq('role', 'user').range(from, to)
      ),
      this.fetchAllPagedRows((from, to) =>
        client
          .from('players')
          .select('sold_to_user_id, sold_price')
          .eq('status', 'sold')
          .range(from, to)
      ),
    ]);

    const spentByTeam = new Map<string, number>();
    for (const row of soldRows ?? []) {
      if (row.sold_to_user_id) {
        const key = String(row.sold_to_user_id);
        spentByTeam.set(key, (spentByTeam.get(key) ?? 0) + Number(row.sold_price ?? 0));
      }
    }

    for (const c of captains ?? []) {
      const spent = spentByTeam.get(String(c.id)) ?? 0;
      await client
        .from('profiles')
        .update({
          total_purse: cleanBudget,
          remaining_purse: cleanBudget - spent,
        })
        .eq('id', c.id);
    }
  }

  async updateSettings(
    settings: AuctionSettings,
    applyBudgetToTeams = false,
    syncPoolBasePrices = false
  ): Promise<void> {
    const rules = createBudgetConfig(settings.categoryRules ?? DEFAULT_BUDGET_CONFIG);
    const eventProfile = createEventProfile(settings.eventProfile, settings.auctionName);
    cacheEventProfile(eventProfile);

    const client = this.requireClient();
    const { data: existingRow } = await client
      .from('auction_settings')
      .select('sponsors')
      .eq('id', 1)
      .maybeSingle();
    const preservedMarkers = Array.isArray(existingRow?.sponsors)
      ? existingRow.sponsors.filter(
          (s: { id?: string }) =>
            s?.id === ACTIVITY_LOGS_MARKER_ID ||
            s?.id === TRASH_MARKER_ID ||
            s?.id === DEVICES_MARKER_ID
        )
      : [];

    const visibleSponsors = (settings.sponsors ?? []).filter(
      (s) => !INTERNAL_SPONSOR_MARKERS.has(s.id)
    );
    const syncedSponsors = [
      ...visibleSponsors,
      { id: CATEGORY_RULES_MARKER_ID, name: JSON.stringify(rules) },
      { id: EVENT_PROFILE_MARKER_ID, name: JSON.stringify(eventProfile) },
      ...preservedMarkers,
    ];

    const baseUpdate: Record<string, unknown> = {
      auction_name: eventProfile.eventName,
      currency_label: '₹',
      timer_duration: settings.timerDuration,
      auto_reset_last_5s: settings.autoResetLast5s,
      auto_reset_seconds: settings.autoResetSeconds,
      default_base_price: rules.categories.Boys.basePrice,
      min_squad_size: settings.minSquadSize,
      max_squad_size: rules.squadSize,
      auction_theme: settings.auctionTheme,
      overlay_theme: settings.overlayTheme,
      order_mode: settings.orderMode,
      auto_next_player: settings.autoNextPlayer,
      show_sponsor: settings.showSponsor,
      sponsors: syncedSponsors,
      slabs: settings.slabs,
      updated_at: new Date().toISOString(),
    };

    const { error } = await client
      .from('auction_settings')
      .update({ ...baseUpdate, category_rules: rules })
      .eq('id', 1);

    if (error && /category_rules/i.test(error.message)) {
      const { error: retryErr } = await client
        .from('auction_settings')
        .update(baseUpdate)
        .eq('id', 1);
      if (retryErr) throw new Error(retryErr.message);
    } else if (error) {
      throw new Error(error.message);
    }

    if (applyBudgetToTeams) {
      await this.applyTeamBudget(rules.teamBudget);
    }

    if (syncPoolBasePrices) {
      await Promise.all([
        client
          .from('players')
          .update({ base_price: rules.categories.Boys.basePrice })
          .in('status', ['available', 'unsold'])
          .neq('category', 'Girls'),
        client
          .from('players')
          .update({ base_price: rules.categories.Girls.basePrice })
          .in('status', ['available', 'unsold'])
          .eq('category', 'Girls'),
      ]);
    }
    void this.recordActivityLog({
      actionType: 'SETTINGS_UPDATED',
      category: 'system',
      title: 'Rules / Event Profile Updated',
      details: `${eventProfile.eventName} • Team Budget ₹${rules.teamBudget.toLocaleString('en-IN')}, Boys ${rules.categories.Boys.slots}@₹${rules.categories.Boys.basePrice.toLocaleString('en-IN')}, Girls ${rules.categories.Girls.slots}@₹${rules.categories.Girls.basePrice.toLocaleString('en-IN')}.`,
      targetName: eventProfile.eventName,
    });
  }

  async applyBoosterPenalty(userId: string, delta: number): Promise<void> {
    const client = this.requireClient();
    const { data: cap } = await client
      .from('profiles')
      .select('display_name, team_name')
      .eq('id', userId)
      .maybeSingle();
    const { error } = await client.rpc('admin_booster_penalty', {
      p_user_id: userId,
      p_delta: delta,
    });
    if (error) throw new Error(error.message);
    const teamLabel = cap?.team_name || 'Captain Team';
    void this.recordActivityLog({
      actionType: 'CAPTAIN_BOOSTER_PENALTY',
      category: 'captain',
      title: `${delta >= 0 ? 'Booster Applied' : 'Penalty Applied'} — ${teamLabel}`,
      details: `${delta >= 0 ? '+' : '-'}₹${Math.abs(delta).toLocaleString('en-IN')} adjustment applied to ${cap?.display_name ? `${cap.display_name} (${teamLabel})` : teamLabel}.`,
      targetName: teamLabel,
    });
  }

  async fetchEventProfile(): Promise<EventProfile> {
    const { data, error } = await this.fetchSettingsRow();
    if (error) {
      throw new Error(error.message);
    }
    return mapSettings(data ?? null).eventProfile ?? DEFAULT_EVENT_PROFILE;
  }

  subscribeEventProfile(onUpdate: () => void, onConnection: (connected: boolean) => void): () => void {
    const client = this.requireClient();
    const channel = client
      .channel('kpfs_event_profile')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, onUpdate)
      .subscribe((status) => onConnection(status === 'SUBSCRIBED'));
    return () => { void client.removeChannel(channel); };
  }

  async advanceWelcomeAutoTheme(reason: 'enter' | 'interval'): Promise<WelcomeAutoCycleResult> {
    const res = await fetch('/api/welcome-cycle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Failed advancing Welcome Auto theme.');
    }
    return data as WelcomeAutoCycleResult;
  }

  async fetchPublicBroadcastSnapshot(): Promise<PublicBroadcastSnapshot> {
    const { data, error } = await this.requireClient().rpc('get_public_broadcast_snapshot');
    if (error || !data) {
      throw new Error(error?.message ?? 'Failed to fetch broadcast state');
    }
    const payload = data as Record<string, unknown>;
    const settingsRow = (payload.settings ?? null) as Record<string, unknown> | null;
    const stageRow = (payload.stage ?? null) as Record<string, unknown> | null;
    const playerRow = (payload.active_player ?? null) as Record<string, unknown> | null;
    const countsObj = (payload.counts ?? {}) as Record<string, unknown>;
    const rawTeams = Array.isArray(payload.teams) ? (payload.teams as Record<string, unknown>[]) : [];
    const rawPlayers = Array.isArray(payload.players)
      ? (payload.players as Record<string, unknown>[])
      : [];

    const mappedActive = playerRow ? mapPlayer(playerRow) : null;
    if (mappedActive?.photoUrl) {
      this.playerPhotoCache.set(mappedActive.id, mappedActive.photoUrl);
    }

    const parsedSettings = mapSettings(settingsRow);
    const fallbackLogos = parsedSettings.eventProfile?.teamLogos;

    return {
      settings: parsedSettings,
      stage: mapPublicStage(stageRow),
      activePlayer: mappedActive,
      counts: {
        total: Number(countsObj.total ?? 0),
        available: Number(countsObj.available ?? 0),
        sold: Number(countsObj.sold ?? 0),
        unsold: Number(countsObj.unsold ?? 0),
      },
      teams: rawTeams.map((t) => {
        const id = String(t.id);
        const directLogo = t.team_logo_url ? String(t.team_logo_url) : undefined;
        return {
          id,
          teamName: String(t.team_name ?? ''),
          teamCode: String(t.team_code ?? ''),
          teamColor: String(t.team_color ?? '#0DC0E8'),
          teamLogoUrl: directLogo || fallbackLogos?.[id],
          captainName: String(t.captain_name ?? ''),
          totalPurse: Number(t.total_purse ?? 0),
          remainingPurse: Number(t.remaining_purse ?? 0),
          squadCount: Number(t.squad_count ?? 0),
        };
      }),
      players: this.hydratePlayerRows(rawPlayers),
    };
  }

  async fetchPublicStage(): Promise<AuctionPublicState> {
    const { data, error } = await this.requireClient()
      .from('auction_public_state')
      .select('*')
      .eq('id', 1)
      .single();
    if (error) throw new Error(error.message);
    return mapPublicStage(data as Record<string, unknown> | null);
  }

  subscribePublicBroadcast(handlers: LiveRealtimeHandlers): () => void {
    const client = this.requireClient();
    const uid = Math.random().toString(36).slice(2, 8);
    const channel = client
      .channel(`kpfs_public_broadcast_${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_public_state' }, (payload) => {
        if (payload.eventType === 'DELETE') handlers.onUpdate();
        else handlers.onStageChange(mapPublicStage(payload.new as Record<string, unknown>));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, handlers.onUpdate)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players' }, (payload) => {
        this.syncPlayerRealtimeCache(payload);
        handlers.onUpdate();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (payload) => {
        if (handlers.onProfileChange && payload.eventType === 'UPDATE') {
          handlers.onProfileChange(mapProfile(payload.new));
        } else {
          handlers.onUpdate();
        }
      })
      .subscribe((status) => handlers.onConnectionChange?.(status === 'SUBSCRIBED'));

    return () => {
      void client.removeChannel(channel);
    };
  }

  broadcastRoulettePreview(payload: RoulettePreviewSyncPayload): void {
    const enriched: RoulettePreviewSyncPayload = {
      ...payload,
      senderId: this.localSenderId,
    };

    try {
      const bc = this.ensureLocalBroadcastChannel();
      bc?.postMessage(enriched);
    } catch {
      // Ignore BroadcastChannel errors
    }

    try {
      const channel = this.ensureRouletteMirrorChannel();
      if (this.rouletteMirrorJoined) {
        this.pendingRoulettePayload = null;
        void channel.send({
          type: 'broadcast',
          event: 'wheel_sync',
          payload: enriched,
        });
      } else {
        this.pendingRoulettePayload = enriched;
      }
    } catch {
      // Ignore broadcast errors when offline
    }
  }

  subscribeRoulettePreview(onSync: (payload: RoulettePreviewSyncPayload) => void): () => void {
    const client = this.requireClient();
    this.rouletteSyncListeners.add(onSync);
    this.ensureLocalBroadcastChannel();
    this.ensureRouletteMirrorChannel();

    return () => {
      this.rouletteSyncListeners.delete(onSync);
      if (this.rouletteSyncListeners.size === 0 && this.rouletteMirrorChannel && !this.pendingRoulettePayload) {
        if (this.rouletteReconnectTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(this.rouletteReconnectTimer);
          this.rouletteReconnectTimer = null;
        }
        const ch = this.rouletteMirrorChannel;
        this.rouletteMirrorChannel = null;
        this.rouletteMirrorJoined = false;
        void client.removeChannel(ch);
      }
    };
  }

  async checkRegistrationEmployeeId(employeeId: string): Promise<RegistrationDuplicateCheck> {
    const clean = employeeId.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!clean) return { exists: false };
    try {
      const res = await fetch(`/api/register-player?employeeId=${encodeURIComponent(clean)}`, {
        method: 'GET',
      });
      if (!res.ok) return { exists: false };
      return (await res.json()) as RegistrationDuplicateCheck;
    } catch {
      return { exists: false };
    }
  }

  async registerPublicPlayer(input: PublicPlayerRegistrationInput): Promise<void> {
    if (!input.photoUrl || !input.photoUrl.trim()) {
      throw new Error('Profile photo is required to complete player registration.');
    }

    // Prefer dedicated serverless endpoint so 200+ concurrent/sequential public registrations
    // never fail due to stale browser JWTs or PostgREST RPC overload resolution.
    try {
      const res = await fetch('/api/register-player', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (res.status !== 404 && res.status !== 405) {
        const text = await res.text();
        let json: { ok?: boolean; error?: string } | null = null;
        try {
          json = text ? (JSON.parse(text) as { ok?: boolean; error?: string }) : null;
        } catch {
          json = null;
        }
        if (res.ok && json?.ok !== false) return;
        throw new Error(json?.error || text.trim() || `Registration failed (HTTP ${res.status}).`);
      }
    } catch (err) {
      if (err instanceof Error && !/Failed to fetch|NetworkError|404|405/i.test(err.message)) {
        throw err;
      }
    }

    const client = this.requireClient();
    const baseArgs = {
      p_name: input.name,
      p_role: input.role,
      p_tier: input.tier,
      p_country: input.country,
      p_matches: input.matches,
      p_runs: input.runs,
      p_wickets: input.wickets,
      p_strike_rate: input.strikeRate,
      p_economy: input.economy,
      p_photo_url: input.photoUrl ?? null,
      p_email: input.email ?? null,
      p_phone: input.phone ?? null,
    };
    const { error } = await client.rpc('submit_player_registration', {
      ...baseArgs,
      p_category: input.category ?? 'Boys',
      p_employee_id: input.employeeId?.trim().toUpperCase() || null,
    });
    if (error && /p_category|p_employee_id|function/i.test(error.message)) {
      const { error: retryErr } = await client.rpc('submit_player_registration', baseArgs);
      if (retryErr) throw new Error(retryErr.message);
      return;
    }
    if (error) throw new Error(error.message);
  }

  async resetStageAndBids(): Promise<void> {
    await this.rewindAuction({ mode: 'whole', confirmText: 'CONFIRM' });
  }

  async rewindAuction(input: {
    mode: 'whole' | 'selected';
    playerIds?: string[];
    confirmText: string;
  }): Promise<{
    ok: boolean;
    rewoundSold: number;
    rewoundUnsold: number;
    refundedTotal: number;
  }> {
    const client = this.requireClient();
    const { data: sessionData, error: sessionErr } = await client.auth.getSession();
    const token = sessionData.session?.access_token;
    if (sessionErr || !token) {
      throw new Error('Your Admin session expired. Please sign in again.');
    }

    const res = await fetch('/api/rewind-auction', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || 'Failed rewinding auction.');
    }
    return data as {
      ok: boolean;
      rewoundSold: number;
      rewoundUnsold: number;
      refundedTotal: number;
    };
  }

  /**
   * STRICT ANONYMOUS SNAPSHOT FOR USER ROLE:
   * Queries ONLY `auction_public_state` (no highest_bidder_id), `players` (RLS limits to active + won),
   * and `get_my_bid_status` RPC.
   */
  async fetchUserSnapshot(userId: string): Promise<UserSnapshot> {
    const client = this.requireClient();
    const [settingsRes, publicRes, myStatusRes, wonRows] = await Promise.all([
      this.fetchSettingsRow(),
      client.from('auction_public_state').select('*').eq('id', 1).single(),
      client.rpc('get_my_bid_status'),
      this.fetchAllPagedRows((from, to) =>
        client
          .from('players')
          .select('*')
          .eq('sold_to_user_id', userId)
          .eq('status', 'sold')
          .range(from, to)
      ),
    ]);

    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (publicRes.error) throw new Error(publicRes.error.message);
    // A failed status request must not be shown as a zero purse.
    if (myStatusRes.error) throw new Error(myStatusRes.error.message);

    const stage = mapPublicStage(publicRes.data as Record<string, unknown> | null);
    let activePlayer: Player | null = null;
    if (stage.activePlayerId) {
      const { data: activeRow } = await client
        .from('players')
        .select('*')
        .eq('id', stage.activePlayerId)
        .maybeSingle();
      if (activeRow) {
        const mapped = mapPlayer(activeRow as Record<string, unknown>);
        if (mapped.photoUrl) {
          this.playerPhotoCache.set(mapped.id, mapped.photoUrl);
        }
        activePlayer = {
          ...mapped,
          soldToUserId: mapped.soldToUserId === userId ? userId : null,
        };
      }
    }

    const myWonPlayers = (wonRows as Record<string, unknown>[]).map((p) => {
      const mapped = mapPlayer(p);
      if (mapped.photoUrl) {
        this.playerPhotoCache.set(mapped.id, mapped.photoUrl);
      }
      return mapped;
    });

    return {
      settings: mapSettings(settingsRes.data as Record<string, unknown> | null),
      stage,
      activePlayer,
      myStatus: mapMyStatus(myStatusRes.data),
      myWonPlayers,
    };
  }

  async fetchUserLive(): Promise<Pick<UserSnapshot, 'stage' | 'myStatus'>> {
    const client = this.requireClient();
    const [publicRes, myStatusRes] = await Promise.all([
      client.from('auction_public_state').select('*').eq('id', 1).single(),
      client.rpc('get_my_bid_status'),
    ]);
    if (publicRes.error) throw new Error(publicRes.error.message);
    if (myStatusRes.error) throw new Error(myStatusRes.error.message);
    return {
      stage: mapPublicStage(publicRes.data as Record<string, unknown> | null),
      myStatus: mapMyStatus(myStatusRes.data),
    };
  }

  async fetchWheelPoolPlayers(): Promise<Player[]> {
    const { data, error } = await this.requireClient().rpc('get_wheel_pool_players');
    if (error || !Array.isArray(data)) return [];
    return this.hydratePlayerRows(data as Record<string, unknown>[]);
  }

  subscribeUser(userId: string, handlers: LiveRealtimeHandlers): () => void {
    const client = this.requireClient();
    const channel = client
      .channel(`kpfs_user_anon_${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_public_state' }, (payload) => {
        if (payload.eventType === 'DELETE') handlers.onUpdate();
        else handlers.onStageChange(mapPublicStage(payload.new as Record<string, unknown>));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_settings' }, handlers.onUpdate)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        (payload) => {
          if (handlers.onProfileChange) handlers.onProfileChange(mapProfile(payload.new));
          else handlers.onUpdate();
        }
      )
      .subscribe((status) => handlers.onConnectionChange?.(status === 'SUBSCRIBED'));

    return () => {
      void client.removeChannel(channel);
    };
  }

  async placeBid(_userId: string, amount: number): Promise<{ ok: boolean; error?: string }> {
    const { error } = await this.requireClient().rpc('place_bid', {
      p_amount: amount,
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  async heartbeatPresence(): Promise<void> {
    await this.requireClient().rpc('heartbeat_presence');
  }

  async fetchLobbyReadiness(): Promise<LobbyReadiness> {
    const { data, error } = await this.requireClient().rpc('get_lobby_readiness');
    if (error) throw new Error(error.message);
    return mapReadiness((data ?? null) as Record<string, unknown> | null);
  }

  subscribeLobbyPresence(profile: Profile | null, onSync: (onlineIds: string[]) => void): () => void {
    const client = this.requireClient();
    const channel = client.channel('kpfs_lobby_presence', {
      config: { presence: { key: profile?.id ?? `viewer_${Math.random().toString(36).slice(2)}` } },
    });

    const extractIds = () => {
      const state = channel.presenceState<Record<string, unknown>>();
      const ids = new Set<string>();
      for (const entries of Object.values(state)) {
        for (const entry of entries) {
          if (entry && entry.role === 'user' && entry.userId) {
            ids.add(String(entry.userId));
          }
        }
      }
      onSync(Array.from(ids));
    };

    channel
      .on('presence', { event: 'sync' }, extractIds)
      .on('presence', { event: 'join' }, extractIds)
      .on('presence', { event: 'leave' }, extractIds)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && profile) {
          await channel.track({
            userId: profile.id,
            role: profile.role,
            teamName: profile.teamName,
            onlineAt: new Date().toISOString(),
          });
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  }

  async spinCasinoRoulette(
    pocketFilter: 'all' | 'black' | 'red' = 'all',
    roleFilter = 'ALL',
    requireAllOnline = true,
    slotIds?: string[]
  ): Promise<{
    spinId: string;
    playerId: string;
    playerName: string;
    pocketColor: 'black' | 'red';
    slotCount: number;
  }> {
    const { data, error } = await this.requireClient().rpc('spin_casino_roulette', {
      p_pocket_filter: pocketFilter,
      p_role_filter: roleFilter,
      p_require_all_online: requireAllOnline,
      p_slot_ids: slotIds && slotIds.length > 0 ? slotIds : null,
    });
    if (error || !data) throw new Error(error?.message ?? 'Failed to spin roulette.');
    const obj = data as Record<string, unknown>;
    return {
      spinId: String(obj.spin_id),
      playerId: String(obj.player_id),
      playerName: String(obj.player_name),
      pocketColor: obj.pocket_color === 'black' ? 'black' : 'red',
      slotCount: Number(obj.slot_count ?? 0),
    };
  }

  async openRouletteWinner(spinId: string): Promise<void> {
    const { error } = await this.requireClient().rpc('open_roulette_winner', {
      p_spin_id: spinId,
    });
    if (error) throw new Error(error.message);
  }

  async requestNextRoulette(markUnsold = false): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_request_next_roulette', {
      p_mark_unsold: markUnsold,
    });
    if (error) throw new Error(error.message);
  }

  async cueRouletteSpin(): Promise<void> {
    const { error } = await this.requireClient().rpc('admin_cue_roulette_spin');
    if (error) throw new Error(error.message);
  }

  async dismissRouletteCue(): Promise<void> {
    const { error } = await this.requireClient().rpc('dismiss_roulette_cue');
    if (error) throw new Error(error.message);
  }

  async returnToRouletteAfterVerdict(playerId: string): Promise<boolean> {
    const { data, error } = await this.requireClient().rpc('return_to_roulette_after_verdict', {
      p_player_id: playerId,
    });
    if (error) throw new Error(error.message);
    return Boolean(data);
  }

  async fetchRouletteOperatorSnapshot(): Promise<RouletteOperatorSnapshot> {
    const { data, error } = await this.requireClient().rpc('get_roulette_operator_snapshot');
    if (error || !data) {
      throw new Error(error?.message ?? 'Failed to fetch roulette operator state');
    }
    const payload = data as Record<string, unknown>;
    const settingsRow = (payload.settings ?? null) as Record<string, unknown> | null;
    const stageRow = (payload.stage ?? null) as Record<string, unknown> | null;
    const playerRow = (payload.active_player ?? null) as Record<string, unknown> | null;
    const countsObj = (payload.counts ?? {}) as Record<string, unknown>;
    const rawTeams = Array.isArray(payload.teams) ? (payload.teams as Record<string, unknown>[]) : [];
    const rawPlayers = Array.isArray(payload.players)
      ? (payload.players as Record<string, unknown>[])
      : [];

    const mappedActive = playerRow ? mapPlayer(playerRow) : null;
    if (mappedActive?.photoUrl) {
      this.playerPhotoCache.set(mappedActive.id, mappedActive.photoUrl);
    }

    return {
      settings: mapSettings(settingsRow),
      stage: mapPublicStage(stageRow),
      activePlayer: mappedActive,
      counts: {
        total: Number(countsObj.total ?? 0),
        available: Number(countsObj.available ?? 0),
        sold: Number(countsObj.sold ?? 0),
        unsold: Number(countsObj.unsold ?? 0),
      },
      teams: rawTeams.map((t) => ({
        id: String(t.id),
        teamName: String(t.team_name ?? ''),
        teamCode: String(t.team_code ?? ''),
        teamColor: String(t.team_color ?? '#0DC0E8'),
        captainName: String(t.captain_name ?? ''),
        totalPurse: Number(t.total_purse ?? 0),
        remainingPurse: Number(t.remaining_purse ?? 0),
        squadCount: Number(t.squad_count ?? 0),
      })),
      players: this.hydratePlayerRows(rawPlayers),
      readiness: mapReadiness((payload.readiness ?? null) as Record<string, unknown> | null),
    };
  }

  async completeCaptainProfile(input: {
    displayName: string;
    teamName: string;
    teamCode?: string;
    teamColor?: string;
  }): Promise<Profile> {
    const { data, error } = await this.requireClient().rpc('complete_captain_profile', {
      p_display_name: input.displayName,
      p_team_name: input.teamName,
      p_team_code: input.teamCode ?? null,
      p_team_color: input.teamColor ?? null,
    });
    if (error || !data) throw new Error(error?.message ?? 'Failed updating captain profile.');
    return mapProfile(data as Record<string, unknown>);
  }
}

export const supabaseBackend = new SupabaseBackend();
