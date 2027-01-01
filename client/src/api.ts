/**
 * The client talks to exactly the same HTTP API an agent would (ISC-43).
 * There is no privileged path in here — no direct database access, no special
 * header the UI gets and a token holder does not.
 */

import { placed } from './base.ts';
import { musicFailure, MusicRequestError } from './music-errors.ts';
import { ANSWERED_AS_HEADER } from '../../shared/answered-as.ts';
import {
  admit, arrived, captured, capturing, carriesOwnCredential, documentRetired, identityEpoch, refused, sending, sessionWriteEnded,
  settled, setRefresher, ticket, unreachable, wrote, type Sending,
} from './kept.ts';
import type { TasksKeeperPayload, TasksRecordPayload, SavedTask } from '../../server/modules/tasks/index.ts';
import type { TaskRule } from '../../shared/tasks-words.ts';
import type { SeasonPayload } from '../../shared/christmas.ts';
export type { TasksKeeperPayload, TasksFamilyPayload, TasksRecordPayload, SavedTask } from '../../server/modules/tasks/index.ts';
import type { DinnerResult } from '../../server/modules/map/dinner.ts';
import type { overview as togetherOverview } from '../../server/modules/map/together/index.ts';
import type * as togetherHome from '../../server/modules/map/together/home.ts';
import type * as togetherNotes from '../../server/modules/map/together/notes.ts';
import type * as togetherDates from '../../server/modules/map/together/dates.ts';
import type * as togetherCare from '../../server/modules/map/together/care.ts';
import type * as togetherTonight from '../../server/modules/map/together/tonight.ts';
import type * as togetherMeals from '../../server/modules/map/together/meals.ts';
import type * as togetherMemories from '../../server/modules/map/together/memories.ts';
import type * as togetherGoodnight from '../../server/modules/map/together/goodnight.ts';
import type * as togetherUtility from '../../server/modules/map/together/utility.ts';
import type { HousePlanView } from '../../server/modules/map/house-plan.ts';
import type { HouseTagSpot } from '../../server/modules/map/house.ts';
export type { HousePlanView, HouseTagSpot };
export type Person = {
  id: string;
  name: string;
  username: string;
  glyph: string;
  role: 'admin' | 'member' | 'guest';
  auth_kind: 'password' | 'pin';
  birthday?: string | null;
  blurb?: string | null;
};

export type WellnessDay = {
  day: string;
  sleep_score: number | null;
  activity_score: number | null;
  steps: number | null;
  stress: string | null;
};

/** The complete `/api/people` row; session and picker people are intentionally smaller. */
export type FamilyPerson = Person & {
  slug: string;
  birthday: string | null;
  blurb: string | null;
  sort: number;
  created_at: string;
  wellness?: WellnessDay[];
};

export type NavItem = { label: string; glyph: string; href: string; order: number };

export type HouseBranding = {
  houseName: string;
  dailyTitle: string;
};

export type SessionPayload = {
  user: Person | null;
  nav?: NavItem[];
  /** The house season and this person's theme in it; signed in only (D-season). */
  season?: SeasonPayload;
  branding?: HouseBranding;
  impersonating?: {
    as: { id: string; name: string; glyph: string };
    real: { id: string; name: string };
  };
};
export type MediaRow = { id: string; kind: 'image' | 'audio'; mime: string; ext: string; bytes: number };

export type OwlTrinket = { key: string; label: string; glyph: string; at: number };
export type OwlCare = {
  resting: boolean;
  hungry: boolean;
  ruffled: boolean;
  fed_at: string | null;
  preened_at: string | null;
  feeds: number;
  preens: number;
  flights: number;
  trinkets: {
    earned: OwlTrinket[];
    next: { trinket: OwlTrinket; needs: number } | null;
  };
};
export type Owl = {
  user_id: string;
  portrait: 1 | 2 | 3 | 4;
  name: string;
  care?: { resting: boolean; hungry: boolean; ruffled: boolean; flights: number };
};
export type LetterStamp = { g: string; slot: number };
export type PositionedStamp = {
  id: string;
  type: 'stamp';
  x: number;
  y: number;
  g: string;
  rotation?: number;
};
export type PositionedText = {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
};
export type LetterObject = PositionedStamp | PositionedText;
export type InkStroke = { p: [number, number][] };
export type LetterInk = { strokes: InkStroke[]; offset?: [number, number] };
export type Letter = {
  id: string;
  sender: string;
  audience: string;
  body_text: string | null;
  ink: LetterInk | null;
  stamps: { placed: LetterStamp[] } | null;
  objects?: { objects: LetterObject[] };
  voice: { media_id: string; seconds: number } | null;
  carried_by: string | null;
  sent_at: string;
  deliver_at: string;
  opened?: boolean;
  opened_day?: string | null;
};
export type OutboxLetter = Letter & {
  status: 'flying' | 'landed' | 'opened' | 'everyone';
  landed?: string;
};
export type Mailbox = {
  owl: Owl | null;
  care: OwlCare | null;
  owl_away: boolean;
  flying_to: string | null;
  flights_in: number;
  sealed: (Letter & { landed: string })[];
  broadcasts: Letter[];
  chest_count: number;
};
export type OwleryWidget = { sealed: number };
export type MapWidget = { candles: number; quiet: boolean; /** This account is one of the two Together is set up for. */ together?: true };
export type MapRoom = {
  id: string;
  label: string;
  cx: number;
  cy: number;
  temp?: number;
  motionRecent?: boolean;
  someone?: boolean;
};
export type MapRoomCrop = { x: number; y: number; w: number; h: number };
export type MapRoomArt = {
  crop: MapRoomCrop;
  art: string;
};
export type MapMediaAction = 'play' | 'pause' | 'next' | 'volume_up' | 'volume_down';
export type MapRemoteCommand =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'select'
  | 'menu'
  | 'home'
  | 'play_pause';
export type MapRemoteDriveBy = 'adults' | 'all';
export type MapRemote = {
  entity_id: string;
  drive_by: MapRemoteDriveBy;
  may_drive: boolean;
  now_playing: {
    title: string;
    artist: string;
    state: string;
  } | null;
};
export type MapDevice = {
  entity_id: string;
  kind: 'light' | 'switch' | 'media' | 'camera' | 'door' | 'motion' | 'temp' | 'lock' | 'vacuum';
  room: string | null;
  floor: 1 | 2 | null;
  x: number | null;
  y: number | null;
  hero: 0 | 1;
  room_x: number | null;
  room_y: number | null;
  display_name: string;
  state: string;
  extra?: {
    title?: string;
    artist?: string;
    open?: boolean;
    remote?: MapRemote;
    artwork?: string | null;
    group_members?: string[];
    speaker?: boolean;
    tv_audio?: boolean;
    unit?: string;
  };
};
export type MapCommandResult =
  | { ok: true; entity?: MapDevice }
  | {
      ok: false;
      reason: string;
      message: string;
      retryAfterMs?: number;
    };
export type MapMappingDevice = Omit<MapDevice, 'state' | 'extra'> & {
  hidden: boolean;
  drive_by?: MapRemoteDriveBy;
  placed_by: string | null;
  named_by: string | null;
  updated_at: string;
};
export type MapRefreshReport = {
  inserted: number;
  existing: number;
  renamed: number;
  missing: string[];
};
export type MapSpellCastBy = 'adults' | 'all';
export type MapSpellVerb =
  | 'scene.turn_on'
  | 'script.turn_on'
  | 'automation.trigger';
