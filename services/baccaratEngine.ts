
import { BetSide, StrategyConfig, HandRecord, SessionStats } from '../types';

export class BaccaratEngine {
  private streakSide: BetSide | null = null;
  private streakCount: number = 0;
  
  // Tracking primary sequence
  private primaryInSequence: boolean = false;
  private primaryStep: number = 0;
  private primaryBetSide: BetSide | null = null;

  // Tracking secondary sequence
  private secondaryInSequence: boolean = false;
  private secondaryStep: number = 0;
  private secondaryBetSide: BetSide | null = null;

  constructor() {}

  public resetStreak() {
    this.streakSide = null;
    this.streakCount = 0;
    this.primaryInSequence = false;
    this.secondaryInSequence = false;
    this.primaryStep = 0;
    this.secondaryStep = 0;
  }

  public updateStreak(outcome: BetSide) {
    if (outcome === BetSide.TIE) return; // Ties do not count for streaks per rules

    if (this.streakSide === outcome) {
      this.streakCount++;
    } else {
      this.streakSide = outcome;
      this.streakCount = 1;
    }
  }

  public getDecision(
    primaryCfg: StrategyConfig, 
    secondaryCfg: StrategyConfig, 
    currentBankroll: number
  ) {
    // 1. Check Primary Strategy first
    let primaryDecision = this.calculateDecision(
      'primary', 
      primaryCfg, 
      this.primaryInSequence, 
      this.primaryStep, 
      this.primaryBetSide
    );

    if (primaryDecision) {
      // If primary is active, secondary is subservient and ignored
      this.secondaryInSequence = false;
      this.secondaryStep = 0;
      return { ...primaryDecision, isPrimary: true };
    }

    // 2. Check Secondary Strategy if Primary is not betting
    let secondaryDecision = this.calculateDecision(
      'secondary', 
      secondaryCfg, 
      this.secondaryInSequence, 
      this.secondaryStep, 
      this.secondaryBetSide
    );

    if (secondaryDecision) {
      return { ...secondaryDecision, isPrimary: false };
    }

    return null;
  }

  private calculateDecision(
    type: 'primary' | 'secondary',
    cfg: StrategyConfig,
    inSeq: boolean,
    step: number,
    betSide: BetSide | null
  ) {
    const isPrimary = type === 'primary';
    let currentInSeq = inSeq;
    let currentStep = step;
    let currentBetSide = betSide;

    // Trigger check
    if (!currentInSeq) {
      const matchSide = (cfg.betOn === BetSide.BOTH) || (this.streakSide === cfg.betOn);
      if (this.streakSide && matchSide && this.streakCount >= cfg.streakStart) {
        currentInSeq = true;
        currentStep = 0;
        // Betting opposite of streak side per "OppositeAfterStreakSequence" logic from Python
        currentBetSide = this.streakSide === BetSide.PLAYER ? BetSide.BANKER : BetSide.PLAYER;
      } else {
        return null;
      }
    }

    // Amount check
    if (currentStep >= cfg.bettingArray.length) {
      this.resetSequence(type);
      return null;
    }

    const amt = cfg.bettingArray[currentStep];
    if (amt === null || amt <= 0) {
      this.resetSequence(type);
      return null;
    }

    // Persist local sequence state back to class
    if (isPrimary) {
      this.primaryInSequence = currentInSeq;
      this.primaryStep = currentStep;
      this.primaryBetSide = currentBetSide;
    } else {
      this.secondaryInSequence = currentInSeq;
      this.secondaryStep = currentStep;
      this.secondaryBetSide = currentBetSide;
    }

    return { side: currentBetSide!, amount: amt };
  }

  public handleResult(isPrimary: boolean, won: boolean, push: boolean) {
    if (push) return;

    if (isPrimary) {
      if (won) {
        this.resetSequence('primary');
      } else {
        this.primaryStep++;
      }
    } else {
      if (won) {
        this.resetSequence('secondary');
      } else {
        this.secondaryStep++;
      }
    }
  }

  private resetSequence(type: 'primary' | 'secondary') {
    if (type === 'primary') {
      this.primaryInSequence = false;
      this.primaryStep = 0;
      this.primaryBetSide = null;
    } else {
      this.secondaryInSequence = false;
      this.secondaryStep = 0;
      this.secondaryBetSide = null;
    }
  }
}
