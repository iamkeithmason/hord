// Arrow keys around a table (HORD-34, UI review F11): the table is one Tab stop. Arrows move between the cells that
// do something (the title link, the cells that edit in place), Home and End go to the ends of a row, and Enter or
// Space opens what has focus, as a link or button always does. Keys typed inside a cell's editor stay with it.
const CELL = ".tr.row a.tl, .tr.row .td.ec > button";

function cells(grid: HTMLElement) {
  return [...grid.querySelectorAll<HTMLElement>(".tr.row")].map((row) =>
    [...row.querySelectorAll<HTMLElement>(":scope > .td")].map((td) => td.querySelector<HTMLElement>("a.tl, :scope.ec > button")));
}

// One cell takes Tab: the one last used, or the first. Call after every render of the rows.
export function roveGrid(grid: HTMLElement | null) {
  if (!grid) return;
  const all = [...grid.querySelectorAll<HTMLElement>(CELL)];
  const keep = all.find((e) => e.tabIndex === 0 && e.dataset.rove === "on") ?? all[0];
  for (const e of all) { e.tabIndex = e === keep ? 0 : -1; e.dataset.rove = e === keep ? "on" : ""; }
}

export function gridKeys(e: React.KeyboardEvent<HTMLElement>) {
  const grid = e.currentTarget;
  const at = e.target as HTMLElement;
  if (!at.matches(CELL)) return;
  const table = cells(grid);
  const r = table.findIndex((row) => row.includes(at));
  if (r < 0) return;
  const c = table[r].indexOf(at);
  const nearest = (row: (HTMLElement | null)[], from: number) => {
    for (let d = 0; d < row.length; d++) { if (row[from - d]) return row[from - d]; if (row[from + d]) return row[from + d]; }
    return null;
  };
  const along = (step: number) => { for (let i = c + step; i >= 0 && i < table[r].length; i += step) if (table[r][i]) return table[r][i]; return null; };
  let to: HTMLElement | null = null;
  if (e.key === "ArrowRight") to = along(1);
  else if (e.key === "ArrowLeft") to = along(-1);
  else if (e.key === "ArrowDown" && r + 1 < table.length) to = nearest(table[r + 1], c);
  else if (e.key === "ArrowUp" && r > 0) to = nearest(table[r - 1], c);
  else if (e.key === "Home") to = table[r].find(Boolean) ?? null;
  else if (e.key === "End") to = [...table[r]].reverse().find(Boolean) ?? null;
  else return;
  e.preventDefault();
  if (!to) return;
  at.tabIndex = -1; at.dataset.rove = "";
  to.tabIndex = 0; to.dataset.rove = "on";
  to.focus();
  to.scrollIntoView({ block: "nearest", inline: "nearest" });
}
