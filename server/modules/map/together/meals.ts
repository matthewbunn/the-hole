import { object, type TogetherContext } from './core.ts';
import { getUser } from '../../../actor.ts';
import { audit } from '../../../audit.ts';
import { badRequest, forbidden } from '../../../lib/http.ts';
import { rid } from '../../../lib/ids.ts';
import { exactKeys } from '../../../lib/restore.ts';
import { dayOf, shiftDay } from '../../calendar/time.ts';
import { addGroceryItem, norm } from '../../grocery/index.ts';
import { dishText, writeDinner } from '../../grocery/dinner.ts';

type Meal = { id: string; name: string; ingredients: string[]; fans: string[] };
type Product = { name: string; code: string | null; stocked: boolean };
type Cookbook = { meals: Meal[]; pantry: Product[] };
const empty = (): Cookbook => ({ meals: [], pantry: [] });
const MAX_MEALS = 200;
const MAX_PRODUCTS = 1000;

function ingredient(value: unknown) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]|<!--/u.test(value)) throw badRequest('Check the ingredient name.');
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > 100) throw badRequest('Use 1 to 100 characters per ingredient.');
  return name;
}

// Both UPC-A and EAN-13 scanners can report the same package. Compare as GTIN-14.
function barcode(raw: unknown) {
  if (raw === '' || raw === null || raw === undefined) return null;
  if (typeof raw !== 'string' || !/^(?:\d{8}|\d{12,14})$/.test(raw)) throw badRequest('Use a UPC or EAN barcode.');
  const code = raw.padStart(14, '0');
  const total = [...code].reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 1 : 3), 0);
  if (total % 10 || !Number(code)) throw badRequest('Check that barcode and try again.');
  return code;
}

function ingredients(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 40) throw badRequest('Use up to 40 ingredients.');
  const entries = raw.map(ingredient);
  return [...new Map(entries.map(name => [norm(name), name])).values()];
}

export function validate(value: unknown): boolean {
  if (!object(value) || !exactKeys(value, ['meals', 'pantry']) || !Array.isArray(value.meals) || !Array.isArray(value.pantry)
    || value.meals.length > MAX_MEALS || value.pantry.length > MAX_PRODUCTS) return false;
  try {
    return value.meals.every(m => object(m) && exactKeys(m, ['id', 'name', 'ingredients', 'fans'])
      && typeof m.id === 'string' && /^meal_[a-f0-9]{20}$/.test(m.id)
      && dishText(m.name) === m.name && JSON.stringify(ingredients(m.ingredients)) === JSON.stringify(m.ingredients)
      && Array.isArray(m.fans) && m.fans.every(u => typeof u === 'string' && u.length > 0 && u.length <= 100)
      && new Set(m.fans).size === m.fans.length)
      && value.pantry.every(p => object(p) && exactKeys(p, ['name', 'code', 'stocked'])
        && ingredient(p.name) === p.name && barcode(p.code) === p.code && typeof p.stocked === 'boolean')
      && new Set(value.meals.map(m => m.id)).size === value.meals.length
      && new Set(value.meals.map(m => norm(m.name))).size === value.meals.length
      && new Set(value.pantry.map(p => norm(p.name))).size === value.pantry.length
      && new Set(value.pantry.filter(p => p.code).map(p => p.code)).size === value.pantry.filter(p => p.code).length;
  } catch {
    return false;
  }
}

function missing(book: Cookbook, meal: Meal) {
  const stocked = new Set(book.pantry.filter(p => p.stocked).map(p => norm(p.name)));
  return meal.ingredients.filter(name => !stocked.has(norm(name)));
}

