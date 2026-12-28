import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api, type TaskItem, type TasksBoard, type TasksToday } from '../api.ts';
import { createWallIdleLock, wallSessionTransport, TASK_PART_LABEL, taskDayLabel, taskKey, taskPartGroups, type TaskPerson, type TaskTransport } from '../tasks-client.ts';
import { TasksBoardView } from './TasksBoard.tsx';
import { TaskOverlay, TaskPin } from './TaskPin.tsx';
import { TaskRow } from './TaskList.tsx';
import { TasksKeeperArea } from './TasksKeeper.tsx';
import { taskTickKey } from './useTasks.ts';
import { TICK_TIMED_OUT, TickGuard, type TapPoint } from '../tick.ts';
import { fitPageWords, useFitRows, type FitSelectors } from '../wall/views/fit-rows.ts';
import { WallFit } from '../wall/views/WallFit.tsx';
import { createAnswerOrder } from '../answer-order.ts';
import { TasksWallList } from './TasksWallList.tsx';
import { TaskPersonMark } from './TaskMarks.tsx';
import { houseTimeZone } from '../wall/home/header.ts';
import '../tasks.css';
type WallSession={token:string;parent:boolean;user:string};

/**
 * One piece of the wall's task state (the board, or an open list) and
 * the answers that write it, in one order (answer-order.ts): its own reads (the
 * board's minute's poll and the read when a list closes; the list's poll and
 * the read after a failed save), the snapshot the wall's panel reader hands
 * down with the moment it was asked, and a tick. An answer asked before a newer
 * state was shown never replaces it, and a tick (going out, or saved) means
 * every read already out may hold the state from before it, so none of them is
 * shown. The board reads itself again after every saved tick, so the tick is on
 * it whatever its host does (/panel/tasks has no onTicked).
 */
export function createWallTaskState<T>(deps:{read:()=>Promise<T>;show:(state:T)=>void;problem:(message:string)=>void;live:()=>boolean},initialAsked:number){
  const order=createAnswerOrder();
  order.show(initialAsked);
  return {
    /** The panel reader's snapshot, asked at `asked` on the page's answer-order count. */
    fromPanel(state:T,asked:number){if(order.show(asked))deps.show(state);},
    /** Read now; `quiet` drops a failure (the read when a list closes). */
    read(quiet=false):Promise<void>{const asked=order.ask();return deps.read().then(value=>{if(deps.live()&&order.show(asked))deps.show(value);}).catch((error:unknown)=>{if(!quiet&&deps.live()&&order.show(asked))deps.problem(error instanceof Error?error.message:'The Tasks board did not answer.');});},
    /** A tick going out or saved: no read already out is shown. */
    mark:order.mark,
  };
}

export { TasksBoardView } from './TasksBoard.tsx';
/** The person a ring tap on the wall's home board names, if they have a list on this board. */
export function focusTarget(board:TasksBoard|null,id:string|null|undefined):TaskPerson|null {
  const person=id&&board?board.lists.find(list=>list.id===id):undefined;
  return person?{id:person.id,name:person.name,glyph:person.glyph}:null;
}
/** On the wall an open list never scrolls: whole rows a page, and a word button to the next page (ISC-2).
 *  A task whose open steps make it taller than its sheet is paged by its steps, its own row on every page of it. */
