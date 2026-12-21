import { currentSite, roleName, type Session } from "@hum/session";
import {
  createContext,
  type ReactNode,
  useCallback,
  useId,
  useRef,
  useState,
} from "react";
import { CloseButton } from "@/close-button.tsx";
import { useModalDialog } from "../modal-dialog.ts";
import { sitesCopy as words } from "../sites-copy.ts";

export const ProfileContext = createContext<(() => void) | null>(null);

type Account = {
  session: Session;
  email: string | undefined;
  organisation: string;
};

export function ProfileProvider({
  children,
  ...account
}: Account & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  return (
    <ProfileContext.Provider value={account.session.guest ? null : show}>
      {children}
      {open && !account.session.guest && (
        <Profile {...account} close={() => setOpen(false)} />
      )}
    </ProfileContext.Provider>
  );
}

function Profile({
  session,
  email,
  organisation,
  close,
}: Account & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useModalDialog(modal);
  const site = currentSite(session);
  const others = session.sites.filter((s) => s.id !== site.id);
  const roles = (code: string) =>
    session.rolesAt[code]?.map((role) => roleName(role)).join(" · ");
  return (
    <dialog
      className="at-dialog profile-dialog"
      ref={modal}
      onCancel={close}
      aria-labelledby={heading}
    >
      <header className="at-dialog-head">
        <h2 className="hum-type-title-section at-dialog-title" id={heading}>
          {words.yourProfile}
        </h2>
        <CloseButton aria-label={words.close} onPress={close} />
      </header>
      <div className="at-dialog-body">
        <div className="profile-identity">
          <span className="profile-initials" aria-hidden="true">
            {session.person.initials}
          </span>
          <div>
            <strong>{session.person.name}</strong>
            {email && <span>{email}</span>}
            <span>{organisation}</span>
          </div>
        </div>
        <dl className="profile-fields">
          <div>
            <dt>{words.currentSite}</dt>
            <dd>
              <span className="hum-tag-id">{site.code}</span> {site.name}
            </dd>
          </div>
          <div>
            <dt>{words.rows.yourRole}</dt>
            <dd>{roles(site.code)}</dd>
          </div>
          <div>
            <dt>{words.rows.timeZone}</dt>
            <dd>{site.time_zone.replaceAll("_", " ")}</dd>
          </div>
          <div>
            <dt>{words.rows.currency}</dt>
            <dd>{site.currency}</dd>
          </div>
        </dl>
        {others.length > 0 && (
          <details>
            <summary>
              {words.organisationSites(organisation, session.sites.length)}
            </summary>
            <dl className="profile-fields">
              {others.map((s) => (
                <div key={s.id}>
                  <dt>
                    {s.code} · {s.name}
                  </dt>
                  <dd>{roles(s.code)}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </div>
    </dialog>
  );
}
