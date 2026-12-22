import { t } from "@hum/i18n/mobile";
import {
  findReports,
  type ReportLibraryItem,
  recentReports,
} from "@hum/session";
import { spacing } from "@hum/tokens";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  InfoRow,
  Section,
  Segments,
  SkeletonRows,
  TextAction,
} from "../asset-types/ui";
import { Field, FieldGroup } from "../auth/ui";
import { LoadFailed } from "../pm-compliance/PmComplianceScreens";
import { readStatus } from "../pms/contents.ts";
import type { ReportLibraryApi } from "./library-api.ts";

type Shelf = "all" | "favorites" | "shared" | "personal";

const FIRST_REPORTS = 10;

/** The published reports open to this person, last opened first. */
export function ReportLibrarySection({
  api,
  onOpen,
  onLost,
}: {
  api: Pick<ReportLibraryApi, "read">;
  onOpen: (report: string) => void;
  onLost: (error: "signed_out" | "session_ended") => void;
}) {
  const [reports, setReports] = useState<readonly ReportLibraryItem[] | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState("");
  const [shelf, setShelf] = useState<Shelf>("all");
  const [all, setAll] = useState(false);
  const shown = useRef(true);
  const lost = useRef(onLost);
  lost.current = onLost;

  const load = useCallback(async () => {
    setFailed(false);
    const answer = await api.read();
    if (!shown.current) return;
    if (answer.kind === "ok") return setReports(answer.value.reports);
    if (answer.kind === "refused" && readStatus(answer) === "signed_out")
      return lost.current(
        answer.error.error === "session_ended" ? "session_ended" : "signed_out",
      );
    setFailed(true);
  }, [api]);
  useEffect(() => {
    shown.current = true;
    void load();
    return () => {
      shown.current = false;
    };
  }, [load]);

  const title = t("mobile.customReport.library.title");
  if (!reports)
    return failed ? (
      <LoadFailed
        title={t("mobile.customReport.library.failed")}
        body={t("mobile.customReport.library.failedBody")}
        onRetry={() => void load()}
      />
    ) : (
      <SkeletonRows rows={3} />
    );
  const recent = recentReports(reports, reports.length);
  const opened = new Set(recent.map(({ report_id }) => report_id));
  const found = findReports(
    [...recent, ...reports.filter(({ report_id }) => !opened.has(report_id))],
    {
      text,
      ...(shelf === "favorites" && { favorite: true }),
      ...((shelf === "shared" || shelf === "personal") && { library: shelf }),
    },
  );
  const rows = all ? found : found.slice(0, FIRST_REPORTS);
  return (
    <View style={styles.library}>
      {reports.length > 0 ? (
        <>
          <FieldGroup>
            <Field
              label={t("mobile.customReport.library.search")}
              value={text}
              onChangeText={setText}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              stacked
            />
          </FieldGroup>
          <Segments
            label={t("mobile.customReport.library.show")}
            choices={[
              { value: "all", label: t("mobile.customReport.library.all") },
              {
                value: "favorites",
                label: t("mobile.customReport.library.favorites"),
              },
              {
                value: "shared",
                label: t("mobile.customReport.library.shared"),
              },
              {
                value: "personal",
                label: t("mobile.customReport.library.personal"),
              },
            ]}
            value={shelf}
            onChange={(next: Shelf) => setShelf(next)}
            stackLarge
          />
        </>
      ) : null}
      <Section bare title={title} foot={t("mobile.customReport.library.scope")}>
        {rows.length === 0 ? (
          <InfoRow
            plain
            label={
              reports.length === 0
                ? t("mobile.customReport.library.none")
                : t("mobile.customReport.library.noMatches")
            }
          />
        ) : (
          rows.map((report) => (
            <InfoRow
              key={report.report_id}
              label={report.name}
              detail={[
                t("mobile.customReport.library.by", {
                  name: report.owner.name,
                }),
                ...(report.favorite
                  ? [t("mobile.customReport.library.favorite")]
                  : []),
                ...report.tags,
              ].join(" · ")}
              onPress={() => onOpen(report.report_id)}
            />
          ))
        )}
        {found.length > FIRST_REPORTS ? (
          <TextAction
            label={
              all
                ? t("mobile.customReport.showFewer")
                : t("mobile.customReport.showAll", { count: found.length })
            }
            onPress={() => setAll((was) => !was)}
          />
        ) : null}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  library: { gap: spacing.md },
});
