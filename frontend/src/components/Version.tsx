/* The program's version: one request per page load, shared by every place that shows it. */
import { useEffect, useState } from "react";
import { api } from "../api";

let cached: Promise<string> | null = null;

function useVersion(): string {
  const [version, setVersion] = useState("");
  useEffect(() => {
    cached ??= api.appVersion().then((v) => v.version, () => "");
    let alive = true;
    void cached.then((v) => alive && setVersion(v));
    return () => {
      alive = false;
    };
  }, []);
  return version;
}

/** Bottom right of the white content area, on every page after login. */
export function AppFooter() {
  const version = useVersion();
  return <footer className="appver">{version && `dilovod ${version}`}</footer>;
}

/** The pill next to the logo on the login page's navy side. */
export function VersionPill() {
  const version = useVersion();
  return version ? <span className="ver-pill">версія {version}</span> : null;
}
