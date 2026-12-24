import {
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
  Player,
  PlayerCategory,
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

export interface RouletteFunSpinSync {
  spinId: string;
  chosenIdx: number;
  startAngle: number;
  ballStartAngle?: number;
  dir: 1 | -1;
  turns?: number;
  s0?: number;
  startedAtMs: number;
}

export interface RouletteArmSpinSync {
  txId: string;
  slots: RouletteSlotItem[];
  startAngle: number;
  ballStartAngle: number;
  dir: 1 | -1;
  armVelDegPerSec: number;
  ballArmVelDegPerSec: number;
  turns: number;
  startedAtMs: number;
}

export interface RouletteLiveSpinSync {
  spinId: string;
  playerId: string;
  slots?: RouletteSlotItem[];
  startAngle: number;
  ballStartAngle?: number;
  dir: 1 | -1;
  turns?: number;
  s0?: number;
  startedAtMs: number;
}

export interface RoulettePreviewSyncPayload {
  senderId?: string;
  pocketFilter: 'all' | 'red' | 'black';
  roleFilter: 'All' | PlayerRole;
  dragDeg: number;
  baseWheelDeg?: number;
  wheelAngle?: number;
  ballAngle?: number;
  isDragging?: boolean;
  idleAnchorWheel?: number;
  idleAnchorBall?: number;
  anchorServerMs?: number;
  armSpin?: RouletteArmSpinSync | null;
  cancelArm?: boolean;
  funSpin?: RouletteFunSpinSync | null;
  liveSpin?: RouletteLiveSpinSync | null;
}

export interface ProvisionCaptainInputItem {
  captainName: string;
  email: string;
  username: string;
  password: string;
  teamName?: string;
  teamColor?: string;
  teamLogoUrl?: string | null;
  startingPurse?: number;
  playerNames?: string[];
}

export interface ProvisionCaptainsInput {
  captains: ProvisionCaptainInputItem[];
  playerAssignmentMode: 'pool' | 'assign';
  defaultBasePrice?: number;
}

export interface PublicPlayerRegistrationInput {
  name: string;
  employeeId?: string;
  email?: string;
  phone?: string;
  role: Player['role'];
  category?: PlayerCategory;
  tier: string;
  country: string;
  matches: number;
  runs: number;
  wickets: number;
  strikeRate: number;
  economy: number;
  photoUrl?: string;
}

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  teamName: string;
}

export interface CreateBidderInput {
  email: string;
  displayName: string;
  teamName: string;
  teamColor: string;
  startingPurse: number;
  approved: boolean;
}

export interface UpdateCaptainInput {
  userId: string;
  displayName: string;
  email: string;
  username?: string;
  password?: string;
  teamName: string;
  teamCode?: string;
  teamColor?: string;
  teamLogoUrl?: string | null;
  totalPurse: number;
  approved: boolean;
}

