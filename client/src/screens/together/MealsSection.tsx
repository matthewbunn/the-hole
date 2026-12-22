/**
 * What should we eat? The dishes the two of them like, what each one still needs, tonight's dinner, and the pantry.
 * Tonight's dinner and the shopping list are the house's own (Groceries), not copies: a dinner somebody already picked
 * is replaced only on purpose, and an ingredient is added to the list once.
 */
import { useRef, useState } from 'react';
import { Act, Ask, Card, Check, Field, Fold, Pick, Send, type SectionProps } from './parts.tsx';
import { plural } from './words.ts';

type Props = SectionProps<'meals'>;
type Meal = Props['data']['meals'][number];
type Product = Props['data']['pantry'][number];
type Detector = new () => { detect(image: ImageBitmap): Promise<{ rawValue: string }[]> };

const PHOTO_BYTES = 16 * 1024 * 1024;

export function MealsSection(props: Props) {
  const { data, wall } = props;
  const dinner = (
    <Card title="Tonight’s dinner" className="tg-dinner"><p className="tg-big">{data.tonight ?? 'Still deciding'}</p></Card>
  );
  if (wall) {
    return (
      <div className="tg-grid">
        {dinner}
        <Card title="A few ideas">
          {data.meals.length ? data.meals.map((meal) => <div className="tg-entry is-big" key={meal.id}><h3>{meal.name}</h3><p className="tg-soft">{standing(meal)}</p></div>)
            : <p className="tg-soft">Save a favorite meal on either phone and it shows up here.</p>}
        </Card>
      </div>
    );
  }
  return (
    <div className="tg-grid">
      <div className="tg-stack">{dinner}<Cookbook {...props} /></div>
      <Pantry {...props} />
    </div>
  );
}

function standing(meal: Meal): string {
  const hearts = meal.likes === 2 ? 'You both love this' : meal.likes === 1 ? 'One heart' : null;
  const pantry = !meal.ingredients.length ? 'No ingredients saved' : meal.ready ? 'Everything is in the pantry' : `${plural(meal.needed.length, 'thing')} missing`;
  return [hearts, pantry].filter(Boolean).join(' · ');
}

function Cookbook(props: Props) {
  const { data, act, busy, say } = props;
  const [picked, setPicked] = useState<string | null>(() => data.meals[0]?.id ?? null);
  const [added, setAdded] = useState(0);
  const at = Math.max(0, data.meals.findIndex((one) => one.id === picked));
  const meal = data.meals[at] ?? null;
  const save = async (fields: Record<string, unknown>, done: string) => {
    if (!await act('save', fields)) return;
    setAdded((count) => count + 1);
    say(done);
  };
  if (!meal) {
    return (
      <Card title="Your first meal">
        <p>Save a dish you like. Hearth can put what is missing on the shopping list.</p>
        <Recipe key={added} busy={busy} save={(fields) => save(fields, 'Saved for both of you.')} />
      </Card>
    );
  }
  return (
    <Card title="From your cookbook">
      {data.meals.length > 1 ? (
        <Field label="Choose a meal"><Pick value={meal.id} options={data.meals.map((one) => [one.id, one.name])} change={setPicked} /></Field>
      ) : null}
      <Chosen key={meal.id} {...props} meal={meal} next={data.meals.length > 1 ? () => setPicked(data.meals[(at + 1) % data.meals.length]!.id) : null} />
      <Fold title={`Change ${meal.name}`}>
        <Recipe key={`${meal.id}:${added}`} meal={meal} busy={busy} save={(fields) => save(fields, 'Saved.')} />
        <div className="tg-row"><Ask busy={busy} question="Take it out of the cookbook?" yes="Remove" onYes={() => act('remove', { id: meal.id })}>Remove this meal</Ask></div>
      </Fold>
      <Fold title="Save another meal"><Recipe key={`new:${added}`} busy={busy} save={(fields) => save(fields, 'Saved for both of you.')} /></Fold>
    </Card>
  );
}

function Chosen({ meal, data, act, busy, say, next }: Props & { meal: Meal; next: (() => void) | null }) {
  const [shop, setShop] = useState(true);
  const planned = data.tonight === meal.name;
  const buying = shop && meal.toBuy.length > 0;
  const plan = () => act('dinner', { id: meal.id, today: data.today, previous: data.tonight, shop: buying })
    .then((ok) => { if (ok) say(buying ? 'That is tonight’s dinner, and the rest is on the shopping list.' : 'That is tonight’s dinner.'); });
  return (
    <div className="tg-entry" aria-live="polite">
      <h3 className="tg-big">{meal.name}</h3>
      <p className="tg-soft">{standing(meal)}</p>
      <div className="tg-row">
        <Act busy={busy} pressed={meal.liked} onPress={() => act('like', { id: meal.id, liked: !meal.liked })}>{meal.liked ? '♥ You like this' : '♡ I like this'}</Act>
        {next ? <Act onPress={next}>Another dish</Act> : null}
      </div>
      {meal.ingredients.length ? (
        <ul className="tg-items">
          {meal.ingredients.map((name) => (
            <li key={name}><span>{name}</span><b>{meal.toBuy.includes(name) ? 'Needed' : meal.needed.includes(name) ? 'On the list' : 'In stock'}</b></li>
          ))}
        </ul>
      ) : null}
      {planned ? <p className="tg-kicker">Planned for tonight</p> : (
        <>
          {meal.toBuy.length ? <Check on={shop} change={setShop}>Put what is missing on the shopping list</Check> : null}
          <div className="tg-row">
            {data.tonight
              ? <Ask busy={busy} question={`Replace ${data.tonight}?`} yes="Replace it" onYes={plan}>Make this tonight</Ask>
              : <Act kind="main" busy={busy} onPress={plan}>Make this tonight</Act>}
          </div>
        </>
      )}
      {meal.toBuy.length ? (
        <div className="tg-row"><Act busy={busy} onPress={() => act('shop', { id: meal.id }).then((ok) => { if (ok) say('On the shopping list.'); })}>Only add to the shopping list</Act></div>
      ) : null}
    </div>
  );
}