const OPEN_LIST_FIT:FitSelectors={item:'.tasks-entry, .tasks-part',label:'.tasks-part',group:':scope > section',part:'.tasks-step'};
export function OpenWallList({session,person,request,left,onClose,onEdit,onMarked,paged=false}:{session:WallSession;person:TaskPerson;request:TaskTransport;left:number;onClose:()=>void;onEdit:()=>void;onMarked?:()=>void;paged?:boolean}) {
  const sheet=useRef<HTMLDivElement>(null),[page,setPage]=useState(0),fit=useFitRows(sheet,OPEN_LIST_FIT,paged,page),shownPage=Math.min(page,fit.pages-1);
  const [today,setToday]=useState<TasksToday|null>(null),[problem,setProblem]=useState(''),[,rerender]=useState(0);
  const active=useRef(true),reload=useRef<()=>void>(()=>{});
  // The list's reads and ticks, in one order (createWallTaskState): an older read never puts an older list back.
  const requestNow=useRef(request);requestNow.current=request;
  const [list]=useState(()=>createWallTaskState<TasksToday>({read:()=>requestNow.current<TasksToday>('/list'),show:setToday,problem:setProblem,live:()=>active.current},0));
  // The wall's own guard (CONTRACT.md §11.2, wall-task): only the tapped box waits for its save, saves go in tap order.
  const [guard]=useState(()=>new TickGuard(()=>{if(active.current)rerender(n=>n+1);},{serial:true}));
  useEffect(()=>{active.current=true;const load=()=>{if(guard.idle())void list.read();};reload.current=load;load();const timer=setInterval(load,30000);return()=>{active.current=false;reload.current=()=>{};clearInterval(timer);};},[request]);
  const saving=(item:TaskItem,step_id?:string)=>guard.saving(taskTickKey(item,step_id));
  const mark=async(item:TaskItem,step_id?:string,at?:TapPoint)=>{if(!today)return;const day=today.day,done=step_id?!item.steps.find(s=>s.id===step_id)?.done:!item.done;
    const value=await guard.run({key:taskTickKey(item,step_id),type:'wall-task',at,
      write:()=>{list.mark();if(active.current)setProblem('');return request<TasksToday>(step_id?'/steps':'/marks','POST',{task_id:item.id,user_id:session.user,day,part:item.part,done,...(step_id?{step_id}:{})});},
      failed:message=>{if(!active.current)return;setProblem(message);reload.current();},
      // The answer is the list as saved, on screen before the box takes another tap; a "not saved yet" notice goes.
      landed:saved=>{if(active.current){list.mark();setToday(saved);setProblem(shown=>shown===TICK_TIMED_OUT?'':shown);}}});
    if(value)onMarked?.();
  };
  // At the wall (paged): the person's card and one part of the day at a time (TasksWallList).
  const parentButtons=session.parent?<button className="btn tasks-ground-button" onClick={onEdit}>Change family lists</button>:null;
  if(paged)return <section className="tasks-open twl-open"><header className="twl-bar">
    <button type="button" className="btn tasks-ground-button twl-close" onClick={onClose}><b>I’m done for now</b><small>and lock my list</small></button>
    <div className="twl-who"><TaskPersonMark id={person.id} name={person.name} size={84}/><div><h1 className="twl-title">{person.name}’s list</h1><p className="twl-when">{today?taskDayLabel(today.day):''}{today?' · ':''}locks by itself in <b>{left}s</b></p></div></div>
    {parentButtons}</header>
    {problem?<p role="alert" className="tasks-message">{problem}</p>:null}
    {today?<TasksWallList person={person} today={today} saving={saving} onMark={mark}/>:<p role="status" className="twl-opening">Opening your list…</p>}
  </section>;
  return <section className="tasks-open"><header className="tasks-open-head"><TaskPersonMark id={person.id} name={person.name} size={84}/><div><h1 className="page-title">{person.name}</h1><p className="tasks-sub">Tap a box when it’s done.</p></div><span className="tasks-lock">Locks by itself in <b>{left}s</b></span>{parentButtons}</header>
    {problem?<p role="alert" className="tasks-message">{problem}</p>:null}
    <div className="card tasks-open-sheet" ref={sheet} data-wall-list={paged?'':undefined}>{today?taskPartGroups(today.items,today.current_part).map(group=><section key={group.part}><h2 className="label tasks-part">{TASK_PART_LABEL[group.part]}{group.part===today.current_part?' · now':''}</h2>{group.items.map(item=><TaskRow key={taskKey(item)} item={item} actions={{saving,onMark:mark}} links={false}/>)}</section>):<p role="status">Opening your list…</p>}{today&&!today.items.length?<h2 className="page-title">Nothing on your list today.</h2>:null}</div>
    {paged&&fit.pages>1?<button type="button" className="btn btn-quiet tasks-list-more" data-wall-list-more="" onClick={()=>setPage((shownPage+1)%fit.pages)}>{fitPageWords(shownPage,fit.pages)}</button>:null}
    <button className="btn tasks-main" onClick={onClose}>I’m done for now</button>
  </section>;
}
/**
 * The wall's Tasks block. One wall session at a time: a person opens a list with
 * their PIN and ticks in it, or a Keeper's PIN opens the page that changes the lists.
 *
 * Hosted behind the wall's FAMILY door (run ISA wall-command-center,
 * ISC-21, ISC-32): `hosted` draws the full board in the door's box instead of
 * as its own page, `focusPerson` opens at that person's PIN (their ring was tapped
 * on the home board), and `onTicked` runs after every saved tick so the home
 * board's rings follow (ISC-19).
 */
