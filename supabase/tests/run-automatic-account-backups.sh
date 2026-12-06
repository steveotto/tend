#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -gt 1 ]; then
  echo "Usage: $0 [existing-test-database]" >&2
  exit 2
fi

database_created=0
if [ "$#" -eq 1 ]; then
  database_name="$1"
  case "$database_name" in
    ''|*[!a-zA-Z0-9_]*)
      echo "Database name must contain only letters, numbers, and underscores" >&2
      exit 2
      ;;
  esac
else
  database_name="tend_backup_test_$(date +%s)_$$"
  createdb "$database_name"
  database_created=1
fi

cleanup() {
  if [ "$database_created" -eq 1 ]; then
    dropdb --if-exists "$database_name"
  fi
}
trap cleanup EXIT

foundation_root="$(cd "$(dirname "$0")/../../foundation-preview" && pwd)"
preview_envelope="$(
  cd "$foundation_root"
  node --experimental-strip-types --input-type=module -e "
    import { createEmptyPreviewData, createPreviewEnvelope } from './src/domain/preview-state.ts';
    process.stdout.write(JSON.stringify(createPreviewEnvelope(createEmptyPreviewData())));
  "
)"

psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backup_owner_transfer.sql"
psql --set ON_ERROR_STOP=1 --set "backup_preview_envelope=$preview_envelope" --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backups.sql"
