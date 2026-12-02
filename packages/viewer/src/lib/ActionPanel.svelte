<script lang="ts">
	import {
		CHAIN_IDS,
		activeChains,
		chainSize,
		currentSeat,
		merger,
		sharePrice,
		sharePurchaseLimit,
		type ChainId,
		type Move,
		type Shares,
	} from "acquire-engine";
	import ChainMark from "./ChainMark.svelte";
	import HoldingChange from "./HoldingChange.svelte";
	import PlaceConfirm from "./PlaceConfirm.svelte";
	import StockSale from "./StockSale.svelte";
	import StockSwap from "./StockSwap.svelte";
	import TurnSummary from "./TurnSummary.svelte";
	import UndoButton from "./UndoButton.svelte";
	import { mergerPreview } from "./mergerPreview";
	import {
		adjustShares,
		canBuy,
		canDispose,
		disposalPresets,
		fundingTrades,
		nextDefunctChoices,
		ofType,
	} from "./decisions";
	import { chainName } from "./format";
	import type { ViewerStore } from "./store.svelte";
	import { holdingsAfter, moveEffect } from "./turn-summary";

	let { store }: { store: ViewerStore } = $props();

	const game = $derived(store.state!);
	const moves = $derived(store.moves);
	const seat = $derived(currentSeat(game));
	const legal = (type: string) => moves.some((move) => move.type === type);
	const lang = $derived(store.lang);
	const t = $derived(lang.t);
	const money = $derived(lang.money);

	// Choices being built up before they are sent; reset whenever a new state arrives.
	let confirmAnnounce = $state(false);
	let swapOpen = $state(false);
	let saleOpen = $state(false);
	let order = $state<ChainId[]>([]);
	let survivor = $state<ChainId | undefined>();
	let sell = $state(0);
	let trade = $state(0);
	// Keeping every share must be chosen as deliberately as selling or trading.
	let chosen = $state(false);
	let shares = $state<Partial<Shares>>({});
	$effect(() => {
		void store.state;
		confirmAnnounce = false;
		order = [];
		survivor = undefined;
		sell = 0;
		trade = 0;
		chosen = false;
		shares = {};
	});

	const foundable = $derived(new Set(ofType(moves, "found").map((move) => move.chain)));
	const survivors = $derived(new Set(ofType(moves, "survivor").map((move) => move.chain)));
	const nextInOrder = $derived(new Set(nextDefunctChoices(moves, order)));
	const orderComplete = $derived(ofType(moves, "defunctOrder").some((move) => move.chains.join() === order.join()));

	const m = $derived(game.merger);
	const disposing = $derived(game.phase === "dispose" && m ? m.current! : undefined);
	const held = $derived(disposing && seat !== undefined ? game.seats[seat]!.shares[disposing] : 0);
	const afterMerger = $derived(mergerPreview(game));
	const sellPrice = $derived(disposing ? sharePrice(game.options, disposing, m!.sizes[disposing]!) : 0);
	const presets = $derived(disposalPresets(moves));
	const maxTrade = $derived(presets.trade?.trade ?? 0);
	const tradeValue = $derived((maxTrade / 2) * (afterMerger?.price ?? 0) - maxTrade * sellPrice);
	const valueChange = $derived(`${tradeValue < 0 ? "−" : "+"}${money(Math.abs(tradeValue))}`);
	const keep = $derived(held - sell - trade);
	const disposal = $derived<Move>({ type: "dispose", sell, trade });
	const disposalLegal = $derived(canDispose(moves, sell, trade));
	const disposalAfter = $derived.by(() => {
		const effect = disposing && disposalLegal ? moveEffect(game, disposal) : undefined;
		if (!effect) {
			return undefined;
		}
		const after = holdingsAfter(game, effect);
		return { ...after, shares: after.shares.filter(({ chain }) => chain === disposing || chain === m!.survivor) };
	});
	/** "Sell 3 for $1,200, trade 4 for 2 American and keep 1 Luxor" */
	const disposalLabel = $derived.by(() => {
		if (!disposing || !m) {
			return "";
		}
		const actions = [
			sell > 0 ? t("dispose.doSell", { count: sell, amount: money(sell * sellPrice) }) : "",
			trade > 0 ? t("dispose.doTrade", { give: trade, receive: trade / 2, chain: chainName(m.survivor!) }) : "",
			keep > 0 && keep === held ? t("dispose.doKeepAll", { count: keep, chain: chainName(disposing) }) : "",
			keep > 0 && keep < held ? t("dispose.doKeep", { count: keep, chain: chainName(disposing) }) : "",
		].filter(Boolean);
		const text = lang.list(actions);
		return text.charAt(0).toLocaleUpperCase(lang.locale) + text.slice(1);
	});

	const mergingChains = $derived(m ? CHAIN_IDS.filter((chain) => m.sizes[chain] !== undefined) : []);
	// The decision this phase would send, to tell the player when Undo stops at it.
	const decision = $derived.by((): Move | undefined => {
		if (game.phase === "survivor") {
			return ofType(moves, "survivor").find((move) => move.chain === survivor) ?? ofType(moves, "survivor")[0];
		}
		if (game.phase === "defunctOrder") {
			return ofType(moves, "defunctOrder")[0];
		}
		if (game.phase === "dispose") {
			return disposalLegal ? disposal : ofType(moves, "dispose")[0];
		}
		return undefined;
	});
	const lastUndo = $derived(!!decision && store.drafting && !!store.outcome(decision)?.commits);

	const buyable = $derived(activeChains(game.board));
	const buyLimit = $derived(sharePurchaseLimit(game.options));
	const price = (chain: ChainId) => sharePrice(game.options, chain, chainSize(game.board, chain));
	const cost = $derived(Object.entries(shares).reduce((sum, [chain, n]) => sum + n * price(chain as ChainId), 0));
	const total = $derived(Object.values(shares).reduce((sum, n) => sum + n, 0));
	const cash = $derived(seat === undefined ? 0 : game.seats[seat]!.cash);
	// rules.md §17.1: a Lloyd's player short of cash may pay with one chain's shares.
	const trades = $derived(cost > cash ? fundingTrades(moves, shares) : []);
	let giveChain = $state<ChainId | undefined>();
	const funding = $derived(trades.find((move) => move.give![giveChain!]) ?? trades[0]);
	const given = $derived.by(() => {
		const [chain, count] = (funding ? Object.entries(funding.give!)[0] : undefined) ?? [];
		return chain ? { chain: chain as ChainId, count: count!, value: count! * price(chain as ChainId) } : undefined;
	});
	// Lloyd's shows the bank's stock only up to the purchase limit.
	const bankShown = (chain: ChainId) =>
		game.options.edition === "lloyds" && game.bank[chain] >= buyLimit ? `${buyLimit}+` : `${game.bank[chain]}`;
	/** Why one more share of `chain` cannot be added, beyond the shared purchase limit. */
	function buyBlocked(chain: ChainId): string | undefined {
		if (total >= buyLimit || canBuy(moves, adjustShares(shares, chain, 1))) {
			return undefined;
		}
		return game.bank[chain] - (shares[chain] ?? 0) <= 0 ? t("buy.soldOut") : t("buy.cantAfford");
	}
