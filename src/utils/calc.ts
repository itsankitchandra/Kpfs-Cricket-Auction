export type PlayerCategory = 'Boys' | 'Girls';

export interface CategoryConfig {
  slots: number;
  basePrice: number;
}

export interface BudgetConfig {
  teamBudget: number;
  squadSize: number;
  categories: Record<PlayerCategory, CategoryConfig>;
}

export const CATEGORIES: readonly PlayerCategory[] = ['Boys', 'Girls'] as const;

export const DEFAULT_BUDGET_CONFIG: BudgetConfig = {
  teamBudget: 300000,
  squadSize: 11,
  categories: {
    Boys: { slots: 7, basePrice: 5000 },
    Girls: { slots: 4, basePrice: 2500 },
  },
};

export interface Team {
  id: string;
  name: string;
  budget: number;
}

export interface Purchase {
  sr: number;
  teamId: string;
  type: PlayerCategory;
  playerName: string;
  price: number;
}

export interface PurchaseInput {
  type: PlayerCategory;
  playerName: string;
  price: number;
}

export interface CategorySummary {
  category: PlayerCategory;
  slots: number;
  basePrice: number;
  initialReserve: number;
  boughtCount: number;
  releasedReserve: number;
  remainingReserve: number;
  isFull: boolean;
  maxBidNextPlayer: number;
}

export interface TeamBudgetSummary {
  teamId: string;
  teamName: string;
  teamBudget: number;
  squadSize: number;
  totalBought: number;
  usedAmount: number;
  requiredReserve: number;
  balance: number;
  boughtCount: Record<PlayerCategory, number>;
  initialReserve: Record<PlayerCategory, number>;
  releasedReserve: Record<PlayerCategory, number>;
  remainingReserve: Record<PlayerCategory, number>;
  maxBidNextPlayer: Record<PlayerCategory, number>;
  categories: Record<PlayerCategory, CategorySummary>;
  isSquadComplete: boolean;
  hasNegativeBalance: boolean;
  violations: string[];
}

export interface PurchaseValidationResult {
  valid: boolean;
  error?: string;
  allowedRange?: { min: number; max: number };
}

export type PurchaseMutationResult =
  | {
      ok: true;
      purchase?: Purchase;
      purchases: Purchase[];
      summary: TeamBudgetSummary;
    }
  | {
      ok: false;
      error: string;
      allowedRange?: { min: number; max: number };
    };

export function createBudgetConfig(partial?: {
  teamBudget?: number;
  squadSize?: number;
  categories?: Partial<Record<PlayerCategory, Partial<CategoryConfig>>>;
}): BudgetConfig {
  const boysSlots = Math.max(
    0,
    Math.floor(partial?.categories?.Boys?.slots ?? DEFAULT_BUDGET_CONFIG.categories.Boys.slots)
  );
  const boysBase = Math.max(
    0,
    Number(partial?.categories?.Boys?.basePrice ?? DEFAULT_BUDGET_CONFIG.categories.Boys.basePrice)
  );
  const girlsSlots = Math.max(
    0,
    Math.floor(partial?.categories?.Girls?.slots ?? DEFAULT_BUDGET_CONFIG.categories.Girls.slots)
  );
  const girlsBase = Math.max(
    0,
    Number(partial?.categories?.Girls?.basePrice ?? DEFAULT_BUDGET_CONFIG.categories.Girls.basePrice)
  );
  const teamBudget = Math.max(
    0,
    Number(partial?.teamBudget ?? DEFAULT_BUDGET_CONFIG.teamBudget)
  );
  const derivedSquadSize = boysSlots + girlsSlots;
  const squadSize =
    partial?.squadSize !== undefined
      ? Math.max(0, Math.floor(partial.squadSize))
      : derivedSquadSize;

  return {
    teamBudget,
    squadSize,
    categories: {
      Boys: { slots: boysSlots, basePrice: boysBase },
      Girls: { slots: girlsSlots, basePrice: girlsBase },
    },
  };
}

