// Markdown as reading text: Hord's own links stay in the app, others open in a new tab. Used for a row's long
// properties and its body in the row panel (HORD-46); a page renders its own, with tables inside it.
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { A, internalPath } from "@/lib/nav";
import { mentionsToMarkdown } from "@/lib/mentions";
import { rehypeLines } from "@/lib/anchor";
import { isHopper } from "@/lib/api";
import { Picture } from "./GalleryView";

// Addresses as the renderer cleans them, but for a picture kept in Hopper (hopper:<id>), which it would blank.
export const mdUrl = (url: string, key: string) => key === "src" && isHopper(url) ? url : defaultUrlTransform(url);

// A picture in the text comes from its link alone, asked without a referrer; one that won't load is shown from Hord's copy, or as a quiet mark.
export const mdImg = ({ src, alt }: { src?: string | unknown; alt?: string }) =>
  typeof src === "string" && src ? <Picture src={src} alt={alt ?? ""} className="md-img" /> : null;

export function Md({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeLines]} urlTransform={mdUrl} components={{
        img: mdImg,
        a: ({ href, children }) => {
          const inside = href ? internalPath(href) : null;
          return inside ? <A href={inside}>{children}</A> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
        },
      }}>{mentionsToMarkdown(text)}</ReactMarkdown>
    </div>
  );
}
