import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api";
import { anyGenerating, type StepView } from "../lib/wizard-steps";

/** How often the steps are read again while one is generating. */
const POLL_MS = 2000;

/**
 * The offer's approval steps (GET /api/offers/{id}/steps), read again every
 * two seconds while any step is generating. `reload` reads them at once and
 * resolves with what it read.
 */
export function useOfferSteps(offerId: string | null) {
  const [steps, setSteps] = useState<StepView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!offerId) return [];
    const ticket = ++latest.current;
    const answer = await api<{ steps: StepView[] }>("GET", `/api/offers/${offerId}/steps`);
    // An older read that lands after a newer one must not undo it.
    if (ticket === latest.current) {
      setSteps(answer.steps);
      setError(null);
    }
    return answer.steps;
  }, [offerId]);

  useEffect(() => {
    setSteps(null);
    if (!offerId) return;
    reload().catch((e: Error) => setError(e.message));
  }, [offerId, reload]);

  const generating = steps !== null && anyGenerating(steps);
  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(() => {
      reload().catch((e: Error) => setError(e.message));
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [generating, reload]);

  return { steps, error, reload };
}