export type MapSpell = {
  id: number;
  entity_id: string;
  display_name: string;
  glyph: string;
  sort: number;
  cast_by: MapSpellCastBy;
  zone: string | null;
};
export type MapSpellZone = {
  id: string;
  label: string;
  kind: 'area' | 'room';
};
export type MapSpellCandidate = {
  entity_id: string;
  display_name: string;
  domain: 'scene' | 'script' | 'automation';
};
export type MapSpellPatch = {
  display_name?: string;
  glyph?: string;
  cast_by?: MapSpellCastBy;
  sort?: number;
  zone?: string | null;
};
export type MapMapping = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapMappingDevice[];
  roomArt: Record<string, MapRoomArt>;
  /** The household's own floor plan, absent while the Map shows the sample house (docs/FLOOR-PLAN.md). */
  plan?: HousePlanView;
  spells: MapSpell[];
  spellZones: MapSpellZone[];
  spellEntities: MapSpellCandidate[];
};
/** The mapping with what the map builder shows beside it: each device's area in Home Assistant, and which ones are only settings. */
export type MapBuilderPayload = MapMapping & { house: { sample: boolean; connected: boolean; areas: Record<string, string>; minor: string[] } };
export type MapMappingPatch = {
  entity_id: string;
  room?: string | null;
  floor?: 1 | 2 | null;
  x?: number | null;
  y?: number | null;
  hero?: 0 | 1;
  room_x?: number | null;
  room_y?: number | null;
  hidden?: boolean;
  display_name?: string;
  drive_by?: MapRemoteDriveBy;
};
export type MapLiveState = {
  floors: {
    floor: 1 | 2;
    rooms: MapRoom[];
  }[];
  devices: MapDevice[];
  dogs: {
    room: string;
    at: string | null;
    mode: 'awake' | 'resting' | 'den';
  };
  roomArt: Record<string, MapRoomArt>;
  /** The household's own floor plan, absent while the Map shows the sample house (docs/FLOOR-PLAN.md). */
  plan?: HousePlanView;
  /** The plan's name tags: who is in which room now, absent with nobody to show. */
  tags?: HouseTagSpot[];
  spells: MapSpell[];
  spellZones: MapSpellZone[];
};
/** `outside` is here while the Outside page is on, for its tab beside the Map. */
export type MapState = MapLiveState & { dinner?: { ready: boolean }; outside?: true };
export type MapControls = {
  version: 1;
  server_time: string;
  sync: { mode: 'push' | 'poll' | 'offline'; fresh: boolean; last_success: string | null };
  devices: MapDevice[];
  spells: MapSpell[];
  environment: {
    timezone: string;
    sun: { state: string; elevation: number | null; azimuth: number | null; next_rising: string | null; next_setting: string | null } | null;
    weather: { state: string; temperature: number | null; unit: string | null; humidity: number | null; wind_speed: number | null; wind_unit: string | null; observed_at: string | null; source: string; stale: boolean } | null;
  };
  music: { available: boolean; message: string | null; speakers: string[]; topology: string };
};
export type MapMusicItem = { selection: string; title: string; artist: string; type: 'track' | 'playlist' };
export type MapMusicPage = { ok: true; items: MapMusicItem[]; next_offset: number | null };
export type MapMusicResult = { ok: true; outcome: 'confirmed' | 'unknown' | 'partial'; affected: string[]; message?: string }
  | { ok: false; message: string; reason: string; retryAfterMs?: number };
export function isMapSpeakerCandidate(id: string): boolean {
  return ['unnamed_room_2', 'tv_speaker', 'master_bedroom', 'kitchen', 'study', 'unnamed_room', 'unnamed_room_3'].some(name => id === `media_player.${name}`);
}
/** One day ahead on the wall (run ISA wall-kit F3, ISC-31): the sky in a word, the high and the low. */
export type MapWeatherDay = { day: string; condition: string; high: number | null; low: number | null };
/** The wall's weather (F3, ISC-30 to ISC-33): now, with its age, and the days ahead. Lane D3 fills it. */
export type MapWeather = {
  now: { condition: string; temperature: number | null; unit: string | null; observed_at: string | null; stale: boolean } | null;
  forecast: MapWeatherDay[];
  /** When the house gave the forecast, or null with none; the wall withholds a forecast held over two hours (ISC-32). */
  forecast_at: string | null;
};
/** One hour ahead, for the Outside page's curve; an unknown sky is ''. */
export type MapOutsideHour = { at: string; condition: string; temperature: number; chance: number | null; wind: number | null; bearing: number | null; humidity: number | null };
/** One label beside the house: a lamp's says On or Off from `lights`, anything else says what the server read. */
export type MapOutsideLabel =
  | { place: string; name: string | null; light: string }
  | { place: string; name: string; value: string; unit: string | null; tone: 'on' | 'off' | 'plain' | 'flow' | 'look' | 'unknown' };
/** What the living picture of the house needs beside the weather (server/modules/map/outside.ts); no key while it is off everywhere. */
export type MapOutside = {
  page: boolean;
  board: boolean;
  rest: boolean;
  motion: boolean;
  quality: 'auto' | 'low' | 'medium';
  /** Made up (demo mode); every screen that shows it says so. */
  sample: boolean;
  /** The house answers now; while it does not, no light and no label is known. */
  connected: boolean;
  /** Whole degrees, for the sun and the moon; null when the house has not said. */
  place: { lat: number; lon: number } | null;
  sun: { up: boolean; rising: string | null; setting: string | null } | null;
  hours: MapOutsideHour[];
  hours_at: string | null;
  /** The chance of rain or snow by day, for the days of `weather.forecast` that have one. */
  chances: Record<string, number>;
  air: {
    feels: number | null; humidity: number | null; wind: number | null; wind_unit: string | null; bearing: number | null;
    pressure: number | null; pressure_unit: string | null; uv: number | null; cloud: number | null;
  } | null;
  snow: boolean;
  /** The household's own pictures, by version; null shows the made-up house. */
  house: string | null;
  lights: Record<string, { entity: string; on: boolean | null }>;
  labels: MapOutsideLabel[];
};
/** What an open Outside page reads every few seconds; `weather` is null while no weather source is named. */
export type MapOutsideRead = { weather: MapWeather | null; outside: MapOutside };
/** One pet care item on the wall (server/modules/map/care.ts). */
export type PetCareItem = {
  id: string; label: string; icon: string | null; every_hours: number;
  last_at: string | null; undo_id: string | null; due_at: string | null;
};
export type PetCareBlock = { pets: { id: string; name: string; icon: string | null; items: PetCareItem[] }[] };
/** "New tonight" from Sonarr/Radarr (server/modules/map/tonight.ts). */
export type TonightItem = { kind: 'episode' | 'movie'; title: string; sub: string | null; at: string | null; ready: boolean };
export type TonightBlock = { items: TonightItem[] };
/** What the wall's settings menu holds (server/modules/map/settings.ts). */
export type WallSettings = {
  house_name?: string;
  pets?: { id?: string; name: string; icon: string | null; care: { id?: string; label: string; icon: string | null; every_hours: number }[] }[];
  health_checks?: { name: string; url: string }[];
  sonarr_url?: string;
  radarr_url?: string;
  wall_adult_tasks?: boolean;
  holiday_looks?: boolean;
  outside_page?: boolean;
  outside_board?: boolean;
  outside_rest?: boolean;
  outside_motion?: boolean;
  outside_quality?: 'auto' | 'low' | 'medium';
};
export type WallSettingsAnswer = {
  ok: boolean;
  reason?: 'no_pin' | 'resting' | 'wrong';
  token?: string;
  idle_ms?: number;
  settings?: WallSettings;
  secrets?: { sonarr_key: boolean; radarr_key: boolean; home_assistant: boolean };
};
export type MapPanelBlock = MapLiveState & { weather?: MapWeather; outside?: MapOutside; care?: PetCareBlock; tonight?: TonightBlock; /** The two adults let the wall read Together. */ together?: true };

/**
 * Together (server/modules/map/together): the two adults' own pages inside the Map module. Every shape here is what the
 * server's own reader returns, so a field renamed there fails this build.
 */
export type TogetherOverview = ReturnType<typeof togetherOverview>;
export type TogetherViews = {
  home: ReturnType<typeof togetherHome.read>;
  notes: ReturnType<typeof togetherNotes.read>;
  dates: ReturnType<typeof togetherDates.read>;
  care: ReturnType<typeof togetherCare.read>;
  tonight: ReturnType<typeof togetherTonight.read>;
  meals: ReturnType<typeof togetherMeals.read>;
  memories: ReturnType<typeof togetherMemories.read>;
  goodnight: ReturnType<typeof togetherGoodnight.read>;
  utility: ReturnType<typeof togetherUtility.read>;
};
export type TogetherSection = keyof TogetherViews;
/** What one opened love note holds. */
export type TogetherLetter = ReturnType<typeof togetherNotes.detail>;
export type GroceryWidget = { needs: number };

