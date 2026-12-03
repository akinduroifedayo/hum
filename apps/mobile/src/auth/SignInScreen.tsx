import { normaliseEmail } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { HumText, Press, useShell } from "../shell/ui";
import { authApi, type PhoneSignIn } from "./api.ts";
import {
  forgotPassword,
  server as serverCopy,
  sessionEnded,
  signIn,
} from "./copy.ts";
import type { AppEvent, AppState, ServerChoice } from "./machine.ts";
import { firstName } from "./profile.ts";
import {
  devBuild,
  displayServer,
  mayCarryCredentials,
  normaliseServer,
} from "./server.ts";
import {
  AuthFrame,
  EyeButton,
  Field,
  FieldGroup,
  Footnote,
  Note,
  PrimaryButton,
  ServerRow,
  TextButton,
} from "./ui";

/** Foundation rule 8: 10 wrong tries pause sign-in for 15 minutes. */
const PAUSE_MS = 15 * 60 * 1000;

type Failure =
  | { kind: "wrong" }
  | { kind: "paused" }
  | { kind: "no-connection" }
  | { kind: "unreachable"; address: string }
  | { kind: "insecure"; address: string }
  | { kind: "bad-address" };

export type SignInState = Extract<
  AppState,
  { kind: "sign-in" } | { kind: "session-ended" }
>;

