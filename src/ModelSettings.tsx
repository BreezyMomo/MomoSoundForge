import { useContext, useId, useRef, useState } from "react";
import { Button } from "@momo/workbench/react";
import { t } from "./i18n";
import { MusicContext } from "./studio/musicExchange";

export function modelMessage(error: unknown) {
  const key = error instanceof Error ? error.message : "";
  return /^(aiModel\.(config|auth|timeout|response|network|limit)|aiScore\.(invalid|instrument|duplicate|duration|budget)|ai\.connectionError)$/.test(
    key,
  )
    ? key
    : "aiModel.response";
}

export function ModelSettings({ disabled = false }: { disabled?: boolean }) {
  const bridge = useContext(MusicContext);
  const [baseUrl, setBaseUrl] = useState(bridge?.settings?.baseUrl ?? "");
  const [name, setName] = useState(bridge?.settings?.model ?? "");
  const key = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const details = useRef<HTMLDetailsElement>(null);
  const help = useId();
  if (!bridge || bridge.status.state !== "connected") return null;
  const { settings, model } = bridge;

  async function change(clear: boolean) {
    if (!key.current || working) return;
    setWorking(true);
    setError("");
    const apiKey = key.current.value.trim();
    key.current.value = "";
    try {
      await model(
        clear
          ? { action: "clear" }
          : {
              action: "configure",
              baseUrl: baseUrl.trim(),
              model: name.trim(),
              apiKey,
            },
      );
      if (!clear && details.current) details.current.open = false;
    } catch (err) {
      setError(modelMessage(err));
    } finally {
      setWorking(false);
    }
  }
  return (
    <details className="sf-model" ref={details}>
      <summary>
        {settings ? t("aiModel.ready", settings.model) : t("aiModel.setup")}
      </summary>
      <div className="sf-model-body">
        <p id={help}>{t("aiModel.help")}</p>
        <div className="sf-model-fields">
          <label>
            {t("aiModel.url")}
            <input
              autoComplete="off"
              placeholder="https://…/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              maxLength={2048}
              disabled={working || disabled}
            />
          </label>
          <label>
            {t("aiModel.name")}
            <input
              autoComplete="off"
              placeholder={t("aiModel.example")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={256}
              disabled={working || disabled}
            />
          </label>
          <label>
            {t("aiModel.key")}
            <input
              ref={key}
              type="password"
              aria-describedby={help}
              placeholder={t("aiModel.optional")}
              autoComplete="off"
              maxLength={4096}
              disabled={working || disabled}
            />
          </label>
        </div>
        <div className="sound-ai-actions">
          <Button
            variant="outline"
            disabled={working || disabled || !baseUrl.trim() || !name.trim()}
            onClick={() => void change(false)}
          >
            {t(working ? "aiModel.testing" : "aiModel.test")}
          </Button>
          {settings && (
            <Button
              variant="ghost"
              disabled={working || disabled}
              onClick={() => void change(true)}
            >
              {t("aiModel.clear")}
            </Button>
          )}
        </div>
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </details>
  );
}
