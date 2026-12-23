-- Supabasen omien osien korvikkeet migraatioiden tarkistukseen tavallisessa Postgresissa (tests/migrations.sh).
create role anon nologin; create role authenticated nologin; create role service_role nologin;
