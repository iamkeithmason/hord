// The last catch: an error while drawing would otherwise empty the page (a black screen in the dark, 26 Dec 2026).
// It says so and offers the two ways out. What broke is logged by its kind only.
import { Component, type ReactNode } from "react";
import { track } from "@/lib/usage";

export class Crash extends Component<{ children: ReactNode }, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError() { return { broke: true }; }
  componentDidCatch(e: unknown) { console.error(e); track("error", { kind: "crash" }); }
  render() {
    if (!this.state.broke) return this.props.children;
    return (
      <main id="main" className="crash" role="alert">
        <h1 className="title-h">Something went wrong here</h1>
        <p>This screen couldn't be drawn. Whatever was marked “Kept” is safe.</p>
        <p className="crash-do">
          <button type="button" className="primary" id="crash-reload" onClick={() => location.reload()}>Reload Hord</button>
          <a href="/" id="crash-home">Back to Home</a>
        </p>
      </main>
    );
  }
}
