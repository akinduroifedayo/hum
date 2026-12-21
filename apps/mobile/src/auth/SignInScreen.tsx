import { normaliseEmail } from "@hum/session";
import { spacing } from "@hum/tokens";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  StyleSheet,
  type TextInputInstance,
  View,
} from "react-native";
import { Icon } from "../shell/icons";
import { largeTextScale } from "../shell/layout.ts";
import { HumText, Press, useShell } from "../shell/ui";
import { authApi, type PhoneSignIn } from "./api.ts";
import {
  forgotPassword,
  guestEnded,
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
  const paused = failure?.kind === "paused";
  const [forgot, setForgot] = useState(false);
  const { colors, platform, fontScale } = useShell();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (!paused) return;
    const timer = setTimeout(() => {
      setFailure((current) => (current?.kind === "paused" ? null : current));
    }, PAUSE_MS);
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
  const guest = state.kind === "session-ended" ? state.guest : undefined;
  const title = guest
    ? guestEnded.title
    : ended
      ? sessionEnded.title
      : signIn.title(organisation);
  const help = guest
    ? guestEnded.reason[guest]
    : ended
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
      leading={
        platform === "android" ? (
          <Icon name="mail" size={18} color={colors.textSecondary} />
        ) : undefined
      }
      ref={emailRef}
      label={signIn.email}
      value={email}
      onChangeText={(text) => {
        setEmail(text);
        clearWrong();
      }}
      invalid={wrong}
      placeholder={signIn.emailPlaceholder}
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
      leading={
        platform === "android" ? (
          <Icon name="lock" size={18} color={colors.textSecondary} />
        ) : undefined
      }
      ref={passwordRef}
      label={signIn.password}
      value={password}
      onChangeText={(text) => {
        setPassword(text);
        clearWrong();
      }}
      error={wrong ? signIn.wrongDetails : undefined}
      placeholder={platform === "ios" ? signIn.passwordPlaceholder : undefined}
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

  const serverRow =
    fresh && !editingServer ? (
      <ServerRow
        key="server"
        name={serverCopy.humCloud}
        onChange={() => {
          setEditingServer(true);
          if (failure?.kind === "no-connection") setFailure(null);
        }}
      />
    ) : null;
  const useHumCloud =
    fresh && editingServer ? (
      <TextButton
        key="use-hum-cloud"
        label={serverCopy.useHumCloud}
        align="end"
        onPress={() => {
          setEditingServer(false);
          setServerText("");
          setFailure(null);
        }}
      />
    ) : null;
  const serverField =
    fresh && editingServer ? (
      <Field
        key="server-address"
        label={platform === "ios" ? serverCopy.label : serverCopy.address}
        leading={
          platform === "android" ? (
            <Icon name="globe" size={20} color={colors.textSecondary} />
          ) : undefined
        }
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
        placeholder={serverCopy.placeholder}
        keyboardType="url"
        textContentType="URL"
        clearButtonMode="while-editing"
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
    ) : null;

  return (
    <AuthFrame
      title={title}
      help={help}
      busy={loading}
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
        fresh && editingServer ? (
          <Footnote>{serverCopy.inviteFooter}</Footnote>
        ) : ended && profile ? (
          <Press
            label={`${notYou} ${sessionEnded.differentEmail}`}
            onPress={() => dispatch({ type: "different-email" })}
            style={styles.notYou}
          >
            <HumText type="body" color={colors.textMuted} style={styles.center}>
              {notYouLead}
              <HumText
                type="body"
                color={colors.textPrimary}
                style={styles.strong}
              >
                {sessionEnded.differentEmail}
              </HumText>
            </HumText>
          </Press>
        ) : (
          <Footnote>{signIn.footer}</Footnote>
        )
      }
    >
      {ended && !guest && queued > 0 ? (
        <Note
          tone="amber"
          icon="upload"
          chip={sessionEnded.queuedChip(queued)}
          body={sessionEnded.queuedBody(queued)}
        />
      ) : null}
      {paused ? (
        <Note
          tone="redline"
          icon="lock"
          title={signIn.paused.title}
          body={signIn.paused.body}
          action={
            <TextButton
              label={signIn.paused.retry}
              align="start"
              onPress={() => {
                setFailure(null);
                setPassword("");
                passwordRef.current?.focus();
              }}
            />
          }
        />
      ) : null}
      {failure?.kind === "no-connection" ? (
        <Note
          tone="neutral"
          icon="no-connection"
          title={signIn.noConnection.title}
          body={signIn.noConnection.body}
        />
      ) : null}
      <View style={platform === "ios" ? styles.groupIos : styles.groupAndroid}>
        <FieldGroup aside={platform === "ios" ? useHumCloud : undefined}>
          {serverRow}
          {serverField}
          {platform === "android" ? useHumCloud : null}
          {emailField}
          {passwordField}
        </FieldGroup>
        <TextButton
          label={signIn.forgot}
          align={
            platform === "ios" && fontScale < largeTextScale ? "end" : "start"
          }
          onPress={() => setForgot(true)}
        />
      </View>
    </AuthFrame>
  );
}

const styles = StyleSheet.create({
  groupIos: { gap: spacing.md },
  groupAndroid: { gap: spacing.lg },
  center: { textAlign: "center" },
  strong: { fontWeight: "600" },
  notYou: {
    minHeight: 44,
    marginVertical: -spacing.md,
    justifyContent: "center",
  },
});