function Recipe({ meal, busy, save }: { meal?: Meal; busy: boolean; save: (fields: Record<string, unknown>) => unknown }) {
  const [name, setName] = useState(meal?.name ?? '');
  const [lines, setLines] = useState(meal?.ingredients.join('\n') ?? '');
  return (
    <form className="tg-stack" onSubmit={(event) => {
      event.preventDefault();
      if (busy) return;
      const ingredients = lines.split('\n').map((line) => line.trim()).filter(Boolean);
      void save({ ...(meal ? { id: meal.id } : {}), name: name.trim(), ingredients });
    }}>
      <Field label="Meal"><input required maxLength={60} value={name} onChange={(event) => { const value = event.currentTarget.value; setName(value); }} /></Field>
      <Field label="Ingredients, one on each line"><textarea rows={4} value={lines} placeholder={'Pasta\nLemon\nButter'} onChange={(event) => { const value = event.currentTarget.value; setLines(value); }} /></Field>
      <Send busy={busy}>{meal ? 'Save changes' : 'Save meal'}</Send>
    </form>
  );
}

function Pantry({ data, act, busy, say }: Props) {
  return (
    <Card title="In the pantry">
      <p className="tg-soft">Say when the last one is used up and it goes on the shopping list.</p>
      <Fold title="Add an item"><Stock pantry={data.pantry} busy={busy} say={say} save={(fields) => act('stock', fields)} /></Fold>
      <div className="tg-rows">
        {data.pantry.map((one) => (
          <div className="tg-line is-visit" key={one.name}>
            <div className="tg-who"><b>{one.name}</b><span>{one.stocked ? 'In stock' : 'Used up'}</span></div>
            <Act busy={busy} label={`${one.name} is ${one.stocked ? 'used up' : 'back in stock'}`} onPress={() => act('stock', { name: one.name, stocked: !one.stocked })}>{one.stocked ? 'Used up' : 'Restocked'}</Act>
            <Ask busy={busy} question="Forget this item?" yes="Forget it" onYes={() => act('forget', { name: one.name })}>Forget</Ask>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** A code printed on a package, whichever length it was printed in, as the pantry stores it. */
const sameCode = (one: Product, typed: string) => !!one.code && !!typed && one.code === typed.padStart(14, '0');

function Stock({ pantry, busy, save, say }: { pantry: readonly Product[]; busy: boolean; save: (fields: Record<string, unknown>) => Promise<boolean>; say: Props['say'] }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const known = pantry.find((one) => sameCode(one, code.trim()));
  const send = (stocked: boolean) => {
    const what = (known?.name ?? name).trim();
    if (!what) { say('Give it a name first.'); return; }
    void save({ name: what, code: code.trim(), stocked }).then((ok) => { if (ok) { setName(''); setCode(''); } });
  };
  return (
    <form className="tg-stack" onSubmit={(event) => { event.preventDefault(); if (!busy) send(true); }}>
      <Field label="Item"><input maxLength={100} readOnly={!!known} value={known?.name ?? name} onChange={(event) => { const value = event.currentTarget.value; setName(value); }} /></Field>
      <Field label="Barcode, if you like" hint={known ? 'Already in the pantry.' : undefined}>
        <input inputMode="numeric" maxLength={14} value={code} onChange={(event) => { const value = event.currentTarget.value; setCode(value); }} />
      </Field>
      <Scan found={setCode} say={say} />
      <div className="tg-row"><Send busy={busy}>In stock</Send><Act busy={busy} onPress={() => send(false)}>Used up</Act></div>
    </form>
  );
}

/**
 * Read a barcode from a photo, on this phone and nowhere else: the picture is never sent. Phones whose browser cannot
 * read barcodes get no button, because the digits can always be typed.
 */
function Scan({ found, say }: { found: (code: string) => void; say: Props['say'] }) {
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);
  const BarcodeDetector = typeof window === 'undefined' ? undefined : (window as Window & { BarcodeDetector?: Detector }).BarcodeDetector;
  if (!BarcodeDetector) return null;
  async function read(file: File) {
    if (file.size > PHOTO_BYTES) { say('That photo is too large. Try again, or type the digits.'); return; }
    setReading(true);
    let image: ImageBitmap | null = null;
    try {
      image = await createImageBitmap(file);
      const match = (await new BarcodeDetector!().detect(image)).find((one) => /^(?:\d{8}|\d{12,14})$/.test(one.rawValue));
      if (match) found(match.rawValue);
      else say('No barcode in that photo. Try closer, or type the digits.');
    } catch {
      say('That photo could not be read. Type the digits instead.');
    } finally {
      image?.close();
      setReading(false);
    }
  }
  return (
    <div className="tg-row">
      <input ref={input} type="file" accept="image/*" capture="environment" hidden aria-hidden="true" tabIndex={-1} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void read(file);
      }} />
      <Act busy={reading} onPress={() => input.current?.click()}>{reading ? 'Reading the photo' : 'Scan a barcode'}</Act>
    </div>
  );
}
