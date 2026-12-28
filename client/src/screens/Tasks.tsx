import type { Person, TasksToday } from '../api.ts';
import { DeskMasthead } from '../desk-head.tsx';
import { TasksListView } from './TaskList.tsx';
import { useTasksToday } from './useTasks.ts';
import { placeNotice } from '../notice.ts';
import '../tasks.css';

export function TasksTodayCard({initial,deskHead=false,phoneTitle}:{initial?:TasksToday;deskHead?:boolean;phoneTitle?:string}) {
  const {today,problem,saving,mark}=useTasksToday(initial);
  return <div className="tasks-phone">
    {problem?<p ref={el=>placeNotice(el)} className="tasks-message page-notice" role="alert">{problem}</p>:null}
    {today?<TasksListView today={today} actions={{saving,onMark:mark}} deskHead={deskHead} phoneTitle={phoneTitle}/>:<p role="status">Opening your list…</p>}
  </div>;
}
export function Tasks({me,go}:{me:Person;go:(href:string)=>void}) {
  return <div className="tasks-page">
    <DeskMasthead heading="Yours today" title="Tasks" sub="Yours today"/>
    {me.role==='admin'?<nav className="tasks-bar"><button className="btn btn-quiet" onClick={()=>go('/tasks/family')}>Family lists</button></nav>:null}
    <TasksTodayCard key={me.id} deskHead/>
  </div>;
}
