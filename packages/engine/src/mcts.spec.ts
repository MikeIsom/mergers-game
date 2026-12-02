import assert from "node:assert/strict";
import { test } from "node:test";
import { playBotTurn } from "./bot-turn.js";
import { legalMoves } from "./legal.js";
import { replayGame } from "./replay.js";
import { checkInvariants } from "./test/helpers.js";
import { mctsMove } from "./mcts.js";
import { currentSeat } from "./moves.js";
import type { GameState } from "./types.js";
import { viewFor } from "./view.js";
import * as wrapper from "../wrapper.js";

const FAST = { samples: 2, candidates: 3 };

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

test("the search bot plays legal, repeatable moves that never depend on hidden information", () => {
	let checked = 0;
	for (const [players, options] of [
		[3, {}],
		[4, { limitedLog: true, stockSwap: "3" }],
		[2, { twoPlayerMode: "fourHands" }],
	] as const) {
		const state = wrapper.init(players, [], options, `mcts-${players}`);
		for (let i = 0; i < 60 && !state.ended; i++) {
			const seat = currentSeat(state)!;
			const player = state.seatOwner[seat]!;
			const move = mctsMove(viewFor(state, player), player, FAST);
			assert.ok(legalMoves(state).some((legal) => JSON.stringify(legal) === JSON.stringify(move)));
			if (i % 6 === 0) {
				assert.deepEqual(mctsMove(viewFor(state, player), player, FAST), move);
				assert.deepEqual(mctsMove(viewFor(disguise(state, player), player), player, FAST), move);
				checked++;
			}
			wrapper.move(state, move, player);
		}
	}
	assert.ok(checked >= 25);
});

test("search bots finish two-player bank and two-tile games, which replay exactly", () => {
	for (const [players, options] of [
		[2, {}],
		[3, { twoTiles: true, twoTilesRelaxed: true }],
	] as const) {
		let state = wrapper.init(players, [], options, `mcts-game-${players}`);
		for (let calls = 0; calls < 3000 && !state.ended; calls++) {
			state = playBotTurn(state, wrapper.currentPlayer(state)!, (view, player) => mctsMove(view, player, FAST));
		}
		assert.equal(state.ended, true);
		checkInvariants(state);
		assert.deepEqual(replayGame(state), state);
	}
});

test("the search bot plays legal moves under every edition and board size", () => {
	for (const [players, options] of [
		[4, { edition: "2016" }],
		[3, { edition: "1962" }],
		[3, { edition: "lloyds" }],
		[4, { boardSize: "large" }],
	] as const) {
		let state = wrapper.init(players, [], options, `search-${options.edition ?? options.boardSize}`);
		for (let turn = 0; turn < 24 && !state.ended; turn++) {
			const seat = currentSeat(state)!;
			const player = state.seatOwner[seat]!;
			const move = mctsMove(viewFor(state, player), player, FAST);
			assert.ok(
				legalMoves(state).some((legal) => JSON.stringify(legal) === JSON.stringify(move)),
				`${JSON.stringify(options)}: ${JSON.stringify(move)}`
			);
			state = wrapper.move(state, move, player);
		}
		checkInvariants(state);
	}
});
