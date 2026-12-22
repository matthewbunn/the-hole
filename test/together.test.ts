import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';
import { COOKIE, mintToken } from '../server/auth.ts';
import { rid, sha256 } from '../server/lib/ids.ts';
import { peopleInDb } from '../server/lib/restore.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { TextNormalization } from '../server/lib/text.ts';
import { map } from '../server/modules/map/index.ts';
import { pair, section } from '../server/modules/map/together/core.ts';
import { setPetsForTest } from '../server/modules/map/care.ts';
import { configureHomeAssistant, currentHomeAssistant, type HomeAssistantClient } from '../server/ha.ts';

let app: ReturnType<typeof createApp>;
let root: string;
const keys = ['BURROW_TOGETHER_CONFIG','BURROW_WALL_NETS','BURROW_TRUST_PROXY'] as const;
let save: (string|undefined)[];
const config = (wall: boolean, people = ['sam', 'alex']) => writeFileSync(process.env.BURROW_TOGETHER_CONFIG!,
  JSON.stringify({ people, wall, notes: { secret: 'private setting' } }));
beforeEach(() => {
  save = keys.map(k => process.env[k]);
  root = mkdtempSync(join(tmpdir(), 'tg-test-'));
  process.env.BURROW_TOGETHER_CONFIG = join(root, 'config.json');
  process.env.BURROW_WALL_NETS = '127.0.0.1';
  process.env.BURROW_TRUST_PROXY = '0';
  app = createApp(join(root, 'test.sqlite'));
  seedUsers(app.db);
  setPetsForTest([{ name:'Pip', icon:null, id:'pip', care:[{ id:'meds', label:'Medicine', icon:null, every_hours:12 }] }]);
  config(true);
});
afterEach(() => {
  setPetsForTest(null);
  keys.forEach((k,i) => { if (save[i] === undefined) delete process.env[k]; else process.env[k] = save[i]; });
  app.db.close();
  rmSync(root, { recursive: true, force: true });
});

async function call(who: string, path = '', body?: unknown, status = 200, ip = '127.0.0.1', extra: Record<string,string> = {}) {
  const raw = rid('session');
  if (who && who !== 'panel') app.db.query('INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES(?,?,?,?)')
    .run(sha256(raw), userId(who), new Date().toISOString(), '2099-01-01T00:00:00Z');
  const uri = 'http://burrow.local/api/' + (who === 'panel' ? 'panel/' : '') + 'm/map/together' + path;
  const response = await app.fetch(new Request(uri, {
    method: body ? 'POST' : 'GET',
    headers: { host: 'burrow.local', origin: 'http://burrow.local', cookie: COOKIE + '=' + raw, 'content-type':'application/json', ...extra },
    body: body ? JSON.stringify(body) : undefined,
  }), ip);
  const result = await response.json() as any;
  expect(response.status, path + ' ' + (result.message ?? '')).toBe(status);
  return result;
}

test('both signed-in humans, no guests, agents, or accidental public or wall fallback', async () => {
  for (const who of ['Alex','Sam','panel']) {
    expect((await call(who)).me).toBe(who === 'panel' ? null : who.toLowerCase());
    for (const name of ['home','notes','dates','meals','tonight','care','memories','goodnight','utility']) {
      const view = await call(who, '/' + name);
      expect(JSON.stringify(view)).not.toContain('private setting');
    }
  }
  await call('Maya','',undefined,403);
  await call('panel','/notes',{action:'send'},404);
  await call('panel','',undefined,404,'198.51.100.8');
  await call('panel','',undefined,404,'127.0.0.1',{'x-forwarded-for':'127.0.0.1'});
  await call('Alex','/__proto__',undefined,404);
  await call('Alex','/notes',{action:'send',text:'x'.repeat(1024*1024)},400);
  const token = mintToken(app.db, 'private route test', ['map:read','map:keeper'], userId('Alex')).token;
  await call('','/notes',undefined,403,'127.0.0.1',{authorization:'Bearer ' + token});
  config(false);
  await call('panel','',undefined,404);
  config(true, ['alex','alex']);
  await call('Alex','',undefined,404);
  config(true);
  app.db.query("UPDATE users SET disabled_at = 'now' WHERE username = 'sam'").run();
  await call('Alex','',undefined,404);
});

