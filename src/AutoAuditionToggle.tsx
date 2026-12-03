import { t } from "./i18n";

export function AutoAuditionToggle({ enabled, onChange }: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const hint = t("editor.autoAuditionHint");
  return (
    <label className="check-field" title={hint}>
      <input
        type="checkbox"
        checked={enabled}
        aria-description={hint}
        onChange={event => onChange(event.currentTarget.checked)}
      />
      {t("editor.autoAudition")}
    </label>
  );
}
