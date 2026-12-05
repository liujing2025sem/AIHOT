const vertex = `#version 300 es
layout(location=0) in vec3 position;
uniform vec2 grid, cabinet, angle;
uniform float aspect;
out float panel;
void main() {
  float i = float(gl_InstanceID);
  vec2 cell = vec2(mod(i,grid.x),floor(i/grid.x)) - (grid - 1.) * .5;
  vec3 p = position + vec3(cell * cabinet,0.);
  p.xz = mat2(cos(angle.x),sin(angle.x),-sin(angle.x),cos(angle.x)) * p.xz;
  p.yz = mat2(cos(angle.y),sin(angle.y),-sin(angle.y),cos(angle.y)) * p.yz;
  float fit = max(grid.y*cabinet.y,grid.x*cabinet.x/aspect)*.65;
  gl_Position = vec4(p.x/(fit*aspect),p.y/fit,-p.z/10.,1.);
  panel = mod(cell.x+cell.y,2.);
}`;
const fragment = `#version 300 es
precision mediump float;
in float panel;
uniform vec3 color;
out vec4 pixel;
void main(){pixel=vec4(color*(.91+panel*.09),1.);}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader,source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
  return shader;
}

// This asset contains two untransformed triangle meshes with packed float positions and ushort indices.
function readMeshes(gl, bytes) {
  const header = new DataView(bytes);
  if (header.getUint32(0,true) !== 0x46546c67 || header.getUint32(4,true) !== 2 || header.getUint32(8,true) !== bytes.byteLength)
    throw Error('Invalid cabinet GLB header');
  const length = header.getUint32(12,true), start = 28 + length;
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
  function upload(accessorId, target, component, type) {
    const a = model.accessors[accessorId], view = model.bufferViews[a.bufferView];
    if (a.componentType !== component || a.type !== type || view.buffer !== 0 || view.byteStride)
      throw Error('Unsupported cabinet mesh accessor');
    gl.bindBuffer(target,gl.createBuffer());
    const size = a.count * (type === 'VEC3' ? 12 : 2);
    gl.bufferData(target,new Uint8Array(bytes,start+(view.byteOffset ?? 0)+(a.byteOffset ?? 0),size),gl.STATIC_DRAW);
    return a.count;
  }
  return model.meshes.flatMap(mesh => mesh.primitives.map(primitive => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    upload(primitive.attributes.POSITION,gl.ARRAY_BUFFER,5126,'VEC3');
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
    const count = upload(primitive.indices,gl.ELEMENT_ARRAY_BUFFER,5123,'SCALAR');
    return {vao,count,color:mesh.name === 'screen_face' ? [.13,.58,.62] : [.14,.21,.26]};
  }));
}

export async function openStage(host, facts) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2',{alpha:false,antialias:true});
  if (!gl) {host.dataset.stageStatus = 'static-fallback'; return;}
  const response = await fetch(new URL('./cabinet_640x480_wall.glb',import.meta.url));
  if (!response.ok) throw Error('Cabinet geometry request failed: '+response.status);
  const meshes = readMeshes(gl,await response.arrayBuffer());
  const program = gl.createProgram();
  gl.attachShader(program,compile(gl,gl.VERTEX_SHADER,vertex));
  gl.attachShader(program,compile(gl,gl.FRAGMENT_SHADER,fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniform = name => gl.getUniformLocation(program,name);
  const aspect = uniform('aspect'), angle = uniform('angle'), color = uniform('color');
  const {columns,rows,totalCabinets} = facts.wall;
  gl.uniform2f(uniform('grid'),columns,rows);
  gl.uniform2f(uniform('cabinet'),facts.cabinetWMm/1000,facts.cabinetHMm/1000);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(.041,.081,.11,1);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','Cabinet wall. Drag or use arrow keys to rotate.');
  host.append(canvas);
  let yaw = -.22, tilt = .12;
  function draw() {
    if (!canvas.clientWidth) return;
    const dpr = Math.min(devicePixelRatio,2);
    canvas.width = Math.round(canvas.clientWidth*dpr);
    canvas.height = Math.round(canvas.clientHeight*dpr);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(aspect,canvas.width/canvas.height);
    gl.uniform2f(angle,yaw,tilt);
    for (const mesh of meshes) {
      gl.bindVertexArray(mesh.vao);
      gl.uniform3fv(color,mesh.color);
      gl.drawElementsInstanced(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0,totalCabinets);
    }
  }
  canvas.onpointerdown = event => canvas.setPointerCapture(event.pointerId);
  canvas.onpointermove = event => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    yaw += event.movementX*.009;
    tilt += event.movementY*.009;
    draw();
  };
  canvas.onkeydown = event => {
    if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    yaw += Number(event.key === 'ArrowRight')*.12 - Number(event.key === 'ArrowLeft')*.12;
    tilt += Number(event.key === 'ArrowUp')*.12 - Number(event.key === 'ArrowDown')*.12;
    draw();
  };
  canvas.addEventListener('webglcontextlost',() => { canvas.hidden = true; host.dataset.stageStatus = 'static-fallback'; });
  new ResizeObserver(draw).observe(canvas);
  draw();
  host.dataset.stageStatus = 'ready';
}