export function formatINR(amount: number): string {
  const rounded = Math.round(amount);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}₹${Math.abs(rounded).toLocaleString('en-IN')}`;
}

export function getTeamPurchases(teamId: string, purchases: Purchase[]): Purchase[] {
  return purchases.filter((p) => p.teamId === teamId);
}

export function getNextSr(teamPurchases: Purchase[]): number {
  let maxSr = 0;
  for (const p of teamPurchases) {
    if (p.sr > maxSr) maxSr = p.sr;
  }
  return maxSr + 1;
}

export function calculateTeamBudget(
  team: Team,
  allPurchases: Purchase[],
  config: BudgetConfig = DEFAULT_BUDGET_CONFIG
): TeamBudgetSummary {
  const teamPurchases = getTeamPurchases(team.id, allPurchases);
  const teamBudget = Number.isFinite(team.budget) ? team.budget : config.teamBudget;

  const boughtCount: Record<PlayerCategory, number> = { Boys: 0, Girls: 0 };
  let usedAmount = 0;

  for (const purchase of teamPurchases) {
    if (purchase.type === 'Boys' || purchase.type === 'Girls') {
      boughtCount[purchase.type] += 1;
    }
    usedAmount += Number(purchase.price) || 0;
  }

  const totalBought = boughtCount.Boys + boughtCount.Girls;

  const initialReserve: Record<PlayerCategory, number> = {
    Boys: config.categories.Boys.slots * config.categories.Boys.basePrice,
    Girls: config.categories.Girls.slots * config.categories.Girls.basePrice,
  };

  const releasedReserve: Record<PlayerCategory, number> = {
    Boys: boughtCount.Boys * config.categories.Boys.basePrice,
    Girls: boughtCount.Girls * config.categories.Girls.basePrice,
  };

  const remainingReserve: Record<PlayerCategory, number> = {
    Boys: Math.max(0, initialReserve.Boys - releasedReserve.Boys),
    Girls: Math.max(0, initialReserve.Girls - releasedReserve.Girls),
  };

  const requiredReserve = remainingReserve.Boys + remainingReserve.Girls;
  const balance = teamBudget - usedAmount - requiredReserve;

  const squadFull = totalBought >= config.squadSize;

  const maxBidForCategory = (cat: PlayerCategory): number => {
    const slots = config.categories[cat].slots;
    if (squadFull || boughtCount[cat] >= slots) {
      return 0;
    }
    return Math.max(0, balance + config.categories[cat].basePrice);
  };

  const maxBidNextPlayer: Record<PlayerCategory, number> = {
    Boys: maxBidForCategory('Boys'),
    Girls: maxBidForCategory('Girls'),
  };

  const categories: Record<PlayerCategory, CategorySummary> = {
    Boys: {
      category: 'Boys',
      slots: config.categories.Boys.slots,
      basePrice: config.categories.Boys.basePrice,
      initialReserve: initialReserve.Boys,
      boughtCount: boughtCount.Boys,
      releasedReserve: releasedReserve.Boys,
      remainingReserve: remainingReserve.Boys,
      isFull: squadFull || boughtCount.Boys >= config.categories.Boys.slots,
      maxBidNextPlayer: maxBidNextPlayer.Boys,
    },
    Girls: {
      category: 'Girls',
      slots: config.categories.Girls.slots,
      basePrice: config.categories.Girls.basePrice,
      initialReserve: initialReserve.Girls,
      boughtCount: boughtCount.Girls,
      releasedReserve: releasedReserve.Girls,
      remainingReserve: remainingReserve.Girls,
      isFull: squadFull || boughtCount.Girls >= config.categories.Girls.slots,
      maxBidNextPlayer: maxBidNextPlayer.Girls,
    },
  };

  const violations: string[] = [];
  if (balance < 0) {
    violations.push(
      `Negative balance (${formatINR(balance)}): purchases exceed budget after reserving ${formatINR(requiredReserve)} for unfilled slots.`
    );
  }
  if (boughtCount.Boys > config.categories.Boys.slots) {
    violations.push(
      `Boys count (${boughtCount.Boys}) exceeds configured limit of ${config.categories.Boys.slots}.`
    );
  }
  if (boughtCount.Girls > config.categories.Girls.slots) {
    violations.push(
      `Girls count (${boughtCount.Girls}) exceeds configured limit of ${config.categories.Girls.slots}.`
    );
  }
  if (totalBought > config.squadSize) {
    violations.push(
      `Total players (${totalBought}) exceeds squad size limit of ${config.squadSize}.`
    );
  }

  const seenNames = new Set<string>();
  for (const p of teamPurchases) {
    const base = config.categories[p.type].basePrice;
    if (!Number.isFinite(p.price) || p.price <= 0) {
      violations.push(`Row #${p.sr} (${p.playerName || 'Unnamed'}): price must be positive.`);
    } else if (p.price < base) {
      violations.push(
        `Row #${p.sr} (${p.playerName}): price ${formatINR(p.price)} is below ${p.type} base price (${formatINR(base)}).`
      );
    }
    const normalized = p.playerName.trim().toLowerCase();
    if (!normalized) {
      violations.push(`Row #${p.sr}: player name is required.`);
    } else if (seenNames.has(normalized)) {
      violations.push(`Duplicate player name "${p.playerName.trim()}" in team "${team.name}".`);
    } else {
      seenNames.add(normalized);
    }
  }

  const isSquadComplete =
    boughtCount.Boys === config.categories.Boys.slots &&
    boughtCount.Girls === config.categories.Girls.slots &&
    totalBought === config.squadSize &&
    balance >= 0 &&
    violations.length === 0;

  return {
    teamId: team.id,
    teamName: team.name,
    teamBudget,
    squadSize: config.squadSize,
    totalBought,
    usedAmount,
    requiredReserve,
    balance,
    boughtCount,
    initialReserve,
    releasedReserve,
    remainingReserve,
    maxBidNextPlayer,
    categories,
    isSquadComplete,
    hasNegativeBalance: balance < 0,
    violations,
  };
}

