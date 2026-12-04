import { normaliseSiteCode, type SetupField } from "@hum/session";
import { useNetworkState } from "expo-network";
import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, type TextInputInstance } from "react-native";
import { useShell } from "../shell/ui";
import { authApi, type PhoneSignIn } from "./api.ts";
import { firstRun, signIn } from "./copy.ts";
import {
  choices,
  emptyForm,
  type FieldProblem,
  type FirstRunForm,
  problemText,
  setupRequest,
  siteNamePlaceholder,
  stepOf,
  stepProblem,
  timeZoneLabel,
  unitChoices,
} from "./first-run.ts";
import type { AppEvent, AppState, FirstRunStep } from "./machine.ts";
import { Picker } from "./Picker";
import {
  AuthFrame,
  ChoiceField,
  EyeButton,
  Field,
  FieldGroup,
  Footnote,
  Note,
  PrimaryButton,
  SegmentedField,
  StepHeader,
  TextButton,
} from "./ui";

export function FirstRunScreen({
  state,
  deviceId,
  dispatch,
  onSignedIn,
}: {
  state: Extract<AppState, { kind: "first-run" }>;
  deviceId: () => Promise<string>;
  dispatch: (event: AppEvent) => void;
  onSignedIn: (
    server: string,
    answer: PhoneSignIn,
    siteCode: string,
  ) => Promise<void>;
}) {
  const { step } = state;
  const { platform } = useShell();
  const passwordPlaceholder =
    platform === "ios" ? signIn.passwordPlaceholder : undefined;
  const [form, setForm] = useState<FirstRunForm>(emptyForm);
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [failure, setFailure] = useState<"no-connection" | "failed" | null>(
    null,
  );
  const networkDown = useNetworkState().isConnected === false;
  const waiting = step === 2 && networkDown;
  const note = waiting ? "no-connection" : failure;
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [picking, setPicking] = useState<"timeZone" | "currency" | null>(null);
  const refs = {
    email: useRef<TextInputInstance>(null),
    password: useRef<TextInputInstance>(null),
    siteCode: useRef<TextInputInstance>(null),
  };
  const timeZones = useMemo(
    () => choices("timeZone", form.timeZone),
    [form.timeZone],
  );
  const currencies = useMemo(
    () => choices("currency", form.currency),
    [form.currency],
  );

  const show = (next: FieldProblem) => {
    setProblem(next);
    AccessibilityInfo.announceForAccessibility(next.text);
    const to = stepOf(next.field);
    if (to !== step) dispatch({ type: "first-run-step", step: to });
  };

  const set =
    (key: Exclude<keyof FirstRunForm, "units">, field: SetupField) =>
    (value: string) => {
      setForm((f) => ({ ...f, [key]: value }));
      if (problem?.field === field) setProblem(null);
    };

  useEffect(() => {
    if (!networkDown)
      setFailure((last) => (last === "no-connection" ? null : last));
  }, [networkDown]);

  const errorFor = (field: SetupField) =>
    problem?.field === field ? problem.text : undefined;

  async function next() {
    if (loading || waiting) return;
    const found = stepProblem(form, step);
    if (found) return show(found);
    setProblem(null);
    if (step < 2) {
      dispatch({ type: "first-run-step", step: (step + 1) as FirstRunStep });
      return;
    }
    setLoading(true);
    setFailure(null);
    const answer = await authApi(state.server.address).setup(
      setupRequest(form, await deviceId()),
    );
    if (answer.kind === "ok")
      return onSignedIn(
        state.server.address,
        answer.value,
        normaliseSiteCode(form.siteCode),
      );
    setLoading(false);
    if (answer.kind === "unreachable") {
      setFailure("no-connection");
      AccessibilityInfo.announceForAccessibility(firstRun.noConnection.title);
      return;
    }
    const { error } = answer;
    if (error.error === "already_set_up")
      return dispatch({ type: "already-set-up" });
    if (error.error === "invalid")
      return show({
        field: error.field,
        text: problemText(error.field, error.problem),
      });
    setFailure("failed");
    AccessibilityInfo.announceForAccessibility(firstRun.problems.failed);
  }

  function back() {
    setProblem(null);
    setFailure(null);
    if (step === 0) dispatch({ type: "first-run-cancel" });
    else dispatch({ type: "first-run-step", step: (step - 1) as FirstRunStep });
  }

  const copy = firstRun.steps[step];
  const organisation = form.organisation.trim();

  return (
    <AuthFrame
      header={<StepHeader step={step} />}
      title={copy.title}
      help={copy.intro(organisation)}
      busy={loading}
      primary={
        <>
          {note === "failed" ? (
            <Note tone="redline" body={firstRun.problems.failed} />
          ) : null}
          <PrimaryButton
            label={step === 2 ? firstRun.create : firstRun.next}
            loadingLabel={firstRun.creating(organisation)}
            loading={loading}
            disabled={waiting}
            onPress={next}
          />
        </>
      }
      below={<TextButton label={firstRun.back} tone="neutral" onPress={back} />}
      footnote={copy.footer ? <Footnote>{copy.footer}</Footnote> : null}
    >
      {note === "no-connection" ? (
        <Note
          tone="neutral"
          icon="no-connection"
          title={firstRun.noConnection.title}
          body={firstRun.noConnection.body}
        />
      ) : null}
      {step === 0 ? (
        <FieldGroup>
          <Field
            label={firstRun.organisation}
            stacked
            value={form.organisation}
            placeholder={firstRun.organisationPlaceholder}
            onChangeText={set("organisation", "organisation.name")}
            error={errorFor("organisation.name")}
            help={firstRun.organisationHelp}
            autoCapitalize="words"
            autoFocus
            returnKeyType="next"
            onSubmitEditing={next}
          />
        </FieldGroup>
      ) : null}
      {step === 0 ? (
        <SegmentedField
          label={firstRun.units}
          choices={unitChoices}
          value={form.units}
          onChange={(units) => {
            setForm((f) => ({ ...f, units }));
            if (problem?.field === "organisation.units") setProblem(null);
          }}
          error={errorFor("organisation.units")}
          help={firstRun.unitsHelp}
        />
      ) : null}
      {step === 1 ? (
        <FieldGroup>
          <Field
            label={firstRun.name}
            wraps
            value={form.name}
            placeholder={firstRun.namePlaceholder}
            onChangeText={set("name", "admin.name")}
            error={errorFor("admin.name")}
            textContentType="name"
            autoComplete="name"
            autoCapitalize="words"
            autoFocus
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.email.current?.focus()}
          />
          <Field
            ref={refs.email}
            label={firstRun.email}
            wraps
            value={form.email}
            placeholder={signIn.emailPlaceholder}
            onChangeText={set("email", "admin.email")}
            error={errorFor("admin.email")}
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => refs.password.current?.focus()}
          />
          <Field
            ref={refs.password}
            label={firstRun.password}
            value={form.password}
            onChangeText={set("password", "admin.password")}
            error={errorFor("admin.password")}
            help={firstRun.passwordHelp}
            placeholder={passwordPlaceholder}
            secureTextEntry={!showPassword}
            textContentType="newPassword"
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="next"
            onSubmitEditing={next}
            trailing={
              <EyeButton
                shown={showPassword}
                onPress={() => setShowPassword(!showPassword)}
              />
            }
          />
        </FieldGroup>
      ) : null}
      {step === 2 ? (
        <>
          <FieldGroup>
            <Field
              label={firstRun.siteName}
              value={form.siteName}
              placeholder={siteNamePlaceholder(platform)}
              onChangeText={set("siteName", "site.name")}
              error={errorFor("site.name")}
              autoCapitalize="words"
              autoFocus
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => refs.siteCode.current?.focus()}
            />
            <Field
              ref={refs.siteCode}
              label={firstRun.siteCode}
              value={form.siteCode}
              placeholder={firstRun.siteCodePlaceholder}
              onChangeText={set("siteCode", "site.code")}
              error={errorFor("site.code")}
              help={firstRun.siteCodeHelp}
              mono
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={4}
              returnKeyType="done"
            />
          </FieldGroup>
          <FieldGroup>
            <ChoiceField
              label={firstRun.timeZone}
              value={
                form.timeZone ? timeZoneLabel(form.timeZone) : firstRun.choose
              }
              error={errorFor("site.time_zone")}
              onPress={() => setPicking("timeZone")}
            />
            <ChoiceField
              label={firstRun.currency}
              value={
                form.currency
                  ? firstRun.currencyValue(form.currency)
                  : firstRun.choose
              }
              error={errorFor("site.currency")}
              help={firstRun.fromPhone}
              onPress={() => setPicking("currency")}
            />
          </FieldGroup>
          <Picker
            visible={picking !== null}
            title={
              picking === "currency" ? firstRun.currency : firstRun.timeZone
            }
            options={picking === "currency" ? currencies : timeZones}
            selected={picking === "currency" ? form.currency : form.timeZone}
            labelOf={
              picking === "currency" ? firstRun.currencyValue : timeZoneLabel
            }
            onPick={(value) => {
              if (picking === "currency")
                set("currency", "site.currency")(value.toUpperCase());
              else set("timeZone", "site.time_zone")(value);
              setPicking(null);
            }}
            onClose={() => setPicking(null)}
          />
        </>
      ) : null}
    </AuthFrame>
  );
}
