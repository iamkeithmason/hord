import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { Crash } from "./components/Crash";
import { TEST } from "./lib/api";
import "./index.css";
import { restorePanelWidth } from "./components/PanelEdge";

restorePanelWidth();

createRoot(document.getElementById("root")!).render(<StrictMode><Crash><App /></Crash></StrictMode>);

// Installable as an app; the service worker caches nothing.
if (!TEST && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
