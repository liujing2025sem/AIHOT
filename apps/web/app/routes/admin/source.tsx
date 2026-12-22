import { SITE } from "@aihot/site";
import { useState } from "react";
import { Link } from "react-router";
import type { Route } from "./+types/source";
import { REPLACEABLE_SOURCE_KINDS, type ReplaceableSourceKind, type AdminSource, type AdminSourceDetail, type AdminSourcePreview, type AdminSourceUpdate } from "@aihot/contracts/admin";
import { adminGet } from "../../lib/admin.server";
import { useAdminAction } from "../../features/admin/action";
import { bj, duration, num } from "../../features/admin/format";
import { parseSourceFields, SourceFields } from "../../features/admin/source-fields";
import { HEALTH_LABEL, KIND_LABEL, MODE_LABEL, VISIBILITY_LABEL } from "../../features/admin/labels";
import { AdminPage, Badge, Button, Card, ChangeHistory, DataTable, Dot, Empty, Field, healthTone, Input, Json, KV, ReasonDialog, Select, Stat, Textarea, Time } from "../../features/admin/ui";


export async function loader({ request, params }: Route.LoaderArgs) {
  return adminGet<AdminSourceDetail>(request, `/api/admin/sources/${encodeURIComponent(params.id)}`);
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.source.name ?? "信源"} · ${SITE.name} 后台` }];

type Draft = Pick<AdminSource, "name" | "kind" | "interval_minutes" | "tier" | "participation_mode" | "signal_group_id" | "first_party" | "owner_entity_id" | "site_fulltext" | "syndicate_fulltext"> & { tags: string; config: string };

function draftOf(s: AdminSource): Draft {
  return {
    name: s.name,
    kind: s.kind,
    interval_minutes: s.interval_minutes,
    tier: s.tier,
    participation_mode: s.participation_mode,
    signal_group_id: s.signal_group_id,
    first_party: s.first_party,
    owner_entity_id: s.owner_entity_id,
    site_fulltext: s.site_fulltext,
    syndicate_fulltext: s.syndicate_fulltext,
    tags: s.tags.join(", "),
    config: JSON.stringify(s.config, null, 2),
  };
}

function replaceable(kind: string): kind is ReplaceableSourceKind {
  return REPLACEABLE_SOURCE_KINDS.some(candidate => candidate === kind);
}

function sourcePatch(s: AdminSource, draft: Draft, data: Pick<AdminSource, "config" | "tags">): AdminSourceUpdate["patch"] {
  const { kind, config: _config, ...rest } = draft;
  const values = { ...rest, tags: data.tags, signal_group_id: draft.signal_group_id || null, owner_entity_id: draft.owner_entity_id || null };
  const changed: Partial<typeof values> = { ...values };
  for (const key of Object.keys(values) as (keyof typeof values)[]) {
    if (JSON.stringify(values[key]) === JSON.stringify(s[key])) delete changed[key];
  }
  if (kind !== s.kind) {
    if (!replaceable(kind)) throw new Error("采集方式不支持替换");
    return { ...changed, kind, config: data.config };
  }
  return JSON.stringify(data.config) === JSON.stringify(s.config) ? changed : { ...changed, config: data.config };
}

export default function SourceDetail({ loaderData }: Route.ComponentProps) {
  const { source: s, runs, items, stats, history } = loaderData;
  const { run, pending, isPending } = useAdminAction();
  const [draft, setDraft] = useState<Draft>(() => draftOf(s));
  const savedConfig = JSON.stringify([s.id, draftOf(s)]);
  const [draftFor, setDraftFor] = useState(savedConfig);
  const [preview, setPreview] = useState<AdminSourcePreview | null>(null);
  const [dialog, setDialog] = useState<null | "save" | "toggle">(null);
  if (draftFor !== savedConfig) {
    // Refresh saved configuration; collection status changes retain the current edit.
    setDraft(draftOf(s));
    setDraftFor(savedConfig);
  }
  const base = `/api/admin/sources/${encodeURIComponent(s.id)}`;

  const { data, error: configError } = parseSourceFields(draft.config, draft.tags);
  const patch = data && sourcePatch(s, draft, data);
  const fields = patch ? Object.keys(patch) : [];
  const changes = fields.length;

  return (
    <AdminPage
      title={
        <span className="flex flex-wrap items-center gap-2">
          {s.name}
          <Badge>{KIND_LABEL[s.kind] ?? s.kind}</Badge>
          <Badge tone={s.participation_mode === "editorial" ? "accent" : "muted"}>{MODE_LABEL[s.participation_mode]}</Badge>
        </span>
      }
      subtitle={<span className="font-mono text-[12px]">{s.id}</span>}
      actions={
        <>
          <Button
            busy={isPending("preview")} disabled={!patch}
            onClick={async () => {
              if (!data) return;
              const r = changes && replaceable(draft.kind)
                ? await run<AdminSourcePreview>("POST", "/api/admin/sources/preview", { id: s.id, kind: draft.kind, config: data.config, participation_mode: draft.participation_mode }, { label: "preview", revalidate: false })
                : await run<AdminSourcePreview>("POST", `${base}/preview`, undefined, { label: "preview", revalidate: false });
              if (r) setPreview(r);
            }}
          >
            预览当前配置
          </Button>
          <Button busy={isPending("fetch")} onClick={() => run("POST", `${base}/fetch`, undefined, { label: "fetch", success: "已加入采集队列" })}>
            立即采集
          </Button>
          <Button tone={s.enabled ? "danger" : "primary"} onClick={() => setDialog("toggle")}>
            {s.enabled ? "暂停" : "恢复"}
          </Button>
        </>
      }
    >
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="健康"
          value={
            <span className="inline-flex items-center gap-2 text-[18px]">
              <Dot tone={s.enabled ? healthTone(s.health) : "muted"} />
              {s.enabled ? HEALTH_LABEL[s.health] ?? s.health : "已暂停"}
            </span>
          }
          hint={s.fail_count ? `连续失败 ${s.fail_count} 次` : `上次成功 ${s.last_ok_at ? bj(s.last_ok_at) : "—"}`}
        />
        <Stat label="累计条目" value={num(stats.total)} />
        <Stat label="近 7 天" value={num(stats.last7d)} />
        <Stat label="入选精选" value={num(stats.selected)} />
      </div>
      {s.last_error && s.health !== "ok" && <div className="mb-5 rounded-card bg-hot-soft px-4 py-3 text-[13px] text-hot ring-1 ring-hot/20">{s.last_error}</div>}

      {preview && (
        <Card className="mb-5" title={`预览：${preview.count} 条（${preview.ms}ms，未入库）`} right={<button onClick={() => setPreview(null)}>收起</button>}>
          {preview.items.length ? (
            <ul className="space-y-2.5">
              {preview.items.map((i) => (
                <li key={i.url} className="text-[13px]">
                  <a href={i.url} target="_blank" rel="noreferrer" className="font-medium text-ink hover:text-accent">{i.title}</a>
                  <div className="text-[12px] text-ink-4">{i.publishedAt ? bj(i.publishedAt, true) : "无发布时间"} · {i.url}</div>
                  {i.excerpt && <div className="mt-0.5 line-clamp-2 text-[12.5px] text-ink-3">{i.excerpt}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>没有抓到条目。检查地址、选择器或登录要求。</Empty>
          )}
        </Card>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          <Card title="设置" right={<span>版本 {bj(s.updated_at, true)}</span>}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="名称">
                <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </Field>
              {replaceable(s.kind) && (
                <Field label="采集方式" hint="调整后保留信源与历史内容；请填写对应的完整配置并预览">
                  <Select value={draft.kind} onChange={(e) => { setDraft({ ...draft, kind: e.target.value }); setPreview(null); }}>
                    {REPLACEABLE_SOURCE_KINDS.map(kind => <option key={kind} value={kind}>{KIND_LABEL[kind]}</option>)}
                  </Select>
                </Field>
              )}
              <SourceFields value={draft} onChange={setDraft}>
                <Field label="讨论分组 ID" hint="同一机构的多个账号共用，热度只算一次">
                  <Input value={draft.signal_group_id ?? ""} onChange={(e) => setDraft({ ...draft, signal_group_id: e.target.value })} />
                </Field>
                <Field label="运营主体 ID">
                  <Input value={draft.owner_entity_id ?? ""} onChange={(e) => setDraft({ ...draft, owner_entity_id: e.target.value })} />
                </Field>
              </SourceFields>
            </div>
            <div className="mt-4">
              <Field label="采集配置（JSON）">
                <Textarea className="font-mono !text-[12px]" rows={Math.min(18, draft.config.split("\n").length + 1)} value={draft.config} onChange={(e) => setDraft({ ...draft, config: e.target.value })} spellCheck={false} />
              </Field>
              {configError && <div className="mt-1 text-[12.5px] text-hot">{configError}</div>}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              {changes > 0 && <span className="text-[12.5px] text-ink-3">{changes} 项改动未保存</span>}
              <Button tone="ghost" disabled={!!patch && !changes} onClick={() => setDraft(draftOf(s))}>还原</Button>
              <Button tone="primary" disabled={!changes} onClick={() => setDialog("save")}>保存</Button>
            </div>
          </Card>

          <Card title="最近条目" pad={false}>
            <DataTable
              rows={items}
              rowKey={(r) => r.id}
              empty="还没有采集到内容"
              columns={[
                {
                  key: "t",
                  label: "标题",
                  render: (r) => (
                    <Link to={`/admin/content/${r.id}`} className="line-clamp-2 min-w-[260px] text-ink hover:text-accent">{r.title_zh || r.title}</Link>
                  ),
                },
                { key: "s", label: "状态", render: (r) => <span className="flex gap-1">{r.selected && <Badge tone="accent">精选</Badge>}{r.visibility && r.visibility !== "public" && <Badge tone="warn">{VISIBILITY_LABEL[r.visibility]}</Badge>}<Badge>{r.processing_state}</Badge></span> },
                { key: "d", label: "发现", render: (r) => <Time at={r.discovered_at} /> },
              ]}
            />
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="状态">
            <KV
              items={[
                ["上次抓取", s.last_fetch_at ? bj(s.last_fetch_at, true) : null],
                ["上次成功", s.last_ok_at ? bj(s.last_ok_at, true) : null],
                ["下次抓取", s.next_fetch_at ? bj(s.next_fetch_at, true) : null],
                ["创建", bj(s.created_at, true)],
              ]}
            />
            {s.cursor && <div className="mt-3"><Json value={s.cursor} label="游标" /></div>}
          </Card>
          <Card title="采集记录" pad={false}>
            <DataTable
              dense
              rows={runs}
              rowKey={(r) => r.id}
              empty="还没有采集记录"
              columns={[
                { key: "at", label: "时间", render: (r) => <span className="num whitespace-nowrap">{bj(r.started_at)}</span> },
                {
                  key: "st",
                  label: "结果",
                  render: (r) => (
                    <span className="inline-flex gap-1">
                      <Badge tone={r.status === "ok" ? "ok" : r.status === "failed" ? "bad" : "muted"} title={r.error ?? undefined}>{r.status}</Badge>
                      {!!r.detail?.presentationFailures?.length && <Badge tone="warn" title={r.detail.presentationFailures.map(f => `${f.url}: ${f.error}`).join("\n")}>正文展示待处理 {r.detail.presentationFailures.length}</Badge>}
                      {!!r.detail?.dropped && <Badge tone="bad" title="有一段更早的帖子没能读完，其中的内容可能漏采">可能漏采</Badge>}
                      {!r.detail?.dropped && !!r.detail?.backlog && <Badge tone="warn" title="帖子多于一轮能读的页数，余下的在后面几轮接着读">续读 {r.detail.backlog} 段</Badge>}
                    </span>
                  ),
                },
                { key: "n", label: "发现/新增", align: "right", render: (r) => `${r.found_count ?? "—"}/${r.new_count ?? "—"}` },
                { key: "ms", label: "耗时", align: "right", render: (r) => duration(r.started_at, r.finished_at) },
              ]}
            />
          </Card>
          <ChangeHistory entries={history} empty="没有人工修改" />
        </div>
      </div>

      <ReasonDialog
        open={dialog === "save"}
        title="保存信源设置"
        description={`${draft.kind !== s.kind ? `采集方式由 ${KIND_LABEL[s.kind]} 调整为 ${KIND_LABEL[draft.kind]}，保留历史内容。` : ""}将修改：${fields.join("、") || "无"}`}
        busy={pending === "save"}
        onClose={() => setDialog(null)}
        onSubmit={async (reason) => {
          if (!patch) return false;
          const body: AdminSourceUpdate = { patch, version: new Date(s.updated_at).toISOString(), reason };
          const r = await run<AdminSource>("PATCH", base, body, { label: "save", success: "已保存" });
          if (r) setDraft(draftOf(r));
          return r !== null;
        }}
      />
      <ReasonDialog
        open={dialog === "toggle"}
        title={s.enabled ? "暂停这个信源" : "恢复这个信源"}
        description={s.enabled ? "暂停后不再采集，已有内容和历史保留。" : "恢复后会立即排队采集一次。"}
        danger={s.enabled}
        confirmLabel={s.enabled ? "暂停" : "恢复"}
        busy={pending === "toggle"}
        onClose={() => setDialog(null)}
        onSubmit={async (reason) => {
          const r = await run("PATCH", base, { patch: { enabled: !s.enabled }, version: new Date(s.updated_at).toISOString(), reason }, { label: "toggle", success: s.enabled ? "已暂停" : "已恢复" });
          return r !== null;
        }}
      />
    </AdminPage>
  );
}
