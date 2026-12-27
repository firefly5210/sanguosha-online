import type { CardInstance } from '@sgs/shared';
import { nextRandom, type GameState } from './GameState.js';

export type DrawSide = 'top' | 'bottom';

/**
 * Authoritative draw & discard pile manager.
 * Supports top/bottom draws (for 许攸 寸目), putting cards on top (for 许攸 恃才),
 * peeking/revealing top cards (for 谋黄忠 烈弓 / 五谷丰登), and automatic discard reshuffling.
 */
export class CardPile {
  /** Fisher-Yates shuffle using GameState's deterministic RNG. */
  shuffle(state: GameState, cards: CardInstance[]): CardInstance[] {
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(state) * (i + 1));
      const tmp = cards[i];
      cards[i] = cards[j];
      cards[j] = tmp;
    }
    return cards;
  }

  /** Initializes drawPile with shuffled cards and clears discardPile. */
  initDeck(state: GameState, cards: CardInstance[]): void {
    state.drawPile = this.shuffle(state, [...cards]);
    state.discardPile = [];
    state.discardHistory = [];
    state.recentTableCards = [];
  }

  /** Reshuffles discardPile into drawPile if discardPile is non-empty. */
  reshuffleDiscardIntoDraw(state: GameState): boolean {
    if (state.discardPile.length === 0) return false;
    const recycled = state.discardPile.splice(0, state.discardPile.length);
    state.discardHistory = [];
    this.shuffle(state, recycled);
    state.drawPile.push(...recycled);
    return true;
  }

  /** Ensures at least `needed` cards exist in drawPile by reshuffling discardPile if necessary. */
  ensureDrawPile(state: GameState, needed: number): void {
    if (state.drawPile.length < needed && state.discardPile.length > 0) {
      this.reshuffleDiscardIntoDraw(state);
    }
  }

  /**
   * Pops `count` cards from the top (index 0) or bottom (end) of drawPile.
   * Automatically reshuffles discardPile mid-draw if drawPile runs dry.
   */
  draw(state: GameState, count: number, side: DrawSide = 'top'): CardInstance[] {
    const drawn: CardInstance[] = [];
    for (let i = 0; i < count; i++) {
      if (state.drawPile.length === 0) {
        if (!this.reshuffleDiscardIntoDraw(state)) {
          break;
        }
      }
      const card =
        side === 'bottom' ? state.drawPile.pop() : state.drawPile.shift();
      if (!card) break;
      drawn.push(card);
    }
    return drawn;
  }

  /** Places cards onto the top of drawPile (index 0). Order preserved: cards[0] becomes the very top. */
  putOnTop(state: GameState, cards: CardInstance[]): void {
    if (cards.length === 0) return;
    state.drawPile.unshift(...cards);
  }

  /** Places cards onto the bottom of drawPile. */
  putOnBottom(state: GameState, cards: CardInstance[]): void {
    if (cards.length === 0) return;
    state.drawPile.push(...cards);
  }

  /** Appends cards to discardPile (latest discarded cards are at the end). */
  putIntoDiscard(state: GameState, cards: CardInstance[]): void {
    if (cards.length === 0) return;
    state.discardPile.push(...cards);
    for (const card of cards) {
      state.discardHistory.push({
        card: { ...card },
        actionZh: '置入弃牌堆',
        roundNumber: state.roundNumber,
      });
    }
  }

  /** Removes a specific card from discardPile by ID if present. */
  takeFromDiscard(state: GameState, cardId: string): CardInstance | null {
    const idx = state.discardPile.findIndex((c) => c.id === cardId);
    if (idx === -1) return null;
    const [removed] = state.discardPile.splice(idx, 1);
    const hIdx = state.discardHistory.findIndex((e) => e.card.id === cardId);
    if (hIdx !== -1) state.discardHistory.splice(hIdx, 1);
    return removed;
  }

  /** Removes a specific card from processingCards by ID if present. */
  takeFromProcessing(state: GameState, cardId: string): CardInstance | null {
    const idx = state.processingCards.findIndex((e) => e.card.id === cardId);
    if (idx === -1) return null;
    const [removed] = state.processingCards.splice(idx, 1);
    return removed.card;
  }
}
