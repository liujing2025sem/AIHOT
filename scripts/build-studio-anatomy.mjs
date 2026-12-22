import { writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const kit = name => import(pathToFileURL(join(homedir(), '.agents', 'skills', 'anatomy', 'kit', name)));
const [k, { tubePieces, tubeSvg }, audit] = await Promise.all([kit('iso-kit.mjs'), kit('tube.mjs'), kit('audit.mjs')]);

const assetDir = new URL('../packages/backend/src/studio/visual-assets/', import.meta.url);
const line = d => d ? `<path class="detail" d="${d}"/>` : '';
const palette = `.part path{stroke:#374151;stroke-width:.55;stroke-linejoin:round}.part{fill:#d1d8df}.part .side{fill:#9daab8}.part .end{fill:#788796}.lo{fill:#adb8c3}.hi{fill:#eef2f5}.peak{fill:#e2e8e6}.cavity{fill:#343d40}.part[data-lit]{fill:#e0ad67}.part[data-lit] .side{fill:#b87c38}.detail,.tb-edge{fill:none;stroke:#475569;stroke-width:.5}.tb-body{fill:#64748b}.tb-shine{fill:#b9c3ce}.tb-shade{fill:#475569}`;

// Model in centimetres, with the service normal along +Z. Turn the finished
// projection on the sheet so the axial disassembly reads from left to right.
function scene(bottom, top) {
  const P = k.fitProjection(k.boxCorners({x:0,y:0,w:108,d:100},bottom,top),260,540,{pad:17,azimuth:22,elevation:36});
  const R = audit.recorder(P);
  const bounds = [];
  function part(name,shape,paths,tone,details,lit) {
    const box = audit.boundsOf(shape);
    bounds.push({name,...box});
    const sides = paths.shades.map((d,i) => d ? `<path class="${i < 2 ? 'end' : 'side'}" d="${d}"/>` : '').join('');
    const svg = `<g class="part ${tone}" data-part="${name}"${lit ? ' data-lit="true"' : ''}>${sides}<path d="${paths.top}"/>${line(paths.bevel)}${details}</g>`;
    R.put({name,at:box.min.map((v,i)=>(v+box.max[i])/2),shapes:[R.solid(shape)],svg});
  }
  function slab(name,x,y,z,w,d,h,tone='mid',options={}) {
    const plan={x,y,w,d,r:options.chamfer ?? 0};
    const paths=k.slabOf(plan,z,h,P,1,options.chamfer ? .24 : 0);
    part(name,audit.slab(plan,z,h,{name},1),paths,tone,
      (options.seam ? line(k.sideSeam(plan,z+h*.4,P,1)) : '')+(options.detail ?? ''),options.lit);
  }
  function round(name,x,y,z,r,h,detail='') {
    part(name,audit.cylinder(x,y,r,z,h,{name}),k.cylinder(x,y,r,z,h,P,10),'hi',detail,false);
  }
  function cable(name,points,r) {
    R.route(name,points,r);
    for(const [index,chunk] of tubePieces(points,r,P,{spacing:1,maxLength:8}).entries()) {
      const shape=audit.tube(chunk.points,r,{name});
      R.put({name:name+index,at:chunk.points[0],shapes:[shape],route:name,chunk:index,svg:tubeSvg(chunk)});
    }
  }
  function rim(name,x,y,z,w,d,h,rail,tone,opts={}) {
    slab(name+'-left',x,y,z,rail,d,h,tone,opts);
    slab(name+'-right',x+w-rail,y,z,rail,d,h,tone,opts);
    slab(name+'-head',x+rail,y,z,w-2*rail,rail,h,tone,opts);
    slab(name+'-sill',x+rail,y+d-rail,z,w-2*rail,rail,h,tone,opts);
  }
  function finish(file,title,minimum,pins) {
    const solved=audit.settle(R,P);
    const depth=audit.depthOrder(solved.items,P,{overlaps:solved.overlaps,solved:solved.solved});
    assert.equal(depth.problems.length+depth.missing.length,0,JSON.stringify(depth.problems.slice(0,2)));
    if(process.argv.includes('--audit')) {
      // The solids occupy disjoint axis-aligned envelopes; flush contacts are permitted.
      for(const [i,a] of bounds.entries()) for(const b of bounds.slice(i+1)) {
        const common=a.min.map((v,j)=>Math.min(a.max[j],b.max[j])-Math.max(v,b.min[j]));
        assert.ok(Math.min(...common)<.001,`Collision: ${a.name} / ${b.name}`);
      }
      const issues=[...audit.clearances(R.tubes,R.solids),...audit.terminals(R.tubes,R.solids)];
      assert.deepEqual(issues,[]);
    }
    assert.ok(R.solids.length>=minimum);
    const ink=solved.items.sort((a,b)=>a.key-b.key).map(p=>p.svg).join('');
    const labels=pins.map(([point,x,y],i)=>{
      const [u,v]=k.iso(point,P), ax=(540-v).toFixed(1), ay=u.toFixed(1);
      return `<g fill="#fff" stroke="#64748b"><path d="M${ax} ${ay}L${x} ${y}" fill="none"/><circle cx="${x}" cy="${y}" r="10"/></g><text x="${x}" y="${y+4.5}" text-anchor="middle" font-family="Arial,sans-serif" font-size="13" fill="#111827">${i+1}</text>`;
    }).join('');
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="540" height="260" viewBox="0 0 540 260" role="img" data-visual-route="R3" data-generator="anatomy-iso-kit" data-evidence-kind="schematic"><title>${title}</title><style>${palette}</style><rect width="540" height="260" fill="#fff"/><g transform="translate(540 0) rotate(90)">${ink}</g>${labels}</svg>\n`;
    assert.ok(Buffer.byteLength(svg)<=48000,`Oversize: ${Buffer.byteLength(svg)}`);
    writeFileSync(new URL(file,assetDir),svg);
    console.log(JSON.stringify({file,solids:R.solids.length,geometry:(svg.match(/<(?:path|circle|rect|polygon|line)\b/g)||[]).length,bytes:Buffer.byteLength(svg),depthPairs:solved.overlaps.pairs.length}));
  }
  return {P,slab,round,rim,cable,finish};
}

function frontService() {
  const {P,slab,round,rim,cable,finish}=scene(0,140);
  for(const x of [4,52,100]) slab('40mm-upright-'+x,x,0,0,4,96,4,'lo');
  for(const y of [4,82]) {
    slab('cross-member-'+y,0,y,4,108,4,4,'lo');
    for(const x of [4,52,100]) {
      const bolts=[[x+1,y+1],[x+3,y+3]];
      const detail=line(bolts.map(([a,b])=>k.ring(a,b,.55,9,P,10)).join(''))+
        k.dotsSvg(bolts.map(([a,b])=>k.iso([a,b,9],P)),{size:.32});
      slab('gusset-'+x+'-'+y,x-1,y-1,8,6,6,1,'mid',{detail,chamfer:.5});
    }
  }
  const ticks=k.topTicks(14,103,1,5,92,5,[1,2.4],P);
  const fine=k.topTicks(4,13.9,.1,10,92,5,[.8,2.4],P);
  slab('graduated-foot',2,91,4,104,5,1,'hi',{detail:line(ticks.minor+ticks.major+fine.minor+fine.major)});
  rim('casting',4,4,9,100,82,5,4,'mid',{chamfer:.5,seam:true});
  for(const x of [10,41,62,93]) slab('mounting-web-'+x,x,8,9,2,74,2);
  rim('inspection-opening',20,22,11,58,44,2,2,'hi');
  for(const x of [12,96]) for(const y of [13,77]) round('guide-bush-'+x+'-'+y,x,y,11,2,5,line(k.ring(x,y,1,16,P,10)));
  for(const y of [32,48]) slab('psu-guide-'+y,20,y,13,27,2,2);
  slab('power-supply',20,30,15,25,24,7,'hi',{chamfer:1,seam:true});
  for(const y of [35,48]) round('captive-screw-'+y,24,y,22,1.4,1.6,line(k.knurl(24,y,1.4,22,23.6,10,P)));
  for(let x=30;x<42;x+=2) slab('cooling-fin-'+x,x,32,22,.65,19,1.4);
  for(const x of [63,85]) for(const y of [33,53]) round('pcb-standoff-'+x+'-'+y,x,y,13,1.6,3);
  slab('receiving-pcb',60,30,16,28,26,1.5,'lo',{chamfer:1});
  slab('receiver-ic',70,38,17.5,8,8,1.4,'cavity');
  for(const y of [34,50]) {
    slab('header-'+y,60,y-1,17.5,6,3,3);
    for(let i=0;i<5;i++) slab('pin-'+y+'-'+i,61+i,y,20.5,.42,.6,1.2,'hi');
    cable('harness-'+y,[[45,y,19],[49,y,19],[53,y+2,20],[56,y,19],[60,y,19]],.62);
  }
  for(const x of [24,72]) for(const y of [22,65]) round('tile-magnet-'+x+'-'+y,x,y,117,2,5);
  slab('extracted-led-module',18,16,122,60,56,3,'hi',{lit:true,chamfer:.8,seam:true});
  for(const x of [34,61]) {
    round('suction-pad-'+x,x,43,125,6.5,2);
    round('handle-stem-'+x,x,43,127,2.4,7);
  }
  slab('service-grip',31,40.5,134,33,5,3,'lo',{chamfer:1.8});
  finish('t01_r3_b014_steel_frame_front_service_anatomy.svg','Steel-frame clearance · axial front service',55,[[[4,4,4],50,40],[[35,38,22],300,32],[[61,43,134],490,90]]);
}

function rearSeal() {
  const {P,slab,round,rim,finish}=scene(-47,90);
  for(let c=0;c<4;c++) for(let r=0;r<4;r++) {
    slab('face-module-'+c+'-'+r,4+c*24,3+r*24,-47,23.8,23.8,2,'peak',{chamfer:.4});
  }
  slab('cavity-floor',4,3,2,96,96,1.2,'cavity');
  rim('die-cast-wall',4,3,3.2,96,96,5.8,3,'mid',{chamfer:.3,seam:true});
  for(const x of [12,84]) for(const y of [12,78]) slab('corner-rib-'+x+'-'+y,x,y,3.2,3,13,3);
  slab('sealed-psu',14,36,3.2,24,32,5,'mid',{seam:true,chamfer:1});
  slab('receiver-tray',48,36,3.2,29,30,2.5,'lo');
  for(const y of [39,60]) slab('connector-'+y,50,y,5.7,10,2,2,'hi');
  rim('continuous-gasket',4.5,3.5,9,95,95,1.2,2,'hi',{lit:true});
  slab('rear-door',5,4,72,94,94,2.5,'hi',{chamfer:1.5,seam:true});
  for(const x of [9,89]) for(const y of [17,71]) {
    slab('draw-latch-'+x+'-'+y,x,y,74.5,5,12,2.7,'lo',{chamfer:.5});
    slab('latch-lever-'+x+'-'+y,x+.5,y+1,77.2,4,8,1.2);
  }
  for(const x of [18,82]) for(const y of [10,90]) round('cover-fastener-'+x+'-'+y,x,y,74.5,1.5,1);
  slab('gland-plate',33,36,74.5,37,28,2,'mid',{chamfer:1});
  for(const x of [40,53,63]) {
    round('socket-shroud-'+x,x,46,76.5,3.5,3,line(k.ring(x,46,2.2,79.5,P,10)));
  }
  round('breather',55,57,76.5,3.6,2.5,line(k.knurl(55,57,3.6,76.5,79,12,P)));
  finish('t04_r3_cslim_rear_sealing_anatomy.svg','C-Slim cabinet · rear cover and continuous gasket',50,[[[50,50,-45],45,44],[[5,43,10.2],282,31],[[55,48,79],493,86]]);
}
frontService();
rearSeal();
