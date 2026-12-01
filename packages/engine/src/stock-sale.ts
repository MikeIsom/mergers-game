import { activeChains, chainSize } from "./board.js";
import type { ChainId } from "./config.js";
import { sharePrice } from "./prices.js";
import type { GameState } from "./types.js";

/** rules.md §9.2: how many shares of `chain` the active seat may sell back now (stockSale). */
export function maxStockSale(state: GameState, chain: ChainId): number {
	if (!state.options.stockSale || state.ended || state.phase !== "buy" || state.merger) {
		return 0;
	}
	if (!activeChains(state.board).includes(chain)) {
		return 0;
	}
	return Math.max(0, state.seats[state.activeSeat]!.shares[chain]);
}

/** Sells shares back to the bank at the chain's current price. */
export function sellStock(state: GameState, chain: ChainId, count: number): void {
	const seat = state.seats[state.activeSeat]!;
	const proceeds = count * sharePrice(state.options, chain, chainSize(state.board, chain));
	seat.shares[chain] -= count;
	state.bank[chain] += count;
	seat.cash += proceeds;
	state.log.push({ type: "soldStock", seat: state.activeSeat, chain, count, proceeds });
}
