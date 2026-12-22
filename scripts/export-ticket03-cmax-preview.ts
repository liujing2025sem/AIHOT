import { mkdir,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { renderCmax4kPack } from '@aihot/backend/studio/cmax-4k-draft-pack';

const root = path.resolve(import.meta.dirname,'../.data/Ticket-03-CMAX-4K');
const {files} = await renderCmax4kPack(1);
if (files['index.html'].length >= 45_000 || files['assets/stage-loader.js'].length >= 6000)
  throw Error('Static entry exceeds its cold-load budget');
await mkdir(path.join(root,'assets'),{recursive:true});
for (const [name,data] of Object.entries(files)) await writeFile(path.join(root,name),data);
console.log(root, files['index.html'].length+' B HTML', files['assets/stage-loader.js'].length+' B loader');

