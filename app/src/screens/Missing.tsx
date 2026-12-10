// What an address shows when nothing is kept there: a mistyped link, a row since removed, a table renamed.
// It says so plainly and offers the two ways back, Home and Search, instead of quietly showing Home.
import { A } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { TopBar } from "@/components/TopBar";

export function Missing({ what }: { what?: string }) {
  return (
    <>
      <TopBar title="Nothing kept here"><h1 className="title-h">Nothing kept here</h1></TopBar>
      <main id="main" className="missing">
        <p>{what ?? "There's nothing at this address."} It may have moved, or the link may be mistyped.</p>
        <ul className="missing-ways">
          <li><A href="/" id="missing-home"><Icon name="house" />Back to Home</A></li>
          <li><A href="/?find" id="missing-search"><Icon name="magnifying-glass" />Search everything</A></li>
        </ul>
      </main>
    </>
  );
}

// A refusal that means the thing asked for isn't there (Hord answers 404, or the test API's "not found").
export const isMissing = (e: unknown) => e instanceof Error && /not found|^Unknown (collection|area)/i.test(e.message);
