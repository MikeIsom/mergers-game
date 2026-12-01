import assert from "node:assert/strict";
import { test } from "node:test";
import { botMove } from "./bot.js";
import { playBotTurn } from "./bot-turn.js";
import { legalMoves } from "./legal.js";
import { applyMove, currentSeat } from "./moves.js";
import { replayGame } from "./replay.js";
import { chainAt, checkInvariants, row, scenario, type Scenario } from "./test/helpers.js";
import type { GameState, Move } from "./types.js";
import { viewFor } from "./view.js";
import * as wrapper from "../wrapper.js";

const SETUPS: [number, Record<string, unknown>][] = [
	[2, { twoPlayerMode: "bank" }],
	[2, { twoPlayerMode: "fourHands", stockSwap: "unlimited" }],
	[3, { twoTiles: true, twoTilesRelaxed: true, handSize: "8" }],
	[4, { teamPlay: true, autoEnd: true, endSize: "31" }],
	[5, { limitedLog: true, sharesPerTurn: "5", stockSwap: "7" }],
	[6, { publicHoldings: true, freeMergerOrder: true, disposalOrder: "shares" }],
	[4, { holdingsVisibility: "cashAndShareCount", deadDrawsReplaced: true }],
];

function playByBots(players: number, options: Record<string, unknown>, seed: string): GameState {
	let state = wrapper.init(players, [], options, seed);
	for (let calls = 0; calls < 3000 && !state.ended; calls++) {
		state = playBotTurn(state, wrapper.currentPlayer(state)!, botMove);
	}
	return state;
}

test("bots finish games under every option, with only legal moves, and the games replay exactly", () => {
	SETUPS.forEach(([players, options], i) => {
		const state = playByBots(players, options, `bot-${i}`);
		assert.equal(state.ended, true, JSON.stringify(options));
		checkInvariants(state);
		assert.deepEqual(replayGame(state), state);
		assert.ok(state.log.some((entry) => entry.type === "bought"));
	});
});

test("moveAI plays one turn for its player and leaves other players' decisions alone", () => {
	const state = wrapper.init(3, [], {}, "bot-turn");
	const player = wrapper.currentPlayer(state)!;
	const other = (player + 1) % 3;
	const before = JSON.stringify(state);
	assert.equal(JSON.stringify(wrapper.moveAI(state, other)), before);
	const turn = state.turn;
	const after = wrapper.moveAI(state, player);
	assert.equal(after.turn, turn + 1);
	const moves = after.log.filter((entry) => entry.type === "move");
	assert.ok(moves.length >= 1);
	assert.ok(moves.every((entry) => entry.type === "move" && after.seatOwner[entry.seat] === player && !entry.auto));
});

/** The same game with opponents' hands, the draw order and private holdings rearranged. */
function disguise(state: GameState, player: number): GameState {
	const copy = structuredClone(state);
	const others = copy.seats.flatMap((_, seat) => (copy.seatOwner[seat] === player ? [] : [seat]));
	const pool = copy.pool;
	for (const seat of others) {
		const hand = copy.seats[seat]!.hand;
		copy.seats[seat]!.hand = pool.splice(0, hand.length, ...hand);
	}
	copy.pool = pool.reverse();
	copy.seed = "disguised";
	if (others.length >= 2) {
		const [a, b] = [copy.seats[others[0]!]!, copy.seats[others[1]!]!];
		[a.shares, b.shares, a.cash, b.cash] = [b.shares, a.shares, b.cash, a.cash];
	}
	return copy;
}

test("the bot's decisions never depend on information its player cannot see", () => {
	let checked = 0;
	for (const [players, options] of [
		[4, {}],
		[5, { limitedLog: true }],
		[2, { twoPlayerMode: "fourHands" }],
	] as const) {
		const state = wrapper.init(players, [], options, `bot-fair-${players}`);
		for (let i = 0; i < 4000 && !state.ended; i++) {
			const seat = currentSeat(state)!;
			const player = state.seatOwner[seat]!;
			const move: Move = botMove(viewFor(state, player), player);
			if (i % 7 === 0) {
				const hidden = disguise(state, player);
				assert.deepEqual(botMove(viewFor(hidden, player), player), move);
				checked++;
			}
			assert.ok(legalMoves(state).some((legal) => JSON.stringify(legal) === JSON.stringify(move)));
			wrapper.move(state, move, player);
		}
	}
	assert.ok(checked > 50);
});

