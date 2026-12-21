/** Pet and button IDs are stored with each care mark. Generate one only until its first save. */
export function petCareId(value: string): string {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}
