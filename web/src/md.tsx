// A deliberately small markdown renderer for report.md: headings, paragraphs, lists, tables,
// blockquotes, code fences and inline code/bold/italics. It builds React elements (never HTML
// strings), so text from agents cannot inject markup.
import type { ReactNode } from "react";

export function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let k = key;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("`")) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (t.startsWith("**")) out.push(<strong key={k++}>{inline(t.slice(2, -2), k * 100)}</strong>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

export function Markdown({ source }: { source: string }) {
  const lines = source.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? "").startsWith("```"); i++) body.push(lines[i] ?? "");
      i++;
      blocks.push(
        <pre key={k++}>
          <code>{body.join("\n")}</code>
        </pre>,
      );
    } else if (/^#{1,4} /.test(line)) {
      const level = (line.match(/^#+/)?.[0].length ?? 1) === 1 ? 1 : 2;
      const text = inline(line.replace(/^#+ /, ""));
      blocks.push(level === 1 ? <h1 key={k++}>{text}</h1> : <h2 key={k++}>{text}</h2>);
      i++;
    } else if (line.startsWith("|")) {
      const rows: string[] = [];
      for (; i < lines.length && (lines[i] ?? "").startsWith("|"); i++) rows.push(lines[i] ?? "");
      const [head, , ...body] = rows;
      blocks.push(
        <table key={k++}>
          <thead>
            <tr>
              {cells(head ?? "").map((c, j) => (
                <th key={j}>{inline(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, j) => (
              <tr key={j}>
                {cells(r).map((c, n) => (
                  <td key={n}>{inline(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
    } else if (/^\s*([-*]|\d+\.) /.test(line)) {
      const ordered = /^\s*\d+\. /.test(line);
      const items: string[] = [];
      for (; i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i] ?? ""); i++)
        items.push((lines[i] ?? "").replace(/^\s*([-*]|\d+\.) /, ""));
      const lis = items.map((t, j) => <li key={j}>{inline(t)}</li>);
      blocks.push(ordered ? <ol key={k++}>{lis}</ol> : <ul key={k++}>{lis}</ul>);
    } else if (line.startsWith(">")) {
      const quote: string[] = [];
      for (; i < lines.length && (lines[i] ?? "").startsWith(">"); i++)
        quote.push((lines[i] ?? "").replace(/^>\s?/, ""));
      blocks.push(<blockquote key={k++}>{inline(quote.join(" "))}</blockquote>);
    } else if (line.trim() === "") {
      i++;
    } else {
      const para: string[] = [];
      for (
        ;
        i < lines.length &&
        (lines[i] ?? "").trim() !== "" &&
        !/^(#|\||```|>|\s*([-*]|\d+\.) )/.test(lines[i] ?? "");
        i++
      )
        para.push(lines[i] ?? "");
      blocks.push(<p key={k++}>{inline(para.join(" "))}</p>);
    }
  }
  return <div className="md">{blocks}</div>;
}
