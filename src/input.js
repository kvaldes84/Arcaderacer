// Physics uses a world-space lateral axis opposite the driver's screen direction:
// positive world X appears to the left from the chase camera. Convert physical
// left/right inputs once so touch and gamepad match the keyboard controls.
export function mapPhysicalControl(control) {
  if (control === 'left') return 'right';
  if (control === 'right') return 'left';
  return control;
}

export class Input {
 constructor(){this.keys=new Set();this.pointers=new Map();this.state={left:false,right:false,brake:false};this.bind();}
 bind(){
  const map={ArrowLeft:'right',KeyA:'right',ArrowRight:'left',KeyD:'left',ArrowDown:'brake',KeyS:'brake'};
  window.addEventListener('keydown',e=>{if(map[e.code]){e.preventDefault();this.keys.add(map[e.code]);}});
  window.addEventListener('keyup',e=>{if(map[e.code]){e.preventDefault();this.keys.delete(map[e.code]);}});
  document.querySelectorAll('[data-control]').forEach(el=>{
   el.draggable=false;
   el.addEventListener('pointerdown',e=>{e.preventDefault();el.setPointerCapture(e.pointerId);this.pointers.set(e.pointerId,{control:mapPhysicalControl(el.dataset.control),element:el});el.classList.add('active');this.refresh();});
   const release=e=>{if(!this.pointers.has(e.pointerId))return;this.pointers.delete(e.pointerId);if(![...this.pointers.values()].some(pointer=>pointer.element===el))el.classList.remove('active');this.refresh();};
   el.addEventListener('pointerup',release);el.addEventListener('pointercancel',release);el.addEventListener('lostpointercapture',release);
  });
  window.addEventListener('blur',()=>this.clear());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.clear();});
  window.addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('dragstart',e=>e.preventDefault());
  // Do not cancel touchend: browsers synthesize click events for UI buttons
  // after touch input, and preventDefault here can suppress rapid button taps.
  document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
  document.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
 }
 refresh(){let left=this.keys.has('left'),right=this.keys.has('right'),brake=this.keys.has('brake');for(const pointer of this.pointers.values()){if(pointer.control==='left')left=true;else if(pointer.control==='right')right=true;else if(pointer.control==='brake')brake=true;}this.state.left=left;this.state.right=right;this.state.brake=brake;}
 pollGamepad(){const pads=navigator.getGamepads?.();if(!pads)return;let p=null;for(let i=0;i<pads.length;i++){if(pads[i]){p=pads[i];break;}}if(!p)return;const a=p.axes[0]||0;this.state[mapPhysicalControl('left')]||=a<-.25||!!p.buttons[14]?.pressed;this.state[mapPhysicalControl('right')]||=a>.25||!!p.buttons[15]?.pressed;this.state.brake||=!!p.buttons[6]?.pressed||!!p.buttons[1]?.pressed;}
 update(){this.refresh();this.pollGamepad();return this.state;}
 clear(){this.keys.clear();this.pointers.clear();Object.keys(this.state).forEach(k=>this.state[k]=false);document.querySelectorAll('.active').forEach(e=>e.classList.remove('active'));}
}