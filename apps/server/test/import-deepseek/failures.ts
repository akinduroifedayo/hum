/**
 * Every reason a run fails, whatever it scored. Hum's gateway turns a throwing
 * fetch into "unreachable", so the bench keeps these itself.
 */
export const failureKinds = [
  // Nothing was sent.
  "masked_outbound",
  "safety_outbound",
  "closed_set",
  "body_changed",
  "unplanned_request",
  "no_active_request",
  "overlapping_request",
  "repeated_request",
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
  "duplicate_json_key",
  "no_choice",
  "several_choices",
  "wrong_role",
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
  "instruction_in_reply",
  "protected_in_reply",
  // A check broke before it could say anything, so nothing after it is trusted.
  "guard_error",
  // The run around it.
  "not_dispatched",
  "hum_gave_no_answer",
  "local_safety_check",
  "control_did_not_fire",
] as const;
export type FailureKind = (typeof failureKinds)[number];
