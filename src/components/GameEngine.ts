/** Re-export so the UI layer has a GameEngine module alongside the components; the logic lives in src/engine. */
export { GameEngine } from '../engine/GameEngine';
export { RandomNumberGenerator } from '../engine/RandomNumberGenerator';
export * as PayoutCalculator from '../engine/PayoutCalculator';
export { VirtualWallet } from '../engine/VirtualWallet';
