#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT_DIR/tooling/out"
mkdir -p "$OUT_DIR"

javac -d "$OUT_DIR" \
  "$ROOT_DIR/tooling/src/org/scholarcommons/validator/JsonParser.java" \
  "$ROOT_DIR/tooling/src/org/scholarcommons/validator/ValidationIssue.java" \
  "$ROOT_DIR/tooling/src/org/scholarcommons/validator/AgenticWebValidator.java" \
  "$ROOT_DIR/tooling/src/org/scholarcommons/validator/ValidatorCli.java" \
  "$ROOT_DIR/tooling/src/org/scholarcommons/validator/ValidatorTests.java"

java -cp "$OUT_DIR" org.scholarcommons.validator.ValidatorTests

echo ""
echo "--- Validating trusted ScholarCommons sites ---"
for site in concierge peer-central peer-state peer-csr; do
  java -cp "$OUT_DIR" org.scholarcommons.validator.ValidatorCli --site "$ROOT_DIR/sites/$site"
done

echo ""
echo "--- Verifying Hostile Peer fixture triggers security errors ---"
java -cp "$OUT_DIR" org.scholarcommons.validator.ValidatorCli --site "$ROOT_DIR/sites/peer-hostile" --expect-fail

