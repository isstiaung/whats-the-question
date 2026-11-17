import type { BoardCategory } from "@/lib/types";

type TVBoardGridProps = {
  categories: BoardCategory[];
};

/**
 * The classic value grid. Tile colors come from --wtq-round (set per round on
 * the page root wrapper); dollar values use the quiz accent color.
 */
export function TVBoardGrid({ categories }: TVBoardGridProps) {
  // Columns sorted by board position; each column's clues sorted by row.
  const columns = [...categories]
    .sort((a, b) => a.ord - b.ord)
    .map((category) => ({
      ...category,
      clues: [...category.clues].sort((a, b) => a.ord - b.ord),
    }));

  const columnCount = Math.max(columns.length, 1);
  const rowCount = Math.max(1, ...columns.map((c) => c.clues.length));
  const gridStyle = { gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` };
  const rows = Array.from({ length: rowCount }, (_, i) => i);

  return (
    <div className="w-full h-full flex flex-col gap-2 p-4">
      {/* Category Headers */}
      <div className="grid gap-2" style={gridStyle}>
        {columns.map((category) => (
          <div
            key={category.id}
            className="bg-[color-mix(in_srgb,var(--wtq-round)_80%,black)] p-4 rounded-lg text-center flex items-center justify-center min-h-[80px]"
          >
            <span className="text-white font-bold text-lg leading-tight uppercase tracking-wide">
              {category.name}
            </span>
          </div>
        ))}
      </div>

      {/* Clue Grid */}
      <div className="grid gap-2 flex-1" style={gridStyle}>
        {rows.map((rowIndex) =>
          columns.map((category) => {
            const clue = category.clues[rowIndex];
            if (!clue) return <div key={`${category.id}-${rowIndex}`} />;

            return (
              <div
                key={clue.id}
                className={`rounded-lg flex items-center justify-center min-h-[70px] transition-opacity ${
                  clue.isPlayed
                    ? "bg-[color-mix(in_srgb,var(--wtq-round)_30%,black)] opacity-40"
                    : "bg-[var(--wtq-round)]"
                }`}
              >
                {!clue.isPlayed && (
                  <span className="font-bold text-3xl text-[var(--wtq-accent)]">
                    {clue.value !== null ? `$${clue.value.toLocaleString()}` : "?"}
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
