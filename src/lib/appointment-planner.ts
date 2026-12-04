export type Slot={id:string;patient_id:string;scheduled_at:string;duration_minutes:number;status:string};
export function dateKey(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
/** HTML time inputs always need HH:mm, regardless of the user's display locale. */
export function timeKey(value: string | Date) { const d = typeof value === 'string' ? new Date(value) : value; return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
export function appointmentDateTime(day: string, time: string): Date | null {
 const value = new Date(`${day}T${time}:00`);
 return /^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}$/.test(time) && Number.isFinite(+value) && dateKey(value) === day && timeKey(value) === time ? value : null;
}
export function shiftDate(key:string,n:number){const d=new Date(`${key}T12:00:00`);d.setDate(d.getDate()+n);return dateKey(d);}
export function weekDays(key:string){const d=new Date(`${key}T12:00:00`);const monday=shiftDate(key,-((d.getDay()+6)%7));return Array.from({length:7},(_,i)=>shiftDate(monday,i));}
export function conflicts(rows:Slot[],slot:Slot){const start=Date.parse(slot.scheduled_at),end=start+slot.duration_minutes*60000;return rows.filter(a=>a.id!==slot.id&&a.patient_id===slot.patient_id&&isActiveAppointment(a.status)&&Date.parse(a.scheduled_at)<end&&Date.parse(a.scheduled_at)+a.duration_minutes*60000>start);}
export function freeTimes(rows:Slot[],day:string){const out:string[]=[];for(let m=9*60;m<=17*60+30;m+=30){const time=`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;const s=+new Date(`${day}T${time}:00`);if(s<Date.now())continue;if(!rows.some(a=>isActiveAppointment(a.status)&&Date.parse(a.scheduled_at)<s+1800000&&Date.parse(a.scheduled_at)+a.duration_minutes*60000>s))out.push(time);}return out;}
export function calendarFile(a:Slot){const stamp=(d:Date)=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DentAYA//TR','BEGIN:VEVENT',`UID:${a.id}@dentaya`,`DTSTAMP:${stamp(new Date())}`,`DTSTART:${stamp(new Date(a.scheduled_at))}`,`DTEND:${stamp(new Date(Date.parse(a.scheduled_at)+a.duration_minutes*60000))}`,'SUMMARY:Klinik randevusu','END:VEVENT','END:VCALENDAR',''].join('\r\n');}

export function isActiveAppointment(status: string) {
  return status === 'scheduled' || status === 'confirmed';
}

type AppointmentFilter = {
  day: string;
  view: 'today' | 'upcoming' | 'all';
  now: Date;
  query: string;
  status: string;
  type: string;
};

type AppointmentPatient = { first_name: string; last_name: string; external_ref: string | null };

export function filterAppointments<T extends Slot & { appointment_type: string }>(
  appointments: readonly T[],
  { day, view, now, query, status, type }: AppointmentFilter,
  patients: ReadonlyMap<string, AppointmentPatient>,
): T[] {
  const search = query.trim();
  const namesQuery = search.toLocaleLowerCase('tr');
  const referenceQuery = search.toLowerCase();

  return appointments.filter(row => {
    if (status && row.status !== status || type && row.appointment_type !== type) return false;
    const start = new Date(row.scheduled_at);
    if (view === 'today' && dateKey(start) !== day || view === 'upcoming' && (start < now || !isActiveAppointment(row.status))) return false;
    if (!search) return true;
    const patient = patients.get(row.patient_id);
    const searchable = `${patient?.first_name ?? ''} ${patient?.last_name ?? ''} ${row.appointment_type}`.toLocaleLowerCase('tr');
    return searchable.includes(namesQuery) || Boolean(patient?.external_ref?.toLowerCase().includes(referenceQuery));
  });
}