// ── The Calendar (module `calendar`) — THE SHARED CONTRACT. The server module and both client
// lanes build against exactly these shapes; change them here first, never in a lane. ──
export type CalendarFeedId = 'family' | 'work';
export type CalendarFeedState = 'not_connected' | 'connected' | 'disconnected' | 'paused';
export type CalendarFeed = {
  id: CalendarFeedId;
  /** 'Family' for the family feed; the bound person's label for work, e.g. 'Alex · work'. */
  label: string;
  /** The work feed is bound to a person; the family feed belongs to the house. */
  person: { id: string; name: string } | null;
  state: CalendarFeedState;
  account_email: string | null;
  /** ISO. null until the first successful sync. */
  last_synced_at: string | null;
  last_error: string | null;
  /** No successful sync within STALE_AFTER (2 h), or never synced. */
  stale: boolean;
};
export type CalendarEvent = {
  project?: string;
  /** `${feed}:${googleEventId}` */
  id: string;
  feed: CalendarFeedId;
  title: string;
  location: string | null;
  all_day: boolean;
  /** ISO instants for timed events; null for all-day. */
  start: string | null;
  end: string | null;
  /** YYYY-MM-DD for all-day events (end_date EXCLUSIVE, as Google sends it); null for timed. */
  start_date: string | null;
  end_date: string | null;
  /** Every BURROW_TZ-local calendar day the event touches, ascending. The grid places by this. */
  days: string[];
  /** Clock labels in BURROW_TZ, e.g. '2:00 PM'; null for all-day. */
  start_label: string | null;
  end_label: string | null;
  /**
   * Who added it at the kitchen wall, by the name the viewer calls them; absent
   * on an event the wall did not add (run ISA wall-kit, ISC-62).
   */
  added_by?: { name: string } | null;
  /**
   * The source calendar inside a CalDAV feed (Nextcloud), with the colour the
   * family chose for it there; absent or null on a Google event.
   */
  calendar?: { name: string; color: string | null } | null;
};
/** One countdown on the wall (run ISA wall-kit F4). */
export type CalendarCountdown = {
  id: string;
  /** What it counts to, in words: "Maya's birthday", "Summer Trip". Never an age or a year (ISC-106). */
  label: string;
  /** The day it counts to, YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** Whole house days from today to `date`: 0 is today (ISC-39). */
  days_left: number;
  /** The time left in words: "4 days", "Tomorrow", "Today!" (ISC-37). */
  words: string;
  /** Found by itself (a birthday, Christmas Day) rather than added by a Keeper or Pat (ISC-34, ISC-35). */
  auto: boolean;
};
/**
 * Whether the wall may add an event now (ISC-144), how many more this hour
 * (ISC-126), how many earlier adds are still not sure (ISC-141), and why not.
 */
export type CalendarWallAdds = { allowed: boolean; left_this_hour: number; not_sure: number; why_not: string | null };

/** The Keeper's view (the calendar's `/wall` route): the adding, and the wall's Google account in words. */
export type CalendarWallState = CalendarWallAdds & {
  /** The Keeper's switch itself, "the wall may add events", whatever else stops an add (H2). */
  switch_on: boolean;
  writer: { state: 'not_set_up' | 'unchecked' | 'ready' | 'refused' | 'busy'; reason: string | null; role: string | null };
};
/** Pat's newest voice add while its Undo still stands (ISC-63). */
export type CalendarVoiceAdd = { id: string; until: string; event: Omit<CalendarEvent, 'location'> };
export type CalendarPill = {
  kind: 'busy' | 'free' | 'unknown';
  /** The work feed's person label, e.g. 'Alex'. */
  label: string;
  /** ISO end of the current busy stretch (latest end across overlapping timed events). */
  until: string | null;
  until_label: string | null;
  /** 'Alex is busy until 3:00 PM' · 'Alex is free' · 'Not sure about Alex — last checked 9:40 AM' */
  text: string;
};
export type CalendarDayView = {
  /** YYYY-MM-DD in BURROW_TZ. */
  date: string;
  /** That day's events: all-day first, then by start. */
  events: CalendarEvent[];
  pill: CalendarPill;
  /** Oldest last_synced_at across connected feeds; null when nothing is connected. */
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
  /** The wall panel only, never the widget or `/today`: the day's countdowns, nearest first. */
  countdowns?: CalendarCountdown[];
  /** The wall panel only: the wall's adding, on or off. */
  adds?: CalendarWallAdds;
  /** The wall panel only: Pat's newest add while it can be undone, or null. */
  voice_add?: CalendarVoiceAdd | null;
};
export type CalendarState = {
  feeds: CalendarFeed[];
  now: string;
  tz: string;
  synced_at: string | null;
  stale: boolean;
  stale_after_ms: number;
};
export type CalendarRange = {
  from: string;
  to: string;
  tz: string;
  events: CalendarEvent[];
  synced_at: string | null;
  stale: boolean;
  feeds: CalendarFeed[];
};
export type TaskPart = 'anytime' | 'morning' | 'afternoon' | 'evening';
export type TaskItem = {
  project?: string;
  due?: string|null;
  id: string; name: string; picture: string; part: TaskPart; day: string;
  done: boolean; state: 'done' | 'sent_back' | 'to_do';
  steps: { id: string; name: string; done: boolean }[]; note: string | null;
  habit: boolean; streak: number | null; your_turn: boolean; repeat: string;
  /** A habit another module keeps: it ticks itself, and tapping it opens this page. */
  href?: string;
};
export type TasksToday = { day: string; current_part: TaskPart; user_id: string; items: TaskItem[] };
export type TasksBoard = { day: string; current_part: TaskPart; lists: { id: string; name: string; glyph: string; items: (Omit<TaskItem, 'streak'> & { flame: boolean })[] }[] };
export type TaskInput = { name: string; picture?: string; parts?: number; rule?: TaskRule | string; who?: string[]; mode?: 'each' | 'turns'; steps?: (string | { id: string; name: string })[]; habit?: boolean; worth?: number | null; start_person?: string };
export type TaskMark = { task_id: string; user_id?: string; part?: TaskPart; day?: string; done: boolean };
export type TaskSendBack = Omit<TaskMark, 'done'> & { step_id?: string; note?: string };
export type TaskWallOpen = { state: 'open'; wall_session: string; expires_in: number; parent: boolean; user_id: string } | { state: 'wrong_pin' | 'wait'; wait_seconds: number };
export type GroceryPanelItem = {
  id: string;
  name: string;
  qty_note: string | null;
};
/** One day's dinner, one line (run ISA wall-kit F10, ISC-91 to ISC-93). */
export type GroceryDinner = { day: string; dish: string };
export type GroceryPanelBlock = {
  needs: number;
  /** Lane D10's: the dinners set for today and the next 7 days, by day; a day with none is absent. */
  dinner?: GroceryDinner[];
};
export type GroceryPanelState = {
  needs: number;
  items: GroceryPanelItem[];
};
export type GroceryItem = {
  id: string;
  name: string;
  qty_note: string | null;
  added_by_name: string;
  requesters: string[];
  created_at: string;
};
export type GroceryState = {
  viewer: { user_id: string };
  items: GroceryItem[];
  /** Checked off in the last day, newest first. */
  checked: (GroceryPanelItem & { resolved_at: string })[];
  history_names: string[];
};

export type Perch = {
  letters: number;
};
export type OwleryPanelBlock = {
  flights: { to: string }[];
  broadcasts: {
    sender: string;
    body_text: string | null;
    ink: LetterInk | null;
    stamps: { placed: LetterStamp[] } | null;
    objects?: { objects: LetterObject[] };
    carried_by: string;
    day: string;
  }[];
  /** Lane E's: the family's note board, in Owlery ink, or null when there is none (run ISA wall-kit F6). */
  note?: OwleryNote | null;
};
/** The family's one shared note on the wall (F6, ISC-52 to ISC-56): its strokes and when it last changed. */
export type OwleryNote = { ink: LetterInk; updated_at: string };

/**
 * PENSIEVE — the family's photos, read through the Hearth from the house photo
 * server (run ISA pensieve, § API contract). Every URL in these payloads
 * is a Hearth route; the client never learns the photo server's address or key.
 */
