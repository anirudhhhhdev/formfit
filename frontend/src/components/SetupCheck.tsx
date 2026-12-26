import { Check, TriangleAlert } from "lucide-react";
import type { SetupResult } from "../pose/setup";

/** Live checklist before the first set (B8). */
export default function SetupCheck({ result }: { result: SetupResult }) {
  return (
    <div className={"setup-check" + (result.ok ? " ok" : "")} data-testid="setup-check" data-ok={result.ok}>
      <b>{result.ok ? "You're all set" : "Check your camera"}</b>
      <ul>
        {result.items.map((i) => (
          <li key={i.id} className={i.ok ? "ok" : "todo"}>
            {i.ok ? <Check size={15} aria-label="OK:" /> : <TriangleAlert size={15} aria-label="To do:" />} {i.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
