// Run in the destination checkout. All source files are read-only; activate the validated manifest last.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT } from '@aihot/backend/config';
import { commercialKbQuery } from '@aihot/contracts/studio-seo-geo';
import { cardSchema, createCommercialKbReader, externalSchema, manifestSchema, packageFile } from '../apps/api/src/routes/commercial-kb.ts';

function indexedCompetitor(markdown:string) {
  const id='DB2-CS-T01-DAK-DB6000-3315317';
  const at=markdown.indexOf(id);
  if(at<0) throw Error('The R16 evidence index does not contain the specified record');
  const section=markdown.slice(at).split(/\n##/)[0];
  const url=section.match(/https:\/\/www\.daktronics\.com\/en-us\/products\/digital-billboards\b/)?.[0];
  const drawing=section.match(/https:\/\/www\.daktronics\.com\/web-documents\/drawings\/3315317\.pdf\b/)?.[0];
  const title=section.match(/品牌\/型号\/市场：([^\n]+)/)?.[1];
  const date=markdown.match(/运行日期：(\d{4}-\d{2}-\d{2})/)?.[1];
  const scope=section.match(/业务判断：([^\n]+)/)?.[1];
  if(!url || !drawing || !title || !date || !scope || !section.includes('工程图 PDF 物理页 1')) throw Error('Incomplete original evidence index');
  return externalSchema.parse({id,kind:'competitor',organization:'Daktronics',topic:'Billboard dimensions',url,
    title:title.replaceAll('`','').trim(),summary:scope.trim(),excerpt:'Engineering drawing 3315317, page 1.',
    accessedAt:date,status:'verified',sourceLocator:drawing,observation:'R16 index readback; competitor reference for internal comparison only. Original 588-row snapshot parity unverified.'});
}

export async function packageCommercialKb(source:string,destination:string, extras:{index?:string;cards?:string;external?:string[]}={}) {
  const root=await realpath(source);
  await mkdir(destination,{recursive:true});
  const dest=await realpath(destination);
  if(root===dest || dest.startsWith(root+path.sep)) throw Error('Choose a destination outside the source');
  const sourceManifest=manifestSchema.parse(JSON.parse((await readFile((await packageFile(root,'manifest.json')).file,'utf8')).replace(/^\uFEFF/,'')));
  if(sourceManifest.release!=='R16') throw Error('Expected R16 release');
  const stage=await mkdtemp(path.join(dest,'.stage-'));
  const pointer=path.join(dest,'.manifest-'+randomUUID());
  try {
    const entries=new Map<string,Buffer>();
    async function load(file:string) {return readFile((await packageFile(root,file)).file);}
    const batches:string[]=[], externals:string[]=[];
    for(const [i,file] of sourceManifest.batchFiles.entries()){
      const name='facts-'+i+'.jsonl';batches.push(name);entries.set(name,await load(file));
    }
    const externalIds=new Set<string>();
    const addExternal=(data:Buffer)=>{
      const lines=data.toString('utf8').trim().split(/\r?\n/).filter(Boolean);
      for(const line of lines) {
        const row=externalSchema.parse(JSON.parse(line));
        if(externalIds.has(row.id)) throw Error('Duplicate external reference ID');
        externalIds.add(row.id);
      }
      const name='external-'+externals.length+'.jsonl';externals.push(name);entries.set(name,data);
    };
    for(const file of sourceManifest.externalFiles)addExternal(await load(file));
    if(externalIds.size!==sourceManifest.externalCount)throw Error('Original external count mismatch');
    for(const file of extras.external??[])addExternal(await readFile(file));
    if(extras.index) {
      const row=indexedCompetitor(await readFile(extras.index,'utf8'));
      if(!externalIds.has(row.id))addExternal(Buffer.from(JSON.stringify(row)+'\n'));
    }
    const cards=extras.cards?await readFile(extras.cards):await load(sourceManifest.cardFile);
    const parsedCards=cardSchema.array().parse(JSON.parse(cards.toString('utf8').replace(/^\uFEFF/,'')));
    entries.set('cards.json',cards);
    const digest=createHash('sha256');
    for(const [name,bytes] of entries)digest.update(name+'\0').update(createHash('sha256').update(bytes).digest());
    const version='snapshots/'+digest.digest('hex');
    const folder=path.join(stage,version);await mkdir(folder,{recursive:true});
    for(const [name,bytes] of entries)await writeFile(path.join(folder,name),bytes);
    const manifest={...sourceManifest,batchFiles:batches.map(n=>version+'/'+n),externalFiles:externals.map(n=>version+'/'+n),externalCount:externalIds.size,cardFile:version+'/cards.json'};
    const body=JSON.stringify(manifest,null,2)+'\n';await writeFile(path.join(stage,'manifest.json'),body);
    const read=createCommercialKbReader(stage);
    const check=await read(commercialKbQuery.parse({}));
    if(check.state!=='ready')throw Error('Snapshot failed API schema, identity or count validation');
    await mkdir(path.join(dest,'snapshots'),{recursive:true});
    try {await rename(folder,path.join(dest,version));}
    catch(error){
      if(!['EEXIST','ENOTEMPTY','EPERM'].includes((error as NodeJS.ErrnoException).code??''))throw error;
      for(const [name,bytes] of entries)if(!(await readFile(path.join(dest,version,name))).equals(bytes))throw Error('Existing snapshot differs');
    }
    await writeFile(pointer,body,{flag:'wx'});await rename(pointer,path.join(dest,'manifest.json'));
    return {facts:manifest.recordCount,external:manifest.externalCount,cards:parsedCards.length,
      replacement:parsedCards.filter(c=>c.kind==='replacement' && c.id.includes('PAGE-BB')).length,
      reply:parsedCards.filter(c=>c.kind==='reply' && c.id.includes('REPLY-AC01')).length,version};
  } finally {await rm(pointer,{force:true});await rm(stage,{recursive:true,force:true});}
}

if(import.meta.main) {
  const {values}=parseArgs({options:{source:{type:'string'},index:{type:'string'},cards:{type:'string'},external:{type:'string',multiple:true}}});
  if(!values.source)throw Error('Usage: node scripts/package-commercial-kb.ts --source <original R16 snapshot directory> [--index <R16 evidence index.md>] [--cards <original cards.json>] [--external <original external.jsonl>]');
  console.log(JSON.stringify(await packageCommercialKb(values.source,path.join(REPO_ROOT,'.data/commercial-kb'),values)));
}
