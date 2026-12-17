import { useState } from "react";

const KEY = "schema-favourites";

type Favourites = Record<string, string[]>;

function load(): Favourites {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Favourites;
  } catch {
    return {};
  }
}

/** Per-backend favourite model IDs, kept in the browser; not part of the config. */
export function useFavourites(backendId: string) {
  const [all, setAll] = useState<Favourites>(load);
  const favourites = all[backendId] ?? [];
  const toggleFavourite = (modelId: string) => setAll((current) => {
    const existing = current[backendId] ?? [];
    const next = { ...current, [backendId]: existing.includes(modelId) ? existing.filter((id) => id !== modelId) : [...existing, modelId] };
    localStorage.setItem(KEY, JSON.stringify(next));
    return next;
  });
  return { favourites, toggleFavourite };
}