test('the overview tells each phone about the other one coming home, the wall about either, and which day the date is', async () => {
  const before = currentHomeAssistant();
  const states: Record<string, string> = { 'person.alex': 'not_home', 'sensor.way': 'towards', 'sensor.time': '12' };
  try {
    expect((await call('Alex')).sensors).toEqual({ configured: false, connected: false });
    writeFileSync(process.env.BURROW_TOGETHER_CONFIG!, JSON.stringify({ people: ['alex', 'sam'], wall: true,
      home: { people: { alex: { tracker: 'person.alex', headingHome: 'sensor.way', eta: 'sensor.time' } } } }));
    configureHomeAssistant({ getSync: () => ({ fresh: true }), getState: (id: string) => id in states
      ? { entity_id: id, state: states[id], attributes: { unit_of_measurement: 'min' }, last_updated: new Date().toISOString() } : undefined,
    } as unknown as HomeAssistantClient);
    expect(await call('Alex')).toMatchObject({ inbound: null, sensors: { configured: true, connected: true } });
    for (const who of ['Sam', 'panel']) expect((await call(who)).inbound).toEqual({ name: 'Alex', eta: 12 });
  } finally { configureHomeAssistant(before ?? null); }
  const idea = (await call('Sam', '/dates')).suggestions[0];
  await call('Sam', '/dates', { action: 'plan', id: idea.id, start: idea.slots[0].start });
  expect(await call('Alex')).toMatchObject({ nextDate: idea.title, nextDay: idea.slots[0].day });
});

test('private delivery never puts message contents on the wall or in the audit log', async () => {
  const body = { action:'send', text:'a little handwritten surprise' };
  const id = (await call('Alex','/notes',body)).notes[0].id;
  expect((await call('Sam')).unread).toBe(1);
  expect((await call('Sam','/notes/' + id)).text).toBe(body.text);
  expect((await call('panel','/notes')).notes).toEqual([]);
  await call('panel','/notes/' + id, undefined,404);
  await call('Sam','/notes',{action:'open',id});
  expect((await call('Sam')).unread).toBe(0);
  expect(JSON.stringify(app.db.query('SELECT * FROM audit_log').all())).not.toContain(body.text);
});

test('care log attributes doses, rejects duplicate taps, and records vet and grooming appointments', async () => {
  const mark = {action:'mark',pet:'pip',item:'meds',last:null};
  const view = await call('Alex','/care',mark);
  const item = view.pets[0].items[0];
  expect(item.by).toBe('Alex');
  expect(item.due).toBe(false);
  await call('Sam','/care',mark,400);
  const undo = { ...mark, action:'undo', id:item.undo_id };
  await call('Sam','/care',undo,400);
  await call('Alex','/care',undo);
  const visit = (await call('Sam','/care',{action:'visit',pet:'pip',label:'Vet checkup',date:'2030-10-24',time:'09:30'})).visits[0];
  expect((await call('Alex','/care',{action:'done',id:visit.id})).visits[0].doneBy).toBe('Alex');
});

test('private state survives export and restore and rejects malformed imports atomically', async () => {
  await call('Alex','/notes',{action:'heart'});
  await call('Alex','/meals',{action:'save',name:'Soup',ingredients:['Peas']});
  await call('Sam','/memories',{action:'since',day:'2020-01-02'});
  await call('Sam','/tonight',{action:'add',title:'Film'});
  await call('Alex','/dates',{action:'budget',budget:15});
  await call('Sam','/care',{action:'visit',pet:'pip',label:'Grooming',date:'2030-12-12',time:'10:40'});
  const files = map.exportContent(app.db);
  const backup = files.find(f => f.path === 'map/together.json')!;
  expect(JSON.parse(backup.content!)).toHaveLength(6);
  const other = createApp(join(root,'restore.sqlite'));
  try {
    seedUsers(other.db);
    const restore = () => map.restore!(other.db, files, peopleInDb(other.db), new TextNormalization());
    const valid = backup.content;
    const rows = JSON.parse(valid!);
    rows.at(-1).value = { invalid:true };
    backup.content = JSON.stringify(rows);
    expect(restore).toThrow('map/together.json');
    expect(other.db.query('SELECT * FROM map_together').all()).toEqual([]);
    backup.content = valid;
    restore();
    expect(map.exportContent(other.db)).toEqual(files);
  } finally { other.db.close(); }
});

test('a stale writer cannot undo a newer choice on another device', () => {
  const scope = pair(app.db)!;
  const a = section(scope, 'home'), b = section(scope, 'home');
  a.load({}); b.load({});
  a.save({welcome:['sam']});
  expect(() => b.save({welcome:[]})).toThrow('another device');
  expect(b.load({})).toEqual({ welcome:['sam'] });
});
