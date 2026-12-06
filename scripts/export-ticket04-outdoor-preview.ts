import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { diffOutdoorDependencies, electricalBasis, outdoorCatalog } from '@aihot/contracts/studio-outdoor-eval';
import { renderOutdoorCslimPack } from '@aihot/backend/studio/outdoor-cslim-draft-pack';

const root = path.resolve(import.meta.dirname,'../.data/Ticket-04-Outdoor-CSlim');
for (const market of ['US','EU'] as const) {
  const dir = path.join(root,market.toLowerCase());
  const pack = await renderOutdoorCslimPack(market,1);
  const tariffSample = {market,currency:electricalBasis[market].currency,ratePerKwh:0.28,billingBasis:'Annual energy component per cabinet',
    operatingHoursPerDay:12,daysPerYear:365,sourceRef:'Synthetic tariff for dependency replay only',verifiedDate:'2026-12-05',ttlDays:30};
  const prev = {market,asOf:'2026-12-06',variantId:outdoorCatalog.cabinets[0].id,avgPowerW:{known:false} as const,tariffSample};
  const demo = diffOutdoorDependencies(prev,{...prev,tariffSample:{...tariffSample,ratePerKwh:0.34}});
  await mkdir(dir,{recursive:true});
  for (const [name,data] of Object.entries({...pack.files,'draft.zip':pack.archive,'dependency-invalidation-demo.json':JSON.stringify(demo,null,2)}))
    await writeFile(path.join(dir,name),data);
  console.log(dir);
}

