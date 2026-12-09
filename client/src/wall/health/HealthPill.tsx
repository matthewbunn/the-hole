/**
 * The server health pill: a small red pill at the top of every wall view,
 * shown only while one of the house's own servers is not answering
 * (server/health.ts, BURROW_HEALTH_CHECKS). With every server up, or no checks
 * set, nothing is drawn at all.
 */
export function healthLine(down: readonly string[] | null | undefined): string | null {
  if (!down?.length) return null;
  if (down.length === 1) return `${down[0]} server not answering`;
  return `${down.length} servers not answering: ${down.join(', ')}`;
}

export function HealthPill({ down }: { down: readonly string[] | null | undefined }) {
  const line = healthLine(down);
  if (!line) return null;
  return (
    <div className="wall-health" role="status" data-wall-place="health">
      <span className="wall-health-dot" aria-hidden="true" />
      <span className="wall-health-text">{line}</span>
    </div>
  );
}
