type View = Awaited<ReturnType<typeof import('../../server/modules/map/together/meals').read>>;

export function demo(empty: boolean, wall: boolean): View {
  const meals = [
    { id: 'pasta', name: 'Lemon butter pasta', ingredients: ['Linguine', 'Butter', 'Lemons', 'Parmesan'],
      likes: 2, liked: !wall, ready: false, needed: ['Lemons', 'Parmesan'], toBuy: ['Parmesan'], rank: 4 },
    { id: 'soup', name: 'Roasted tomato soup', ingredients: ['Tomatoes', 'Butter'],
      likes: 0, liked: false, ready: true, needed: [], toBuy: [], rank: 3 },
    { id: 'tacos', name: 'Fish tacos', ingredients: ['Cod', 'Tortillas'],
      likes: 1, liked: false, ready: false, needed: ['Cod', 'Tortillas'], toBuy: ['Cod', 'Tortillas'], rank: 2 },
  ];
  return { today: '2026-10-09', tonight: empty ? null : 'Sweet potato curry',
    suggestion: empty ? null : meals[0].name, meals: empty ? [] : meals,
    pantry: empty || wall ? [] : [
      { name: 'Butter', code: '00036000291452', stocked: true },
      { name: 'Linguine', code: null, stocked: true },
      { name: 'Lemons', code: null, stocked: false },
      { name: 'Tomatoes', code: null, stocked: true },
    ] };
}
