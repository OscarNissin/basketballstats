-- Jakaminen: oikeudet, jakoavain, liittyminen, muutosten lähetys ja haku, rajat ja siivous. Vain synteettistä dataa.
do $$
declare v jsonb; t text; t2 text; r jsonb; i int;
begin
  -- Oikeudet: anon ei näe tauluja, vain neljä funktiota
  if has_table_privilege('anon', 'games', 'select') or has_table_privilege('anon', 'ops', 'select')
     or has_table_privilege('anon', 'attempts', 'select') then raise exception 'anon näkee taulun'; end if;
  if has_function_privilege('anon', 'daily_cleanup()', 'execute') or has_function_privilege('anon', 'game_by_token(text)', 'execute')
     or not has_function_privilege('anon', 'pull_ops(text, bigint)', 'execute') then raise exception 'funktio-oikeudet'; end if;

  -- Jakaminen: avain palautetaan, tallennetaan vain tiivisteenä
  v := share_game('{"home":{"name":"TESTI Koti","players":[]},"away":{"name":"TESTI Vieras","players":[]},"events":[],"period":"Q1","seq":1}');
  t := v ->> 'token';
  if t !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'avaimen muoto %', t; end if;
  if exists (select 1 from games where token_hash = t or base::text like '%' || t || '%') then raise exception 'avain selkokielisenä'; end if;

  -- Liittyminen: laitteet numeroidaan 1, 2, ...; tuntematon avain
  r := join_game(t);
  if (r ->> 'slot')::int <> 1 or r -> 'base' -> 'home' ->> 'name' <> 'TESTI Koti' then raise exception 'join %', r; end if;
  if (join_game(t) ->> 'slot')::int <> 2 then raise exception 'join 2'; end if;
  begin perform join_game('väärä'); raise exception 'tuntematon avain kelpasi'; exception when others then
    if sqlerrm <> 'err_not_found' then raise; end if; end;

  -- Lähetys ja haku: järjestys, sama cid ohitetaan, since rajaa
  perform push_ops(t, '[{"cid":"0.1","op":{"op":"add"}},{"cid":"1.1","op":{"op":"del","id":1}}]');
  perform push_ops(t, '[{"cid":"0.1","op":{"op":"add"}},{"cid":"0.2","op":{"op":"meta"}}]');
  r := pull_ops(t, 0);
  if jsonb_array_length(r -> 'ops') <> 3 or (r ->> 'more')::boolean then raise exception 'pull %', r; end if;
  if r -> 'ops' -> 0 ->> 'cid' <> '0.1' or r -> 'ops' -> 2 ->> 'cid' <> '0.2' or r -> 'ops' -> 1 -> 'op' ->> 'op' <> 'del' then raise exception 'järjestys %', r; end if;
  if jsonb_array_length(pull_ops(t, (r -> 'ops' -> 1 ->> 'n')::bigint) -> 'ops') <> 1 then raise exception 'since'; end if;
  if (select op_count from games where token_hash = token_hash(t)) <> 3 then raise exception 'op_count'; end if;

  -- Toinen ottelu ei näe ensimmäisen muutoksia
  t2 := share_game('{}') ->> 'token';
  if jsonb_array_length(pull_ops(t2, 0) -> 'ops') <> 0 then raise exception 'ottelut sekaisin'; end if;

  -- Rajat: virheellinen muutos, liian monta kerralla, liian suuri muutos, liian suuri ottelu
  begin perform push_ops(t, '[{"cid":1,"op":{}}]'); raise exception 'cid luku kelpasi'; exception when others then
    if sqlerrm <> 'err_invalid' then raise; end if; end;
  begin perform push_ops(t, (select jsonb_agg(jsonb_build_object('cid', 'x' || g, 'op', '{}'::jsonb)) from generate_series(1, 201) g));
    raise exception '201 kelpasi'; exception when others then if sqlerrm <> 'err_too_large' then raise; end if; end;
  begin perform push_ops(t, jsonb_build_array(jsonb_build_object('cid', 'iso', 'op', jsonb_build_object('s', repeat('a', 4001)))));
    raise exception 'iso muutos kelpasi'; exception when others then if sqlerrm <> 'err_invalid' then raise; end if; end;
  begin perform share_game(jsonb_build_object('s', repeat('a', 1000001))); raise exception 'iso ottelu kelpasi'; exception when others then
    if sqlerrm <> 'err_too_large' then raise; end if; end;
  update games set op_count = 19999 where token_hash = token_hash(t);
  begin perform push_ops(t, '[{"cid":"y1","op":{}},{"cid":"y2","op":{}}]'); raise exception 'täysi kelpasi'; exception when others then
    if sqlerrm <> 'err_game_full' then raise; end if; end;

  -- Haku sivuttain: 500 kerralla
  t2 := share_game('{}') ->> 'token';
  for i in 0..2 loop
    perform push_ops(t2, (select jsonb_agg(jsonb_build_object('cid', i || '.' || g, 'op', '{}'::jsonb)) from generate_series(1, 200) g));
  end loop;
  r := pull_ops(t2, 0);
  if jsonb_array_length(r -> 'ops') <> 500 or not (r ->> 'more')::boolean then raise exception 'sivutus'; end if;
  r := pull_ops(t2, (r -> 'ops' -> 499 ->> 'n')::bigint);
  if jsonb_array_length(r -> 'ops') <> 100 or (r ->> 'more')::boolean then raise exception 'sivutus 2'; end if;

  -- Siivous: 30 päivää muuttamatta ollut ottelu muutoksineen poistuu, muut jäävät
  update games set updated_at = now() - interval '31 days' where token_hash = token_hash(t);
  perform daily_cleanup();
  if exists (select 1 from games where token_hash = token_hash(t)) or exists (select 1 from ops o join games g on g.id = o.game_id where g.token_hash = token_hash(t))
    then raise exception 'siivous'; end if;
  if not exists (select 1 from games where token_hash = token_hash(t2)) then raise exception 'siivous liikaa'; end if;
end $$;

-- IP-raja: 20 jakoa tunnissa samasta osoitteesta
set local request.headers = '{"cf-connecting-ip":"192.0.2.1"}';
do $$
declare i int;
begin
  for i in 1..20 loop perform share_game('{}'); end loop;
  begin perform share_game('{}'); raise exception 'IP-raja ei toiminut'; exception when others then
    if sqlerrm <> 'err_rate_limit' then raise; end if; end;
  if exists (select 1 from attempts where key = '192.0.2.1') then raise exception 'IP selkokielisenä'; end if;
end $$;
