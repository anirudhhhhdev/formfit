import { useServerWaking } from "../lib/wake";

export default function WakeBanner() {
  if (!useServerWaking()) return null;
  return (
    <div className="wake-banner" role="status" data-testid="wake-banner">
      <span className="spinner" aria-hidden="true" />
      Waking up the free server, this can take up to a minute…
    </div>
  );
}
