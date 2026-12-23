-- Ottelun jakaminen usean laitteen kesken (yhteiskirjaus). Laitteet lähettävät ottelun muutoksia (src/core/game.js, applyOp) ja
-- hakevat toisten muutokset palvelimen järjestyksessä. Ottelun tunnistaa vain jakoavaimesta, joka tallennetaan tiivisteenä;
-- avain kulkee linkin #-osassa (ei lähde palvelimelle sivun latauksessa).
-- Tietosuoja: tallennetaan joukkueiden nimet, pelaajien numerot ja nimet sekä tapahtumat (käyttäjän päätös 22.12.2026).
-- Ottelu poistetaan, kun sitä ei ole muutettu 30 päivään. IP-osoitteista vain tiivisteet yrityskertoihin, jotka poistetaan vuorokaudessa.
-- Oikeudet: tauluihin ei pääsyä API:sta; vain alla luetellut security definer -funktiot.

create table games (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  base jsonb not null,
  devices int not null default 1,
  op_count int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- n kasvaa saman ottelun sisällä kirjausjärjestyksessä, koska push_ops lukitsee ottelun rivin (ks. alla).
create table ops (
  n bigint generated always as identity primary key,
  game_id uuid not null references games on delete cascade,
  cid text not null,
  op jsonb not null,
  unique (game_id, cid)
);
create index ops_game_n on ops (game_id, n);

create table attempts (
  kind text not null,
  key text not null,
  at timestamptz not null default now()
);
create index attempts_kind_key_at on attempts (kind, key, at);

alter table games enable row level security;
alter table ops enable row level security;
alter table attempts enable row level security;
revoke all on games, ops, attempts from public, anon, authenticated;

create function token_hash(p text) returns text language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex')
$$;

-- 32 satunnaista tavua kahdesta UUIDv4:stä (244 satunnaista bittiä), base64url ilman täytettä (43 merkkiä)
create function new_token() returns text language sql volatile set search_path = public as $$
  select translate(rtrim(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '='), '+/', '-_')
$$;

create function rate_limit(p_kind text, p_key text, p_max int) returns void language plpgsql set search_path = public as $$
begin
  if (select count(*) from attempts where kind = p_kind and key = p_key and at > now() - interval '1 hour') >= p_max then
    raise exception 'err_rate_limit';
  end if;
  insert into attempts (kind, key) values (p_kind, p_key);
end $$;

-- IP PostgRESTin pyyntöotsakkeista (Supabasen edustan Cloudflare asettaa cf-connecting-ip; varalla x-forwarded-for:n ensimmäinen).
create function client_ip() returns text language sql stable set search_path = public as $$
  select coalesce(nullif(btrim(h ->> 'cf-connecting-ip'), ''), nullif(btrim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''), '')
  from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb as h) x
$$;

create function game_by_token(p_token text) returns games language plpgsql stable set search_path = public as $$
declare g games;
begin
  select * into g from games where token_hash = token_hash(p_token);
  if not found then raise exception 'err_not_found'; end if;
  return g;
end $$;

-- Jakamisen aloitus: ottelu sellaisenaan (base) ja uusi jakoavain. Rajat: 20 / h / IP, 300 / h kaikki yhteensä.
create function share_game(p_base jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_token text := new_token(); v_ip text := client_ip();
begin
  if jsonb_typeof(p_base) is distinct from 'object' or octet_length(p_base::text) > 1000000 then raise exception 'err_too_large'; end if;
  perform rate_limit('share', 'all', 300);
  if v_ip <> '' then perform rate_limit('share_ip', token_hash(v_ip), 20); end if;
  insert into games (token_hash, base) values (token_hash(v_token), p_base);
  return jsonb_build_object('token', v_token);
end $$;

-- Liittyminen: laitteen numero (id-lohko, jakamisen aloittaja on 0), ottelu jakamisen alussa ja kaikki muutokset haetaan pull_opsilla.
create function join_game(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g games := game_by_token(p_token); v_slot int;
begin
  update games set devices = devices + 1 where id = g.id and devices < 1000 returning devices - 1 into v_slot;
  if v_slot is null then raise exception 'err_too_many_devices'; end if;
  return jsonb_build_object('slot', v_slot, 'base', g.base);
end $$;

-- Muutosten lähetys: enintään 200 kerralla, kukin enintään 4000 tavua, ottelussa enintään 20 000. Sama cid uudelleen ohitetaan
-- (uudelleenlähetys yhteyskatkon jälkeen). Ottelun rivin lukitus sarjallistaa saman ottelun lähetykset, joten n kasvaa
-- kirjausjärjestyksessä eikä pull_ops ohita myöhemmin näkyväksi tulevaa pienempää n:ää.
create function push_ops(p_token text, p_ops jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare g games := game_by_token(p_token); x jsonb; v_added int := 0; v_rows int;
begin
  if jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) > 200 then raise exception 'err_too_large'; end if;
  perform 1 from games where id = g.id for update;
  select op_count into g.op_count from games where id = g.id;
  for x in select value from jsonb_array_elements(p_ops) loop
    if jsonb_typeof(x -> 'cid') is distinct from 'string' or char_length(x ->> 'cid') > 40
       or jsonb_typeof(x -> 'op') is distinct from 'object' or octet_length((x -> 'op')::text) > 4000 then
      raise exception 'err_invalid';
    end if;
    if g.op_count + v_added >= 20000 then raise exception 'err_game_full'; end if;
    insert into ops (game_id, cid, op) values (g.id, x ->> 'cid', x -> 'op') on conflict (game_id, cid) do nothing;
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end loop;
  update games set op_count = op_count + v_added, updated_at = now() where id = g.id;
end $$;

-- Muutokset järjestyksessä numeron p_since jälkeen, enintään 500 kerralla (more = haettavaa on lisää).
create function pull_ops(p_token text, p_since bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g games := game_by_token(p_token); v_ops jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'cid', cid, 'op', op) order by n), '[]') into v_ops
    from (select n, cid, op from ops where game_id = g.id and n > coalesce(p_since, 0) order by n limit 501) o;
  return jsonb_build_object('ops', case when jsonb_array_length(v_ops) > 500 then v_ops - 500 else v_ops end,
    'more', jsonb_array_length(v_ops) > 500);
end $$;

-- Päivittäinen siivous: 30 päivää muuttamatta olleet ottelut ja vuorokautta vanhemmat yrityskerrat.
create function daily_cleanup() returns void language sql security definer set search_path = public as $$
  delete from games where updated_at < now() - interval '30 days';
  delete from attempts where at < now() - interval '1 day';
$$;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('tilastot-cleanup', '15 3 * * *', 'select public.daily_cleanup()');
exception when others then
  raise notice 'pg_cron ei käytettävissä, siivous pois: %', sqlerrm;
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function share_game(jsonb), join_game(text), push_ops(text, jsonb), pull_ops(text, bigint) to anon, authenticated;
