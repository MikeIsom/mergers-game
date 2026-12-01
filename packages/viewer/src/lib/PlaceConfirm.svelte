<script lang="ts">
	import { gridOf, tileLabel } from "acquire-engine";
	import { describePlacement } from "./decisions";
	import type { ViewerStore } from "./store.svelte";

	let {
		store,
		nearHand = false,
	}: {
		store: ViewerStore;
		/** The copy under the rack on phones, where the decision panel is above the board, out of view. */
		nearHand?: boolean;
	} = $props();

	const t = $derived(store.lang.t);
	const label = (tile: number) => tileLabel(tile, gridOf(store.state!.board));
	const tile = $derived(
		store.state?.phase === "place" && store.moves.length > 0 && !store.sending ? store.selected : undefined
	);

	// Placing can cross a commit boundary (e.g. paying merger bonuses), ending undo.
	const outcome = $derived(tile === undefined ? undefined : store.outcome({ type: "place", tile: label(tile) }));
	const final = $derived(store.drafting && !!outcome?.commits);
	// This row already warns about the final step, so the placement skips the separate review;
	// a placement that ends the turn still gets its turn summary.
	const confirmed = $derived(final && !outcome?.endsTurn);

	let row = $state<HTMLElement>();
	// Bring the confirmation into view when it opens below a rack at the bottom of the screen.
	$effect(() => {
		if (nearHand && row && tile !== undefined && row.getClientRects().length > 0) {
			const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
			row.scrollIntoView({ block: "nearest", behavior: still ? "auto" : "smooth" });
		}
	});
</script>

{#if tile !== undefined}
	<div class="place-confirm" class:near-hand={nearHand} bind:this={row}>
		<p>{t("place.effect", { tile: label(tile), effect: describePlacement(store.state!, tile, store.lang) })}</p>
		<button
			type="button"
			class="actionable primary"
			onclick={() => store.send({ type: "place", tile: label(tile) }, confirmed)}
			>{t("place.button", { tile: label(tile) })}</button
		>
		<button type="button" class="actionable" onclick={() => (store.selected = undefined)}>{t("place.another")}</button>
		{#if final}<p class="final-note">{t("turn.finalStep")}</p>{/if}
	</div>
{/if}

<style>
	.place-confirm.near-hand {
		margin-top: 8px;
		padding: 10px 12px 12px;
		background: var(--panel);
	}
	p {
		margin: 0 0 8px;
	}
	.final-note {
		margin: 4px 0 0;
		font-size: 13px;
		color: var(--ink-muted);
	}
	button {
		margin-block: 4px;
		margin-inline: 0 8px;
		padding: 6px 12px;
		min-height: 36px;
		background: var(--page);
		color: var(--ink);
		font: inherit;
		border: none;
	}
	button.primary {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	@media (pointer: coarse) {
		button {
			min-height: 44px;
		}
	}
</style>
