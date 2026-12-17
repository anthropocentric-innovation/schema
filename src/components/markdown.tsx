import type { ReactNode } from "react";

// A tiny markdown renderer for the description: headings, lists, paragraphs and
// inline bold / italic / code. Intentionally minimal — no HTML, no plugins.

/** Turn inline markdown (**bold**, *em*, `code`) into React nodes. */
function inline(text: string, prefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let last = 0, index = 0, match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[2] !== undefined) nodes.push(<strong key={`${prefix}-b${index}`}>{match[2]}</strong>);
    else if (match[3] !== undefined) nodes.push(<em key={`${prefix}-i${index}`}>{match[3]}</em>);
    else nodes.push(<code key={`${prefix}-c${index}`}>{match[4]}</code>);
    last = match.index + match[0].length;
    index++;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Markdown({ value }: { value: string }) {
  const lines = value.split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (/^\s*$/.test(line)) { index++; continue; }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const Tag = `h${level}` as "h1";
      blocks.push(<Tag key={index} className={`md-h${level}`}>{inline(heading[2], `h${index}`)}</Tag>);
      index++; continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) { items.push(<li key={index}>{inline(lines[index].replace(/^\s*[-*]\s+/, ""), `li${index}`)}</li>); index++; }
      blocks.push(<ul key={`ul${index}`}>{items}</ul>); continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) { items.push(<li key={index}>{inline(lines[index].replace(/^\s*\d+\.\s+/, ""), `li${index}`)}</li>); index++; }
      blocks.push(<ol key={`ol${index}`}>{items}</ol>); continue;
    }
    const buffer = [line];
    index++;
    while (index < lines.length && !/^\s*$/.test(lines[index]) && !/^(#{1,6})\s+/.test(lines[index]) && !/^\s*[-*]\s+/.test(lines[index]) && !/^\s*\d+\.\s+/.test(lines[index])) { buffer.push(lines[index]); index++; }
    blocks.push(<p key={`p${index}`}>{inline(buffer.join(" "), `p${index}`)}</p>);
  }
  return <div className="markdown">{blocks}</div>;
}