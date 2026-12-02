<script lang="ts">
	import { activeChains, chainSize, sharePrice, type ChainId } from "acquire-engine";
	import ChainMark from "./ChainMark.svelte";
	import HoldingChange from "./HoldingChange.svelte";
	import { ofType } from "./decisions";
	import { chainName } from "./format";
	import type { ViewerStore } from "./store.svelte";
	import { holdingsAfter, moveEffect } from "./turn-summary";

	let { store, open = $bindable(false) }: { store: ViewerStore; open?: boolean } = $props();
	const game = $derived(store.state!);
	const t = $derived(store.lang.t);
	const money = $derived(store.lang.money);
	const choices = $derived(ofType(store.moves, "sell"));
	const held = $derived(game.seats[game.activeSeat]!.shares);
	const sellable = $derived(activeChains(game.board).filter((chain) => choices.some((move) => move.chain === chain)));
	let chain = $state<ChainId>("tower");
	let count = $state(1);
	$effect(() => {
		void store.state;
		chain = choices[0]?.chain ?? chain;
		count = 1;
	});
	const max = $derived(choices.filter((move) => move.chain === chain).at(-1)?.count ?? 0);
	const selected = $derived(choices.find((move) => move.chain === chain && move.count === count));
	const priceOf = (id: ChainId) => sharePrice(game.options, id, chainSize(game.board, id));
	const value = $derived(selected ? money(selected.count * priceOf(chain)) : "");
	const after = $derived.by(() => {
		const effect = selected && moveEffect(game, selected);
		return effect ? holdingsAfter(game, effect) : undefined;
	});
</script>

<details class="stock-sale" bind:open>
	<summary><span aria-hidden="true">$</span> {t("sale.title")}</summary>
	<p class="note">{t("sale.note")}</p>
	{#if sellable.length}
		<label
			>{t("sale.chain")}
			<select bind:value={chain} aria-label={t("sale.chain")} onchange={() => (count = 1)}>
				{#each sellable as id (id)}
					<option value={id}
						>{t("sale.option", { chain: chainName(id), count: held[id], price: money(priceOf(id)) })}</option
					>
				{/each}
			</select>
		</label>
		<div class="controls">
			<span class="count-label">{t("sale.count")}</span>
			<div class="stepper">
				<button
					type="button"
					class:actionable={count > 1}
					disabled={count <= 1}
					onclick={() => count--}
					aria-label={t("sale.fewer")}>−</button
				>
				<span class="value">{count}</span>
				<button
					type="button"
					class:actionable={count < max}
					disabled={count >= max}
					onclick={() => count++}
					aria-label={t("sale.more")}>+</button
				>
			</div>
			<small>{t("sale.max", { count: max })}</small>
		</div>
		{#if selected}
			<p class="detail" aria-live="polite">
				<ChainMark {chain} small />
				{t("sale.detail", { count: selected.count, chain: chainName(chain), value })}
			</p>
			{#if after}
				<HoldingChange label={t("sale.after")} cash={after.cash} shares={after.shares} onlyChanged />
			{/if}
		{/if}
		<button
			type="button"
			class="confirm"
			class:actionable={!!selected}
			disabled={!selected}
			onclick={() => selected && store.send(selected)}
			>{selected
				? t("sale.confirmExact", { count: selected.count, chain: chainName(chain), value })
				: t("sale.confirm")}</button
		>
	{:else}
		<p class="why">{t("sale.none")}</p>
	{/if}
</details>

<style>
	.stock-sale {
		border-bottom: 1px solid var(--ink-muted);
		padding-bottom: 10px;
		margin-bottom: 12px;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
		min-height: 32px;
	}
	small,
	.note,
	.why {
		color: var(--ink-muted);
		font-size: 13px;
		font-weight: 400;
	}
	.why {
		font-style: italic;
	}
	p {
		margin: 8px 0;
	}
	label {
		display: grid;
		gap: 4px;
		font-size: 13px;
		min-width: 0;
	}
	select {
		box-sizing: border-box;
		width: 100%;
		min-height: 44px;
		font: inherit;
		color: var(--ink);
		background: var(--page);
		border: 1px solid var(--ink-muted);
		padding: 6px;
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		margin: 10px 0 4px;
	}
	.count-label {
		font-size: 13px;
	}
	.stepper {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.stepper button {
		width: 44px;
		padding: 0;
		font-size: 18px;
	}
	.value {
		display: inline-block;
		min-width: 24px;
		text-align: center;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.detail {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 14px;
		font-variant-numeric: tabular-nums;
	}
	button {
		min-height: 44px;
		padding: 6px 12px;
		color: var(--ink);
		background: var(--page);
		border: none;
		font: inherit;
	}
	button:disabled {
		color: var(--ink-muted);
		background: transparent;
	}
	.confirm {
		text-align: start;
	}
</style>
