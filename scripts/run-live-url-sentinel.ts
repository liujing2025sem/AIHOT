import { readFile,writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import { join } from 'node:path';
import { config } from '../packages/backend/src/config.ts';
import { probe,targetSchema } from '../packages/backend/src/studio/live-url-sentinel.ts';

const {values}=parseArgs({options:{targets:{type:'string'},roster:{type:'string',default:join(config.supervisionRoot, 'live_16pages_reconciliation_v2.json')},
  manifest:{type:'string',default:join(config.analyticsRoot, 'outputs/s3_wave17_20261201/templates/wave17_e8_manifest.json')},
  output:{type:'string',default:join(config.supervisionRoot, 'live_sentinel_snapshot.json')}}});
const json=async(path:string)=>JSON.parse(await readFile(path,'utf8'));
const targets=z.array(targetSchema).nonempty().parse(values.targets ? await json(values.targets) : [
  ...['www.chipshow.com','chipshow.eu','www.chipshowledusa.com'].map(host=>({url:'https://'+host+'/llms.txt',state:'discovery'})),
  {url:'https://www.chipshow.com/llms-full.txt',state:'discovery'},
  ...(await json(values.roster)).pages.map((p:{url:string})=>({url:p.url,state:'live'})),
  ...(await json(values.manifest)).articles.map((a:{expected_public_url:string})=>({url:a.expected_public_url,state:'planned'})),
]);
const results=[];
for(let offset=0;offset<targets.length;offset+=4) {
  results.push(...await Promise.all(targets.slice(offset,offset+4).map(async target=>{
    const first=await probe(target);
    if (!first.issues.some(i=>/^(TIMEOUT|NETWORK_ERROR|HTTP_(429|5\d\d))$/.test(i))) return {...first,attempts:1};
    await setTimeout(1200);
    const retry=await probe(target);
    return {...retry,attempts:2,first};
  })));
}
await writeFile(values.output,JSON.stringify({observedAt:new Date().toISOString(),origin:'production_measured',results},null,2)+'\n');
console.log(results.map(r=>[r.status,r.state,r.issues.join(',')].join(' ')).join('\n'));

