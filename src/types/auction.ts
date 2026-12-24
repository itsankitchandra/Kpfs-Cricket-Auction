import type { BudgetConfig, PlayerCategory } from '../utils/calc';
import {
  DEFAULT_ROULETTE_THEME,
  ROULETTE_THEME_IDS,
  WELCOME_THEME_IDS,
  type EventProfile,
  type RouletteThemeId,
  type WelcomeAnimationIntensity,
  type WelcomeAnimationStyle,
  type WelcomeThemeStyleId,
} from '../utils/welcomeConfig';

export {
  DEFAULT_ROULETTE_THEME,
  ROULETTE_THEME_IDS,
  WELCOME_THEME_IDS,
  type BudgetConfig,
  type PlayerCategory,
  type EventProfile,
  type RouletteThemeId,
  type WelcomeAnimationIntensity,
  type WelcomeAnimationStyle,
  type WelcomeThemeStyleId,
};

export type UserRole = 'admin' | 'user' | 'roulette';

export type PlayerRole = 'Batter' | 'Bowler' | 'All-Rounder' | 'Wicketkeeper' | 'None of This';

export type PlayerStatus = 'available' | 'sold' | 'unsold';

export type StageStatus = 'waiting' | 'live' | 'paused' | 'sold' | 'unsold';

export type AdminTab =
  | 'stage'
  | 'dashboards'
  | 'players'
  | 'bidders'
  | 'settings'
  | 'event'
  | 'logs';

export type ActivityLogCategory = 'player' | 'registration' | 'captain' | 'system';

export interface ActivityLogEntry {
  id: string;
  actionType: string;
  category: ActivityLogCategory;
  title: string;
  details: string;
  actorName?: string;
  targetName?: string;
  source: 'audit' | 'history';
  createdAt: string;
}

export interface DeletedPlayerTrashItem {
  id: string;
  originalPlayerId?: string;
  name: string;
  employeeId?: string;
  role: PlayerRole;
  category: PlayerCategory;
  tier: string;
  basePrice: number;
  photoUrl?: string | null;
  country?: string;
  stats?: PlayerStats;
  deletedBy?: string;
  deletedAt: string;
}

export interface DeviceSessionRecord {
  deviceSessionId: string;
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  teamName?: string;
  browser: string;
  os: string;
  deviceType: string;
  ipAddress?: string;
  portal?: string;
  firstSeenAt: string;
  lastActiveAt: string;
  revoked: boolean;
  revokedAt?: string;
  revokedBy?: string;
}

export interface RegistrationDuplicateCheck {
  exists: boolean;
  where?: 'pending' | 'approved' | 'rejected' | 'pool';
  matchedName?: string;
  employeeId?: string;
}

export interface WelcomeAutoCycleResult {
  advanced: boolean;
  mode: 'auto' | 'fixed';
  activeIndex: number;
  activeStyle: WelcomeThemeStyleId;
  welcomeAutoUpdatedAt: string | null;
  intervalMinutes: number;
  serverNowMs: number;
}

export type AuctionThemeId = 'classic' | 'royal' | 'premier' | 'neon' | 'elite';

export type OverlayThemeId = 'ribbon' | 'matchday' | 'royal' | 'pavilion' | 'regal' | 'neon';

export type AuctionOrderMode =
  | 'random'
  | 'manual'
  | 'sequence'
  | 'category_random'
  | 'category_sequence';

export interface SponsorItem {
  id: string;
  name: string;
  tagline?: string;
  amount?: number;
}

export interface Profile {
  id: string;
  email: string;
  username?: string;
  inviteToken?: string;
  displayName: string;
  teamName: string;
  teamCode: string;
  teamColor: string;
  teamLogoUrl?: string | null;
  role: UserRole;
  approved: boolean;
  profileCompleted?: boolean;
  totalPurse: number;
  remainingPurse: number;
  createdAt?: string;
}

export interface ProvisionedCaptainResult {
  id: string;
  captainName: string;
  teamName: string;
  email: string;
  username: string;
  password: string;
  inviteToken: string;
  playerNames: string[];
  emailStatus?: 'sent' | 'rate_limited' | 'failed';
  emailError?: string;
}

export interface InvitePreview {
  valid: boolean;
  displayName?: string;
  teamName?: string;
  username?: string;
  email?: string;
  approved?: boolean;
}

export interface PlayerStats {
  matches: number;
  runs: number;
  wickets: number;
  strikeRate: number;
  economy: number;
}

