/* Entry point: mounts App and reports browser errors to the journal. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createBrowserRouter } from "react-router-dom";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import "./theme.css";
import "./index.css";
import { reportErrors } from "./reportErrors";

reportErrors();

// a data router: only it can ask before a page with something typed is left (useBlocker)
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <ErrorBoundary resetKey="">
        <App />
      </ErrorBoundary>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
