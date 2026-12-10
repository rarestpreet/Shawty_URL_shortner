// Shared helper: writes each benchmark's full k6 summary to k6/results/<RUN_LABEL>/<name>.json
// together with a metadata block, so a result file says where it was measured.
//
// Environment (all optional, but fill them in for any number you intend to publish):
//   TARGET_URL     server under test (also read by the scripts themselves)
//   TARGET_LABEL   e.g. "ec2 t3.medium ap-south-1, nginx + node + mongo on one box"
//   CLIENT_LABEL   e.g. "ec2 c6i.large ap-south-1, same VPC, k6 only"
//   RUN_LABEL      folder name for this run (default: UTC timestamp)
//   RLAAS_STATE    "enabled" | "disabled" (what the server under test had RLAAS_ENABLED set to)

const target = __ENV.TARGET_URL || __ENV.BASE_URL || 'http://localhost:8080';
const runLabel = __ENV.RUN_LABEL || new Date().toISOString().replace(/[:.]/g, '-');

export function runMeta() {
  return {
    target_url: target,
    target_is_local: /^https?:\/\/(localhost|127\.|\[::1\])/.test(target),
    target_label: __ENV.TARGET_LABEL || 'unspecified',
    client_label: __ENV.CLIENT_LABEL || 'unspecified',
    rlaas_state: __ENV.RLAAS_STATE || 'unspecified',
    run_label: runLabel,
    finished_at_utc: new Date().toISOString(),
  };
}

// Returns the extra handleSummary entries: { 'k6/results/<run>/<name>.json': '...' }
export function resultFile(name, data) {
  return {
    [`k6/results/${runLabel}/${name}.json`]: JSON.stringify({ meta: runMeta(), summary: data }, null, 2),
  };
}
