import "./fonts.css";
import "@hum/tokens/tokens.css";
import "./primitives.css";
import "./shell.css";
import "./auth.css";
import "./sites.css";
import "./people.css";
import "./locations.css";
import "./asset-types.css";
import "./assets.css";
import "./meters.css";
import "./audit.css";
import "./labels.css";
import "./conflicts.css";
import "./notifications.css";
import "./agent-proposals.css";
import "./approvals.css";
import "./flags.css";
import "./work-orders.css";
import "./cost.css";
import "./documents.css";
import "./ai.css";
import "./mail-service.css";
import "./full-export.css";
import "./restore.css";
import "./requests.css";
import "./nameplate.css";
import "./planner-week.css";
import "./week.css";
import "./schedule.css";
import "./close-out.css";
import "./checklist.css";
import "./guest.css";
import "./states.css";
import "./parts.css";
import "./register.css";
import "./workflows.css";
import "./settings.css";
import "./webhooks.css";
import "./machine-feeds.css";
import "./automation-rules.css";
import "./charts.css";
import "./asset-record.css";
import { t } from "@hum/i18n/web";
import { can, type Role, sampleSession, withRole } from "@hum/session";
import { StrictMode, useMemo, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { createAiApi } from "./ai-api.ts";
import { createPreviewAssetTypesApi } from "./asset-types/preview-api.ts";
import { createAuditApi } from "./audit-api.ts";
import { AuthApp } from "./auth/AuthApp.tsx";
import { memoryStore } from "./device.ts";
import { createPreviewLocationsApi } from "./locations/preview-api.ts";
import { createPreviewAssetsApi } from "./locations/preview-assets-api.ts";
import { keepNumbersFromWheel } from "./number-wheel.ts";
import { createPeopleApi } from "./people-api.ts";
import { mayManagePeople } from "./people-model.ts";
import { PublicApp } from "./requests/PublicApp.tsx";
import { publicRoute } from "./requests-model.ts";
import { Shell } from "./shell/Shell.tsx";
import { roleFromSearch } from "./shell-model.ts";
import { siteChoices } from "./site-fields.ts";
import { createSitesApi } from "./sites-api.ts";
import { TokensSample } from "./TokensSample.tsx";
import { pageForPath } from "./tokens-sample.ts";

const root = document.getElementById("root");
if (!root) throw new Error("#root element missing from index.html");
keepNumbersFromWheel();

// Development builds preview any role with the sample session, signed in or not.
const previewRole = roleFromSearch(window.location.search, import.meta.env.DEV);

const ignorePreviewSession = () => {};
const keepPreviewAccess = async () => true;

const defaults = { timeZone: "America/Chicago", currency: "USD" };

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

function Preview({ role }: { role: Role }) {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const [code, setCode] = useState(sampleSession.currentSiteCode);
  // Asset types change only for a company-level role, so the preview holds the role company-wide.
  const companyRole = can(role, "editAssetTypes") ? role : null;
  const session = {
    ...withRole(sampleSession, role),
    currentSiteCode: code,
    companyRole,
  };
  const api = useMemo(() => createSitesApi(), []);
  const peopleApi = useMemo(() => createPeopleApi(), []);
  const audit = useMemo(() => ({ api: createAuditApi() }), []);
  const ai = useMemo(() => ({ api: createAiApi() }), []);
  const locationsApi = useMemo(() => createPreviewLocationsApi(), []);
  const assetTypes = useMemo(
    () => ({
      api: createPreviewAssetTypesApi(companyRole !== null),
      identity: { organisationId: "preview", personId: "preview" },
      store: memoryStore(),
    }),
    [companyRole],
  );
  const assetsApi = useMemo(
    () => createPreviewAssetsApi(assetTypes.api, role),
    [assetTypes.api, role],
  );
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
        organisation: t("web.main.Preview.sites.organisation"),
        online,
        api,
        choices,
        locale: "en-US",
        defaults,
        onSitesChanged: ignorePreviewSession,
        confirmAccess: keepPreviewAccess,
        onSwitchSite: (id) =>
          setCode(session.sites.find((s) => s.id === id)?.code ?? code),
      }}
      people={{
        api: peopleApi,
        sites: mayManagePeople([role]) ? session.sites : [],
        onPeopleChanged: () => {},
      }}
      locationsApi={locationsApi}
      assetsApi={assetsApi}
      assetTypes={assetTypes}
      audit={audit}
      ai={ai}
      sync={{ kind: "synced" }}
      onSignOut={() => window.location.assign("/")}
    />
  );
}

// `/q/<label>` asks Hum first: the record for the site's people, else the request form (#167).
const route = previewRole ? null : publicRoute(window.location.pathname);

const pages = {
  shell: () =>
    previewRole ? (
      <Preview role={previewRole} />
    ) : route ? (
      <PublicApp route={route} />
    ) : (
      <AuthApp />
    ),
  tokens: () => <TokensSample />,
  health: () => <App />,
};
const Page = pages[pageForPath(window.location.pathname)];

createRoot(root).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