export type PensieveStatus = 'ok' | 'stale' | 'not_connected' | 'offline';
export type PensieveItem = {
  id: string;
  kind: 'image' | 'video';
  year: number;
  /** Local date-time as the photo server gives it: the wall-clock time it was taken. */
  takenAt: string;
  people: string[];
  place: string | null;
  durationSec: number | null;
  w: number;
  h: number;
  thumb: string;
  preview: string;
  video: string | null;
};
/** One year of today: `count` photos and videos in all, `videos` of them videos; `items` is up to twelve to show. */
export type PensieveYear = { year: number; ago: string; count: number; videos: number; items: PensieveItem[] };
/** The library's years, newest first; `first`/`last` are its oldest and newest year (the year rail). */
export type PensieveLibrary = {
  status: PensieveStatus;
  asOf: string | null;
  first: number | null;
  last: number | null;
  years: { year: number; count: number }[];
};
/** One page of one year, newest first, up to 96; `nextPage` when there are more. */
export type PensieveYearPage = { status: PensieveStatus; year: number; page: number; items: PensieveItem[]; nextPage: number | null };
/** "+N more": every photo and video of one year on the day the chapters show. */
export type PensieveDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveItem[] };
export type PensieveToday = { status: PensieveStatus; asOf: string | null; date: string; total: number; years: PensieveYear[] };
export type PensievePerson = { id: string; name: string; immichName: string; userId: string | null; face: string };
export type PensieveSearch = { query: string; status: PensieveStatus; items: PensieveItem[] };
export type PensievePeople = { status: PensieveStatus; people: PensievePerson[] };
export type PensievePersonPhotos = { person: PensievePerson; status: PensieveStatus; items: PensieveItem[] };
/**
 * The home widget: one image per year, at most eight years. `dayYears` is
 * every year of today's set, newest first, so the home and the page count
 * the same years even when a year holds only a video.
 */
export type PensieveWidget = {
  status: PensieveStatus;
  asOf: string | null;
  total: number;
  dayYears: number[];
  years: { year: number; ago: string; item: PensieveItem }[];
};
/** The kitchen wall: images only, each `src` a panel route for today's set. */
export type PensieveSlide = { year: number; ago: string; people: string[]; place: string | null; src: string };
/**
 * One family member wherever the wall shows a person (run ISA wall-kit F1, ISC-10, ISC-12):
 * `names` are the first name and the nicknames a Keeper listed, `face` a wall route to their photo or null for the letter.
 */
export type WallPerson = { id: string; name: string; names: string[]; face: string | null };
/**
 * The Daily Hearth's settings (F5, ISC-49, ISC-113, ISC-154): the night hours as HH:MM in the house's zone,
 * and which of today's slides move, each with its wall-only motion route.
 */
export type PensieveFront = { rest: { from: string; to: string }; live: { src: string; motion: string; slide?: PensieveSlide }[] };
export type PensievePanelBlock = {
  status: PensieveStatus;
  asOf: string | null;
  slides: PensieveSlide[];
  /** Lane C's: the eight family members in family order. */
  people?: WallPerson[];
  /** Lane F's. */
  front?: PensieveFront;
};
/** The wall's memories viewer: one photo of the stored set, by the wall's own routes. */
export type PensieveWallPhoto = { id: string; people: string[]; place: string | null; src: string; thumb: string };
/** One year of this day on the wall. `photos` counts every photo of the year's day, which may be more than `items` holds. */
export type PensieveWallYear = { year: number; ago: string; photos: number; items: PensieveWallPhoto[] };
export type PensieveWallDay = { status: PensieveStatus; asOf: string | null; date: string; years: PensieveWallYear[] };
/** Every photo of one year's day, for the wall's "+N more". */
export type PensieveWallYearDay = { status: PensieveStatus; date: string; year: number; ago: string; items: PensieveWallPhoto[] };

/** Every module's home widget, keyed by module id. A missing key is a module this person cannot read. */
export type HomeWidgets = {
  projects?: {open:number; overdue:number};
  pensieve?: PensieveWidget;
  music?: { room: MusicRoom | null };
  owlery?: OwleryWidget;
  map?: MapWidget;
  tasks?: TasksToday;
  grocery?: GroceryWidget;
  calendar?: CalendarDayView;
};

export type MusicItem = { id: string; type: 'track' | 'album' | 'artist' | 'playlist'; title: string; subtitle: string; art: string | null };
export type MusicRoom = {
  id: string; name: string; player?: string | null; state: 'Playing' | 'Paused' | 'Idle' | 'TV audio' | 'Offline'; symbol: string;
  playable: boolean; reason: string | null; title: string; artist: string; art: string | null; position: number; duration: number;
  volume: number; muted: boolean; shuffle: boolean; repeat: string; members: string[]; group_names: string[];
  item?: MusicItem | null;
};
export type MusicRooms = { rooms: MusicRoom[]; target: string | null };
export type MusicBrowse = { favorites: MusicItem[]; recents: MusicItem[]; playlists: MusicItem[]; message?: string | null };
export type MusicSections = { songs: MusicItem[]; artists: MusicItem[]; albums: MusicItem[]; playlists: MusicItem[] };
export type MusicQueueItem = { queue_item_id: string; name: string; media_item?: { name?: string; uri?: string }; item?: MusicItem | null };
export type MusicQueue = { source: 'ma' | 'spotify'; items: number; current_index: number; current_item: MusicQueueItem | null; next_item: MusicQueueItem | null; shuffle_enabled: boolean; repeat_mode: string };
export type MusicQuestion = { people: { room: string; name: string; title: string; tv: boolean }[]; rooms: string[]; grouped_message: string | null; requested?: string; action?: 'add' | 'replace' };
export type MusicResult = { outcome: 'confirmed' | 'unknown'; affected: string[]; message?: string }
  | { outcome: 'takeover'; confirmation: string; question: MusicQuestion }
  | { ok: false; reason: string; message: string; retryAfterMs?: number };
export type MusicPlay = { room: string; rooms?: string[]; item: MusicItem; enqueue?: 'replace' | 'play' | 'next' | 'add'; shuffle?: boolean; confirmation?: string };
export type MusicGroup = { room: string; rooms?: string[]; ungroup?: boolean; confirmation?: string };
export type VideoPerson = Pick<Person, 'id' | 'name' | 'glyph'>;
export type VideoHideMarks = {
  hidden_at?: string | null;
  hidden_by?: { id: string; name: string } | null;
  hidden_reason?: string | null;
};
export type VideoComment = VideoHideMarks & {
  id: string; author: VideoPerson; body: string; created_at: string; replies: VideoComment[];
};

export type AdminPerson = Omit<FamilyPerson, 'created_at'> & {
  disabled_at: string | null;
  grants: string[];
  has_secret: boolean;
  locked: boolean;
};

export type AdminPersonDraft = {
  name: string;
  username: string;
  glyph: string;
  role: Person['role'];
  birthday?: string | null;
  blurb?: string | null;
  sort?: number;
};

export type AdminSession = {
  id: string;
  name: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
};

export type AuditRow = {
  id: number;
  at: string;
  actor: string;
  action: string;
  target: string | null;
  meta: string | null;
};

export type ActivityWeek = {
  start: string;
  letters: number;
  map: number;
  other: number;
};

export type ActivityPerson = {
  user_id: string;
  name: string;
  glyph: string;
  weeks: ActivityWeek[];
  totals: Omit<ActivityWeek, 'start'>;
};

export type ActivityOverview = {
  week_starts: string[];
  people: ActivityPerson[];
};

export type ActivityLogItem = {
  id: string;
  when: string;
  user_id: string;
  name: string;
  glyph: string;
  feature: 'letters' | 'map' | 'other';
  what: string;
};

export type ActivityLogPage = {
  page: number;
  limit: number;
  has_more: boolean;
  items: ActivityLogItem[];
};

export type AgentToken = {
  id: string;
  name: string;
  scopes: string[];
  user_id: string | null;
  user_name: string | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type ScopeOption = { scope: string; label: string; family_only?: boolean };

/** One house speaker as the kitchen wall reads it (`server/modules/music/wall.ts`). */
export type WallMusicRoom = {
  id: string;
  name: string;
  state: 'Offline' | 'TV audio' | 'Playing' | 'Paused' | 'Idle';
  playable: boolean;
  reason: string | null;
  title: string;
  artist: string;
  volume: number;
  members: string[];
  group_names: string[];
};
export type WallMusicList = { id: string; type: 'playlist' | 'album'; title: string; subtitle: string };
export type WallMusicState = { connected: boolean; rooms: WallMusicRoom[]; lists: WallMusicList[]; home: string };
export type WallMusicAction = 'play' | 'pause' | 'next' | 'back' | 'volume';
/** What a wall music command answers: confirmed, sent but unconfirmed, refused for a moment, or a question first. */
export type WallMusicResult =
  | { outcome: 'confirmed'; affected: string[] }
  | { outcome: 'unknown'; affected: string[]; message: string }
  | { outcome: 'takeover'; confirmation: string; question: { people: { room: string; name: string; title: string; tv: boolean }[]; requested?: string; rooms: string[]; grouped_message: string | null } }
  | { ok: false; reason: string; message?: string };

class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string, readonly body?: unknown) {
    super(message);
  }
}

