"""Read-only, equal-window reconciliation for the historical published roster."""
import argparse
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import duckdb

from storage import storage_paths

FIELDS = {"gsc": ("impressions", "clicks"), "ga4": ("sessions", "key_events"), "bq": ("contact_intents",)}
DAY = timedelta(days=1)


def observe(site, source, path, days, slices, rows):
    arrived = [d for d in days if (site, source, d) in slices]
    observed = [rows[site, source, path, d] for d in arrived if (site, source, path, d) in rows]
    values = {field: sum(col) if col and None not in col else None
              for i, field in enumerate(FIELDS[source]) for col in [[r[i] for r in observed]]}
    if source == "gsc":
        values["ctr"] = values["clicks"] / values["impressions"] if values["impressions"] and values["clicks"] is not None else None
    return dict(start=days[0], end=days[-1], expected_days=len(days), slice_days=len(arrived),
                page_days=len(observed), missing_slices=[d for d in days if d not in arrived], **values)


def window(site, source, path, live, length, through, slices, rows):
    pre = observe(site, source, path, [live - DAY*i for i in range(length, 0, -1)], slices, rows)
    post = observe(site, source, path, [live + DAY*i for i in range(1, length+1)], slices, rows)
    status = "RECONCILED"
    if through < post["end"]:
        status = "INSUFFICIENT_WINDOW"
    elif pre["missing_slices"] or post["missing_slices"]:
        status = "MISSING_SLICE"
    elif any(w["page_days"] < length or any(w[k] is None for k in FIELDS[source]) for w in (pre, post)):
        status = "INSUFFICIENT_WINDOW"
    delta = None
    if status == "RECONCILED":
        delta = {k: post[k] - pre[k] for k in FIELDS[source]}
        if source == "gsc":
            delta["ctr_percentage_points"] = 100*(post["ctr"]-pre["ctr"]) if None not in (pre["ctr"],post["ctr"]) else None
    return dict(status=status, pre=pre, post=post, delta=delta)


def project(db, through):
    with duckdb.connect(str(db / "site_edit_telemetry_v1.duckdb"), read_only=True) as roster:
        pages = roster.execute("""SELECT page_id,site_id,page_path_norm,canonical_url,edit_live_date,title_zh
            FROM dim_monitored_pages WHERE edit_status='LIVE_WAVE13H_14' ORDER BY page_id""").fetchall()
    with duckdb.connect(str(db / "telemetry_vault.duckdb"), read_only=True) as vault:
        params = [min(date.fromisoformat(p[4]) for p in pages)-14*DAY, through]
        scope = """WHERE site IN ('MAIN','US','EU') AND source IN ('gsc','ga4','bq')
            AND period_start=event_date AND event_date BETWEEN ? AND ?"""
        # Only trust manifests whose recorded row count matches the physical partition.
        slices = set(vault.execute("""SELECT site,source,event_date FROM latest_slices s """ + scope +
            " AND pages=(SELECT count(*) FROM page_metrics m WHERE m.version=s.version)",params).fetchall())
        rows = {}
        for site, src, path, day, *metrics in vault.execute("""SELECT site,source,path,event_date,
            impressions,clicks,sessions,key_events,contact_intents FROM latest_pages """+scope, params).fetchall():
            rows[site,src,path,day] = {"gsc":metrics[:2], "ga4":metrics[2:4], "bq":metrics[4:]}[src]
    result = []
    for page_id, site, path, url, live, title in pages:
        launched = date.fromisoformat(live)
        windows = {f"T+{n}": {src:window(site,src,path,launched,n,through,slices,rows)
                              for src in FIELDS} for n in (7,14)}
        result.append(dict(id=page_id,site=site,url=url,title=title,live_date=live,windows=windows))
    return dict(observed_at=datetime.now(timezone.utc),through=through, origin="production_measured",
                source="latest_slices + latest_pages; site_edit_telemetry_v1.dim_monitored_pages",
                notes="Partial totals count explicit observed rows only. Missing days and CRM attribution are unknown.",
                pages=result)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--db",type=Path)
    ap.add_argument("--through",type=date.fromisoformat, default=date.today()-DAY)
    ap.add_argument("--output",type=Path)
    args = ap.parse_args()
    if args.db is None or args.output is None:
        db_root, output_root = storage_paths()
        args.db = args.db or db_root
        args.output = args.output or output_root / "live_16pages_reconciliation_v2.json"
    args.output.parent.mkdir(parents=True,exist_ok=True)
    payload=json.dumps(project(args.db,args.through), ensure_ascii=False,indent=2,default=str)
    args.output.write_text(payload+"\n",encoding="utf-8")

