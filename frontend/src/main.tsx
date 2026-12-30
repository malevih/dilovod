/* Entry point: mounts App with the confirm dialog and reports browser errors to the journal. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createBrowserRouter } from "react-router-dom";
import App from "./App";
import { ConfirmProvider } from "./components/Confirm";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-sans/700.css";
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
        <ConfirmProvider>
          <App />
        </ConfirmProvider>
      </ErrorBoundary>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
