import type postgres from 'postgres';
import type { WorkState } from './index.ts';

const draftStates = {draft:'OPEN',in_review:'IN_REVIEW',approved:'APPROVED'} as const satisfies Record<string,WorkState>;
const dependencies = {waiting:'WAITING',received:'SATISFIED',blocked:'BLOCKED'} as const;

type Social = {id:string;version:number;parent_version:number;status:'draft'|'approved'};
export async function readStudioWorkItem(db:postgres.Sql | postgres.TransactionSql, draftId:string) {
  const [row] = await db<{id:string;version:number;status:keyof typeof draftStates;task_id:string;
    state:keyof typeof dependencies;social:Social[]}[]>
    `SELECT d.id,d.version,d.status,d.task_id,t.state,
       (SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'version',s.version,
         'parent_version',s.parent_version,'status',s.status) ORDER BY s.id),'[]'::jsonb)
        FROM studio_social_drafts s WHERE s.draft_id=d.id) AS social FROM studio_drafts d
     JOIN studio_tasks t ON t.id=d.task_id WHERE d.id=${draftId}`;
  if (!row) return null;
  return {id:row.id,version:row.version,state:draftStates[row.status],dependency:{taskId:row.task_id,state:dependencies[row.state]},
    social:row.social.map(s => ({id:s.id,version:s.version,parentVersion:s.parent_version,state:draftStates[s.status]}))};
}
