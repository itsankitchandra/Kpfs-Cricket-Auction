import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Gavel } from 'lucide-react';
import { StageStatus } from '../types/auction';
import { formatCurrency } from '../utils/formatters';

interface HighestBidCenterPopProps {
  status: StageStatus;
  bidCount: number;
  currentBid: number;
  highestBidderName?: string | null;
  highestBidderTeam?: string | null;
  highestBidderColor?: string | null;
  currency: string;
}

interface PopPayload {
  key: string;
  name: string;
  team: string;
  color: string;
  amount: number;
}

export const HighestBidCenterPop: React.FC<HighestBidCenterPopProps> = ({
  status,
  bidCount,
  currentBid,
  highestBidderName,
  highestBidderTeam,
  highestBidderColor,
  currency,
}) => {
  const [activePop, setActivePop] = useState<PopPayload | null>(null);
  const lastBidCountRef = useRef<number>(bidCount);
  const lastKeyRef = useRef<string>('');
  const lastBidAtRef = useRef<number>(0);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (status !== 'live' || bidCount <= 0 || !highestBidderName) {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setActivePop(null);
      lastBidCountRef.current = bidCount;
      if (status !== 'live' || bidCount <= 0) {
        lastKeyRef.current = '';
      }
      return;
    }

    // Do not pop when Admin uses Undo (bidCount decreased or unchanged)
    if (bidCount <= lastBidCountRef.current) {
      lastBidCountRef.current = bidCount;
      return;
    }
    lastBidCountRef.current = bidCount;

    const nextKey = `${bidCount}:${currentBid}:${highestBidderName}`;
    if (nextKey === lastKeyRef.current) return;

    const now = Date.now();
    const deltaMs = lastBidAtRef.current > 0 ? now - lastBidAtRef.current : 5000;
    lastBidAtRef.current = now;
    lastKeyRef.current = nextKey;

    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    // Show Captain Name quickly in center; auto-dismiss in < 3s (2400ms normal, 950ms if rapid bidding)
    const holdMs = deltaMs < 1800 ? 950 : 2400;

    setActivePop({
      key: nextKey,
      name: highestBidderName,
      team: highestBidderTeam || 'Captain',
      color: highestBidderColor || '#0DC0E8',
      amount: currentBid,
    });

    hideTimerRef.current = window.setTimeout(() => {
      setActivePop(null);
      hideTimerRef.current = null;
    }, holdMs);
  }, [status, bidCount, currentBid, highestBidderName, highestBidderTeam, highestBidderColor]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center p-4">
      <AnimatePresence>
        {activePop && (
          <motion.div
            key={activePop.key}
            initial={{ opacity: 0, scale: 0.76, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.88, y: -8 }}
            transition={{ type: 'spring', stiffness: 760, damping: 34, duration: 0.12 }}
            data-keep-dark="true"
            className="flex items-center gap-4 rounded-3xl border-2 bg-[#070B14]/92 px-6 py-4 shadow-[0_24px_75px_rgba(0,0,0,0.68)] backdrop-blur-xl"
            style={{
              borderColor: activePop.color,
              boxShadow: `0 20px 65px -12px ${activePop.color}66`,
            }}
          >
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white shadow-lg"
              style={{ backgroundColor: activePop.color }}
            >
              <Gavel className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300">
                Highest Bid Placed
              </div>
              <div className="font-geo text-2xl sm:text-3xl font-black uppercase tracking-tight text-white leading-tight truncate">
                {activePop.name}
              </div>
              <div className="text-xs font-semibold text-slate-300 truncate">
                {activePop.team}
              </div>
            </div>
            <div className="ml-2 border-l border-white/15 pl-4 text-right">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Bid
              </div>
              <div className="font-display text-2xl sm:text-3xl font-black text-emerald-400 tabular-nums-strict">
                {formatCurrency(activePop.amount, currency)}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
