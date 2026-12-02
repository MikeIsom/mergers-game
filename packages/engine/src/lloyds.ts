import { activeChains, chainSize } from "./board.js";
import { CHAIN_IDS, type ChainId } from "./config.js";
import { sharePrice } from "./prices.js";
import type { GameState, Shares } from "./types.js";

/** Cash for a purchase at the current prices. */
export function purchaseCost(state: GameState, shares: Partial<Shares>): number {
	return CHAIN_IDS.reduce((sum, chain) => {
		const count = shares[chain] ?? 0;
		return count > 0 ? sum + count * sharePrice(state.options, chain, chainSize(state.board, chain)) : sum;
	}, 0);
}

/**
 * rules.md §17.1: the Lloyd's funding trade. A seat that cannot afford `shares` may pay part of
 * the price in stock of one other active chain, giving only as many shares as the shortfall
 * needs (any change is paid in cash, so it is always less than one given share). Returns that
 * number of shares, or undefined when the trade is not allowed.
 */
export function fundingShares(
	state: GameState,
	seat: number,
	shares: Partial<Shares>,
	give: ChainId
): number | undefined {
	if (state.options.edition !== "lloyds" || (shares[give] ?? 0) > 0 || !activeChains(state.board).includes(give)) {
		return undefined;
	}
	const shortfall = purchaseCost(state, shares) - state.seats[seat]!.cash;
	if (shortfall <= 0) {
		return undefined;
	}
	const count = Math.ceil(shortfall / sharePrice(state.options, give, chainSize(state.board, give)));
	return count <= state.seats[seat]!.shares[give] ? count : undefined;
}