/**
 * The window event `call` sends after each successful write it made (any
 * method but GET and HEAD), with the path as its `detail`. It is how a part
 * of the page learns that one of its own writes went through without wrapping or patching `fetch`.
 */
export const WRITE_EVENT = 'hearth:write';
export type WriteEventDetail = { path: string; method: string };

/** Send `WRITE_EVENT` for a successful write. Where there is no window to tell (the server, a test's stand-in), nothing is sent. */
function announceWrite(path: string, method: string): void {
  if (method === 'GET' || method === 'HEAD') return;
  if (documentRetired()) return;                         // S4: a retired document reports nothing
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent<WriteEventDetail>(WRITE_EVENT, { detail: { path, method } }));
}

/** A promise that never settles: the answer for a seed's capture and for a read whose person has gone. A fresh one
 *  each time, so nothing that awaits it is held in memory once its caller is gone. */
function never<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

/**
 * The one HTTP path every screen uses.
 *
 * The kept store (smooth pass, `kept.ts`) rides on it in this order (CONTRACT.md §1.2): a seed's capture sends
 * nothing; a GET is ticketed, and a refusal (401/403) is decided on its status before its body is read; a GET whose
 * person changed while it was out never settles; a GET a write or a new house day overtook is sent again, at most
 * three times in all; and every write marks the kept pages it may have changed exactly once, whatever its transport
 * did, before its event is sent. While no document is open in the store, it behaves exactly as it always did.
 *
 * Round 3 (ISA Decisions 2026-11-12 19:40 S1-S9, 19:50 A1-A7): the server names who every answer is for, and `admit`
 * reads that stamp before anything else is done with an answer, whatever its status. An answer for anyone else retires
 * the document, and so does a 2xx to one of the four session writes; a retired document sends nothing and settles
 * nothing again, so its caller's promise never settles. A request with its own credential is outside both (S5). A send
 * older than an answer already delivered for its address resolves with that newer answer (ruling v), and a refusal is
 * marked so a screen's catch can tell it from a failure (`isRefusal`, ruling iv).
 */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (capturing()) {                                     // 1. a seed: record the address, send nothing
    captured(path, method);
    return never<T>();
  }
  const write = method !== 'GET' && method !== 'HEAD';
  const own = carriesOwnCredential(init.headers);        // S5: never kept, outside the stamp check
  let t = method === 'GET' && !own ? ticket(path) : null;   // 2. null unless a document is open, and for the session
  let outcome: number | null = null;                     // the write's answer status; null for a network error
  let reported = false;
  const report = () => {
    if (reported) return;
    reported = true;
    wrote(path, method);
  };
  const stop = (): Promise<T> => {
    if (t) settled(t);
    return never<T>();
  };
  try {
    for (let sends = 1; ; sends += 1) {
      const sent = sending(path, method, init.headers);  // S6: marked the moment it is sent
      if (!sent) return stop();
      let res: Response;
      try {
        res = await fetch(placed(path), {
          credentials: 'same-origin',
          headers: init.body ? { 'content-type': 'application/json' } : {},
          ...init,
        });
      } catch (error) {                                  // 3. the fetch rejected
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (t && init.signal?.aborted) { settled(t); throw error; }
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (t) unreachable(t);
        throw error;
      }
      outcome = res.status;
      const verdict = admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status);   // S3: before anything else
      if (verdict === 'stop') return stop();
      const refusal = method === 'GET' && (res.status === 401 || res.status === 403);
      if (refusal) {                                     // 4. lost authorization, decided before the body is read
        if (t && t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
        if (!own) refused(t, path, res.status as 401 | 403);
      }
      let text: string;
      let body: any;
      try {
        text = await res.text();
        body = text ? JSON.parse(text) : null;
      } catch (error) {                                  // 5. the body could not be read or parsed
        if (documentRetired()) return stop();
        if (write) { report(); throw error; }
        if (refusal && typeof error === 'object' && error !== null) refusals.add(error);
        if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw error;
      }
      if (documentRetired()) return stop();              // retired while the body was arriving
      if (!res.ok) {                                     // 6. any other error status
        if (write) report();
        else if (t && !refusal) {
          if (t.epoch !== identityEpoch()) { settled(t); return never<T>(); }
          unreachable(t);
        }
        throw new ApiError(res.status, body?.message ?? 'something went wrong', body?.error, body);
      }
      if (write) {                                       // 7. the marks land before the event
        report();
        announceWrite(path, method);
        return body as T;
      }
      if (!t) return body as T;
      const arrival = arrived(t, text, verdict === 'match');   // 8. the answer, if it is still the truth
      if (arrival.landing === 'deliver') return (arrival.text === text ? body : JSON.parse(arrival.text)) as T;
      if (arrival.landing === 'abandon') return never<T>();
      init.signal?.throwIfAborted();
      if (sends >= 3) throw new StaleReadError('That page changed while it was opening. Try again.');
      t = ticket(path, t.origin);
      if (!t) return never<T>();
    }
  } finally {
    if (write) report();                                 // exactly once, whatever the transport did (quiet once retired)
    if (write) sessionWriteEnded(path, method, outcome); // S7/A6: tell the other tabs, never after a definite no
  }
}

setRefresher((address) => call(address));

/** A5: an answer to a `fetch` made outside `call` passes the same check and the same retired gate. Returns false when
 *  the answer must go nowhere (the document is retired, or it just retired on this answer): the caller then returns
 *  `never()` and touches no state. `sent` is what `sending` returned just before the fetch; null means it was never
 *  sent. A request with its own credential is never checked (S5). */
function admitted(sent: Sending | null, res: Response): boolean {
  if (sent === null) return false;
  return admit(sent, res.headers.get(ANSWERED_AS_HEADER), res.status) !== 'stop';
}

/** The errors `call` threw for a GET refused with 401 or 403 whose body was not JSON (an HTML page from a proxy, an
 *  empty body, a body whose read failed): today's error object, remembered so `isRefusal` can still tell. */
const refusals = new WeakSet<object>();

/** Was this error a refusal for lost authorization (401 or 403)? A screen's catch keeps what it shows only when it
 *  was not (smooth pass ruling iv, ISC-94): a refused page comes down, any other failure keeps its content. */
export function isRefusal(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 401 || error.status === 403;
  return typeof error === 'object' && error !== null && refusals.has(error);
}

/** A GET re-sent three times and still overtaken by a write or a day change (§5, row 1). */
export class StaleReadError extends Error {}

/** Bare writes outside call report here (ISC-88), EXACTLY ONCE per write on every transport outcome, from a
 *  `finally` (the report shape, smooth pass CONTRACT.md §1.2). ok=true: drop marks AND dispatch WRITE_EVENT exactly as `call` does today
 *  (detail { path, method }, same no-window guard as `announceWrite`). ok=false (an error status, a rejected fetch, an
 *  aborted request, a lost answer): drop marks only, no event. extra.none: no marks and no event (an upload chunk). */
export function reportWrite(path: string, method: string, ok: boolean,
  extra?: { readonly also?: readonly string[]; readonly none?: true }): void {
  if (extra?.none) return;
  wrote(path, method, extra);
  if (ok) announceWrite(path, method.toUpperCase());
}

async function musicCall<T>(path: string, init: RequestInit = {}): Promise<T> {
  const contexts: Record<string, Parameters<typeof musicFailure>[0]> = { rooms: 'rooms', browse: 'browse', search: 'search', collection: 'collection', queue: 'queue', target: 'target', favorites: 'heart', keeper: 'keeper', 'home-speaker': 'keeper' };
  const context = contexts[path.split('/')[4]!.split('?')[0]!] ?? 'command';
  try { return await call<T>(path, init); }
  catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof ApiError && (error.status >= 400 && error.status < 500 || error.status === 503)
      && typeof (error.body as { message?: unknown } | null)?.message === 'string' && error.message.trim()) throw new MusicRequestError(error.message);
    throw new MusicRequestError(musicFailure(context));
  }
}
const TOGETHER = '/api/m/map/together';
const TOGETHER_WALL = '/api/panel/m/map/together';
const enc = encodeURIComponent;

export type TaskPardon = { task_id: string; user_id: string; day: string };

export type PerchChannel = 'letters';

export type PensieveMapping = { people: PensievePerson[]; users: { id: string; name: string }[] };

