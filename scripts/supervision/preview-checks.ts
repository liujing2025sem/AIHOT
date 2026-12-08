import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { load } from 'cheerio';

export const imageMime:Record<string,string>={'.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.png':'image/png'};

export function checkMedia(name:string,bytes:Buffer,digest:string) {
  const mime=imageMime[extname(name).toLowerCase()];
  assert.ok(mime,'Unsupported media '+name);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest,name);
  if (mime==='image/svg+xml') {
    const xml=bytes.toString('utf8'), $=load(xml,{xml:true});
    assert.equal($.root().children().length,1);
    assert.equal($('svg').first().attr('xmlns'),'http://www.w3.org/2000/svg');
    assert.match(xml,/<\/svg>\s*$/);
  } else if (mime==='image/jpeg') {
    assert.equal(bytes.readUInt16BE(0),0xffd8);
    assert.equal(bytes.readUInt16BE(bytes.length-2),0xffd9);
  } else if (mime==='image/png') {
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  } else {
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
  }
  return mime;
}

export function coldRequests(paths:string[],name:string,images:string[]) {
  for (const p of images) assert.ok(['assets/cmax-4k-exploded-cad.jpg','assets/cmax-640x480-cabinet.png'].includes(p),p);
  const expected=[name,...(name==='baseline.html'?[]:['assets/stage-loader.js']),...new Set(images)];
  assert.deepEqual([...paths].sort(),expected.sort());
}

