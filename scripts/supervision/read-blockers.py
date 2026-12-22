"""Read the frozen fact and media release states without assigning draft holds to live pages."""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path
import duckdb
from storage import storage_paths

p=argparse.ArgumentParser()
p.add_argument('--day',required=True)
p.add_argument('--output',required=True,type=Path)
p.add_argument('--db',type=Path)
args=p.parse_args()
root = args.db or storage_paths()[0]
with duckdb.connect(str(root / 'chipshow_kb_bi_v1.duckdb'),read_only=True) as db:
    slots=dict(db.execute('SELECT slot_readiness,count(*) FROM bridge_topic_media_slots GROUP BY 1').fetchall())
    drafts=dict(db.execute('SELECT publication_readiness,count(*) FROM fact_geo_aihot_articles GROUP BY 1').fetchall())
    held=db.execute("""SELECT geo_id FROM dim_geo_content_pipeline
                       WHERE nullif(trim(pm_signoff_ref),'') IS NULL AND nullif(trim(publication_receipt_ref),'') IS NULL
                       ORDER BY geo_id""").fetchall()
result=dict(day=args.day,origin='production_measured',observedAt=datetime.now(timezone.utc).isoformat(),
            source='chipshow_kb_bi_v1: dim_geo_content_pipeline, bridge_topic_media_slots, fact_geo_aihot_articles',
            mediaSlots=slots,draftReadiness=drafts,
            blockers=[dict(url='topic:'+key,published=False,reason='MISSING_FACT') for key, in held])
args.output.write_text(json.dumps(result,indent=2,ensure_ascii=False),encoding='utf8')

