import postgres from 'postgres';
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
const {values}=parseArgs({options:{output:{type:'string'},port:{type:'string'},day:{type:'string'}}});
if (!values.output || !values.day) throw Error('Pass --output and --day YYYY-MM-DD');
const url=new URL(process.env.DATABASE_URL!);
if(values.port) {url.hostname='127.0.0.1';url.port=values.port;}
const db=postgres(url.href,{max:1,connect_timeout:4});
try {
  const evidence=await db.begin('read only',async tx=>{
    const [facts]=await tx`SELECT count(DISTINCT r.record_id)::int AS approved FROM kb_records r JOIN kb_promotions p USING(record_id)
      WHERE r.publishable AND r.normalized_state='VERIFIED' AND r.record_type='SPEC_PARAM'`;
    const [registrations]=await tx`SELECT jsonb_array_length(value) AS n FROM settings WHERE key='studio.geo_published_outcomes'`;
    const rows=await tx`SELECT DISTINCT ON(subject) after FROM audit_log WHERE action='studio.geo.sample_assessed'
      AND after->>'origin'='production_measured' AND ((after->>'sampledAt')::timestamptz AT TIME ZONE 'America/Los_Angeles')::date=${values.day!}::date
      ORDER BY subject,id DESC`;
    return {origin:'production_measured',day:values.day,readAt:new Date().toISOString(),approvedSpecs:facts.approved,
      registrations:registrations?.n??0,geo:rows.map(r=>r.after),source:values.port?'offline Studio PostgreSQL snapshot':'Studio PostgreSQL'};
  });
  await writeFile(values.output,JSON.stringify(evidence,null,2));
} finally {await db.end();}

