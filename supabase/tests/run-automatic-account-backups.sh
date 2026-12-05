#!/usr/bin/env bash
set -euo pipefail

database_name="tend_backup_test_$(date +%s)_$$"
database_created=0
cleanup() {
  if [ "$database_created" -eq 1 ]; then
    dropdb --if-exists "$database_name"
  fi
}
trap cleanup EXIT

createdb "$database_name"
database_created=1
psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backup_owner_transfer.sql"
psql --set ON_ERROR_STOP=1 --dbname "$database_name" \
  --file "$(dirname "$0")/automatic_account_backups.sql"
