import { type ReactNode } from "react";

/** A labelled form control wrapper. `wide` lets it span both grid columns. */
export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? "wide" : ""}><span>{label}</span>{children}</label>;
}