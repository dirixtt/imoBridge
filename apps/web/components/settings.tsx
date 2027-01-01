import {
  Activity,
  FlipHorizontal2,
  ScanFace,
  ScanLine,
  Workflow,
} from "lucide-react";
import type { Words } from "@/locales";

export const defaults = {
  uzsl: true,
  contextual: false,
  continuous: false,
  overlay: true,
  mirror: true,
  diagnostics: false,
};

export type Preferences = typeof defaults;

export function CameraSettings({
  t,
  options,
  change,
}: {
  t: Words;
  options: Preferences;
  change: (next: Preferences) => void;
}) {
  const { uzsl, contextual } = options;
  const switches = [
    ["continuous", t.streamTitle, Workflow, "stream-control"],
    ["contextual", t.contextTitle, ScanFace, "context-controls"],
    [
      "overlay",
      uzsl && contextual ? t.contextOverlay : t.overlay,
      ScanLine,
      "overlay-control",
    ],
    ["mirror", t.mirror, FlipHorizontal2, "mirror-control"],
    ["diagnostics", t.technical, Activity, "diagnostics-control"],
  ] as const;
  return (
    <section aria-labelledby="recognition-title">
      <h3 id="recognition-title">{t.recognition}</h3>
      <div className="uz-modes" role="group" aria-label={t.recognition}>
        {[true, false].map((mode) => (
          <button
            key={String(mode)}
            className="uz-mode"
            aria-pressed={uzsl === mode}
            onClick={() => change({ ...options, uzsl: mode })}
          >
            {mode ? "UzSL · Beta" : t.signs}
          </button>
        ))}
      </div>
      <div className="switches">
        {switches.map(([key, label, Icon, className]) =>
          !uzsl && (key === "continuous" || key === "contextual") ? null : (
            <label key={key} className={className}>
              <Icon size={19} aria-hidden="true" />
              {label}
              <input
                type="checkbox"
                role="switch"
                checked={options[key]}
                onChange={(event) =>
                  change({ ...options, [key]: event.target.checked })
                }
              />
            </label>
          ),
        )}
      </div>
    </section>
  );
}