</script>

{#if store.reviewing}
	<TurnSummary {store} />
{:else if moves.length > 0 && !store.sending}
	<section class="panel" class:disposal={game.phase === "dispose"} aria-label={t("panel.label")}>
		{#if store.canUndo}
			<UndoButton {store} />
		{/if}
		{#if legal("announce")}
			<div class="announce">
				{#if confirmAnnounce}
					<p>{t("announce.ask")}</p>
					<button type="button" class="actionable" onclick={() => store.send({ type: "announce" })}
						>{t("announce.confirm")}</button
					>
					<button type="button" class="actionable" onclick={() => (confirmAnnounce = false)}
						>{t("announce.cancel")}</button
					>
				{:else}
					<button type="button" class="actionable" onclick={() => (confirmAnnounce = true)}>{t("announce.open")}</button
					>
				{/if}
			</div>
		{/if}

		{#if game.phase === "place"}
			{#if store.selected !== undefined}
				<PlaceConfirm {store} />
			{:else if legal("place")}
				<p>{t("place.choose")}</p>
			{/if}
			{#if legal("pass")}
				<p>{t("place.none")}</p>
				<button type="button" class="actionable" onclick={() => store.send({ type: "pass" })}>{t("place.pass")}</button>
			{/if}
		{:else if game.phase === "found"}
			<p>{t("found.prompt")}</p>
			<div class="choices">
				{#each CHAIN_IDS as chain (chain)}
					<button
						type="button"
						class="choice"
						class:actionable={foundable.has(chain)}
						disabled={!foundable.has(chain)}
						onclick={() => store.send({ type: "found", chain })}><ChainMark {chain} withName /></button
					>
				{/each}
			</div>
		{:else if game.phase === "survivor" && m}
			<p>{t("survivor.prompt")}</p>
			<div class="choices">
				{#each mergingChains as chain (chain)}
					<button
						type="button"
						class="choice"
						class:actionable={survivors.has(chain)}
						class:chosen={survivor === chain}
						aria-pressed={survivors.has(chain) ? survivor === chain : undefined}
						disabled={!survivors.has(chain)}
						onclick={() => (survivor = chain)}
						><ChainMark {chain} withName /> <span class="size">{t("tiles", { count: m.sizes[chain]! })}</span></button
					>
				{/each}
			</div>
			<button
				type="button"
				class="primary"
				class:actionable={survivor !== undefined}
				disabled={survivor === undefined}
				onclick={() => survivor && store.send({ type: "survivor", chain: survivor })}
				>{survivor
					? t("survivor.confirm", {
							survivor: chainName(survivor),
							defunct: lang.list(mergingChains.filter((chain) => chain !== survivor).map(chainName)),
						})
					: t("survivor.choose")}</button
			>
			{#if lastUndo}<p class="final-note">{t("turn.finalStep")}</p>{/if}
		{:else if game.phase === "defunctOrder" && m}
			<p>
				{t(game.options.freeMergerOrder ? "order.promptFree" : "order.prompt", { survivor: chainName(m.survivor!) })}
			</p>
			<div class="choices">
				{#each CHAIN_IDS.filter((chain) => m.sizes[chain] !== undefined && chain !== m.survivor) as chain (chain)}
					{@const position = order.indexOf(chain)}
					<button
						type="button"
						class="choice"
						class:actionable={nextInOrder.has(chain)}
						disabled={!nextInOrder.has(chain)}
						onclick={() => (order = [...order, chain])}
					>
						<ChainMark {chain} withName />
						<span class="size">{t("tiles", { count: m.sizes[chain]! })}</span>
						{#if position >= 0}<span class="position">#{position + 1}</span>{/if}
					</button>
				{/each}
			</div>
			<button
				type="button"
				class:actionable={orderComplete}
				disabled={!orderComplete}
				class="primary"
				onclick={() => store.send({ type: "defunctOrder", chains: order })}
				>{orderComplete
					? t("order.confirmChains", { chains: lang.list(order.map(chainName)) })
					: t("order.confirm")}</button
			>
			<button
				type="button"
				class:actionable={order.length > 0}
				disabled={order.length === 0}
				onclick={() => (order = [])}>{t("order.reset")}</button
			>
			{#if lastUndo}<p class="final-note">{t("turn.finalStep")}</p>{/if}
		{:else if game.phase === "dispose" && disposing && m}
			<p>
				{t("dispose.takenOver", { defunct: chainName(disposing), survivor: chainName(m.survivor!) })}
				{t("dispose.holding", { count: held, chain: chainName(disposing) })}
			</p>
			{#if afterMerger}
				<p class="merger-price">
					<span class="price-label">{t("dispose.afterMerger")}</span>
					<ChainMark chain={afterMerger.chain} withName />
					<strong
						><bdi dir="ltr"
							>{#if afterMerger.price !== afterMerger.beforePrice}{money(afterMerger.beforePrice)} →
							{/if}{money(afterMerger.price)}</bdi
						></strong
					>
					<span class="size">· {t("tiles", { count: afterMerger.size })}</span>
				</p>
			{/if}
			<div class="steppers">
				<div class="disposal-row">
					<div class="label">
						<button
							type="button"
							class="preset sell-all"
							class:actionable={!!presets.sell}
							aria-pressed={presets.sell ? chosen && sell === held : undefined}
							disabled={!presets.sell}
							onclick={() => {
								sell = presets.sell!.sell;
								trade = 0;
								chosen = true;
							}}
						>
							{t("dispose.sellAll")} · <bdi dir="ltr">{money(held * sellPrice)}</bdi>
						</button>
						<small>{t("dispose.sell", { price: money(sellPrice) })}</small>
					</div>
					<div class="quantity">
						<button
							type="button"
							class:actionable={canDispose(moves, sell - 1, trade)}
							disabled={!canDispose(moves, sell - 1, trade)}
							onclick={() => {
								sell--;
								chosen = true;
							}}
							aria-label={t("dispose.sellFewer")}>−</button
						>
						<span class="value">{sell}</span>
						<button
							type="button"
							class:actionable={canDispose(moves, sell + 1, trade)}
							disabled={!canDispose(moves, sell + 1, trade)}
							onclick={() => {
								sell++;
								chosen = true;
							}}
							aria-label={t("dispose.sellMore")}>+</button
						>
						<span class="effect">+{money(sell * sellPrice)}</span>
					</div>
				</div>

				<div class="disposal-row">
					<div class="label">
						<button
							type="button"
							class="preset trade-max"
							class:actionable={!!presets.trade}
							aria-pressed={presets.trade ? chosen && sell === 0 && trade === maxTrade : undefined}
							disabled={!presets.trade}
							onclick={() => {
								sell = 0;
								trade = maxTrade;
								chosen = true;
							}}
						>
							{#if maxTrade > 0}
								{t("dispose.tradeMaximum", { give: maxTrade, receive: maxTrade / 2 })}
								<small>{t("dispose.stockValue")} <bdi dir="ltr">{valueChange}</bdi></small>
							{:else}
								{t("dispose.trade")}
							{/if}
						</button>
						<small
							>{maxTrade > 0
								? t("dispose.tradeRate", { defunct: chainName(disposing), survivor: chainName(m.survivor!) })
								: held < 2
									? t("dispose.tradeFew")
									: t("dispose.tradeNone", { chain: chainName(m.survivor!) })}</small
						>
					</div>
					<div class="quantity">
						<button
							type="button"
							class:actionable={canDispose(moves, sell, trade - 2)}
							disabled={!canDispose(moves, sell, trade - 2)}
							onclick={() => {
								trade -= 2;
								chosen = true;
							}}
							aria-label={t("dispose.tradeFewer")}>−</button
						>
						<span class="value">{trade}</span>
						<button
							type="button"
							class:actionable={canDispose(moves, sell, trade + 2)}
							disabled={!canDispose(moves, sell, trade + 2)}
							onclick={() => {
								trade += 2;
								chosen = true;
							}}
							aria-label={t("dispose.tradeMore")}>+</button
						>
						<span class="effect">{t("dispose.receive", { count: trade / 2, chain: chainName(m.survivor!) })}</span>
					</div>
				</div>

				<div class="disposal-row">
					<div class="label">
						<button
							type="button"
							class="preset keep-all actionable"
							aria-pressed={chosen && keep === held}
							onclick={() => {
								sell = 0;
								trade = 0;
								chosen = true;
							}}
							>{t("dispose.keepAll")}
							<small>{t("dispose.keepNote", { chain: chainName(disposing) })}</small></button
						>
					</div>
					<div class="quantity keep">
						<span class="value">{keep}</span>
						<span class="spacer"></span>
					</div>
				</div>
			</div>
			{#if chosen && disposalAfter}
				<HoldingChange label={t("dispose.after")} cash={disposalAfter.cash} shares={disposalAfter.shares} />
			{/if}
			<div class="confirm-row">
				<button
					type="button"
					class="primary"
					class:actionable={chosen && disposalLegal}
					disabled={!chosen || !disposalLegal}
					onclick={() => store.send(disposal)}>{chosen ? disposalLabel : t("dispose.confirm")}</button
				>
				<p class="final-note">
					{#if !chosen}<span>{t("dispose.choose")}</span>{/if}
					{#if lastUndo}<span>{t("turn.finalStep")}</span>{/if}
				</p>
			</div>
		{:else if game.phase === "buy"}
			{#if game.options.stockSwap}<StockSwap {store} bind:open={swapOpen} />{/if}
			{#if game.options.stockSale}<StockSale {store} bind:open={saleOpen} />{/if}
			<p>{t("buy.prompt", { limit: buyLimit })}</p>
			{#if buyable.length > 0}
				<table class="buy">
					<thead>
						<tr>
							<th>{t("buy.chain")}</th><th class="num">{t("buy.price")}</th><th class="num">{t("buy.bank")}</th><th
								class="num">{t("buy.buy")}</th
							>
						</tr>
					</thead>
					<tbody>
						{#each buyable as chain (chain)}
							{@const fewer = adjustShares(shares, chain, -1)}
							{@const more = adjustShares(shares, chain, 1)}
							{@const own = game.seats[seat!]!.shares[chain]}
							{@const why = buyBlocked(chain)}
							<tr>
								<td>
									<ChainMark {chain} withName />
									{#if own > 0 || shares[chain]}
										<small class="own"
											>{t("buy.owned")}
											<bdi dir="ltr"
												>{#if shares[chain]}{own}<span class="arrow">→</span>{/if}<strong
													>{own + (shares[chain] ?? 0)}</strong
												></bdi
											></small
										>
									{/if}
									{#if why}<small class="why">{why}</small>{/if}
								</td>
								<td class="num">{money(price(chain))}</td>
								<td class="num">{bankShown(chain)}</td>
								<td class="num stepper">
									<button
										type="button"
										class:actionable={canBuy(moves, fewer)}
										disabled={!canBuy(moves, fewer)}
										onclick={() => (shares = fewer)}
										aria-label={t("buy.fewer", { chain: chainName(chain) })}>−</button
									>
									<span class="value">{shares[chain] ?? 0}</span>
									<button
										type="button"
										class:actionable={canBuy(moves, more)}
										disabled={!canBuy(moves, more)}
										onclick={() => (shares = more)}
										aria-label={t("buy.more", { chain: chainName(chain) })}>+</button
									>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
			{#if trades.length > 0}
				<fieldset class="trade">
					<legend>{t("trade.title")}</legend>
					<p class="note">{t("trade.note")}</p>
					{#each trades as option (Object.keys(option.give!)[0])}
						{@const [chain, count] = Object.entries(option.give!)[0]!}
						<label
							><input
								type="radio"
								name="trade"
								checked={option === funding}
								onchange={() => (giveChain = chain as ChainId)}
							/>
							{t("trade.option", {
								count: count!,
								chain: chainName(chain as ChainId),
								value: money(count! * price(chain as ChainId)),
							})}</label
						>
					{/each}
				</fieldset>
			{/if}
			<p class="total">
				{t("buy.total", {
					count: total,
					limit: buyLimit,
					cost: money(cost),
					cash: money(cash - cost + (given?.value ?? 0)),
				})}
				{#if total >= buyLimit}<small class="why">{t("buy.limitReached", { limit: buyLimit })}</small>{/if}
			</p>
			<button type="button" class="actionable primary" onclick={() => store.send(funding ?? { type: "buy", shares })}>
				{total === 0
					? t("buy.nothing")
					: given
						? t("trade.confirm", { count: given.count, chain: chainName(given.chain), cost: money(cost) })
						: t("buy.confirm", { cost: money(cost) })}
			</button>
		{/if}
	</section>
{:else if store.sending}
	<section class="panel"><p>{t("panel.sending")}</p></section>
{/if}

<style>
	.merger-price {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px 6px;
	}
	.price-label {
		flex-basis: 100%;
		color: var(--ink-muted);
		font-size: 13px;
	}
	.merger-price strong {
		font-variant-numeric: tabular-nums;
	}

	.panel {
		background: var(--panel);
		padding: 10px 12px 12px;
		margin: 0 0 12px;
	}
	.panel.disposal {
		/* The layout already separates these controls from the hand below. */
		margin-bottom: 0;
	}
	/* Keep a merger decision within one desktop screen, even with touch-sized buttons. */
	.panel.disposal > p {
		margin-bottom: 4px;
	}
	.panel p {
		margin: 0 0 8px;
	}
	.panel button {
		margin: 4px 8px 4px 0;
		padding: 6px 12px;
		min-height: 36px;
		background: var(--page);
		color: var(--ink);
		font: inherit;
		border: none;
	}
	.panel button:disabled {
		background: transparent;
		color: var(--ink-muted);
	}
	.panel button.primary.actionable {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.announce {
		margin: 0 0 10px;
	}
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin: 0 0 6px;
	}
	.choice {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.size {
		font-size: 13px;
		color: var(--ink-muted);
	}
	.position {
		font-weight: 700;
	}
	.steppers {
		display: grid;
		gap: 4px;
		margin: 0 0 4px;
	}
	.disposal-row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
	}
	.quantity {
		display: grid;
		grid-template-columns: auto 24px auto;
		align-items: center;
		gap: 2px 4px;
	}
	.quantity .effect {
		grid-column: 1 / -1;
		text-align: end;
	}
	.quantity .spacer {
		width: 36px;
	}
	/* Keep has no stepper: its count lines up with the other counts and its note gets the room. */
	.quantity.keep {
		grid-template-columns: 24px auto;
	}
	.panel .final-note {
		margin: 4px 0 0;
		font-size: 13px;
		color: var(--ink-muted);
	}
	/* The disposal confirmation and its notes share a row where there is room. */
	.confirm-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 4px;
	}
	.confirm-row .final-note {
		flex: 1 1 180px;
		display: grid;
		margin: 0;
	}
	.panel .choice.chosen,
	.panel .preset[aria-pressed="true"] {
		box-shadow: inset 0 0 0 2.5px var(--accent);
		background: var(--panel-alt);
		font-weight: 600;
	}
	.own,
	.why {
		display: block;
		font-size: 12px;
		color: var(--ink-muted);
		font-variant-numeric: tabular-nums;
	}
	.why {
		font-style: italic;
	}
	.own .arrow {
		margin-inline: 0.25em;
	}
	.steppers .preset {
		width: 100%;
		padding: 5px 6px;
		font-size: 13px;
		text-align: start;
		overflow-wrap: anywhere;
	}
	.label > small,
	.preset small {
		display: block;
		font-size: 12px;
		color: var(--ink-muted);
	}
	.preset bdi {
		white-space: nowrap;
	}
	.label > small {
		margin-top: 2px;
	}
	.steppers button,
	.stepper button {
		width: 36px;
		padding: 0;
		margin: 0;
		font-size: 18px;
	}
	.value {
		text-align: center;
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}
	.effect {
		font-size: 13px;
		color: var(--ink-muted);
		/* "+$600" and "+2 Tower" keep their order inside right-to-left text. */
		direction: ltr;
		unicode-bidi: isolate;
	}
	.buy {
		margin: 0 0 6px;
		table-layout: fixed;
	}
	.buy th,
	.buy td {
		padding: 4px 3px;
		overflow-wrap: anywhere;
	}
	.buy th:nth-child(2) {
		width: 56px;
	}
	.buy th:nth-child(3) {
		width: 44px;
	}
	.buy th:last-child {
		width: 128px;
	}
	.buy :global(.mark) {
		/* Keep both touch targets visible on narrow phones; the chain name can wrap below its mark. */
		white-space: normal;
		flex-wrap: wrap;
	}
	.stepper {
		white-space: nowrap;
	}
	.stepper .value {
		display: inline-block;
		width: 24px;
	}
	.trade {
		display: grid;
		gap: 6px;
		margin: 8px 0;
		border: 1px solid var(--ink-muted);
		padding: 8px 10px;
	}
	.trade legend {
		font-weight: 600;
	}
	.trade .note {
		margin: 0;
		color: var(--ink-muted);
		font-size: 13px;
	}
	.trade label {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
	}
	.total {
		font-variant-numeric: tabular-nums;
	}
	/* Touch screens get 44px targets. */
	@media (pointer: coarse) {
		.panel button {
			min-height: 44px;
		}
		.steppers button,
		.stepper button,
		.quantity .spacer {
			width: 44px;
		}
	}
</style>
