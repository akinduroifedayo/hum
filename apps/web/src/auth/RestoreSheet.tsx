import { t } from "@hum/i18n/web";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Select } from "@/select.tsx";
import { authCopy } from "../auth-copy.ts";
import type { SetupStep } from "../auth-model.ts";
import type { DamagedFile } from "../restore-api.ts";
import type { RestoreFlow, RestoreState, Trouble } from "../restore-flow.ts";
import {
  adminProblemText,
  checkedRows,
  chooseProblemText,
  meansView,
  percent,
  type RestoringRow,
  refusalView,
  restoreNote,
  restoreStepNumber,
  restoringView,
  stoppedText,
  uploadLine,
} from "../restore-model.ts";
import { Icon } from "../shell/Icon.tsx";
import {
  Field,
  FieldError,
  PasswordInput,
  Primary,
  SheetNote,
  StepLine,
} from "./Field.tsx";

/** `files` past this many wait behind `Show 12 more`. */
const FILES_SHOWN = 5;

/** First run › Restore from an export, from the file to the end of the restore (#1487). */
export function RestoreSheet({
  state,
  flow,
  online,
  timeZone,
  onBack,
  onSignIn,
}: {
  state: RestoreState;
  flow: RestoreFlow;
  online: boolean;
  /** The browser's, for the moment the export was made. */
  timeZone: string;
  /** From step 1 to the choice. */
  onBack: () => void;
  onSignIn: () => void;
}) {
  const { step, found } = state;
  const head = { step: restoreStepNumber(step) };
  switch (step.at) {
    case "choose":
    case "uploading":
    case "checking":
    case "checked":
      return (
        <FileStep
          state={state}
          flow={flow}
          online={online}
          timeZone={timeZone}
          onBack={onBack}
        />
      );
    case "admin":
      return found ? (
        <AdminStep
          admins={found.admins}
          problem={step.problem}
          state={state}
          flow={flow}
          online={online}
        />
      ) : null;
    case "confirm": {
      if (!found) return null;
      const means = meansView(found, timeZone);
      return (
        <Frame
          {...head}
          title={means.title}
          intro={t("web.restore.means.intro")}
        >
          <Form onSubmit={flow.next}>
            <ul className="restore-points">
              {means.points.map((point) => (
                <li key={point.icon}>
                  <Icon id={point.icon} size={18} />
                  <div>
                    <p className="restore-name">{point.name}</p>
                    <p>{point.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <Note trouble={step.trouble} online={online} />
            <Primary
              busy={step.busy}
              disabled={!step.busy && !online}
              label={t("web.restore.means.restore", {
                organisation: found.organisation,
              })}
              busyLabel={t("web.restore.means.starting")}
            />
            <Back disabled={step.busy} onPress={flow.back} />
          </Form>
        </Frame>
      );
    }
    case "refused": {
      const view = refusalView(step.refusal, state.fileName);
      const signIn = view.action === "sign_in";
      return (
        <Frame alert title={view.title} intro={view.before}>
          {view.files.length > 0 ? <Files files={view.files} /> : null}
          {view.after ? (
            <p className="hum-type-body auth-help">{view.after}</p>
          ) : null}
          <Form onSubmit={signIn ? onSignIn : flow.discard}>
            <Primary
              busy={false}
              label={
                signIn ? authCopy.goToSignIn : t("web.restore.refused.another")
              }
              busyLabel=""
            />
          </Form>
        </Frame>
      );
    }
    case "restoring": {
      const view = restoringView(step.progress);
      const now = view.rows.find((row) => row.state === "now");
      return (
        <Frame title={view.title} intro={t("web.restore.busy.intro")}>
          <Note
            trouble={step.trouble}
            online={online}
            offlineBody={t("web.restore.busy.offline")}
          />
          <Bar
            label={t("web.restore.busy.progress")}
            value={view.percent}
            line={view.left}
          />
          {view.rows.length > 0 ? (
            <ul className="restore-rows">
              {view.rows.map((row) => (
                <Kind key={row.name} row={row} />
              ))}
            </ul>
          ) : null}
          {/* A change of kind, and not every number. */}
          <p className="sr-only" role="status">
            {now?.name}
          </p>
        </Frame>
      );
    }
    case "stopped":
      return (
        <Frame
          alert
          title={t("web.restore.stopped.title")}
          intro={stoppedText(step.stopped)}
        >
          <Form onSubmit={flow.retry}>
            <Note trouble={null} online={online} />
            <Primary
              busy={false}
              disabled={!online}
              label={t("web.restore.tryAgain")}
              busyLabel=""
            />
          </Form>
        </Frame>
      );
  }
}

/** The sheet with its head. Focus goes to the title as it opens. */
function Frame({
  step = null,
  alert = false,
  title,
  intro,
  children,
}: {
  step?: SetupStep | null;
  alert?: boolean;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  // The pressed button can go with the change it made, within one step. React
  // tells no blur for that, so what still holds focus here is no longer there.
  const held = useRef<Element | null>(null);
  useEffect(() => {
    if (held.current?.isConnected === false) ref.current?.focus();
  });
  return (
    <section
      className="auth-sheet is-wide"
      aria-labelledby={titleId}
      onFocus={(e) => {
        held.current = e.target;
      }}
      onBlur={() => {
        held.current = null;
      }}
    >
      {alert ? (
        <div className="auth-mark is-broken" aria-hidden="true">
          <Icon id="alert" size={20} />
        </div>
      ) : null}
      <header className="auth-head">
        {step ? <StepLine step={step} /> : null}
        <h1
          ref={ref}
          id={titleId}
          className="hum-type-title-page restore-title"
          tabIndex={-1}
        >
          {title}
        </h1>
        <p className="hum-type-body auth-help">{intro}</p>
      </header>
      {children}
    </section>
  );
}

function Form({
  onSubmit,
  children,
}: {
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <form
      className="auth-form"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
    </form>
  );
}

function Back({
  disabled = false,
  onPress,
}: {
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      className="auth-link auth-back"
      disabled={disabled}
      onClick={onPress}
    >
      {authCopy.back}
    </button>
  );
}

function Note({
  trouble,
  online,
  offlineBody = t("web.restore.offline"),
  onRetry,
}: {
  trouble: Trouble;
  online: boolean;
  offlineBody?: string;
  onRetry?: () => void;
}) {
  const note = restoreNote(trouble, online, offlineBody);
  if (!note) return null;
  return (
    <SheetNote
      tone="neutral"
      {...note}
      action={
        onRetry ? (
          <button type="button" className="auth-link" onClick={onRetry}>
            {t("web.restore.tryAgain")}
          </button>
        ) : undefined
      }
    />
  );
}

function Bar({
  label,
  value,
  line,
}: {
  label: string;
  value: number;
  line: string | null;
}) {
  return (
    <div className="fx-progress">
      <progress aria-label={label} max={100} value={value} />
      <p>{line}</p>
    </div>
  );
}

function FileStep({
  state,
  flow,
  online,
  timeZone,
  onBack,
}: {
  state: RestoreState;
  flow: RestoreFlow;
  online: boolean;
  timeZone: string;
  onBack: () => void;
}) {
  const { step, found, fileName } = state;
  const name = fileName ?? t("web.fullExport.title");
  const sending = step.at === "uploading" || step.at === "checking";
  const waiting =
    sending && step.trouble !== "server"
      ? step.trouble === "waiting" || !online
      : false;
  let said = "";
  let body: ReactNode = null;
  switch (step.at) {
    case "choose":
      body = (
        <>
          <DropArea
            problem={step.problem ? chooseProblemText(step.problem) : null}
            onFile={flow.choose}
          />
          <Back onPress={onBack} />
        </>
      );
      break;
    case "uploading":
    case "checking": {
      const checking = step.at === "checking";
      said = waiting
        ? t("web.restore.upload.saidWaiting")
        : checking
          ? t("web.restore.check.busy")
          : t("web.restore.upload.saidSending");
      const line =
        step.at === "uploading"
          ? uploadLine(step.received, step.size, waiting)
          : said;
      body = (
        <>
          {step.trouble === "server" ? (
            <Note trouble="server" online onRetry={flow.retry} />
          ) : null}
          <div className="restore-file">
            <p className="restore-name">{name}</p>
            <Bar
              label={t("web.restore.upload.progress")}
              value={
                step.at === "uploading"
                  ? percent(step.received, step.size)
                  : 100
              }
              line={line}
            />
            {!checking || step.trouble === "server" ? (
              <button
                type="button"
                className="hum-btn hum-btn--secondary"
                onClick={flow.discard}
              >
                {t("web.restore.upload.stop")}
              </button>
            ) : null}
          </div>
        </>
      );
      break;
    }
    case "checked":
      said = t("web.restore.check.done");
      body = found ? (
        <Form onSubmit={flow.next}>
          <div className="restore-group">
            <div className="restore-found">
              <Icon id="check-circle" size={16} />
              <p className="restore-name">{name}</p>
              <button
                type="button"
                className="auth-link"
                onClick={flow.discard}
              >
                {t("web.restore.check.change")}
              </button>
            </div>
            <dl>
              {checkedRows(found, timeZone).map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>
                    {row.lines.filter(Boolean).map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <Note trouble={null} online={online} />
          <Primary
            busy={false}
            disabled={!online}
            label={authCopy.continue}
            busyLabel=""
          />
          <Back onPress={onBack} />
        </Form>
      ) : null;
      break;
  }
  return (
    <Frame
      step={1}
      title={t("web.restore.file.title")}
      intro={
        step.at === "choose"
          ? t("web.restore.file.intro")
          : step.at === "checked"
            ? t("web.restore.check.done")
            : t("web.restore.upload.keepOpen")
      }
    >
      {step.at === "checked" ? body : <div className="auth-form">{body}</div>}
      <p className="sr-only" role="status">
        {said}
      </p>
    </Frame>
  );
}

function DropArea({
  problem,
  onFile,
}: {
  problem: string | null;
  onFile: (file: File) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
  };
  return (
    <div className="auth-field-group">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is the pointer's way; the button inside is everyone's. */}
      <div
        className={`restore-drop${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files);
        }}
      >
        <p>{t("web.restore.file.drop")}</p>
        <input
          ref={input}
          type="file"
          accept=".zip,application/zip"
          hidden
          onChange={(e) => {
            take(e.target.files);
            // The same file can be chosen again.
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="hum-btn hum-btn--primary"
          aria-describedby={problem ? `${id}-error` : undefined}
          onClick={() => input.current?.click()}
        >
          {t("web.restore.file.choose")}
        </button>
      </div>
      <FieldError id={`${id}-error`} text={problem} />
    </div>
  );
}

function AdminStep({
  admins,
  problem,
  state,
  flow,
  online,
}: {
  admins: readonly { id: string; name: string; email: string }[];
  problem: Parameters<typeof adminProblemText>[0];
  state: RestoreState;
  flow: RestoreFlow;
  online: boolean;
}) {
  const fields = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (problem)
      fields.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [problem]);
  const email = admins.find(({ id }) => id === state.personId)?.email;
  return (
    <Frame
      step={2}
      title={t("web.restore.admin.title")}
      intro={t("web.restore.admin.intro")}
    >
      <Form onSubmit={flow.next}>
        <div ref={fields} className="auth-fields">
          <Field
            label={t("web.restore.admin.youAre")}
            error={adminProblemText(problem, "person")}
          >
            {(control) => (
              <Select
                {...control}
                className="hum-input auth-input"
                value={state.personId}
                onChange={(e) => flow.pickPerson(e.target.value)}
              >
                {state.personId === "" ? (
                  <option value="">{t("web.restore.admin.choose")}</option>
                ) : null}
                {admins.map((admin) => (
                  <option key={admin.id} value={admin.id}>
                    {t("web.restore.admin.option", {
                      name: admin.name,
                      email: admin.email,
                    })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {/* Tells a password manager whose password this is. */}
          <input
            type="email"
            autoComplete="username"
            value={email ?? ""}
            readOnly
            hidden
          />
          <Field
            label={authCopy.newPassword}
            help={authCopy.newPasswordHelp}
            error={adminProblemText(problem, "password")}
          >
            {(control) => (
              <PasswordInput
                {...control}
                autoComplete="new-password"
                value={state.password}
                onChange={(e) => flow.typePassword(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Note trouble={null} online={online} />
        <Primary
          busy={false}
          disabled={!online}
          label={authCopy.continue}
          busyLabel=""
        />
        <Back onPress={flow.back} />
      </Form>
    </Frame>
  );
}

/** Up to five paths; the rest open in place and scroll inside the sheet. */
function Files({ files }: { files: readonly DamagedFile[] }) {
  const [all, setAll] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const hidden = files.length - FILES_SHOWN;
  return (
    <div className="restore-group">
      <ul
        ref={list}
        className="restore-files"
        aria-label={t("web.restore.refused.files")}
        // Focusable once open, so the keyboard can scroll it.
        tabIndex={all ? 0 : undefined}
      >
        {(all ? files : files.slice(0, FILES_SHOWN)).map(
          ({ path, problem }) => (
            <li key={`${problem} ${path}`}>
              <span className="restore-path">{path}</span>
              <span className="restore-problem">
                {problem === "changed"
                  ? t("web.restore.refused.fileChanged")
                  : t("web.restore.refused.fileMissing")}
              </span>
            </li>
          ),
        )}
      </ul>
      {!all && hidden > 0 ? (
        <button
          type="button"
          className="auth-link restore-more"
          onClick={() => {
            setAll(true);
            requestAnimationFrame(() => list.current?.focus());
          }}
        >
          {t("web.restore.refused.more", { count: hidden })}
        </button>
      ) : null}
    </div>
  );
}

function Kind({ row }: { row: RestoringRow }) {
  return (
    <li className={`is-${row.state}`}>
      {row.state === "next" ? (
        <span className="restore-gap" />
      ) : (
        <Icon
          id={row.state === "done" ? "check-circle" : "refresh"}
          size={16}
        />
      )}
      <span>{row.name}</span>
      <span className="restore-count">
        {row.state === "next" ? null : (
          <span className="sr-only">
            {row.state === "done"
              ? t("web.restore.busy.done")
              : t("web.restore.busy.now")}{" "}
          </span>
        )}
        {row.text}
      </span>
    </li>
  );
}
