
import { BetSide, AppConfig } from './types';

export const DEFAULT_CONFIG: AppConfig = {
  credentials: [
    { id: '1', userId: '', password: '', isActive: true }
  ],
  playTimeMinutes: 60,
  restoreTimeMinutes: 30,
  startingBankroll: 1000,
  minBankrollThreshold: 5,
  primary: {
    streakStart: 4,
    betOn: BetSide.BOTH,
    bettingArray: [5, 15, 30, 75, null, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10]
  },
  secondary: {
    streakStart: 2,
    betOn: BetSide.PLAYER,
    bettingArray: [2, 4, 8, 16, null]
  }
};

export const SITES = {
  HOME: 'https://www.betonline.ag/',
  LIVE_CASINO: 'https://www.betonline.ag/casino/games/live-casino'
};
