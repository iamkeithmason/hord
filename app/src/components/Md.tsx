// Markdown as reading text: Hord's own links stay in the app, others open in a new tab. Used for a row's long
// properties and its body in the row panel (HORD-46); a page renders its own, with tables inside it.
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { A, internalPath } from "@/lib/nav";
import { mentionsToMarkdown } from "@/lib/mentions";
import { rehypeLines } from "@/lib/anchor";

export function Md({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeLines]} components={{
        a: ({ href, children }) => {
          const inside = href ? internalPath(href) : null;
          return inside ? <A href={inside}>{children}</A> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
        },
      }}>{mentionsToMarkdown(text)}</ReactMarkdown>
    </div>
  );
}
