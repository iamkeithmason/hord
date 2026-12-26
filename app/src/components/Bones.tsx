// Skeletons (Keith, 26 Dec): the shape of a screen in quiet blocks while its reads are on their way, so a slow signal
// looks like loading and not like nothing. Each takes the place of the content, never a place above it, so nothing
// moves when the real thing arrives. A reader hears one word.
import type { ReactNode } from "react";

export type BonesKind = "home" | "area" | "table" | "board" | "gallery" | "list" | "page";
const n = (k: number) => Array.from({ length: k }, (_, i) => i);
const Line = ({ w }: { w: number }) => <span className="bone bone-line" data-w={w} />;
// Uneven widths, the same each time, so the blocks read as words rather than bars.
const W = [4, 2, 3, 1, 4, 3, 2, 4];
const Rows = ({ k }: { k: number }) => <div className="bones-rows">{n(k).map((i) => <div key={i} className="bones-row"><Line w={W[i % 8]} /></div>)}</div>;

const SHAPES: Record<BonesKind, () => ReactNode> = {
  table: () => <Rows k={8} />,
  list: () => <Rows k={5} />,
  gallery: () => <div className="bones-cards">{n(8).map((i) => <span key={i} className="bone bone-card" data-h={i % 3} />)}</div>,
  board: () => <div className="bones-cards">{n(6).map((i) => <span key={i} className="bone bone-card" data-h={1} />)}</div>,
  home: () => <Rows k={6} />,
  area: () => <><span className="bone bone-panel" /><span className="bone bone-panel" /></>,
  page: () => <><span className="bone bone-title" /><div className="bones-text">{n(6).map((i) => <Line key={i} w={W[i]} />)}</div></>,
};

export function Bones({ kind }: { kind: BonesKind }) {
  return <div className="bones" data-kind={kind} role="status"><span className="sr-only">Fetching…</span><div aria-hidden="true">{SHAPES[kind]()}</div></div>;
}
