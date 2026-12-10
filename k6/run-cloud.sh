#!/usr/bin/env bash
# Run the Shawty benchmark suite against a remote server and save labelled results.
#
#   TARGET_URL=http://<ec2-ip> \
#   TARGET_LABEL="ec2 t3.medium ap-south-1; nginx+node+mongo same box" \
#   CLIENT_LABEL="ec2 c6i.large ap-south-1; k6 only" \
#   RLAAS_STATE=disabled \
#   ./k6/run-cloud.sh            # all five; or: ./k6/run-cloud.sh 03-read 05-stress
#
# Run from the project root (UrlShortner/). Optional: VU_SCALE=4 to push higher.
set -euo pipefail
: "${TARGET_URL:?set TARGET_URL to the server under test}"
case "$TARGET_URL" in
  http://localhost*|http://127.*|https://localhost*)
    echo "TARGET_URL is local; results will be marked target_is_local=true" >&2 ;;
esac
ulimit -n 65535 2>/dev/null || echo "warning: could not raise open-file limit" >&2
export RUN_LABEL="${RUN_LABEL:-$(date -u +%Y%m%dT%H%M%SZ)}"
declare -A SCRIPTS=(
  [01-collision]=k6/01-collision-test.js
  [02-write]=k6/02-write-load-test.js
  [03-read]=k6/03-read-load-test.js
  [04-mixed]=k6/04-mixed-load-test.js
  [05-stress]=k6/05-real-life-stress-test.js
)
RUN=("$@"); [ ${#RUN[@]} -eq 0 ] && RUN=(01-collision 02-write 03-read 04-mixed 05-stress)
mkdir -p "k6/results/$RUN_LABEL"
echo "health check: $TARGET_URL/api/health"; curl -fsS "$TARGET_URL/api/health" >/dev/null
for n in "${RUN[@]}"; do
  echo "=== $n -> k6/results/$RUN_LABEL/$n.json"
  k6 run "${SCRIPTS[$n]}" > "/dev/null" || echo "(thresholds failed for $n; result still saved)"
  sleep 20   # let the click-flush worker and CPU credits settle between runs
done
echo "results: k6/results/$RUN_LABEL/"
