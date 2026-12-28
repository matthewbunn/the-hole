/** The house season and its themes: the everyday look (`base`) and the holiday looks. */

export const SEASON_NAMES = ['base', 'halloween', 'christmas', 'newyear', 'valentine', 'stpatrick', 'easter', 'independence', 'thanksgiving'] as const;
export type SeasonName = (typeof SEASON_NAMES)[number];
export const SEASON_THEMES = SEASON_NAMES;
export type SeasonTheme = SeasonName;

export const THEME_NAMES = ['base', 'halloween', 'christmas', 'christmas-evergreen', 'christmas-gingerbread', 'newyear', 'valentine', 'stpatrick', 'easter', 'independence', 'thanksgiving'] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export const SEASON_CHOICES = ['auto', 'off', 'christmas', 'halloween'] as const;
export type SeasonChoice = (typeof SEASON_CHOICES)[number];

export const LOOKS = [
  { id: 'fireside', name: 'Fireside red', theme: 'christmas' },
  { id: 'evergreen', name: 'Evergreen', theme: 'christmas-evergreen' },
  { id: 'gingerbread', name: 'Gingerbread', theme: 'christmas-gingerbread' },
] as const satisfies readonly { id: string; name: string; theme: ThemeName }[];
export type Look = (typeof LOOKS)[number];
export type LookId = Look['id'];

export const DEFAULT_LOOK: LookId = 'fireside';

export type SeasonPayload = { name: SeasonName; theme: ThemeName };

export const BASE_SEASON: SeasonPayload = { name: 'base', theme: 'base' };

export function isChristmasSeason(season: Pick<SeasonPayload, 'name'>): boolean {
  return season.name === 'christmas';
}

/** The season a painted theme belongs to: the three Christmas looks are Christmas; every other theme is its own season. */
export function seasonOfTheme(theme: SeasonTheme | ThemeName): SeasonName {
  return theme.startsWith('christmas') ? 'christmas' : (theme as SeasonName);
}

export function isSeasonTheme(raw: string | undefined): raw is SeasonTheme {
  return raw !== undefined && (SEASON_THEMES as readonly string[]).includes(raw);
}

export type SeasonSettingPayload = { choice: SeasonChoice; season: SeasonPayload };
export type SeasonSettingBody = { choice: SeasonChoice };
export type LookPayload = { look: LookId; looks: readonly Look[] };
export type LookBody = { look: LookId };
