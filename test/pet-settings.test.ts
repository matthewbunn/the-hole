import { expect, test } from 'bun:test';
import { createApp } from '../server/app.ts';
import { markCare, panelCare, parsePets, setPetsForTest } from '../server/modules/map/care.ts';
import { readSettings, resetSettingsLock, saveSettings } from '../server/modules/map/settings.ts';
import type { WallSettings, WallSettingsAnswer } from '../client/src/api.ts';
import { PetSection } from '../client/src/wall/settings/WallSettings.tsx';
import { element, mounted } from './fixtures/prayer-session-harness.ts';

const pets = parsePets({ pets: [
  { name: 'Finch', care: [{ label: 'Fed' }] },
  { name: 'Guinea pig', care: [{ id: 'water', label: 'Water dish', every_hours: 6 }] },
] });

test('settings read includes every configured pet even with the verse card showing', async () => {
  const app = createApp(':memory:');
  const oldPin = process.env.BURROW_SETTINGS_PIN;
  const post = async (verb: string, body: object) => {
    const response = await app.fetch(new Request(`http://burrow.local/api/panel/m/map/settings/${verb}`, {
      method: 'POST',
      headers: { host: 'burrow.local', origin: 'http://burrow.local', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }), '127.0.0.1');
    return await response.json() as WallSettingsAnswer;
  };
  try {
    process.env.BURROW_SETTINGS_PIN = '4821';
    setPetsForTest(pets);
    saveSettings(app.db, { wall_verse: true });
    const { token } = await post('unlock', { pin: '4821' });
    expect((await post('read', { token })).settings?.pets).toEqual(pets);
    expect(readSettings(app.db).pets).toBeUndefined();
  } finally {
    setPetsForTest(null);
    resetSettingsLock();
    if (oldPin === undefined) delete process.env.BURROW_SETTINGS_PIN;
    else process.env.BURROW_SETTINGS_PIN = oldPin;
    app.db.close();
  }
});

test('editing a pet preserves other pets and existing marks, including a button just added in this session', async () => {
  const { db } = createApp(':memory:');
  let saved: WallSettings = { pets };
  const ui = mounted(() => PetSection({
    saved, edit: () => {},
    save: async (patch) => { saveSettings(db, patch); saved = readSettings(db); },
  }));
  const save = () => element(ui.render(), (el) => el.props.children === 'Save')!.props;
  const add = () => element(ui.render(), (el) => el.props.children === '+ Add a button')!.props.onClick();
  try {
    ui.render();
    await ui.flush();
    add();
    save().onClick();
    ui.render();
    await ui.flush();
    const mark = markCare(db, 'finch', 'meds', 'wall', null);
    element(ui.render(), (el) => el.props.label === "Pet's name")!.props.onDone('Finchy');
    element(ui.render(), (el) => el.props.value === 'Meds')!.props.onDone('Daily dose');
    save().onClick();
    const after = panelCare(db)!.pets;
    expect(after[0]).toMatchObject({ id: 'finch', name: 'Finchy' });
    expect(after[0]!.items[1]).toMatchObject({ id: 'meds', label: 'Daily dose', undo_id: mark.id });
    expect(saved.pets?.[1]).toEqual(pets[1]);
    add();
    expect(save().disabled).toBe(true);
    expect(element(ui.render(), (el) => el.props.title === 'Pet care')!.props.sub).toContain('different name');
  } finally {
    ui.close();
    db.close();
  }
});

test('a duplicate care button rejects the whole save instead of dropping an item', () => {
  const { db } = createApp(':memory:');
  try {
    saveSettings(db, { pets });
    const invalid = { name: 'Finch', care: [{ label: 'Meds' }, { label: 'meds!' }] };
    expect(() => saveSettings(db, { house_name: 'New name', pets: [invalid] })).toThrow();
    expect(readSettings(db)).toEqual({ pets });
  } finally {
    db.close();
  }
});
