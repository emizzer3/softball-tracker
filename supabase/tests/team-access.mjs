import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const sql = value => "'" + value + "'"
const A = sql(id(10))
const B = sql(id(20))
await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users(id uuid primary key, email_confirmed_at timestamptz);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  create table public.teams(id uuid primary key, name text, division text,
    pin_hash text, short_id text, created_at timestamptz default now());
  create table public.team_data(id uuid primary key default gen_random_uuid(),
    team_id uuid references teams(id), key text, value jsonb, updated_at timestamptz,
    unique(team_id, key));
  insert into auth.users values ${[1,2,3,4,5].map(n => `(${sql(id(n))}, now())`)};
  insert into teams values
    (${A}, 'Team A', '', 'legacy-placeholder', 'TMA-0000'),
    (${B}, 'Team B', '', 'legacy-placeholder', 'TMB-0000');
  insert into team_data(team_id,key,value) values
    (${A},'games','[]'),(${B},'games','[]'),(${A},'roster','[]'),
    (${A},'active_game','{}');
  grant all on teams, team_data to anon, authenticated;
`)
await db.exec(readFileSync(process.argv[2] ?? new URL('../migrations/20261217124500_team_access.sql', import.meta.url), 'utf8'))
await db.exec(`insert into auth.users values (${sql(id(6))}, null)`)
await assert.rejects(db.query(
  `insert into team_memberships values (${A},${sql(id(6))},'owner')`
), { code: '22023' })
await db.exec(`insert into team_memberships values
  (${A},${sql(id(1))},'owner'),(${A},${sql(id(2))},'manager'),
  (${A},${sql(id(3))},'scorer'),(${A},${sql(id(4))},'viewer'),
  (${B},${sql(id(5))},'owner')`)

async function actor(n) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${n ? id(n) : ''}', false);
    set role ${n ? 'authenticated' : 'anon'}`)
}

const denied = query => assert.rejects(db.query(query), { code: '42501' })
const rows = async query => (await db.query(query)).rows
const member = (team, n, role) =>
  `select public.set_team_member(${team},${sql(id(n))},${role ? sql(role) : 'null'})`

await actor(0)
await denied('select name from teams')
await denied('select value from team_data')
await denied(member(A, 4, 'scorer'))

await actor(4)
assert.deepEqual(await rows('select name from teams'), [{ name: 'Team A' }])
await denied('select pin_hash from teams')
assert.deepEqual(await rows('select key from team_data order by key'), [{key:'games'}, {key:'roster'}])
assert.equal((await db.query("update team_data set value = '[1]'")).affectedRows, 0)
assert.equal((await db.query('delete from team_data')).affectedRows, 0)
await denied(`insert into team_data(team_id,key,value) values (${A},'schedule','[]')`)
await denied(member(A, 4, 'scorer'))

await actor(3)
assert.equal((await db.query(`update team_data set value = '[1]' where key = 'games'`)).affectedRows, 1)
assert.equal((await db.query(`update team_data set value = '[1]' where key = 'roster'`)).affectedRows, 0)
await denied(`insert into team_data(team_id,key,value) values (${B},'schedule','[]')`)
await denied(member(A, 3, 'manager'))

await actor(2)
assert.equal((await db.query("update team_data set value = '[1]' where key = 'roster'")).affectedRows, 1)
await denied(member(A, 4, 'scorer'))

await actor(1)
assert.equal((await rows('select role from team_memberships')).length, 4)
await denied(member(A, 1, null))
await denied(member(B, 1, 'manager'))
await db.query(member(A, 4, 'scorer'))
await db.query(member(A, 3, null))
await actor(3)
assert.deepEqual(await rows('select key from team_data'), [])
await actor(4)
assert.equal((await db.query("update team_data set value = '[2]' where key='games'")).affectedRows, 1)
await actor(5)
assert.deepEqual(await rows('select name from teams'), [{ name: 'Team B' }])
await db.exec('reset role')
assert.equal((await rows('select count(*)::int as n from team_data'))[0].n, 4)
console.log('Verified anonymous denial, team separation, role-specific reads and writes, protected PINs, owner management, revocation and legacy row preservation.')
await db.close()
