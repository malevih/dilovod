/* One page of «Реєстр» from the server: it searches, sorts and counts (redesign.md, rule 8). */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DocFilter, type DocPage, type DocSort } from "../../api";
import { useFresh, useNewest } from "../../components/hooks";
import { usePageSize, type SortDir } from "../../components/ui";

const TYPING_MS = 250;

export function usePagedDocs(filter: DocFilter, initialSort: { key: DocSort; dir: SortDir }, on = true) {
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);
  const [size, setSize] = usePageSize();
  const [data, setData] = useState<DocPage | null>(null);
  const [failed, setFailed] = useState("");
  const newest = useNewest();
  const wanted: DocFilter = { ...filter, sort: sort.key, desc: sort.dir < 0 };
  const key = JSON.stringify(filter);
  const load = useCallback(async () => {
    if (!on) return;
    await newest(
      api.documents({ ...(JSON.parse(key) as DocFilter), sort: sort.key, desc: sort.dir < 0 }, page, size),
      (found) => {
        if (!found.rows.length && page > 0) setPage(0); // the list became shorter
        setData(found);
        setFailed("");
      },
      setFailed,
    );
  }, [key, sort, page, size, on, newest]);
  const lastQ = useRef(filter.q);
  useEffect(() => {
    // only typing waits: a tab or a page answers at once
    const typed = lastQ.current !== filter.q;
    lastQ.current = filter.q;
    const t = setTimeout(load, typed ? TYPING_MS : 0);
    return () => clearTimeout(t);
  }, [load, filter.q]);
  const lastKey = useRef(key);
  useEffect(() => {
    if (lastKey.current !== key) setPage(0); // another filter starts on the first page
    lastKey.current = key;
  }, [key]);
  useFresh(load, false);
  const toggle = (k: string) => {
    setPage(0);
    setSort((s) => ({ key: k as DocSort, dir: s.key === k ? ((-s.dir) as SortDir) : 1 }));
  };
  return { data, failed, load, wanted, page, setPage, size, setSize, sort: { ...sort, toggle } };
}