export function validatePurchaseInput(params: {
  team: Team;
  allPurchases: Purchase[];
  input: PurchaseInput;
  config?: BudgetConfig;
  excludeSr?: number;
}): PurchaseValidationResult {
  const { team, allPurchases, input, config = DEFAULT_BUDGET_CONFIG, excludeSr } = params;

  const teamPurchases = getTeamPurchases(team.id, allPurchases).filter((p) =>
    excludeSr !== undefined ? p.sr !== excludeSr : true
  );

  const summary = calculateTeamBudget(team, teamPurchases, config);
  const category = input.type;

  if (category !== 'Boys' && category !== 'Girls') {
    return { valid: false, error: 'Category type must be "Boys" or "Girls".' };
  }

  const trimmedName = input.playerName.trim();
  if (!trimmedName) {
    return { valid: false, error: 'Player name is required.' };
  }

  const duplicate = teamPurchases.find(
    (p) => p.playerName.trim().toLowerCase() === trimmedName.toLowerCase()
  );
  if (duplicate) {
    return {
      valid: false,
      error: `Player "${trimmedName}" is already in ${team.name}'s purchase list.`,
    };
  }

  if (summary.totalBought >= config.squadSize) {
    return {
      valid: false,
      error: `Squad limit reached (${summary.totalBought}/${config.squadSize} players). Cannot add another player.`,
    };
  }

  const catConfig = config.categories[category];
  if (summary.boughtCount[category] >= catConfig.slots) {
    return {
      valid: false,
      error: `${category} slots are full (${summary.boughtCount[category]}/${catConfig.slots}). Cannot add another ${
        category === 'Boys' ? 'Boy' : 'Girl'
      }.`,
    };
  }

  if (!Number.isFinite(input.price) || input.price <= 0) {
    const minAllowed = catConfig.basePrice;
    const maxAllowed = summary.maxBidNextPlayer[category];
    return {
      valid: false,
      error: `Price must be a positive number. Allowed range: ${formatINR(minAllowed)} to ${formatINR(maxAllowed)}.`,
      allowedRange: { min: minAllowed, max: maxAllowed },
    };
  }

  const minAllowed = catConfig.basePrice;
  const maxAllowed = summary.maxBidNextPlayer[category];

  if (maxAllowed < minAllowed) {
    return {
      valid: false,
      error: `Insufficient budget to add a ${category} player at base price (${formatINR(
        minAllowed
      )}). Max affordable is ${formatINR(maxAllowed)}.`,
      allowedRange: { min: minAllowed, max: maxAllowed },
    };
  }

  if (input.price < minAllowed) {
    return {
      valid: false,
      error: `Price ${formatINR(input.price)} is below ${category} base price (${formatINR(
        minAllowed
      )}). Allowed range: ${formatINR(minAllowed)} to ${formatINR(maxAllowed)}.`,
      allowedRange: { min: minAllowed, max: maxAllowed },
    };
  }

  if (input.price > maxAllowed) {
    return {
      valid: false,
      error: `Price ${formatINR(input.price)} exceeds max allowed bid (${formatINR(
        maxAllowed
      )}) and would make balance negative. Allowed range: ${formatINR(minAllowed)} to ${formatINR(maxAllowed)}.`,
      allowedRange: { min: minAllowed, max: maxAllowed },
    };
  }

  return {
    valid: true,
    allowedRange: { min: minAllowed, max: maxAllowed },
  };
}