import type { ProjectsState } from '../../server/modules/projects/index.ts';
import type { Change } from '../../server/modules/projects/model.ts';
export type { ProjectsState, Change };
export const api = {
  projects: () => call<ProjectsState>('/api/m/projects/state'),
  createProject: (name:string,key:string,isPrivate=false) => call<ProjectsState>('/api/m/projects/boards',{method:'POST',body:JSON.stringify({name,key,private:isPrivate})}),
  updateProject: (key:string,revision:number,action:Change) => call<ProjectsState>('/api/m/projects/boards/'+encodeURIComponent(key),{method:'PATCH',body:JSON.stringify({revision,action})}),
  markPerchSeen: (channel: PerchChannel) =>
    call<{ ok: true }>('/api/perch/seen', {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),
  /** The Keeper's side: which Hearth person each named face is. Admin only on the server. */
  pensieveMapping: () => call<PensieveMapping>('/api/m/pensieve/mapping'),
  pensieveSetMapping: (personId: string, userId: string | null) =>
    call<{ ok: true }>(`/api/m/pensieve/mapping/${encodeURIComponent(personId)}`, {
      method: 'PUT',
      body: JSON.stringify({ userId }),
    }),
  tasksKeeper: (user: string) => call<TasksKeeperPayload>(`/api/m/tasks/keeper?user=${encodeURIComponent(user)}`),
  tasksRecord: (user: string) => call<TasksRecordPayload>(`/api/m/tasks/record?user=${encodeURIComponent(user)}`),
  addTask: (input: TaskInput) => call<SavedTask>('/api/m/tasks/tasks', {method:'POST', body:JSON.stringify(input)}),
  patchTask: (id: string, input: Partial<TaskInput>) => call<SavedTask>(`/api/m/tasks/tasks/${encodeURIComponent(id)}`, {method:'PATCH', body:JSON.stringify(input)}),
  assignTask: (id: string, input: Pick<TaskInput, 'who' | 'mode' | 'start_person'>) => call<SavedTask>(`/api/m/tasks/tasks/${encodeURIComponent(id)}/assign`, {method:'POST', body:JSON.stringify(input)}),
  archiveTask: (id: string) => call<{ok: boolean}>(`/api/m/tasks/tasks/${encodeURIComponent(id)}/archive`, {method:'POST'}),
  markTask: (input: TaskMark) => call<TasksToday>('/api/m/tasks/marks', {method:'POST', body:JSON.stringify(input)}),
  stepTask: (input: TaskMark & {step_id: string}) => call<TasksToday>('/api/m/tasks/steps', {method:'POST', body:JSON.stringify(input)}),
  sendBackTask: (input: TaskSendBack) => call<TasksToday>('/api/m/tasks/send-backs', {method:'POST', body:JSON.stringify(input)}),
  pardonTask: (input: TaskPardon) => call<{ok: boolean}>('/api/m/tasks/pardons', {method:'POST', body:JSON.stringify(input)}),
  undoTaskPardon: (input: TaskPardon) => call<{ok: boolean}>('/api/m/tasks/pardons', {method:'DELETE', body:JSON.stringify(input)}),
  setTaskPin: (user: string, pin: string) => call<{ok: boolean}>(`/api/m/tasks/people/${encodeURIComponent(user)}/pin`, {method:'POST', body:JSON.stringify({pin})}),
  // ── The Calendar (shared contract) ──
  calendarState: () => call<CalendarState>('/api/m/calendar/state'),
  calendarToday: () => call<CalendarDayView>('/api/m/calendar/today'),
  async mapDeviceSnapshot(entityId: string): Promise<Blob> {
    const sent = sending(`/api/m/map/snapshot/${encodeURIComponent(entityId)}`, 'GET');
    if (!sent) return never<Blob>();
    const res = await fetch(
      placed(`/api/m/map/snapshot/${encodeURIComponent(entityId)}`),
      { credentials: 'same-origin' },
    );
    if (!admitted(sent, res)) return never<Blob>();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.message ?? 'that eye could not see');
    }
    return res.blob();
  },
  panelMapToggle: (entity_id: string) =>
    call<MapCommandResult>('/api/panel/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id }),
    }),
  musicRooms: (signal?: AbortSignal) => musicCall<MusicRooms>('/api/m/music/rooms', { signal }),
  musicBrowse: (signal?: AbortSignal) => musicCall<MusicBrowse>('/api/m/music/browse', { signal }),
  musicSearch: (query: string, signal?: AbortSignal) => musicCall<{ sections: MusicSections; message: string | null }>(`/api/m/music/search?q=${encodeURIComponent(query)}`, { signal }),
  musicCollection: (item: MusicItem, signal?: AbortSignal) => musicCall<{ tracks: MusicItem[]; message: string }>(`/api/m/music/collection?id=${encodeURIComponent(item.id)}&title=${encodeURIComponent(item.title)}`, { signal }),
  musicQueue: (room: string, signal?: AbortSignal) => musicCall<{ queue: MusicQueue | null }>(`/api/m/music/queue?room=${encodeURIComponent(room)}`, { signal }),
  musicPlay: (body: MusicPlay) => musicCall<MusicResult>('/api/m/music/play', { method: 'POST', body: JSON.stringify(body) }),
  musicControl: (body: { room: string; action: string; value?: unknown }) => musicCall<MusicResult>('/api/m/music/control', { method: 'POST', body: JSON.stringify(body) }),
  musicGroup: (body: MusicGroup) => musicCall<MusicResult>('/api/m/music/group', { method: 'POST', body: JSON.stringify(body) }),
  musicTarget: (room: string) => musicCall<{ ok: true }>('/api/m/music/target', { method: 'POST', body: JSON.stringify({ room }) }),
  musicHeart: (item: MusicItem, saved: boolean) => musicCall<{ favorites: MusicItem[] }>('/api/m/music/favorites', { method: 'POST', body: JSON.stringify({ item, saved }) }),
  musicKeeper: () => musicCall<{ people: { id: string; name: string; room: string | null }[]; rooms: Record<string, string> }>('/api/m/music/keeper'),
  musicHomeSpeaker: (user_id: string, room: string) => musicCall<{ ok: true }>('/api/m/music/home-speaker', { method: 'POST', body: JSON.stringify({ user_id, room }) }),
  together: (signal?: AbortSignal) => call<TogetherOverview>(TOGETHER, { signal }),
  togetherSection: <N extends TogetherSection>(name: N, signal?: AbortSignal) => call<TogetherViews[N]>(`${TOGETHER}/${name}`, { signal }),
  /** One change to a section. The answer is the section as the house now holds it. */
  togetherAct: <N extends TogetherSection>(name: N, action: string, fields: Record<string, unknown> = {}) =>
    call<TogetherViews[N]>(`${TOGETHER}/${name}`, { method: 'POST', body: JSON.stringify({ ...fields, action }) }),
  togetherLetter: (id: string) => call<TogetherLetter>(`${TOGETHER}/notes/${enc(id)}`),
  /** The wall's own reads of Together: no sign-in, read only, and only where the two adults turned the wall on. */
  panelTogether: (signal?: AbortSignal) => call<TogetherOverview>(TOGETHER_WALL, { signal }),
  panelTogetherSection: <N extends TogetherSection>(name: N, signal?: AbortSignal) => call<TogetherViews[N]>(`${TOGETHER_WALL}/${name}`, { signal }),
  session: () => call<SessionPayload>('/api/session'),
  signIn: (username: string, secret: string) =>
    call<Person>('/api/session', { method: 'POST', body: JSON.stringify({ username, secret }) }),
  signOut: () => call<{ ok: true }>('/api/session', { method: 'DELETE' }),
  impersonate: (userId: string) =>
    call<{ ok: true; as: { id: string; name: string } }>(
      `/api/admin/impersonate/${encodeURIComponent(userId)}`,
      { method: 'POST' },
    ),
  endImpersonation: () =>
    call<{ ok: true }>('/api/admin/impersonate', { method: 'DELETE' }),
  perch: () => call<Perch>('/api/perch'),
  home: () => call<{ nav: NavItem[]; widgets: HomeWidgets }>('/api/home'),
  pensieveToday: (signal?: AbortSignal) => call<PensieveToday>('/api/m/pensieve/today', { signal }),
  pensieveSearch: (query: string, signal?: AbortSignal) =>
    call<PensieveSearch>(`/api/m/pensieve/search?q=${encodeURIComponent(query)}`, { signal }),
  pensievePeople: (signal?: AbortSignal) => call<PensievePeople>('/api/m/pensieve/people', { signal }),
  pensieveYears: (signal?: AbortSignal) => call<PensieveLibrary>('/api/m/pensieve/years', { signal }),
  pensieveYear: (year: number, page: number, signal?: AbortSignal) =>
    call<PensieveYearPage>(`/api/m/pensieve/year/${encodeURIComponent(String(year))}?page=${encodeURIComponent(String(page))}`, { signal }),
  pensieveDay: (year: number, signal?: AbortSignal) =>
    call<PensieveDay>(`/api/m/pensieve/today/${encodeURIComponent(String(year))}`, { signal }),
  pensievePerson: (id: string, signal?: AbortSignal) =>
    call<PensievePersonPhotos>(`/api/m/pensieve/person/${encodeURIComponent(id)}`, { signal }),
  people: () => call<FamilyPerson[]>('/api/people'),
  mailbox: () => call<Mailbox>('/api/m/owlery/mailbox'),
  outbox: (to?: string) =>
    call<{ letters: OutboxLetter[] }>(
      `/api/m/owlery/outbox${to ? `?to=${encodeURIComponent(to)}` : ''}`,
    ),
  chest: (filter?: string) =>
    call<{ letters: Letter[] }>(
      `/api/m/owlery/chest${filter ? `?with=${encodeURIComponent(filter)}` : ''}`,
    ),
  letter: (id: string) => call<Letter>(`/api/m/owlery/letters/${id}`),
  sendLetter: (body: {
    audience: string;
    body_text?: string;
    ink_json?: string;
    stamps_json?: string;
    objects_json?: string;
    voice_media_id?: string;
    voice_seconds?: number;
  }) =>
    call<{ id: string }>('/api/m/owlery/letters', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  openLetter: (id: string) =>
    call<{ ok: true }>(`/api/m/owlery/letters/${id}/open`, { method: 'POST' }),
  claimOwl: (portrait: Owl['portrait'], name: string) =>
    call<{ owl: Owl }>('/api/m/owlery/owl', {
      method: 'POST',
      body: JSON.stringify({ portrait, name }),
    }),
  feedOwl: () =>
    call<{ care: OwlCare }>('/api/m/owlery/owl/feed', { method: 'POST' }),
  preenOwl: () =>
    call<{ care: OwlCare }>('/api/m/owlery/owl/preen', { method: 'POST' }),
  owls: () => call<{ owls: Owl[] }>('/api/m/owlery/owls'),
  mapState: () => call<MapState>('/api/m/map/state'),
  mapOutside: (signal?: AbortSignal) => call<MapOutsideRead>('/api/m/map/outside', { signal }),
  callDinner: () => call<DinnerResult>('/api/m/map/dinner', { method: 'POST' }),
  mapControls: (signal?: AbortSignal) => call<MapControls>('/api/m/map/controls', { signal }),
  mapPower: (entity_id: string, state: 'on' | 'off', signal?: AbortSignal) =>
    call<MapCommandResult & { outcome?: 'confirmed' | 'unknown' }>('/api/m/map/power', { method: 'POST', body: JSON.stringify({ entity_id, state }), signal }),
  mapMusicLibrary: (offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/library?offset=${offset}`, { signal }),
  mapMusicSearch: (query: string, offset = 0, signal?: AbortSignal) => call<MapMusicPage>(`/api/m/map/music/search?q=${encodeURIComponent(query)}&offset=${offset}`, { signal }),
  mapMusicPlay: (body: { entity_id: string; selection: string; target: 'room' | 'all'; topology: string; include_tv?: boolean }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/play', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMusicControl: (body: { entity_id: string; action: 'play' | 'pause'; topology: string }, signal?: AbortSignal) =>
    call<MapMusicResult>('/api/m/map/music/control', { method: 'POST', body: JSON.stringify(body), signal }),
  mapMapping: () => call<MapMapping>('/api/m/map/mapping'),
  updateMapMapping: (patch: MapMappingPatch) =>
    call<MapMappingDevice>('/api/m/map/mapping', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  mapBuilder: () => call<MapBuilderPayload>('/api/m/map/mapping/builder'),
  saveMapBuilder: (changes: MapMappingPatch[]) =>
    call<{ devices: MapMappingDevice[] }>('/api/m/map/mapping/batch', { method: 'POST', body: JSON.stringify({ changes }) }),
  refreshMapMapping: () =>
    call<MapRefreshReport>('/api/m/map/mapping/refresh', { method: 'POST' }),
  addMapSpell: (input: {
    entity_id: string;
    display_name?: string;
    glyph?: string;
    cast_by?: MapSpellCastBy;
  }) =>
    call<MapSpell>('/api/m/map/spells', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateMapSpell: (id: number, patch: MapSpellPatch) =>
    call<MapSpell>(`/api/m/map/spells/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeMapSpell: (id: number) =>
    call<{ ok: true }>(`/api/m/map/spells/${id}`, { method: 'DELETE' }),
  castMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  mapDeviceToggle: (entity_id: string) =>
    call<MapCommandResult>('/api/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id }),
    }),
  tasksToday: () => call<TasksToday>('/api/m/tasks/today'),
  tasksRequest: <T,>(path: string, method='GET', body?: unknown) => call<T>(`/api/m/tasks${path}`, {method,...(body === undefined ? {} : {body:JSON.stringify(body)})}),
  /** from/to are YYYY-MM-DD inclusive, at most 62 days apart. */
  calendarRange: (from: string, to: string) =>
    call<CalendarRange>(
      `/api/m/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    ),
  /** Keeper only. */
  calendarKeeper: () => call<CalendarState>('/api/m/calendar/keeper'),
  /** Keeper only: pause clears the feed's events and stops syncing; resume syncs at once. */
  calendarFeedAction: (id: CalendarFeedId, action: 'pause' | 'resume' | 'sync') =>
    call<CalendarFeed>(`/api/m/calendar/feeds/${id}/${action}`, { method: 'POST' }),
  groceryState: () => call<GroceryState>('/api/m/grocery/state'),
  addGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryItem>('/api/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(qty_note === undefined ? { name } : { name, qty_note }),
    }),
  checkOffGroceryItem: (id: string) =>
    call<GroceryItem>(
      `/api/m/grocery/items/${encodeURIComponent(id)}/done`,
      { method: 'POST' },
    ),
  controlMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  controlMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  panelMapState: () => call<MapPanelBlock>('/api/panel/m/map/state'),
  panelMapOutside: (signal?: AbortSignal) => call<MapOutsideRead>('/api/panel/m/map/outside', { signal }),
  /** The wall's memories viewer: every photo of today's stored set. Answers only the wall's own networks; anywhere else it is a 404. */
  panelPensieveMemories: () => call<PensieveWallDay>('/api/panel/m/pensieve/memories'),
  /** One year's whole day for the wall's memories viewer. The wall's own networks only, as the read above. */
  panelPensieveMemoriesYear: (year: number) => call<PensieveWallYearDay>(`/api/panel/m/pensieve/memories/${year}`),
  panelGroceryState: () =>
    call<GroceryPanelState>('/api/panel/m/grocery/state'),
  panelTasksToday: () => call<TasksBoard>('/api/panel/m/tasks/today'),
  /** The login-free wall reads the session; its controls go through `tasksWall` with a Keeper's wall session. */
  openTasksWall: (user_id: string, pin: string) => call<TaskWallOpen>('/api/panel/m/tasks/open', {method:'POST',body:JSON.stringify({user_id,pin})}),
  // Callers hold the session only in page memory. This helper never persists it.
  tasksWall: <T,>(path: string, wall_session: string, method='GET', body?: unknown) => call<T>(`/api/panel/m/tasks${path}`, {method,headers:{...(body === undefined ? {} : {'content-type':'application/json'}),'X-Burrow-Wall-Session':wall_session},...(body === undefined ? {} : {body:JSON.stringify(body)})}),
  panelAddGroceryItem: (name: string, qty_note?: string) =>
    call<GroceryPanelItem>('/api/panel/m/grocery/items', {
      method: 'POST',
      body: JSON.stringify(
        qty_note === undefined ? { name } : { name, qty_note },
      ),
    }),
  panelSettings: <T = WallSettingsAnswer>(verb: 'unlock' | 'read' | 'save' | 'ping' | 'lock', body: Record<string, unknown>) =>
    call<T>(`/api/panel/m/map/settings/${verb}`, { method: 'POST', body: JSON.stringify(body) }),
  panelPetCare: (pet: string, item: string) =>
    call<{ ok: true; id: string; at: string }>('/api/panel/m/map/care', {
      method: 'POST',
      body: JSON.stringify({ pet, item }),
    }),
  panelPetCareUndo: (id: string) =>
    call<{ ok: true }>('/api/panel/m/map/care/undo', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  panelCastMapSpell: (entity_id: string, verb: MapSpellVerb) =>
    call<Record<string, unknown>>('/api/panel/m/map/spells/cast', {
      method: 'POST',
      body: JSON.stringify({ entity_id, verb }),
    }),
  panelMapPower: (entity_id: string, state: 'on' | 'off') =>
    call<MapCommandResult>('/api/panel/m/map/toggle', {
      method: 'POST',
      body: JSON.stringify({ entity_id, state }),
    }),
  panelMapMedia: (entity_id: string, action: 'play' | 'pause') =>
    call<MapCommandResult>('/api/panel/m/map/media', {
      method: 'POST',
      body: JSON.stringify({ entity_id, action }),
    }),
  /** The kitchen wall's TV remote (run ISA wall-map ISC-23): the phone's remote at everyone's level. */
  panelMapRemote: (entity_id: string, command: MapRemoteCommand) =>
    call<MapCommandResult>('/api/panel/m/map/remote', {
      method: 'POST',
      body: JSON.stringify({ entity_id, command }),
    }),
  /** The kitchen wall's music (run ISA wall-command-center F5): every room and everyone's hearted lists. */
  panelMusicState: () => call<WallMusicState>('/api/panel/m/music/state'),
  panelMusicControl: (room: string, action: WallMusicAction, value?: number) =>
    call<WallMusicResult>('/api/panel/m/music/control', { method: 'POST', body: JSON.stringify({ room, action, value }) }),
  panelMusicPlay: (id: string, rooms: string[] | undefined, confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/play', { method: 'POST', body: JSON.stringify({ id, rooms, confirmation }) }),
  panelMusicGroup: (room: string, rooms: string[], confirmation?: string) =>
    call<WallMusicResult>('/api/panel/m/music/group', { method: 'POST', body: JSON.stringify({ room, rooms, confirmation }) }),
  async panelMapSnapshot(entityId: string): Promise<Blob> {
    const sent = sending(`/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`, 'GET');
    if (!sent) return never<Blob>();
    const res = await fetch(
      placed(`/api/panel/m/map/snapshot/${encodeURIComponent(entityId)}`),
      { credentials: 'same-origin' },
    );
    if (!admitted(sent, res)) return never<Blob>();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, body?.message ?? 'that eye could not see');
    }
    return res.blob();
  },
  panel: () =>
    call<{
      today: string;
      /** The house season; the wall follows a Keeper's switch on its next read. */
      season?: SeasonPayload;
      branding?: HouseBranding;
      /** Names of the house's own servers that are not answering (BURROW_HEALTH_CHECKS); empty when all are up. */
      down?: string[];
      /** The wall's settings menu: whether a PIN is set (BURROW_SETTINGS_PIN). */
      settings?: { pin: boolean };
      blocks: {
        owlery?: OwleryPanelBlock;
        tasks?: TasksBoard;
        grocery?: GroceryPanelBlock;
        map?: MapPanelBlock;
        calendar?: CalendarDayView;
        pensieve?: PensievePanelBlock;
      };
    }>('/api/panel'),

  // ── keeper's desk ──
  myActivity: () => call<ActivityPerson>('/api/me/activity'),
  adminActivityOverview: () => call<ActivityOverview>('/api/admin/stats/overview'),
  adminActivityLog: (page = 1, limit = 25) =>
    call<ActivityLogPage>(`/api/admin/stats/log?page=${page}&limit=${limit}`),
  adminPeople: () => call<AdminPerson[]>('/api/admin/people'),
  adminCreatePerson: (person: AdminPersonDraft & { auth_kind: 'password'; secret: string }) =>
    call<AdminPerson>('/api/admin/people', {
      method: 'POST',
      body: JSON.stringify(person),
    }),
  adminUpdatePerson: (id: string, patch: Partial<AdminPersonDraft>) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminResetSecret: (id: string, secret: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/secret`, {
      method: 'POST',
      body: JSON.stringify({ secret }),
    }),
  adminSetGrants: (id: string, grants: string[]) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/grants`, {
      method: 'PUT',
      body: JSON.stringify({ grants }),
    }),
  adminDisablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/disable`, {
      method: 'POST',
    }),
  adminEnablePerson: (id: string) =>
    call<AdminPerson>(`/api/admin/people/${encodeURIComponent(id)}/enable`, {
      method: 'POST',
    }),
  adminUnlock: (id: string) =>
    call<{ ok: true }>(`/api/admin/people/${encodeURIComponent(id)}/unlock`, {
      method: 'POST',
    }),
  adminSessions: () => call<AdminSession[]>('/api/admin/sessions'),
  adminEndSession: (id: string) =>
    call<{ ok: true }>(`/api/admin/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminAudit: (filters: { limit?: number; action?: string; actor?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.limit) params.set('limit', String(filters.limit));
    if (filters.action?.trim()) params.set('action', filters.action.trim());
    if (filters.actor?.trim()) params.set('actor', filters.actor.trim());
    const query = params.toString();
    return call<AuditRow[]>(`/api/admin/audit${query ? `?${query}` : ''}`);
  },
  adminTokens: () => call<AgentToken[]>('/api/admin/tokens'),
  adminMintToken: (name: string, scopes: string[], userId?: string) =>
    call<{ token: string }>('/api/admin/tokens', {
      method: 'POST',
      body: JSON.stringify({ name, scopes, ...(userId ? { user_id: userId } : {}) }),
    }),
  adminRevokeToken: (id: string) =>
    call<{ ok: true }>(`/api/admin/tokens/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    }),
  adminScopes: () => call<ScopeOption[]>('/api/admin/scopes'),

  /** Multipart, so it deliberately does not go through `call`. */
  async uploadMedia(file: File): Promise<MediaRow> {
    const form = new FormData();
    form.append('file', file);
    let ok = false;
    try {
      const sent = sending('/api/media', 'POST');                            // A5: the same gate as `call`
      if (!sent) return never<MediaRow>();
      const res = await fetch(placed('/api/media'), { method: 'POST', credentials: 'same-origin', body: form });
      if (!admitted(sent, res)) return never<MediaRow>();
      ok = res.ok;
      const body = await res.json().catch(() => null);
      if (documentRetired()) return never<MediaRow>();
      if (!res.ok) throw new ApiError(res.status, body?.message ?? 'that file did not go');
      return body as MediaRow;
    } finally {
      reportWrite('/api/media', 'POST', ok);
    }
  },
};