export function TasksWall({initial,initialAsked=0,compact=false,hosted=false,focusPerson=null,onTicked}:{initial?:TasksBoard;/** When the panel read that brought `initial` was asked (answer-order.ts); absent, a later `initial` never replaces the board's own reads. */initialAsked?:number;compact?:boolean;hosted?:boolean;focusPerson?:string|null;onTicked?:()=>void}) {
  const [board,setBoard]=useState<TasksBoard|null>(initial??null),[chosen,setChosen]=useState<TaskPerson|null>(()=>focusTarget(initial??null,focusPerson)),[keeperEntry,setKeeperEntry]=useState<TaskPerson|undefined>();
  const [session,setSession]=useState<WallSession|null>(null),[edit,setEdit]=useState(false),[left,setLeft]=useState(60),[problem,setProblem]=useState('');
  const [clock,setClock]=useState(()=>new Date().toLocaleTimeString('en-US',{timeZone:houseTimeZone(),hour:'numeric',minute:'2-digit'}));
  const current=useRef<WallSession|null>(null),idle=useRef<ReturnType<typeof createWallIdleLock>|null>(null),mounted=useRef(true);
  const [tasks]=useState(()=>createWallTaskState<TasksBoard>({read:api.panelTasksToday,show:setBoard,problem:setProblem,live:()=>mounted.current},initialAsked));
  const close=useCallback(()=>{const old=current.current;current.current=null;idle.current?.stop();setSession(null);setChosen(null);setEdit(false);if(old)void api.tasksWall('/close',old.token,'DELETE').catch(()=>{});void tasks.read(true);},[]);
  useEffect(()=>{if(initial)tasks.fromPanel(initial,initialAsked);},[initial,initialAsked,tasks]);
  // A ring tapped on the home board: that PIN prompt, once per tap (a later read of the board does not reopen it).
  const focused=useRef<string|null>(chosen&&chosen.id===focusPerson?focusPerson:null);
  useEffect(()=>{if(!focusPerson){focused.current=null;return;}if(focused.current===focusPerson)return;const person=focusTarget(board,focusPerson);if(!person)return;focused.current=focusPerson;setKeeperEntry(undefined);setChosen(person);},[focusPerson,board]);
  useEffect(()=>{const timer=setInterval(()=>setClock(new Date().toLocaleTimeString('en-US',{timeZone:houseTimeZone(),hour:'numeric',minute:'2-digit'})),30000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{mounted.current=true;if(!initial)void tasks.read();const timer=setInterval(()=>{if(!current.current)void tasks.read();},60000);return()=>{mounted.current=false;clearInterval(timer);};},[]);
  const request=useMemo(()=>wallSessionTransport({current:()=>current.current,live:()=>!!idle.current&&idle.current.left()>0,close,send:<T,>(opened:{token:string},path:string,method:string,body?:unknown)=>api.tasksWall<T>(path,opened.token,method,body)}),[session,close]);
  useLayoutEffect(()=>{if(!session)return;setLeft(60);const timer=createWallIdleLock({now:Date.now,schedule:(fn,ms)=>window.setTimeout(fn,ms),cancel:id=>window.clearTimeout(id),onLock:close,onTick:setLeft,onKeepalive:()=>{void request('/touch','POST').catch(()=>{});}});idle.current=timer;const visible=()=>timer.check();document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',visible);return()=>{timer.stop();document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',visible);if(current.current===session){current.current=null;void api.tasksWall('/close',session.token,'DELETE').catch(()=>{});}};},[session,close,request]);
  const touch=()=>{if(current.current)idle.current?.touch();};
  if(!board)return <p role="status">{problem||'Opening the Tasks board…'}</p>;
  const pinning=!!chosen&&!session,overlay=!!chosen&&!!session;
  // A face always leads to that person's own PIN prompt, then their list.
  const onFace=(person:TaskPerson)=>{setKeeperEntry(undefined);setChosen(person);};
  const onKeeper=(person:TaskPerson)=>{const first=board.lists[0];if(first){setKeeperEntry(person);setChosen(first);}};
  return <div className={hosted?'tasks-wall-hosted':compact?'tasks-panel-block':'app tasks-wall-page'}>
    <div className="tasks-board-base" inert={pinning||overlay} onPointerDownCapture={touch} onPointerUpCapture={touch} onTouchEndCapture={touch} onKeyDownCapture={touch}>
      <TasksBoardView board={board} compact={compact} clock={clock} onFace={onFace} onKeeper={onKeeper} fit={hosted}/>
    </div>
    {pinning&&chosen?<TaskPin key={`${chosen.id}:${keeperEntry?.id??''}`} person={chosen} keeperEntry={keeperEntry} onBack={()=>setChosen(null)} onOpened={opened=>{current.current=opened;setSession(opened);setEdit(!!keeperEntry);}}/>:null}
    {overlay&&session&&chosen?<TaskOverlay label={edit?'Change family lists':`${chosen.name}’s open list`} onClose={close}><div className="tasks-wall-work" onPointerDownCapture={touch} onPointerUpCapture={touch} onPointerMoveCapture={e=>{if(e.buttons)touch();}} onTouchMoveCapture={touch} onTouchEndCapture={touch} onKeyDownCapture={touch} onWheelCapture={touch}>
      {edit&&session.parent?<><header className="tasks-edit-bar"><span className="tasks-lock">Locks in {left}s</span><button className="btn tasks-ground-button" onClick={close}>Close family lists</button></header>{hosted?<WallFit className="tasks-wall-keeper" label="Change family lists" floor={1}><TasksKeeperArea request={request} initialUser={session.user} onLeave={()=>setEdit(false)} wall/></WallFit>:<TasksKeeperArea request={request} initialUser={session.user} onLeave={()=>setEdit(false)} wall/>}</>:<><OpenWallList session={session} person={chosen} request={request} left={left} onClose={close} onEdit={()=>setEdit(true)} onMarked={()=>{tasks.mark();void tasks.read(true);onTicked?.();}} paged={hosted}/></>}
    </div></TaskOverlay>:null}
  </div>;
}
