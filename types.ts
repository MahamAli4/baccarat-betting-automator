
export enum BetSide {
  PLAYER = 'PLAYER',
  BANKER = 'BANKER',
  TIE = 'TIE',
  BOTH = 'BOTH'
}

export interface UserCredential {
  id: string;
  userId: string;
  password: string;
  isActive: boolean;
}

export interface StrategyConfig {
  streakStart: number;
  betOn: BetSide;
  bettingArray: (number | null)[];
}

export interface AppConfig {
  credentials: UserCredential[];
  playTimeMinutes?: number;
  totalHandsLimit?: number;
  restoreTimeMinutes: number;
  startingBankroll: number;
  minBankrollThreshold: number;
  primary: StrategyConfig;
  secondary: StrategyConfig;
}

export interface HandRecord {
  id: string;
  timestamp: number;
  outcome: BetSide;
  playerTotal: number;
  bankerTotal: number;
  betPlaced?: {
    side: BetSide;
    amount: number;
    isPrimary: boolean;
    result: 'WIN' | 'LOSS' | 'PUSH';
    profit: number;
  };
}

export interface SessionStats {
  handsPlayed: number;
  currentBankroll: number;
  primaryProfit: number;
  primaryBets: number;
  secondaryProfit: number;
  secondaryBets: number;
  startTime: number;
  runLengthHistogram: Record<number, number>;
}