/** Seat 0's buy after placing a loose tile, in a position with public holdings. */
function botBuy(spec: Scenario): Move {
	const state = scenario({ seats: 3, hands: [["12I"]], ...spec, options: { publicHoldings: true, ...spec.options } });
	applyMove(state, { type: "place", tile: "12I" }, 0);
	assert.equal(state.phase, "buy");
	return botMove(viewFor(state, 0), 0);
}

test("the bot buys to take a majority, or a bonus place, when it can", () => {
	const board = { ...chainAt("luxor", row("A", 1, 4)), ...chainAt("continental", row("C", 1, 6)) };
	const majority = botBuy({ board, shares: [{ luxor: 4 }, { luxor: 5, continental: 8 }, { continental: 6 }] });
	assert.ok(majority.type === "buy" && (majority.shares.luxor ?? 0) >= 2, JSON.stringify(majority));
	const minority = botBuy({
		board,
		shares: [{ luxor: 1 }, { luxor: 9, continental: 8 }, { luxor: 3, continental: 6 }],
	});
	assert.ok(minority.type === "buy" && (minority.shares.luxor ?? 0) >= 2, JSON.stringify(minority));
});

test("the bot never buys beyond 13 shares of a chain", () => {
	const move = botBuy({ board: chainAt("tower", row("A", 1, 3)), shares: [{ tower: 12 }], cash: [20000] });
	assert.ok(move.type === "buy" && (move.shares.tower ?? 0) <= 1, JSON.stringify(move));
});

test("the bot avoids a merger that mostly pays its rivals", () => {
	const board = { ...chainAt("tower", row("A", 1, 3)), ...chainAt("luxor", row("A", 5, 9)) };
	const tile = (shares: Scenario["shares"]) => {
		const state = scenario({ seats: 3, board, hands: [["4A", "12I"]], shares, options: { publicHoldings: true } });
		const move = botMove(viewFor(state, 0), 0);
		return move.type === "place" ? move.tile : move.type;
	};
	assert.equal(tile([{}, { tower: 5, luxor: 3 }, { tower: 2 }]), "12I");
	assert.equal(tile([{ tower: 5 }, { luxor: 3 }, { tower: 2 }]), "4A");
});

test("the bot swaps only shares that earn no bonus", () => {
	const board = { ...chainAt("luxor", row("A", 1, 4)), ...chainAt("continental", row("C", 1, 6)) };
	const options = { stockSwap: "unlimited" };
	// Second in Luxor: it keeps that place and buys instead of swapping it away.
	const kept = botBuy({ board, options, shares: [{ luxor: 4 }, { luxor: 5, continental: 3 }, { continental: 2 }] });
	assert.equal(kept.type, "buy", JSON.stringify(kept));
});

test("the bot trades two for one in a merger only when it pays", () => {
	const board = {
		...chainAt("tower", row("A", 1, 3)),
		...chainAt("luxor", row("A", 5, 9)),
		...chainAt("continental", row("C", 1, 12)),
	};
	const dispose = (shares: Scenario["shares"]) => {
		const state = scenario({ seats: 3, board, hands: [["4A"]], shares, options: { publicHoldings: true } });
		applyMove(state, { type: "place", tile: "4A" }, 0);
		assert.equal(state.phase, "dispose");
		return botMove(viewFor(state, 0), 0);
	};
	// The traded Luxor shares would not reach a bonus place, so it sells.
	assert.deepEqual(dispose([{ tower: 6 }, { luxor: 12, tower: 2 }, { luxor: 10 }]), {
		type: "dispose",
		sell: 6,
		trade: 0,
	});
	// Trading lifts it from nothing to a share of Luxor's minority bonus.
	assert.deepEqual(dispose([{ tower: 6 }, { luxor: 8, tower: 2 }, { luxor: 3 }]), {
		type: "dispose",
		sell: 0,
		trade: 6,
	});
});