export function SignInScreen({
  state,
  humCloud,
  queued,
  deviceId,
  dispatch,
  onSignedIn,
}: {
  state: SignInState;
  humCloud: string;
  /** This person's queued changes, for the session-ended note. */
  queued: number;
  deviceId: () => Promise<string>;
  dispatch: (event: AppEvent) => void;
  onSignedIn: (server: string, answer: PhoneSignIn) => Promise<void>;
}) {
  const ended = state.kind === "session-ended";
  const fresh = state.kind === "sign-in" ? state.server : null;
  const profile = state.profile;
  const [email, setEmail] = useState(
    state.kind === "sign-in" ? state.email : state.profile.view.person.email,
  );
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [editingServer, setEditingServer] = useState(fresh?.custom ?? false);
  const [serverText, setServerText] = useState(
    fresh?.custom ? displayServer(fresh.address) : "",
  );
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(
    state.kind === "sign-in" && state.notice === "no-connection"
      ? { kind: "no-connection" }
      : null,
  );
  const [paused, setPaused] = useState(false);
  const [forgot, setForgot] = useState(false);
  const { colors, platform } = useShell();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (!paused) return;
    const timer = setTimeout(() => setPaused(false), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [paused]);

  const fail = (next: Failure) => {
    setFailure(next);
    const said =
      next.kind === "wrong"
        ? signIn.wrongDetails
        : next.kind === "paused"
          ? signIn.paused.title
          : next.kind === "no-connection"
            ? signIn.noConnection.title
            : next.kind === "unreachable"
              ? serverCopy.unreachable(next.address)
              : next.kind === "insecure"
                ? serverCopy.insecure(next.address)
                : serverCopy.badAddress;
    AccessibilityInfo.announceForAccessibility(said);
  };

  async function submit() {
    if (loading || paused) return;
    const address = fresh
      ? editingServer
        ? normaliseServer(serverText)
        : humCloud
      : (profile?.server ?? humCloud);
    if (address === null) return fail({ kind: "bad-address" });
    const custom = address !== humCloud;
    if (fresh && custom && !mayCarryCredentials(address, devBuild))
      return fail({ kind: "insecure", address: displayServer(address) });
    const offline = (): Failure =>
      fresh && custom
        ? { kind: "unreachable", address: displayServer(address) }
        : { kind: "no-connection" };
    setLoading(true);
    setFailure(null);
    const api = authApi(address);
    if (fresh) {
      const setup = await api.setupState();
      if (setup.kind !== "ok") {
        setLoading(false);
        return fail(offline());
      }
      const choice: ServerChoice = { address, custom };
      if (setup.value === "new") {
        dispatch({ type: "setup-checked", server: choice, answer: "new" });
        return;
      }
    }
    const answer = await api.signIn({
      email: normaliseEmail(email),
      password,
      client: "phone",
      device_id: await deviceId(),
    });
    if (answer.kind === "ok") return onSignedIn(address, answer.value);
    setLoading(false);
    if (answer.kind === "unreachable") return fail(offline());
    if (answer.error.error === "paused") {
      setPassword("");
      setPaused(true);
      return fail({ kind: "paused" });
    }
    fail({ kind: "wrong" });
    passwordRef.current?.focus();
  }

  if (forgot)
    return (
      <AuthFrame
        title={forgotPassword.title}
        help={forgotPassword.body}
        primary={
          <PrimaryButton
            label={forgotPassword.back}
            onPress={() => setForgot(false)}
          />
        }
      >
        <Note tone="neutral" body={forgotPassword.note} />
      </AuthFrame>
    );

  const organisation = profile?.view.organisation.name ?? null;
  const title = ended ? sessionEnded.title : signIn.title(organisation);
  const help = ended
    ? sessionEnded.body(organisation ?? "")
    : state.notice === "signed-out"
      ? signIn.signedOut
      : state.notice === "already-set-up"
        ? signIn.alreadySetUp
        : signIn.help;
  const notYou = profile ? sessionEnded.notYou(firstName(profile)) : "";
  const notYouLead = `${notYou} `;
  const wrong = failure?.kind === "wrong";
  const clearWrong = () => {
    if (wrong) setFailure(null);
  };

  const emailField = (
    <Field
      key="email"
      ref={emailRef}
      label={signIn.email}
      value={email}
      onChangeText={(text) => {
        setEmail(text);
        clearWrong();
      }}
      editable={!loading}
      invalid={wrong}
      keyboardType="email-address"
      textContentType="username"
      autoComplete="email"
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="next"
      submitBehavior="submit"
      onSubmitEditing={() => passwordRef.current?.focus()}
    />
  );
  const passwordField = (
    <Field
      key="password"
      ref={passwordRef}
      label={signIn.password}
      value={password}
      onChangeText={(text) => {
        setPassword(text);
        clearWrong();
      }}
      editable={!loading}
      error={wrong ? signIn.wrongDetails : undefined}
      secureTextEntry={!showPassword}
      textContentType="password"
      autoComplete="current-password"
      autoCapitalize="none"
      autoCorrect={false}
      autoFocus={ended}
      returnKeyType="go"
      onSubmitEditing={submit}
      trailing={
        <EyeButton
          shown={showPassword}
          onPress={() => setShowPassword(!showPassword)}
        />
      }
    />
  );

  const serverName = editingServer
    ? displayServer(serverText)
    : serverCopy.humCloud;
  const serverRow =
    fresh && !editingServer ? (
      <ServerRow
        key="server"
        name={serverName}
        onChange={() => {
          setEditingServer(true);
          if (failure?.kind === "no-connection") setFailure(null);
        }}
      />
    ) : null;
  const serverField =
    fresh && editingServer ? (
      <FieldGroup
        footer={
          <View>
            <TextButton
              label={serverCopy.useHumCloud}
              align="start"
              onPress={() => {
                setEditingServer(false);
                setServerText("");
                setFailure(null);
              }}
            />
            <Footnote>{serverCopy.inviteFooter}</Footnote>
          </View>
        }
      >
        <Field
          label={serverCopy.address}
          value={serverText}
          onChangeText={(text) => {
            setServerText(text);
            if (
              failure?.kind === "unreachable" ||
              failure?.kind === "insecure" ||
              failure?.kind === "bad-address"
            )
              setFailure(null);
          }}
          editable={!loading}
          placeholder={serverCopy.placeholder}
          keyboardType="url"
          textContentType="URL"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => emailRef.current?.focus()}
          help={serverCopy.help}
          error={
            failure?.kind === "unreachable"
              ? serverCopy.unreachable(failure.address)
              : failure?.kind === "insecure"
                ? serverCopy.insecure(failure.address)
                : failure?.kind === "bad-address"
                  ? serverCopy.badAddress
                  : undefined
          }
        />
      </FieldGroup>
    ) : null;

  return (
    <AuthFrame
      title={title}
      help={help}
      primary={
        <PrimaryButton
          label={signIn.primary}
          loadingLabel={signIn.loading}
          loading={loading}
          disabled={paused}
          onPress={submit}
        />
      }
      footnote={
        ended && profile ? (
          <Press
            label={`${notYou} ${sessionEnded.differentEmail}`}
            onPress={() => dispatch({ type: "different-email" })}
            style={styles.notYou}
          >
            <HumText
              type="body"
              color={colors.textSecondary}
              style={styles.center}
            >
              {notYouLead}
              <HumText type="body" color={colors.focus} style={styles.strong}>
                {sessionEnded.differentEmail}
              </HumText>
            </HumText>
          </Press>
        ) : (
          <Footnote>{signIn.footer}</Footnote>
        )
      }
    >
      {ended && queued > 0 ? (
        <Note
          tone="amber"
          chip={sessionEnded.queuedChip(queued)}
          body={sessionEnded.queuedBody(queued)}
        />
      ) : null}
      {failure?.kind === "paused" ? (
        <Note
          tone="redline"
          title={signIn.paused.title}
          body={signIn.paused.body}
        />
      ) : null}
      {failure?.kind === "no-connection" ? (
        <Note
          tone="neutral"
          title={signIn.noConnection.title}
          body={signIn.noConnection.body}
        />
      ) : null}
      {serverField}
      {platform === "android" && serverRow}
      <View style={styles.group}>
        <FieldGroup>
          {platform === "ios" && serverRow}
          {emailField}
          {passwordField}
        </FieldGroup>
        <TextButton
          label={signIn.forgot}
          align="start"
          onPress={() => setForgot(true)}
        />
      </View>
    </AuthFrame>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.unit },
  center: { textAlign: "center" },
  strong: { fontWeight: "600" },
  notYou: { minHeight: 44, justifyContent: "center" },
});
