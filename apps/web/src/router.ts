import { useEffect, useState } from "react";

// The whole route lives after the `#`. Browsers never send that part to a server, so the
// teacher's secret link token stays out of every access log.

export type Route =
  | { readonly page: "landing" }
  | { readonly page: "new"; readonly token: string }
  | { readonly page: "edit"; readonly token: string; readonly id: string };

export function parseRoute(hash: string): Route {
  const [, area, token, section, id] = hash.replace(/^#/, "").split("/");
  if (area !== "t" || token === undefined || token === "") return { page: "landing" };
  if (section === "a" && id !== undefined && id !== "") return { page: "edit", token, id };
  return { page: "new", token };
}

export function newPath(token: string): string {
  return `#/t/${token}/new`;
}

export function editPath(token: string, id: string): string {
  return `#/t/${token}/a/${id}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
