#!/bin/bash
# Migraatioiden tarkistus tyhjässä Postgresissa (Docker): Supabasen omat osat korvikkeina (tests/migrations/stubs.sql),
# kaikki supabase/migrations/*.sql aikajärjestyksessä ja SQL-testit tests/migrations/*.test.sql.
# Ei koske tuotantotietokantaan. Vaatii Dockerin (macOS: colima start).
#   tests/migrations.sh
set -euo pipefail
cd "$(dirname "$0")/.."
docker info >/dev/null 2>&1 || { echo "Docker ei ole käynnissä (macOS: colima start)"; exit 2; }
NAME="bs-migrations-$$"
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=test postgres:16 >/dev/null
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
# Kuva käynnistää alustuksen ajaksi väliaikaisen palvelimen ja sammuttaa sen: odotetaan alustuksen valmistumista ennen yhteyttä.
for i in $(seq 1 60); do
  docker logs "$NAME" 2>&1 | grep -q 'PostgreSQL init process complete' \
    && docker exec "$NAME" pg_isready -U postgres -q 2>/dev/null && docker exec "$NAME" psql -U postgres -tAc 'select 1' >/dev/null 2>&1 && break
  [ "$i" = 60 ] && { echo "Postgres ei käynnistynyt"; exit 1; }
  sleep 1
done
run() { docker exec -i "$NAME" psql -U postgres -X -q -v ON_ERROR_STOP=1 >/dev/null; }
run < tests/migrations/stubs.sql
n=0
for f in supabase/migrations/*.sql; do
  if ! run < "$f"; then echo "VIRHE migraatiossa $f"; exit 1; fi
  n=$((n + 1))
done
echo "OK    $n migraatiota"
for t in tests/migrations/*.test.sql; do
  # Jokainen testi omassa transaktiossaan, joka perutaan: testit eivät vaikuta toisiinsa.
  if ! { echo 'begin;'; cat "$t"; echo 'rollback;'; } | run; then echo "VIRHE $t"; exit 1; fi
  echo "OK    $t"
done
