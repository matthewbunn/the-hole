import { afterEach, expect, test, setSystemTime, spyOn } from 'bun:test';
import { house, cleanupTasks } from './fixtures/tasks.ts';
import { userId } from '../server/seed.ts';
import { collectExport } from '../server/export.ts';
import { openWall } from '../server/modules/tasks/pin.ts';

afterEach(cleanupTasks);

test('wall keepalive refreshes expiry without writing audit rows',async()=>{
  const {app,call}=house(),member=userId('Nora');
  await call('Sam',`/api/m/tasks/people/${member}/pin`,'POST',{pin:'1234'});
  const opened=await (await call('Nora','/api/panel/m/tasks/open','POST',{user_id:member,pin:'1234'})).json();
  expect(opened.state).toBe('open');
  const headers={'x-burrow-wall-session':opened.wall_session};
  const before=app.db.query('SELECT * FROM audit_log ORDER BY id').all();
  expect(before.length).toBeGreaterThan(0);
  for(let i=0;i<50;i++)expect((await call('Nora','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(200);
  const after=app.db.query('SELECT * FROM audit_log ORDER BY id').all();
  expect(after.length).toBe(before.length);
  expect(after).toEqual(before);
});

test('polling an open wall list never extends its sixty-second server deadline',async()=>{
  const {app,call}=house(),member=userId('Nora');
  await call('Sam',`/api/m/tasks/people/${member}/pin`,'POST',{pin:'1234'});
  const opened=await (await call('Nora','/api/panel/m/tasks/open','POST',{user_id:member,pin:'1234'})).json();
  const headers={'x-burrow-wall-session':opened.wall_session},start=Date.now();
  for(const seconds of [20,40,59]){
    setSystemTime(new Date(start+seconds*1000));
    expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(200);
  }
  setSystemTime(new Date(start+61000));
  expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(403);
  expect(app.db.query('SELECT expires_at FROM tasks_wall_sessions').get()).toEqual({expires_at:start+60000});
});

test('wall marks and touch renew expiry while later reads do not',async()=>{
  const {call}=house(),member=userId('Nora'),start=Date.now();
  await call('Sam',`/api/m/tasks/people/${member}/pin`,'POST',{pin:'1234'});
  const opened=await (await call('Nora','/api/panel/m/tasks/open','POST',{user_id:member,pin:'1234'})).json();
  const headers={'x-burrow-wall-session':opened.wall_session};
  setSystemTime(new Date(start+50000));
  expect((await call('Nora','/api/panel/m/tasks/marks','POST',{task_id:'task_seed_bed',part:'morning',done:true},headers)).status).toBe(200);
  setSystemTime(new Date(start+95000));
  expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(200);
  setSystemTime(new Date(start+109000));
  expect((await call('Nora','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(200);
  setSystemTime(new Date(start+168000));
  expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(200);
  setSystemTime(new Date(start+169000));
  expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(403);
});

test('PINs are Keeper-only hashes, 4 digits, with a ten-second wait after three misses and a real server idle expiry',async()=>{
  const {app,call}=house(),member=userId('Nora');
  const path=`/api/m/tasks/people/${member}/pin`;
  expect((await call('Nora',path,'POST',{pin:'1234'})).status).toBe(403);
  expect((await call('Sam',path,'POST',{pin:'123'})).status).toBe(400);
  expect((await call('Sam',path,'POST',{pin:'1234'})).status).toBe(200);
  const hash=(app.db.query('SELECT pin_hash FROM tasks_pins WHERE user_id=?').get(member) as any).pin_hash;
  expect(hash).toStartWith('$argon2');expect(await Bun.password.verify('1234',hash)).toBe(true);
  const open=async(pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id:member,pin})).json();
  expect((await open('9999')).state).toBe('wrong_pin');expect((await open('9999')).state).toBe('wrong_pin');expect(await open('9999')).toEqual({state:'wait',wait_seconds:10});
  expect((await open('1234')).state).toBe('wait');setSystemTime(new Date('2026-10-24T16:00:10Z'));
  const opened=await open('1234');expect(opened.state).toBe('open');expect(opened.parent).toBe(false);
  const headers={'x-burrow-wall-session':opened.wall_session};
  const response=await call('Sam','/api/panel/m/tasks/list','GET',undefined,headers);
  expect(response.headers.getSetCookie()).toEqual([]);expect((await response.json()).user_id).toBe(member);
  expect((await call('Sam','/api/panel/m/tasks/marks','POST',{task_id:'task_seed_bed',part:'morning',done:true,user_id:userId('Leo')},headers)).status).toBe(403);
  expect((await call('Sam','/api/panel/m/tasks/marks','POST',{task_id:'task_seed_bed',part:'morning',done:true},headers)).status).toBe(200);
  expect((app.db.query("SELECT * FROM audit_log WHERE action='tasks.mark' ORDER BY id DESC LIMIT 1").get() as any).actor).toBe(`user:${member}`);
  setSystemTime(new Date('2026-10-24T16:01:09Z'));expect((await call('Sam','/api/panel/m/tasks/touch','POST',{},headers)).status).toBe(200);
  setSystemTime(new Date('2026-10-24T16:02:09Z'));expect((await call('Sam','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(403);
  const exported=collectExport(app.db).map(f=>f.content??'').join('');
  expect(exported).not.toContain(hash);expect(exported).not.toContain(opened.wall_session);expect(exported).not.toContain('pin_hash');
  const logs=JSON.stringify(app.db.query('SELECT * FROM audit_log').all());expect(logs).not.toContain(hash);expect(logs).not.toContain(opened.wall_session);expect(logs).not.toContain('1234');
});

test('a Keeper PIN opens any member and ticks are audited by parent for member; duplicate PINs cannot borrow parent authority',async()=>{
  const {app,call}=house(),member=userId('Eli');
  expect((await call('Sam',`/api/m/tasks/people/${userId('Sam')}/pin`,'POST',{pin:'5678'})).status).toBe(200);
  expect((await call('Sam',`/api/m/tasks/people/${member}/pin`,'POST',{pin:'5678'})).status).toBe(400);
  const opened=await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id:member,pin:'5678'})).json();expect(opened.parent).toBe(true);
  const headers={'x-burrow-wall-session':opened.wall_session};
  expect((await call('Sam','/api/panel/m/tasks/marks','POST',{task_id:'task_seed_bed',user_id:member,part:'morning',done:true},headers)).status).toBe(200);
  const audit=app.db.query("SELECT actor,meta FROM audit_log WHERE action='tasks.mark'").get() as any;
  expect(audit.actor).toBe(`user:${userId('Sam')}`);expect(JSON.parse(audit.meta).for).toBe(member);
  app.db.query("UPDATE users SET role='member' WHERE id=?").run(userId('Sam'));
  expect((await call('Nora','/api/panel/m/tasks/list','GET',undefined,headers)).status).toBe(403);
});

test('concurrent PIN changes cannot publish the same PIN for a Keeper and member',async()=>{
  const {call}=house();
  const replies=await Promise.all(['Sam','Eli'].map(name=>call('Sam',`/api/m/tasks/people/${userId(name)}/pin`,'POST',{pin:'4321'})));
  expect(replies.map(r=>r.status).sort()).toEqual([200,400]);
});

test('parent PIN guesses share the three-attempt wait across different members',async()=>{
  const {call}=house(),parent=userId('Sam'),nora=userId('Nora'),leo=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  const open=async(user_id:string,pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id,pin})).json();
  expect((await open(nora,'9999')).state).toBe('wrong_pin');
  expect((await open(leo,'9999')).state).toBe('wrong_pin');
  expect(await open(nora,'9999')).toEqual({state:'wait',wait_seconds:10});
  expect(await open(leo,'5678')).toEqual({state:'wait',wait_seconds:10});
  setSystemTime(new Date('2026-10-24T16:00:10Z'));
  expect((await open(leo,'5678')).state).toBe('open');
});

test('a known member PIN cannot clear another PIN candidate’s failed-guess budget',async()=>{
  const {call}=house(),parent=userId('Sam'),nora=userId('Nora'),leo=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  await call('Sam',`/api/m/tasks/people/${nora}/pin`,'POST',{pin:'1234'});
  const open=async(user_id:string,pin:string)=>await (await call('Sam','/api/panel/m/tasks/open','POST',{user_id,pin})).json();
  expect((await open(nora,'9999')).state).toBe('wrong_pin');
  expect((await open(leo,'9999')).state).toBe('wrong_pin');
  expect((await open(nora,'1234')).state).toBe('open');
  expect((await open(leo,'9999')).state).toBe('wait');
  expect((await open(nora,'5678')).state).toBe('wait');
});

test('a concurrent parent PIN match honours a wait imposed through other members',async()=>{
  const {app,call}=house(),parent=userId('Sam'),a=userId('Nora'),b=userId('Leo');
  await call('Sam',`/api/m/tasks/people/${parent}/pin`,'POST',{pin:'5678'});
  const releases:((ok:boolean)=>void)[]=[];
  const verify=spyOn(Bun.password,'verify').mockImplementation(()=>new Promise<boolean>(resolve=>releases.push(resolve)));
  try{
    const misses=[openWall(app.db,a,'0000'),openWall(app.db,b,'0001'),openWall(app.db,a,'0002')];
    const success=openWall(app.db,b,'5678');expect(releases).toHaveLength(4);
    releases[0]!(false);releases[1]!(false);releases[2]!(false);await Promise.all(misses);
    releases[3]!(true);expect((await success).state).toBe('wait');
    expect(app.db.query('SELECT * FROM tasks_wall_sessions').all()).toEqual([]);
  }finally{verify.mockRestore();}
});

test('an in-flight successful PIN attempt honours a wait imposed by three completed concurrent misses',async()=>{
  const {app,call}=house(),member=userId('Eli');
  await call('Sam',`/api/m/tasks/people/${member}/pin`,'POST',{pin:'1248'});
  const releases:((ok:boolean)=>void)[]=[];
  const verify=spyOn(Bun.password,'verify').mockImplementation(()=>new Promise<boolean>(resolve=>releases.push(resolve)));
  try{
    const misses=[openWall(app.db,member,'0000'),openWall(app.db,member,'0001'),openWall(app.db,member,'0002')];
    const success=openWall(app.db,member,'1248');expect(releases).toHaveLength(4);
    releases[0]!(false);releases[1]!(false);releases[2]!(false);await Promise.all(misses);
    releases[3]!(true);expect((await success).state).toBe('wait');
    expect(app.db.query('SELECT * FROM tasks_wall_sessions').all()).toEqual([]);
  }finally{verify.mockRestore();}
});
