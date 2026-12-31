/* Every list is a ListTable: headers that sort, one-line rows, pages below. Where the rows come
   from is up to the page: useList searches, sorts and pages here; «Реєстр» lets the server do it.
   DataTable is both in one card, with the title and the search (stage1-shell.md, rule 13). */
import { useMemo, useState, type ReactNode } from "react";
import { compare, Pager, SearchBox, SortHeader, usePageSize, useSort, type SortDir } from "./ui";

export type Column<T> = {
  key: string;
  label: string;
  /** names of the further boxes in the cell, after the label's own */
  parts?: string[];
  render: (row: T) => ReactNode;
  /** sortable by this value; ``true``: the server sorts by this column's key */
  sort?: true | ((row: T) => string | number);
  /** px, or nothing: the column takes what is left */
  width?: number;
  align?: "right";
};
type Sort = { key: string; dir: SortDir; toggle: (key: string) => void };

export function ListTable<T>({
  rows,
  columns,
  rowKey,
  sort,
  onRow,
  rowClass,
  empty,
  tall,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  sort: Sort;
  onRow?: (row: T) => void;
  rowClass?: (row: T) => string | undefined;
  empty: ReactNode;
  /** rows with a button in them */
  tall?: boolean;
}) {
  return (
    <div className="tbl-scroll">
      <table className={["tbl", tall ? "tall" : "", columns.some((c) => c.width) ? "fixed" : ""].join(" ").trim()}>
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={{ width: c.width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) =>
              c.sort ? (
                <SortHeader key={c.key} label={c.label} parts={c.parts} active={sort.key === c.key} dir={sort.dir} onClick={() => sort.toggle(c.key)} />
              ) : (
                <th key={c.key} style={{ textAlign: c.align }}>
                  {c.label}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={rowKey(r)}
              className={[onRow ? "link" : "", rowClass?.(r) ?? ""].join(" ").trim() || undefined}
              onClick={onRow && (() => onRow(r))}
              // only the row itself: Enter in a field inside it is the field's
              onKeyDown={onRow && ((e) => e.key === "Enter" && e.target === e.currentTarget && onRow(r))}
              tabIndex={onRow ? 0 : undefined}
            >
              {columns.map((c) => (
                <td key={c.key} style={{ textAlign: c.align }}>
                  {c.render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <div className="table-empty">{empty}</div>}
    </div>
  );
}

/** Search, order and pages of rows that are all here already. */
export function useList<T>(rows: T[], columns: Column<T>[], initialSort: { key: string; dir: SortDir }, match: (row: T) => string) {
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize();
  const sort = useSort<string>(initialSort.key, initialSort.dir);
  const found = useMemo(() => {
    const text = q.trim().toLowerCase();
    const kept = text ? rows.filter((r) => match(r).toLowerCase().includes(text)) : rows;
    const by = columns.find((c) => c.key === sort.key)?.sort;
    return typeof by === "function" ? [...kept].sort((a, b) => compare(by(a), by(b)) * sort.dir) : kept;
  }, [rows, q, match, columns, sort.key, sort.dir]);
  const current = Math.min(page, Math.max(0, Math.ceil(found.length / size) - 1));
  return {
    q,
    setQ: (text: string) => {
      setQuery(text);
      setPage(0); // a new search starts on the first page
    },
    sort,
    found,
    shown: found.slice(current * size, (current + 1) * size),
    pager: <Pager total={found.length} page={current} size={size} onPage={setPage} onSize={setSize} />,
    long: found.length > 10,
    resetPage: () => setPage(0),
  };
}

export const NothingFound = ({ q, onClear }: { q: string; onClear: () => void }) => (
  <>
    Нічого не знайдено за «{q}».{" "}
    <button type="button" className="linkish" onClick={onClear}>
      Очистити пошук
    </button>
  </>
);

export function DataTable<T>({
  title,
  right,
  rows,
  columns,
  rowKey,
  match,
  searchLabel = "Пошук",
  placeholder = "Пошук",
  initialSort,
  onRow,
  rowClass,
  empty,
}: {
  title: string;
  right?: ReactNode;
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string | number;
  /** the text searched in */
  match: (row: T) => string;
  searchLabel?: string;
  placeholder?: string;
  initialSort: { key: string; dir: SortDir };
  onRow?: (row: T) => void;
  rowClass?: (row: T) => string | undefined;
  /** shown when there are no rows at all (not when the search found nothing) */
  empty: ReactNode;
}) {
  const list = useList(rows, columns, initialSort, match);
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="spacer" />
        {right}
        <SearchBox value={list.q} onChange={list.setQ} placeholder={placeholder} label={searchLabel} width={300} />
      </div>
      <ListTable
        rows={list.shown}
        columns={columns}
        rowKey={rowKey}
        sort={list.sort}
        onRow={onRow}
        rowClass={rowClass}
        empty={list.q ? <NothingFound q={list.q} onClear={() => list.setQ("")} /> : empty}
      />
      {list.long && list.pager}
    </section>
  );
}
