import { InlineTextEditor } from "./inline-text-editor";

/** The large inline-editable identifier shared by the schema and backend editors. */
export function ResourceIdentity({ id, onRename, placeholder }: { id: string; onRename: (id: string) => boolean; placeholder: string }) {
  return <div className="schema-identity"><InlineTextEditor className="schema-name mono" value={id} placeholder={placeholder} onCommit={(value) => value ? onRename(value) : false} /></div>;
}