export { ApiError };

export function mapCameraStreamUrl(entityId: string): string {
  return `/api/m/map/stream/${encodeURIComponent(entityId)}`;
}

export function mapCameraSnapshotUrl(
  entityId: string,
  revision: number,
): string {
  return `/api/m/map/snapshot/${encodeURIComponent(entityId)}?refresh=${revision}`;
}

function mapCameraJpegMarker(
  bytes: Uint8Array,
  first: number,
  second: number,
  from: number,
): number {
  for (let index = from; index < bytes.length - 1; index += 1) {
    if (bytes[index] === first && bytes[index + 1] === second) return index;
  }
  return -1;
}

export async function readMapCameraStream(
  entityId: string,
  onFrame: (frame: Blob) => void,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(mapCameraStreamUrl(entityId), {
    credentials: 'same-origin',
    signal,
  });
  if (!response.ok || !response.body) {
    throw new ApiError(response.status, 'That eye could not open a live view.');
  }

  const reader = response.body.getReader();
  let pending = new Uint8Array();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;

      const combined = new Uint8Array(pending.length + value.length);
      combined.set(pending);
      combined.set(value, pending.length);
      pending = combined;

      while (true) {
        const start = mapCameraJpegMarker(pending, 0xff, 0xd8, 0);
        if (start < 0) {
          pending = pending.slice(Math.max(0, pending.length - 1));
          break;
        }
        const end = mapCameraJpegMarker(pending, 0xff, 0xd9, start + 2);
        if (end < 0) {
          pending = pending.slice(start);
          break;
        }
        onFrame(new Blob([pending.slice(start, end + 2)], { type: 'image/jpeg' }));
        pending = pending.slice(end + 2);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
