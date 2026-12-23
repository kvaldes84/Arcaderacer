// Physics uses a world-space lateral axis opposite the driver's screen direction:
// positive world X appears to the left from the chase camera. Convert physical
// left/right inputs once so touch and gamepad match the keyboard controls.
export function mapPhysicalControl(control) {
  if (control === 'left') return 'right';
  if (control === 'right') return 'left';
  return control;
}

export class Input {
 constructor(){this.keys=new Set();this.pointers=new Map();this.state={left:false,right:false,brake:false,jump:false};this.bind();}
 bind(){
  const map={ArrowLeft:'right',KeyA:'right',ArrowRight:'left',KeyD:'left',ArrowDown:'brake',KeyS:'brake',Space:'jump'};
  window.addEventListener('keydown',e=>{if(map[e.code]){e.preventDefault();this.keys.add(map[e.code]);}});
  window.addEventListener('keyup',e=>{if(map[e.code]){e.preventDefault();this.keys.delete(map[e.code]);}});
  document.querySelectorAll('[data-control]').forEach(el=>{
   el.draggable=false;
   el.addEventListener('pointerdown',e=>{
    e.preventDefault();
    this.pointers.set(e.pointerId,{control:mapPhysicalControl(el.dataset.control),element:el});
    el.classList.add('active');
    // Capture keeps a held control active when the finger leaves its visual
    // button. If capture is unavailable, window-level release handlers below
    // still clear the pointer when the finger lifts elsewhere.
    try { el.setPointerCapture(e.pointerId); } catch {}
    this.refresh();
   });
   const release=e=>this.releasePointer(e.pointerId);
   el.addEventListener('pointerup',release);
   el.addEventListener('pointercancel',release);
   el.addEventListener('lostpointercapture',release);
  });
  window.addEventListener('pointerup',e=>this.releasePointer(e.pointerId));
  window.addEventListener('pointercancel',e=>this.releasePointer(e.pointerId));
  window.addEventListener('blur',()=>this.clear());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.clear();});
  window.addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('dragstart',e=>e.preventDefault());
  // Do not cancel touchend: browsers synthesize click events for UI buttons
  // after touch input, and preventDefault here can suppress rapid button taps.
  document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
  document.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
 }
 releasePointer(pointerId){
  const pointer=this.pointers.get(pointerId);
  if(!pointer)return;
  this.pointers.delete(pointerId);
  if(![...this.pointers.values()].some(active=>active.element===pointer.element)){
   pointer.element.classList.remove('active');
  }
  this.refresh();
 }
 refresh(){let left=this.keys.has('left'),right=this.keys.has('right'),brake=this.keys.has('brake'),jump=this.keys.has('jump');for(const pointer of this.pointers.values()){if(pointer.control==='left')left=true;else if(pointer.control==='right')right=true;else if(pointer.control==='brake')brake=true;else if(pointer.control==='jump')jump=true;}this.state.left=left;this.state.right=right;this.state.brake=brake;this.state.jump=jump;}
 pollGamepad(){const pads=navigator.getGamepads?.();if(!pads)return;let p=null;for(let i=0;i<pads.length;i++){if(pads[i]){p=pads[i];break;}}if(!p)return;const a=p.axes[0]||0;this.state[mapPhysicalControl('left')]||=a<-.25||!!p.buttons[14]?.pressed;this.state[mapPhysicalControl('right')]||=a>.25||!!p.buttons[15]?.pressed;this.state.brake||=!!p.buttons[6]?.pressed||!!p.buttons[1]?.pressed;this.state.jump||=!!p.buttons[0]?.pressed;}
 update(){this.refresh();this.pollGamepad();return this.state;}
 clear(){
  this.keys.clear();
  const activePointers=[...this.pointers.entries()];
  this.pointers.clear();
  for(const [pointerId,pointer] of activePointers){
   pointer.element.classList.remove('active');
   try {
    if(pointer.element.hasPointerCapture?.(pointerId)) pointer.element.releasePointerCapture(pointerId);
   } catch {}
  }
  Object.keys(this.state).forEach(k=>this.state[k]=false);
 }
}