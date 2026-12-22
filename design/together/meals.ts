import { h, button, input, card, row, stack, type Props } from './ui.ts';

type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/meals').read>>;
type Meal = View['meals'][number];
type Detector = new () => { detect(bitmap: ImageBitmap): Promise<{ rawValue: string }[]> };

function field(name: string, control: HTMLElement) {
  return h('label', 'tg-meal-field', name, control);
}

function recipe({ act }: Props<View>, meal?: Meal) {
  const name = input('Meal name', meal?.name);
  name.required = true;
  name.maxLength = 60;
  const lines = h('textarea', 'tg-meal-lines');
  lines.rows = 4;
  lines.value = meal?.ingredients.join('\n') ?? '';
  lines.placeholder = 'Pasta\nLemon\nButter';
  return stack(
    field('Meal name', name), field('Ingredients, one per line', lines),
    row(button(meal ? 'Save changes' : 'Save meal', () => {
      if (!name.reportValidity()) return;
      const ingredients = lines.value.split('\n').map(line => line.trim()).filter(Boolean);
      return act('save', { id: meal?.id, name: name.value, ingredients });
    }, true), meal && button('Remove meal', () => act('remove', { id: meal.id }))),
  );
}

function mealStatus(meal: Meal) {
  const hearts = meal.likes === 2 ? 'We both love this' : meal.likes === 1 ? 'One heart' : '';
  const pantry = meal.ready ? 'Ready to cook' : meal.needed.length ? meal.needed.length + ' missing' : 'No ingredients saved';
  return h('p', 'tg-muted', [hearts, pantry].filter(Boolean).join(' · '));
}

function chooser(props: Props<View>) {
  const { data, act } = props;
  if (!data.meals.length) return card(h('h2', '', 'Our first meal'),
    h('p', 'tg-muted', 'Save a dish we like. Hearth can add missing ingredients to our shopping list.'), recipe(props));
  const selected = h('select', 'tg-meal-select');
  data.meals.forEach(m => selected.add(new Option(m.name, m.id)));
  const current = stack();
  current.setAttribute('aria-live', 'polite');
  function show() {
    const meal = data.meals[selected.selectedIndex];
    const { id, toBuy, needed } = meal;
    const shop = input('Add missing ingredients', '', 'checkbox');
    shop.checked = !!toBuy.length;
    const like = button(meal.liked ? '♥ Liked' : '♡ I like this', () => act('like', { id, liked: !meal.liked }));
    like.setAttribute('aria-pressed', String(meal.liked));
    const items = h('ul', 'tg-meal-items', ...meal.ingredients.map(name => h('li', '',
      h('span', '', name),
      h('strong', '', toBuy.includes(name) ? 'Needed' : needed.includes(name) ? 'On list' : 'In stock'),
    )));
    current.replaceChildren(
      mealStatus(meal),
      row(like, data.meals.length > 1 && button('Another dish', () => {
        selected.selectedIndex = (selected.selectedIndex + 1) % data.meals.length;
        show();
      })),
      items,
      row(data.tonight === meal.name ? h('strong', '', 'Planned for tonight') : stack(
        !!toBuy.length && h('label', 'tg-meal-check', shop, 'Add missing items to Groceries'),
        button(data.tonight ? 'Replace tonight’s dinner' : 'Make this tonight', () => act('dinner', {
          id, today: data.today, previous: data.tonight, shop: shop.checked,
        }), true),
      ), !!toBuy.length && button('Just add groceries', () => act('shop', { id }))),
      h('details', '', h('summary', '', 'Edit meal'), recipe(props, meal)),
    );
  }
  selected.onchange = show;
  show();
  return card(h('h2', '', 'From our cookbook'), field('Choose a meal', selected), current);
}

// Use the phone's native camera picker. Processing happens locally and only after a user selects a photo.
function scanButton({ signal, notice }: Props<View>, code: HTMLInputElement) {
  const DetectorApi = (window as Window & { BarcodeDetector?: Detector }).BarcodeDetector;
  if (!DetectorApi) return h('p', 'tg-muted', 'Camera scanning is unavailable here. Type the barcode digits to link a package.');
  const photo = h('input', '');
  photo.type = 'file';
  photo.accept = 'image/*';
  photo.setAttribute('capture', 'environment');
  photo.hidden = true;
  const scan = button('Scan barcode', () => photo.click());
  photo.onchange = async () => {
    const file = photo.files?.[0];
    photo.value = '';
    if (!file || signal.aborted) return;
    if (file.size > 16 * 1024 * 1024) return notice('Choose a smaller photo or type the barcode.');
    let image: ImageBitmap | undefined;
    scan.disabled = true;
    try {
      image = await createImageBitmap(file);
      if (signal.aborted) return;
      const matches = await new DetectorApi().detect(image);
      if (signal.aborted) return;
      const match = matches.find(item => /^(?:\d{8}|\d{12,14})$/.test(item.rawValue));
      if (!match) return notice('No package code found. Try a closer photo or type the digits.');
      code.value = match.rawValue;
      code.dispatchEvent(new Event('input'));
    } catch {
      if (!signal.aborted) notice('Could not read this package. Type the digits instead.');
    } finally {
      image?.close();
      scan.disabled = false;
    }
  };
  return row(photo, scan);
}

function pantry(props: Props<View>) {
  const { data, act } = props;
  const name = input('Ingredient name');
  name.maxLength = 100;
  name.required = true;
  const code = input('UPC or EAN');
  code.inputMode = 'numeric';
  code.maxLength = 14;
  code.oninput = () => {
    const match = data.pantry.find(item => item.code === code.value.trim().padStart(14, '0'));
    if (match) name.value = match.name;
    else if (name.readOnly) name.value = '';
    name.readOnly = !!match;
  };
  const stock = (stocked: boolean) => {
    if (name.reportValidity()) return act('stock', { name: name.value, code: code.value.trim(), stocked });
  };
  return card(
    h('h2', '', 'In the pantry'),
    h('p', 'tg-muted', 'Mark the last package used up to add it to Groceries.'),
    h('details', '', h('summary', '', 'Add or scan an item'), stack(
      field('Barcode (optional)', code), scanButton(props, code), field('Ingredient name', name),
      row(button('In stock', () => stock(true), true), button('Used up', () => stock(false))),
    )),
    ...data.pantry.map(p => h('details', 'tg-pantry-product',
      h('summary', '', p.name, h('span', 'tg-muted', p.stocked ? ' · In stock' : ' · Out')),
      row(button(p.stocked ? 'Used up' : 'Restocked', () => act('stock', { name: p.name, stocked: !p.stocked })),
        button('Forget item', () => act('forget', { name: p.name }))),
    )),
  );
}

export default function render(props: Props<View>): HTMLElement {
  const { data, wall } = props;
  const tonight = card(h('h2', '', 'Tonight’s dinner'), h('h3', '', data.tonight ?? 'Still deciding'));
  if (wall) return h('div', 'tg-grid tg-meals', tonight,
    card(h('h2', '', 'A few ideas'),
      !data.meals.length && h('p', '', 'Save a favorite meal on either phone for our first suggestion.'),
      ...data.meals.slice(0, 3).map(meal => h('div', 'tg-meal-wall', h('h3', '', meal.name), mealStatus(meal)))));
  return h('div', 'tg-grid tg-meals', stack(tonight, chooser(props)),
    stack(data.meals.length ? card(h('details', '', h('summary', '', 'Save another meal'), recipe(props))) : null, pantry(props)));
}