export function addPurchase(
  team: Team,
  allPurchases: Purchase[],
  input: PurchaseInput,
  config: BudgetConfig = DEFAULT_BUDGET_CONFIG
): PurchaseMutationResult {
  const check = validatePurchaseInput({ team, allPurchases, input, config });
  if (!check.valid) {
    return {
      ok: false,
      error: check.error ?? 'Invalid purchase.',
      allowedRange: check.allowedRange,
    };
  }

  const teamPurchases = getTeamPurchases(team.id, allPurchases);
  const newPurchase: Purchase = {
    sr: getNextSr(teamPurchases),
    teamId: team.id,
    type: input.type,
    playerName: input.playerName.trim(),
    price: input.price,
  };

  const nextPurchases = [...allPurchases, newPurchase];
  return {
    ok: true,
    purchase: newPurchase,
    purchases: nextPurchases,
    summary: calculateTeamBudget(team, nextPurchases, config),
  };
}

export function editPurchase(
  team: Team,
  allPurchases: Purchase[],
  sr: number,
  updates: PurchaseInput,
  config: BudgetConfig = DEFAULT_BUDGET_CONFIG
): PurchaseMutationResult {
  const existing = allPurchases.find((p) => p.teamId === team.id && p.sr === sr);
  if (!existing) {
    return { ok: false, error: `Purchase #${sr} not found for team "${team.name}".` };
  }

  const check = validatePurchaseInput({
    team,
    allPurchases,
    input: updates,
    config,
    excludeSr: sr,
  });
  if (!check.valid) {
    return {
      ok: false,
      error: check.error ?? 'Invalid purchase update.',
      allowedRange: check.allowedRange,
    };
  }

  const nextPurchases = allPurchases.map((p) =>
    p.teamId === team.id && p.sr === sr
      ? {
          ...p,
          type: updates.type,
          playerName: updates.playerName.trim(),
          price: updates.price,
        }
      : p
  );

  return {
    ok: true,
    purchases: nextPurchases,
    summary: calculateTeamBudget(team, nextPurchases, config),
  };
}

export function deletePurchase(
  team: Team,
  allPurchases: Purchase[],
  sr: number,
  config: BudgetConfig = DEFAULT_BUDGET_CONFIG
): { purchases: Purchase[]; summary: TeamBudgetSummary } {
  const nextPurchases = allPurchases.filter((p) => !(p.teamId === team.id && p.sr === sr));
  return {
    purchases: nextPurchases,
    summary: calculateTeamBudget(team, nextPurchases, config),
  };
}
