// A tile is its square's index: (column - 1) * rows + row. Ascending index is the rules.md §3.3
// board order (by number, then letter), so "lowest tile" is the smallest index.
export type Tile = number;

/** A board's shape and the chain sizes that scale with it (rules.md §1, §15 boardSize). */
export interface Grid {
	columns: number;
	rows: number;
	/** A chain this size or larger is safe. */
	safe: number;
	/** The default chain size that lets the game end. */
	end: number;
}

/** Every supported board, by tile count: each count names exactly one shape. */
export const GRIDS = {
	classic: { columns: 12, rows: 9, safe: 11, end: 41 },
	square: { columns: 10, rows: 10, safe: 10, end: 38 },
	small: { columns: 10, rows: 8, safe: 9, end: 31 },
	large: { columns: 14, rows: 10, safe: 13, end: 50 },
} as const satisfies Record<string, Grid>;

export type GridName = keyof typeof GRIDS;

const BY_COUNT = new Map<number, Grid>(Object.values(GRIDS).map((grid) => [grid.columns * grid.rows, grid]));

/** The grid of a board, from its length (a state's board, or any per-square array). */
export function gridOf(board: { length: number }): Grid {
	const grid = BY_COUNT.get(board.length);
	if (!grid) {
		throw new Error(`No board has ${board.length} squares`);
	}
	return grid;
}

const ROW_LETTERS = "ABCDEFGHIJ";

export function tileColumn(tile: Tile, grid: Grid): number {
	return Math.floor(tile / grid.rows) + 1;
}

export function tileRow(tile: Tile, grid: Grid): number {
	return tile % grid.rows;
}

export function tileLabel(tile: Tile, grid: Grid): string {
	return `${tileColumn(tile, grid)}${ROW_LETTERS[tileRow(tile, grid)]}`;
}

export function parseTile(label: unknown, grid: Grid): Tile | undefined {
	if (typeof label !== "string") {
		return undefined;
	}
	const match = /^([1-9]|1[0-9])([A-J])$/.exec(label);
	if (!match) {
		return undefined;
	}
	const column = Number(match[1]);
	const row = ROW_LETTERS.indexOf(match[2]!);
	if (column > grid.columns || row >= grid.rows) {
		return undefined;
	}
	return (column - 1) * grid.rows + row;
}

export function isTile(value: unknown, grid: Grid): value is Tile {
	return Number.isInteger(value) && (value as number) >= 0 && (value as number) < grid.columns * grid.rows;
}

export function neighbours(tile: Tile, grid: Grid): Tile[] {
	const column = tileColumn(tile, grid);
	const row = tileRow(tile, grid);
	const result: Tile[] = [];
	if (column > 1) {
		result.push(tile - grid.rows);
	}
	if (column < grid.columns) {
		result.push(tile + grid.rows);
	}
	if (row > 0) {
		result.push(tile - 1);
	}
	if (row < grid.rows - 1) {
		result.push(tile + 1);
	}
	return result;
}

export function allTiles(grid: Grid): Tile[] {
	return Array.from({ length: grid.columns * grid.rows }, (_, tile) => tile);
}

export function sortTiles(tiles: Tile[]): Tile[] {
	return tiles.sort((a, b) => a - b);
}