export interface Player {
  id: string;
  name: string;
  employeeId?: string;
  role: PlayerRole;
  category?: PlayerCategory;
  tier: string;
  country?: string;
  basePrice: number;
  photoUrl?: string;
  stats: PlayerStats;
  status: PlayerStatus;
  soldToUserId?: string | null;
  soldPrice?: number | null;
  soldAt?: string | null;
}

export interface BidIncrementSlab {
  id: string;
  upTo: number | null;
  increment: number;
}

export interface AuctionSettings {
  auctionName: string;
  currencyLabel: string;
  timerDuration: number;
  autoResetLast5s: boolean;
  autoResetSeconds: number;
  defaultBasePrice: number;
  minSquadSize: number;
  maxSquadSize: number;
  auctionTheme: AuctionThemeId;
  overlayTheme: OverlayThemeId;
  orderMode: AuctionOrderMode;
  autoNextPlayer: boolean;
  showSponsor: boolean;
  sponsors: SponsorItem[];
  slabs: BidIncrementSlab[];
  categoryRules?: BudgetConfig;
  eventProfile?: EventProfile;
}

export interface RouletteSlotItem {
  id: string;
  name: string;
  role: PlayerRole;
  tier: string;
  basePrice: number;
  photoUrl?: string | null;
  matches: number;
  runs: number;
  wickets: number;
  pocketNumber: number;
  pocketColor: 'black' | 'red';
}

export interface LobbyCaptainStatus {
  id: string;
  displayName: string;
  teamName: string;
  teamCode: string;
  teamColor: string;
  isOnline: boolean;
  lastSeenAt?: string | null;
}

export interface LobbyReadiness {
  totalCaptains: number;
  activeCaptains: number;
  pendingCaptains: number;
  allReady: boolean;
  captains: LobbyCaptainStatus[];
}

export interface AuctionPublicState {
  activePlayerId: string | null;
  status: StageStatus;
  currentBid: number;
  bidCount: number;
  roundStartedAt: string | null;
  roundEndsAt: string | null;
  pausedRemainingSeconds: number | null;
  rouletteSpinId?: string | null;
  roulettePlayerId?: string | null;
  roulettePocketColor?: 'black' | 'red' | null;
  rouletteSlots?: RouletteSlotItem[];
  rouletteStartedAt?: string | null;
  rouletteOpen?: boolean;
  rouletteCueAt?: string | null;
  highestBidderId?: string | null;
  highestBidderName?: string | null;
  highestBidderTeam?: string | null;
  highestBidderColor?: string | null;
}

export interface AuctionAdminState extends AuctionPublicState {
  highestBidderId: string | null;
}

export interface BidRecord {
  id: string;
  playerId: string;
  userId: string;
  amount: number;
  createdAt: string;
}

export interface MyBidStatus {
  isHighestBidder: boolean;
  didIWin: boolean;
  remainingPurse: number;
  serverNow: string;
}

export interface PlayerRegistration {
  id: string;
  name: string;
  employeeId?: string | null;
  email?: string | null;
  phone?: string | null;
  role: PlayerRole;
  category?: PlayerCategory;
  tier: string;
  country: string;
  matches: number;
  runs: number;
  wickets: number;
  strikeRate: number;
  economy: number;
  photoUrl?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  source: 'self' | 'invite';
  inviteSentAt?: string | null;
  approvedPlayerId?: string | null;
  approvedAt?: string | null;
  createdAt: string;
}

export interface InvitedPlayerResult {
  name: string;
  email: string;
  registerUrl: string;
  emailStatus: 'sent' | 'failed';
  emailError?: string;
}

export interface AdminSnapshot {
  settings: AuctionSettings;
  stage: AuctionAdminState;
  players: Player[];
  profiles: Profile[];
  bids: BidRecord[];
  registrations: PlayerRegistration[];
}

export interface UserSnapshot {
  settings: AuctionSettings;
  stage: AuctionPublicState;
  activePlayer: Player | null;
  myStatus: MyBidStatus;
  myWonPlayers: Player[];
}

export interface PublicTeamSummary {
  id: string;
  teamName: string;
  teamCode: string;
  teamColor: string;
  teamLogoUrl?: string | null;
  captainName: string;
  totalPurse: number;
  remainingPurse: number;
  squadCount: number;
}

export interface PublicBroadcastSnapshot {
  settings: AuctionSettings;
  stage: AuctionPublicState;
  activePlayer: Player | null;
  counts: {
    total: number;
    available: number;
    sold: number;
    unsold: number;
  };
  teams: PublicTeamSummary[];
  players: Player[];
}

export interface RouletteOperatorSnapshot extends PublicBroadcastSnapshot {
  readiness: LobbyReadiness;
}
