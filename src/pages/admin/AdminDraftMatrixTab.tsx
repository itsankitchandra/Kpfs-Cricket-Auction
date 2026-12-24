import React, { useMemo } from 'react';
import { AdminSnapshot, LobbyReadiness } from '../../types/auction';
import { auctionBackend } from '../../services/backend';
import { useToast } from '../../context/ToastContext';
import { AuctionDashboardsView } from '../../components/AuctionDashboardsView';
import { useAdminPhotos } from './useAdminPhotos';

interface AdminDraftMatrixTabProps {
  snapshot: AdminSnapshot;
  readiness: LobbyReadiness;
  realtimeOnlineIds: string[];
  onRefresh: () => Promise<void>;
}

export const AdminDraftMatrixTab: React.FC<AdminDraftMatrixTabProps> = ({
  snapshot,
  readiness,
  realtimeOnlineIds,
  onRefresh,
}) => {
  const { showToast } = useToast();
  const { players, profiles, settings } = snapshot;
  const finished = useMemo(() => players.filter((p) => p.status !== 'available'), [players]);
  const boardPlayers = useAdminPhotos('players', players, finished);

  const teams = profiles
    .filter((u) => u.role === 'user')
    .map((u) => ({
      id: u.id,
      teamName: u.teamName,
      teamCode: u.teamCode,
      teamColor: u.teamColor,
      teamLogoUrl: u.teamLogoUrl,
      captainName: u.displayName,
      totalPurse: u.totalPurse,
      remainingPurse: u.remainingPurse,
      squadCount: players.filter((p) => p.status === 'sold' && p.soldToUserId === u.id).length,
    }));

  const handleReopenUnsold = async (playerIds?: string[]) => {
    await auctionBackend.reAuctionUnsold(playerIds);
    await onRefresh();
    showToast(
      playerIds?.length
        ? 'Returned player back to Roulette Pool!'
        : 'All Unsold players returned to Roulette Pool!',
      'success'
    );
  };

  return (
    <AuctionDashboardsView
      players={boardPlayers}
      teams={teams}
      currency={settings.currencyLabel}
      maxSquadSize={settings.maxSquadSize}
      readiness={readiness}
      realtimeOnlineIds={realtimeOnlineIds}
      canReopenUnsold
      onReopenUnsold={handleReopenUnsold}
    />
  );
};