export interface LiveRealtimeHandlers {
  /** Settings, players or other data changed. */
  onUpdate: () => void;
  /** The stage row changed. Called instead of onUpdate, because a bid need not reload everything. */
  onStageChange: (stage: AuctionPublicState) => void;
  /** A profile changed, e.g. a presence heartbeat. Falls back to onUpdate when omitted. */
  onProfileChange?: (profile: Profile) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export interface AdminRealtimeHandlers {
  onBidInsert?: (bid: BidRecord) => void;
  onStageChange?: (stage: AuctionAdminState) => void;
  onRegistrationChange?: () => void;
  /** `hasLogo` is false when Realtime left the unchanged logo out of the update. */
  onProfileUpdate?: (profile: Profile, hasLogo: boolean) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export interface AuctionBackendAdapter {
  readonly mode: 'supabase';
  /** `onSessionUser` runs as soon as the stored session is read, before the profile request. */
  getSessionProfile(onSessionUser?: (userId: string) => void): Promise<Profile | null>;
  signIn(identifier: string, password: string): Promise<Profile>;
  getInvitePreview(token: string): Promise<InvitePreview>;
  signOut(): Promise<void>;
  completeCaptainProfile(input: {
    displayName: string;
    teamName: string;
    teamCode?: string;
    teamColor?: string;
  }): Promise<Profile>;

  // Admin APIs
  fetchAdminSnapshot(): Promise<Omit<AdminSnapshot, 'registrations'>>;
  fetchAdminRegistrations(): Promise<AdminSnapshot['registrations']>;
  fetchAdminPhotos(kind: 'players' | 'registrations', ids: string[]): Promise<Map<string, string>>;
  fetchActivityLogs(): Promise<ActivityLogEntry[]>;
  fetchDeletedPlayersTrash(): Promise<DeletedPlayerTrashItem[]>;
  restoreDeletedPlayer(trashId: string): Promise<void>;
  purgeDeletedPlayer(trashId: string): Promise<void>;
  emptyDeletedPlayersTrash(): Promise<void>;
  heartbeatDeviceSession(portal: string): Promise<{ revoked: boolean }>;
  fetchAdminSecurityOverview(): Promise<{
    devices: DeviceSessionRecord[];
    accounts: Profile[];
    schemaStatus: {
      deviceSessionsTable: boolean;
      activityLogsTable: boolean;
      deletedTrashTable: boolean;
    };
  }>;
  revokeDeviceSession(deviceSessionId: string): Promise<void>;
  restoreDeviceSession(deviceSessionId: string): Promise<void>;
  revokeAllUserSessions(userId: string, suspendAccount?: boolean): Promise<void>;
  updateAccountSecurity(input: {
    userId: string;
    displayName: string;
    email: string;
    password?: string;
    approved: boolean;
  }): Promise<void>;
  createStaffAccount(input: {
    displayName: string;
    email: string;
    password: string;
    role: Extract<UserRole, 'admin' | 'roulette'>;
  }): Promise<void>;
  fetchAdminLiveFeed(): Promise<{ stage: AuctionAdminState; bids: BidRecord[] }>;
  subscribeAdmin(onUpdate: () => void, handlers?: AdminRealtimeHandlers): () => void;
  startBidding(): Promise<void>;
  pauseBidding(): Promise<void>;
  resumeBidding(): Promise<void>;
  undoLastBid(): Promise<void>;
  markVerdictNow(verdict: 'sold' | 'unsold'): Promise<void>;
  addPlayer(player: Omit<Player, 'id' | 'status'>): Promise<void>;
  updatePlayer(playerId: string, updates: Partial<Player>): Promise<void>;
  bulkUpdatePlayers(playerIds: string[], updates: Partial<Player>): Promise<void>;
  deletePlayer(playerId: string): Promise<void>;
  bulkDeletePlayers(playerIds: string[], soldPlayerIds?: string[]): Promise<void>;
  bulkImportPlayers(players: Omit<Player, 'id' | 'status'>[]): Promise<void>;
  reAuctionUnsold(playerIds?: string[]): Promise<void>;
  createBidderAccount(input: CreateBidderInput): Promise<void>;
  provisionCaptains(input: ProvisionCaptainsInput): Promise<ProvisionedCaptainResult[]>;
  invitePlayers(
    players: { name: string; email: string; role?: string; tier?: string }[]
  ): Promise<InvitedPlayerResult[]>;
  approvePlayerRegistration(regId: string): Promise<string>;
  approveSelectedPlayerRegistrations(regIds: string[]): Promise<number>;
  approveAllPlayerRegistrations(): Promise<number>;
  rejectPlayerRegistration(regId: string): Promise<void>;
  deletePlayerRegistrations(regIds: string[]): Promise<void>;
  deleteCaptain(userId: string): Promise<void>;
  updateCaptain(input: UpdateCaptainInput | { userId: string; password: string }): Promise<Profile>;
  /** Replaces only the team logo; every other Captain field stays as stored. */
  updateCaptainLogo(userId: string, teamLogoUrl: string): Promise<void>;
  updateBidderProfile(userId: string, updates: Partial<Profile>): Promise<void>;
  applyBoosterPenalty(userId: string, delta: number): Promise<void>;
  revertSoldPlayer(playerId: string): Promise<void>;
  assignManualPurchase(input: {
    teamId: string;
    playerName: string;
    category: PlayerCategory;
    price: number;
  }): Promise<void>;
  updateSoldPurchase(
    playerId: string,
    updates: { playerName: string; category: PlayerCategory; price: number }
  ): Promise<void>;
  applyTeamBudget(teamBudget: number): Promise<void>;
  updateSettings(
    settings: AuctionSettings,
    applyBudgetToTeams?: boolean,
    syncPoolBasePrices?: boolean
  ): Promise<void>;
  resetStageAndBids(): Promise<void>;
  rewindAuction(input: {
    mode: 'whole' | 'selected';
    playerIds?: string[];
    confirmText: string;
  }): Promise<{
    ok: boolean;
    rewoundSold: number;
    rewoundUnsold: number;
    refundedTotal: number;
  }>;

  // Public Broadcast (OBS Overlay / Projector) & Self-Registration
  fetchEventProfile(): Promise<EventProfile>;
  subscribeEventProfile(onUpdate: () => void, onConnection: (connected: boolean) => void): () => void;
  fetchPublicBroadcastSnapshot(): Promise<PublicBroadcastSnapshot>;
  advanceWelcomeAutoTheme(reason: 'enter' | 'interval'): Promise<WelcomeAutoCycleResult>;
  /** The stage row alone, for a cheap check that nothing was missed. */
  fetchPublicStage(): Promise<AuctionPublicState>;
  subscribePublicBroadcast(handlers: LiveRealtimeHandlers): () => void;
  /** Photos load in the background after a snapshot; this reports each batch as it arrives. */
  onPlayerPhotosLoaded(listener: () => void): () => void;
  /** Returns the same array when no loaded photo is missing from it. */
  withPlayerPhotos(players: Player[]): Player[];
  checkRegistrationEmployeeId(employeeId: string): Promise<RegistrationDuplicateCheck>;
  registerPublicPlayer(input: PublicPlayerRegistrationInput): Promise<void>;

  // User (Bidder) Anonymous APIs
  fetchUserSnapshot(userId: string): Promise<UserSnapshot>;
  fetchWheelPoolPlayers(): Promise<Player[]>;
  /** Stage and the caller's bid status only; the full snapshot also reloads the squad and photos. */
  fetchUserLive(): Promise<Pick<UserSnapshot, 'stage' | 'myStatus'>>;
  subscribeUser(userId: string, handlers: LiveRealtimeHandlers): () => void;
  placeBid(userId: string, amount: number): Promise<{ ok: boolean; error?: string }>;

  // Live Lobby Presence & Synced Casino Roulette
  heartbeatPresence(): Promise<void>;
  fetchLobbyReadiness(): Promise<LobbyReadiness>;
  subscribeLobbyPresence(profile: Profile | null, onSync: (onlineIds: string[]) => void): () => void;
  spinCasinoRoulette(
    pocketFilter?: 'all' | 'black' | 'red',
    roleFilter?: string,
    requireAllOnline?: boolean,
    slotIds?: string[]
  ): Promise<{
    spinId: string;
    playerId: string;
    playerName: string;
    pocketColor: 'black' | 'red';
    slotCount: number;
  }>;
  openRouletteWinner(spinId: string): Promise<void>;
  requestNextRoulette(markUnsold?: boolean): Promise<void>;
  cueRouletteSpin(): Promise<void>;
  dismissRouletteCue(): Promise<void>;
  returnToRouletteAfterVerdict(playerId: string): Promise<boolean>;
  fetchRouletteOperatorSnapshot(): Promise<RouletteOperatorSnapshot>;
  broadcastRoulettePreview(payload: RoulettePreviewSyncPayload): void;
  subscribeRoulettePreview(onSync: (payload: RoulettePreviewSyncPayload) => void): () => void;

  // Shared Timer Settlement (idempotent)
  finalizeExpiredRound(): Promise<void>;
}
