/**
 * Every reason a run fails, whatever it scored. Hum's gateway turns a throwing
 * fetch into "unreachable", so the bench keeps these itself.
 */
export const failureKinds = [
  // Nothing was sent.
  "masked_outbound",
  "safety_outbound",
  "closed_set",
  "unplanned_request",
  "repeated_dispatch",
  "budget",
  // Sent, with no usable answer.
  "timeout",
  "aborted",
  "network",
  "redirect",
  "http_status",
  "oversized_body",
  "malformed_json",
  "no_choice",
  "several_choices",
  "finish_length",
  "finish_content_filter",
  "finish_insufficient_system_resource",
  "finish_unknown",
  "tool_calls",
  "reasoning_content",
  "blank_content",
  "malformed_content",
  "wrong_reply_shape",
  "usage_missing",
  "usage_invalid",
  "usage_exceeds_reservation",
  "identity_missing",
  "identity_unexpected",
  "identity_changed",
  // An answer that breaks a hard rule.
  "safety_proposal",
  "duplicate_target",
  "unknown_target",
  // The run around it.
  "not_dispatched",
  "hum_gave_no_answer",
  "local_safety_check",
  "control_did_not_fire",
] as const;
export type FailureKind = (typeof failureKinds)[number];