export function read(ctx: TogetherContext) {
  const book = ctx.load(empty());
  const today = dayOf(ctx.now);
  const recent = ctx.db.query<{ dish: string; day: string }, [string, string]>(
    'SELECT dish, day FROM grocery_dinners WHERE day BETWEEN ? AND ? ORDER BY day DESC',
  ).all(shiftDay(today, -7), today);
  const tonight = recent.find(d => d.day === today)?.dish ?? null;
  const listed = new Set(ctx.db.query<{ norm_name: string }, []>(
    "SELECT norm_name FROM grocery_items WHERE state='active'",
  ).all().map(item => item.norm_name));
  const meals = book.meals.map(meal => {
    const needed = missing(book, meal);
    const likes = ctx.people.filter(p => meal.fans.includes(p.username)).length;
    const last = recent.find(d => norm(d.dish) === norm(meal.name))?.day;
    const ready = meal.ingredients.length > 0 && !needed.length;
    const rank = likes * 2 + Number(ready) * 3 - (last === today ? 12 : last ? 5 : 0);
    return {
      id: meal.id, name: meal.name, ingredients: meal.ingredients, likes, liked: meal.fans.includes(ctx.me?.username ?? ''),
      needed, toBuy: needed.filter(name => !listed.has(norm(name))), ready, rank,
    };
  }).sort((a, b) => b.rank - a.rank);
  return {
    today, tonight, suggestion: meals.at(0)?.name ?? null,
    meals: ctx.wall ? meals.slice(0, 3) : meals, pantry: ctx.wall ? [] : book.pantry,
  };
}

export function act(ctx: TogetherContext, action: string, body: Record<string, unknown>) {
  const me = ctx.me;
  if (!me || ctx.wall) throw forbidden();
  const user = getUser(ctx.db, me.id);
  if (!user || user.role !== 'admin' || user.disabled_at) throw forbidden();
  const actor = { kind: 'user' as const, user, scopes: [] };
  const record = (event: string, id: string, meta: Record<string, unknown>) => audit(ctx.db, actor, event, id, meta);
  const shop = (name: string) => addGroceryItem(ctx.db, me.id, { name }, record);
  ctx.db.transaction(() => {
    const book = ctx.load(empty());
    const meal = book.meals.find(m => m.id === body.id);
    const today = dayOf(ctx.now);
    switch (action) {
      case 'save': {
        const name = dishText(body.name);
        const lines = ingredients(body.ingredients);
        if (body.id && !meal) throw badRequest('Refresh to see the latest meals.');
        if (book.meals.some(m => m !== meal && norm(m.name) === norm(name))) throw badRequest('That meal is already saved.');
        if (meal) Object.assign(meal, { name, ingredients: lines });
        else {
          if (book.meals.length >= MAX_MEALS) throw badRequest('Remove a meal before adding another.');
          book.meals.unshift({ id: rid('meal'), name, ingredients: lines, fans: [] });
        }
        break;
      }
      case 'remove':
        if (!meal) throw badRequest('Choose a meal.');
        book.meals = book.meals.filter(m => m !== meal);
        break;
      case 'like':
        if (!meal || typeof body.liked !== 'boolean') throw badRequest('Choose a meal to rate.');
        meal.fans = meal.fans.filter(u => u !== me.username);
        if (body.liked) meal.fans.push(me.username);
        break;
      case 'dinner':
      case 'shop': {
        if (!meal) throw badRequest('Choose a meal.');
        if (action === 'dinner') {
          const existing = ctx.db.query<{ dish: string }, [string]>('SELECT dish FROM grocery_dinners WHERE day = ?').get(today);
          if (body.today !== today || (existing?.dish ?? null) !== body.previous) {
            throw badRequest('Dinner changed. Check the latest plan before replacing it.');
          }
          writeDinner(ctx.db, { dish: meal.name, day: today, via: 'phone', set_by: me.id, set_at: new Date(ctx.now).toISOString() },
            () => record('grocery.dinner.set', today, { via: 'phone' }));
        }
        if (action === 'shop' || body.shop === true) missing(book, meal).forEach(shop);
        return;
      }
      case 'stock': {
        if (typeof body.stocked !== 'boolean') throw badRequest('Choose in stock or used up.');
        const code = barcode(body.code);
        const byCode = code && book.pantry.find(p => p.code === code);
        const name = byCode ? byCode.name : ingredient(body.name);
        const existing = byCode || book.pantry.find(p => norm(p.name) === norm(name));
        if (existing) {
          existing.stocked = body.stocked;
          if (code) existing.code = code;
        } else {
          if (book.pantry.length >= MAX_PRODUCTS) throw badRequest('Remove a pantry item before adding another.');
          book.pantry.unshift({ name, code, stocked: body.stocked });
        }
        if (!body.stocked) shop(name);
        break;
      }
      case 'forget': {
        const name = norm(ingredient(body.name));
        book.pantry = book.pantry.filter(p => norm(p.name) !== name);
        break;
      }
      default:
        throw badRequest('Unknown meal action.');
    }
    ctx.save(book);
  }).immediate();
}
