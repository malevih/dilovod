/* Every list is this table (stage1-shell.md, rule 13): search with ✕, sorting by the headers,
   pages for long lists, an empty state that says what to do next. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { compare, SearchBox, SortHeader, usePages, useSort, type SortDir } from "./ui";

export type Column<T> = {
  key: string;
  label: string;
  render: (row: T) => ReactNode;
  /** sortable by this value */
  sort?: (row: T) => string | number;
  width?: number | string;
  align?: "right";
};

export function DataTable<T>({
  title,
  right,
  rows,
  columns,
  rowKey,
  match,
  query,
  onQuery,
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
  /** the text searched in, for searching here; or ``query``/``onQuery`` when the server searches */
  match?: (row: T) => string;
  query?: string;
  onQuery?: (q: string) => void;
  searchLabel?: string;
  placeholder?: string;
  initialSort: { key: string; dir: SortDir };
  onRow?: (row: T) => void;
  rowClass?: (row: T) => string | undefined;
  /** shown when there are no rows at all (not when the search found nothing) */
  empty: ReactNode;
}) {
  const [own, setOwn] = useState("");
  const q = onQuery ? (query ?? "") : own;
  const setQ = onQuery ?? setOwn;
  const sort = useSort<string>(initialSort.key, initialSort.dir);
  const shownRows = useMemo(() => {
    const text = q.trim().toLowerCase();
    const found = !onQuery && text && match ? rows.filter((r) => match(r).toLowerCase().includes(text)) : rows;
    const by = columns.find((c) => c.key === sort.key)?.sort;
    return by ? [...found].sort((a, b) => compare(by(a), by(b)) * sort.dir) : found;
  }, [rows, q, onQuery, match, columns, sort.key, sort.dir]);
  const { shown, footer, reset } = usePages(shownRows);
  useEffect(reset, [q, reset]); // a new search starts on the first page

  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="spacer" />
        {right}
        <SearchBox value={q} onChange={setQ} placeholder={placeholder} label={searchLabel} width={300} />
      </div>
      {shownRows.length === 0 ? (
        <div className="table-empty">
          {q ? (
            <>
              Нічого не знайдено за «{q}».{" "}
              <button type="button" className="linkish" onClick={() => setQ("")}>
                Очистити пошук
              </button>
            </>
          ) : (
            empty
          )}
        </div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              {columns.map((c) =>
                c.sort ? (
                  <SortHeader key={c.key} label={c.label} active={sort.key === c.key} dir={sort.dir} onClick={() => sort.toggle(c.key)} />
                ) : (
                  <th key={c.key} style={{ width: c.width, textAlign: c.align }}>
                    {c.label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr
                key={rowKey(r)}
                className={[onRow ? "link" : "", rowClass?.(r) ?? ""].join(" ").trim() || undefined}
                onClick={onRow && (() => onRow(r))}
                onKeyDown={onRow && ((e) => e.key === "Enter" && onRow(r))}
                tabIndex={onRow ? 0 : undefined}
              >
                {columns.map((c) => (
                  <td key={c.key} style={{ width: c.width, textAlign: c.align }}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shownRows.length > 20 && <div className="foot">{footer}</div>}
    </section>
  );
}
