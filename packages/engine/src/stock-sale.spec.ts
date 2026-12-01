import assert from "node:assert/strict";
import { test } from "node:test";
import * as wrapper from "../wrapper.js";
import { legalMoves } from "./legal.js";
import { applyMove, currentSeat } from "./moves.js";
import { normalizeOptions } from "./options.js";
import { positionAt } from "./position.js";
import { initGame } from "./setup.js";
import { maxStockSale } from "./stock-sale.js";
import { buyStepAvailable } from "./turn.js";
import { chainAt, checkInvariants, row, scenario } from "./test/helpers.js";
import type { Move } from "./types.js";

const sale: Move = { type: "sell", chain: "continental", count: 2 };
const buy: Move = { type: "buy", shares: {} };
function position(stockSale: unknown = true) {
	const state = scenario({
		board: { ...chainAt("tower", row("A", 1, 3)), ...chainAt("continental", row("E", 1, 5)) },
		hands: [["12I"], ["11I"], ["10I"]],
		shares: [{ tower: 4, continental: 5 }],
		cash: [0, 6000, 6000],
		options: { stockSale },
	});
	applyMove(state, { type: "place", tile: "12I" }, 0);
	return state;
}

test("stock sale defaults off and keeps the historical option shape", () => {
	for (const raw of [undefined, false]) {
		const { options, ignored } = normalizeOptions(3, raw === undefined ? {} : { stockSale: raw });
		assert.equal("stockSale" in options, false);
		assert.deepEqual(ignored, []);
	}
	assert.equal(normalizeOptions(3, { stockSale: true }).options.stockSale, true);
	assert.equal(
		legalMoves(position(false)).some((m) => m.type === "sell"),
		false
	);
	const old = initGame(3, {}, "before-sales");
	assert.deepEqual(wrapper.replay(old), old);
});

test("shares sell back at the current price, and the cash can be spent in the same turn", () => {
	const state = position();
	assert.equal(maxStockSale(state, "continental"), 5);
	assert.equal(maxStockSale(state, "luxor"), 0);
	applyMove(state, sale, 0);
	assert.equal(state.seats[0]!.cash, 1400);
	assert.equal(state.seats[0]!.shares.continental, 3);
	assert.equal(state.bank.continental, 22);
	assert.deepEqual(state.log.at(-1), { type: "soldStock", seat: 0, chain: "continental", count: 2, proceeds: 1400 });
	applyMove(state, { type: "sell", chain: "tower", count: 1 }, 0);
	applyMove(state, { type: "buy", shares: { continental: 2 } }, 0);
	assert.equal(state.seats[0]!.cash, 300);
	assert.equal(state.seats[0]!.shares.continental, 5);
	checkInvariants(state);
});

test("invalid sales are rejected: option off, wrong seat, inactive chain, too many, malformed", () => {
	assert.throws(() => applyMove(position(false), sale, 0));
	const state = position();
	const before = structuredClone(state);
	assert.throws(() => applyMove(state, sale, 1), /not your turn/);
	for (const bad of [
		{ type: "sell", chain: "luxor", count: 1 },
		{ type: "sell", chain: "continental", count: 6 },
		{ type: "sell", chain: "continental", count: 0 },
		{ type: "sell", chain: "continental", count: 1.5 },
		{ type: "sell", chain: "nowhere", count: 1 },
	]) {
		assert.throws(() => applyMove(state, bad as Move, 0));
	}
	assert.deepEqual(state, before);
	const placing = scenario({
		board: chainAt("tower", row("A", 1, 3)),
		hands: [["12I"]],
		shares: [{ tower: 3 }],
		options: { stockSale: true },
	});
	assert.throws(() => applyMove(placing, { type: "sell", chain: "tower", count: 1 }, 0));
});

test("the buy step is offered for sales without looking at hidden holdings", () => {
	const state = position();
	state.seats[0]!.shares = { ...state.seats[0]!.shares, tower: 0, continental: 0 };
	state.bank.tower = 25;
	state.bank.continental = 25;
	assert.equal(buyStepAvailable(state), true);
});

test("sales stay private until the turn ends, then add history and one increment", () => {
	const base = position();
	const original = structuredClone(base);
	const preview = wrapper.move(base, { type: "turn", from: base.log.length, moves: [sale] }, 0);
	assert.equal(wrapper.toSave(preview), undefined);
	assert.deepEqual(wrapper.timeIncrements(preview), [0, 0, 0]);
	assert.deepEqual(base, original);
	const saved = wrapper.move(base, { type: "turn", from: base.log.length, moves: [sale, buy] }, 0);
	assert.equal(wrapper.toSave(saved), saved);
	assert.deepEqual(wrapper.timeIncrements(saved), [1, 0, 0]);
	checkInvariants(saved);
});

test("seeded games with sales replay identically, including public stock and cash reconstruction", () => {
	const state = initGame(3, { stockSale: true }, "sale-replay");
	let sold = 0;
	for (let i = 0; i < 240 && !state.ended; i++) {
		const moves = legalMoves(state);
		const sell = moves.find((m) => m.type === "sell");
		const move =
			sell && sold < 4 && i % 5 === 0 ? sell : moves.filter((m) => m.type !== "sell" && m.type !== "announce").at(-1)!;
		if (move.type === "sell") {
			sold++;
		}
		applyMove(state, move, currentSeat(state)!);
	}
	assert.ok(sold > 0);
	assert.deepEqual(wrapper.replay(state), state);
	const publicState = positionAt(state, state.log.length);
	assert.deepEqual(publicState.bank, state.bank);
	assert.deepEqual(
		publicState.seats.map((s) => [s.cash, s.shares]),
		state.seats.map((s) => [s.cash, s.shares])
	);
	checkInvariants(state);
});
