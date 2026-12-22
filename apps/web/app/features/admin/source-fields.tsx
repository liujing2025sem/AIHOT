import type { ReactNode } from "react";
import type { AdminSource } from "@aihot/contracts/admin";
import { MODE_LABEL, TIER_LABEL } from "./labels";
import { Field, Input, Select } from "./ui";

type Settings = Pick<AdminSource, "interval_minutes" | "participation_mode" | "tier" | "site_fulltext" | "syndicate_fulltext"> & { tags: string };

function isConfig(value: unknown): value is AdminSource["config"] {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function parseSourceFields(raw: string, tags: string) {
  let config: unknown;
  try {
    config = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { data: null, error: `配置不是合法 JSON。${error.message}` };
  }
  if (!isConfig(config)) return { data: null, error: "采集配置必须是 JSON 对象。" };
  return { data: { config, tags: tags.split(/[,，]/).map(t => t.trim()).filter(Boolean) }, error: null };
}

export function SourceFields<T extends Settings>({ value, onChange, children }: {
  value: T; onChange: (value: T) => void; children?: ReactNode;
}) {
  return (
    <>
      <Field label="采集间隔（分钟）">
        <Input type="number" min={1} max={1440} value={value.interval_minutes} onChange={(e) => onChange({ ...value, interval_minutes: Number(e.target.value) })} />
      </Field>
      <Field label="参与方式" hint="氛围只作热点讨论证据，不单独成为内容">
        <Select value={value.participation_mode} onChange={(e) => onChange({ ...value, participation_mode: e.target.value })}>
          {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <Field label="等级" hint="仅 T1 为一手信源">
        <Select value={value.tier} onChange={(e) => onChange({ ...value, tier: e.target.value })}>
          {Object.entries(TIER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      {children}
      <Field label="标签（逗号分隔）">
        <Input value={value.tags} onChange={(e) => onChange({ ...value, tags: e.target.value })} />
      </Field>
      <div className="flex flex-col justify-end gap-2 text-[13px] text-ink-2">
        {([
          ["site_fulltext", "站内可展示全文"],
          ["syndicate_fulltext", "对外接口可带全文"],
        ] as const).map(([k, label]) => (
          <label key={k} className="inline-flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>
    </>
  );
}
