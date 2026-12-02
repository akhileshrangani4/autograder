import { parseJoinCode } from "@autograder/shared";
import { useEffect, useState } from "react";

// The whole route lives after the `#`. Browsers never send that part to a server, so the
// teacher's secret link token stays out of every access log.

export type Route =
  | { readonly page: "landing" }
  | { readonly page: "home"; readonly token: string }
  | { readonly page: "new"; readonly token: string }
  | { readonly page: "edit"; readonly token: string; readonly id: string }
  | { readonly page: "share"; readonly token: string; readonly id: string }
  | { readonly page: "report"; readonly token: string; readonly id: string }
  | { readonly page: "work"; readonly studentId: string }
  // `code` is undefined until the student has typed a whole join code.
  | { readonly page: "join"; readonly code: string | undefined };

export function parseRoute(hash: string): Route {
  const [, area, token, section, id, part] = hash.replace(/^#/, "").split("/");
  // A student's id is their key, as the token is the teacher's.
  if (area === "s" && token !== undefined && token !== "")
    return { page: "work", studentId: token };
  if (area === "j") return { page: "join", code: parseJoinCode(token ?? "") };
  if (area !== "t" || token === undefined || token === "") return { page: "landing" };
  if (section === "new") return { page: "new", token };
  if (section === "a" && id !== undefined && id !== "") {
    if (part === "share") return { page: "share", token, id };
    if (part === "report") return { page: "report", token, id };
    return { page: "edit", token, id };
  }
  return { page: "home", token };
}

export function homePath(token: string): string {
  return `#/t/${token}`;
}

export function newPath(token: string): string {
  return `#/t/${token}/new`;
}

export function editPath(token: string, id: string): string {
  return `#/t/${token}/a/${id}`;
}

export function sharePath(token: string, id: string): string {
  return `#/t/${token}/a/${id}/share`;
}

export function reportPath(token: string, id: string): string {
  return `#/t/${token}/a/${id}/report`;
}

export function workPath(studentId: string): string {
  return `#/s/${studentId}`;
}

export function joinPath(code?: string): string {
  if (code === undefined) return "#/j";
  return `#/j/${code}`;
}

/** The address a student opens to join, with the code already filled in. */
export function joinUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}${joinPath(code)}`;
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
