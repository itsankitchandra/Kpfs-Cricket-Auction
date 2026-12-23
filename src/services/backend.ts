import { supabaseBackend } from './supabaseBackend';
import { isSupabaseConfigured } from './supabaseClient';
import { AuctionBackendAdapter } from './auctionBackend';

export const auctionBackend: AuctionBackendAdapter = supabaseBackend;

export { isSupabaseConfigured };
