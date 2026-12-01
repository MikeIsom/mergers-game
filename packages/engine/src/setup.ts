import { CHAIN_IDS, MAX_PLAYERS, MIN_PLAYERS, STARTING_CASH, type ChainId } from "./config.js";
import { handSize, normalizeOptions, seatOwners, type GameOptions } from "./options.js";
import { shuffle } from "./prng.js";
import { DEALT_1962, editionOf, gridFor, shareTotals } from "./rules.js";
import { allTiles, tileColumn, tileRow, type Tile } from "./tiles.js";
import { drawTile, startTurn } from "./turn.js";
import type { GameState, Shares } from "./types.js";

function sharesOf(count: number): Shares {
	return Object.fromEntries(CHAIN_IDS.map((chain) => [chain, count])) as Shares;
}

/**
 * Creates a game for `players` real players; fourHands gives each of them two seats. Replay
 * passes the init log's `recorded` options to keep the rules the game was created with.
 */
export function initGame(
	players: number,
	rawOptions: Record<string, unknown>,
	seed: string,
	recorded?: Partial<GameOptions>
): GameState {
	if (!Number.isInteger(players) || players < MIN_PLAYERS || players > MAX_PLAYERS) {
		throw new Error(`Acquire needs ${MIN_PLAYERS} to ${MAX_PLAYERS} players`);
	}
	const { options, ignored } = normalizeOptions(players, rawOptions, recorded);
	const seatOwner = seatOwners(players, options);
	const seats = seatOwner.length;
	const state: GameState = {
		seed,
		rngCounter: 0,
		options,
		players,
		seatOwner,
		seats: Array.from({ length: seats }, (_, seat) => ({
			name: `Player ${seat + 1}`,
			cash: STARTING_CASH,
			shares: sharesOf(0),
			hand: [],
			dropped: false,
		})),
		board: allTiles(gridFor(options)).map(() => null),
		pool: [],
		removed: [],
		bank: shareTotals(options),
		activeSeat: 0,
		phase: "place",
		pendingTile: null,
		merger: null,
		bankTiles: [],
		endAnnounced: null,
		placedThisTurn: false,
		turnsWithoutPlacement: 0,
		turn: 0,
		log: [{ type: "init", players, seats, options: { ...options }, rawOptions: structuredClone(rawOptions) }],
		ended: false,
	};
	for (const entry of ignored) {
		state.log.push({ type: "optionIgnored", ...entry });
	}
	const grid = gridFor(options);
	state.pool = shuffle(state, allTiles(grid));

	// rules.md §3.2-3.3: one tile each, placed as loose tiles; the lowest tile goes first.
	// §17: Lloyd's shuffles them back into the pool; 1962 keeps them in hand and the earliest
	// letter goes first (then the lowest number).
	const edition = editionOf(options);
	const orderTiles = state.seats.map(() => drawTile(state)!);
	const rank = (tile: Tile) => (edition === "1962" ? tileRow(tile, grid) * 100 + tileColumn(tile, grid) : tile);
	const ranks = orderTiles.map(rank);
	const first = ranks.indexOf(Math.min(...ranks));
	if (edition === "lloyds") {
		state.pool = shuffle(state, [...state.pool, ...orderTiles]);
	} else if (edition === "1962") {
		orderTiles.forEach((tile, seat) => state.seats[seat]!.hand.push(tile));
	} else {
		for (const tile of orderTiles) {
			state.board[tile] = "loose";
		}
	}
	state.log.push({ type: "turnOrder", tiles: orderTiles, first });

	for (const seat of state.seats) {
		while (seat.hand.length < handSize(options)) {
			seat.hand.push(drawTile(state)!);
		}
	}

	if (edition === "1962") {
		dealStock(state);
	}

	state.activeSeat = first;
	startTurn(state);
	return state;
}

/**
 * rules.md §17.3: the 1962 stock broker shuffles 60 certificates and deals them out evenly.
 * The deal is secret like any holding, so its log entry is masked in players' views.
 */
function dealStock(state: GameState): void {
	const deck = shuffle(
		state,
		CHAIN_IDS.flatMap((chain) => Array.from({ length: DEALT_1962[chain] }, (): ChainId => chain))
	);
	deck.forEach((chain, i) => {
		const seat = state.seats[i % state.seats.length]!;
		seat.shares[chain] += 1;
		state.bank[chain] -= 1;
	});
	state.log.push({ type: "dealt", shares: state.seats.map((seat) => ({ ...seat.shares })), bank: { ...state.bank } });
}
