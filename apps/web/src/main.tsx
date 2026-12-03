import "./fonts.css";
import "@hum/tokens/tokens.css";
import "./primitives.css";
import "./shell.css";
import "./auth.css";
import "./sites.css";
import "./people.css";
import "./locations.css";
import { type Role, sampleSession, withRole } from "@hum/session";
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { AuthApp } from "./auth/AuthApp.tsx";
import { createPreviewLocationsApi } from "./locations/preview-api.ts";
import { createPeopleApi } from "./people-api.ts";
import { mayManagePeople } from "./people-model.ts";
import { Shell } from "./shell/Shell.tsx";
import { roleFromSearch } from "./shell-model.ts";
import { siteChoices } from "./site-fields.ts";
import { createSitesApi } from "./sites-api.ts";
import { TokensSample } from "./TokensSample.tsx";
import { pageForPath } from "./tokens-sample.ts";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");

// Development builds preview any role with the sample session, signed in or not.
const previewRole = roleFromSearch(window.location.search, import.meta.env.DEV);

const defaults = { timeZone: "America/Chicago", currency: "USD" };

function Preview({ role }: { role: Role }) {
  const [code, setCode] = useState(sampleSession.currentSiteCode);
  const session = { ...withRole(sampleSession, role), currentSiteCode: code };
  const api = useMemo(() => createSitesApi(), []);
  const peopleApi = useMemo(() => createPeopleApi(), []);
  const locationsApi = useMemo(() => createPreviewLocationsApi(), []);
  const choices = useMemo(() => {
    let made: ReturnType<typeof siteChoices> | null = null;
    return () => {
      made ??= siteChoices("en-US", defaults);
      return made;
    };
  }, []);
  return (
    <Shell
      session={session}
      sites={{
        organisation: "Northfield Foods",
        online: true,
        api,
        choices,
        locale: "en-US",
        defaults,
        onSitesChanged: () => {},
        onSwitchSite: (id) =>
          setCode(session.sites.find((s) => s.id === id)?.code ?? code),
      }}
      people={{
        api: peopleApi,
        sites: mayManagePeople([role]) ? session.sites : [],
        onPeopleChanged: () => {},
      }}
      locationsApi={locationsApi}
      sync={{ kind: "synced" }}
      onSignOut={() => window.location.assign("/")}
    />
  );
}

const pages = {
  shell: () => (previewRole ? <Preview role={previewRole} /> : <AuthApp />),
  tokens: () => <TokensSample />,
  health: () => <App />,
};
const Page = pages[pageForPath(window.location.pathname)];

createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
