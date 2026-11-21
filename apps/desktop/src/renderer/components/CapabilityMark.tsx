import {
  capabilityIconSvg,
  type CapabilityIconName,
} from "@wanderpilot/plugin-api/capability-icons";

/**
 * Paints a passive capability mark (vision input / reasoning).
 *
 * The glyph lives in `@wanderpilot/plugin-api/capability-icons` so the model
 * picker and the provider/settings lists cannot drift apart. It stays in the
 * neutral text color: accent is for state, not for describing a model.
 */
export function CapabilityMark({
  name,
  title,
  size,
}: {
  name: CapabilityIconName;
  title?: string;
  size?: number;
}) {
  return (
    <span
      className="capability-mark"
      title={title}
      aria-hidden={title ? undefined : "true"}
      dangerouslySetInnerHTML={{ __html: capabilityIconSvg(name, size) }}
    />
  );
}