// Physics uses a world-space lateral axis opposite the driver's screen direction:
// positive world X appears to the left from the chase camera. Convert physical
// left/right inputs once so touch and gamepad match the keyboard controls.
export function mapPhysicalControl(control) {
  if (control === 'left') return 'right';
  if (control === 'right') return 'left';
  return control;
}

// The steering pad is centered at zero; dragging left produces positive steer,
// matching the existing physical-left control mapping.
export function normalizeTouchSteer(clientX, left, width) {
  if (!Number.isFinite(clientX) || !Number.isFinite(left) || !Number.isFinite(width) || width <= 0) return 0;
  const half = width / 2;
  const raw = Math.max(-1, Math.min(1, (left + half - clientX) / half));
  const deadZone = 0.08;
  if (Math.abs(raw) <= deadZone) return 0;
  return Math.sign(raw) * (Math.abs(raw) - deadZone) / (1 - deadZone);
}

export class Input {
 constructor(){this.keys=new Set();this.pointers=new Map();this.analogSteer=null;this.gamepadSteer=null;this.state={left:false,right:false,brake:false,steer:0};this.bind();}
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
  const pad=document.getElementById('steering-pad');
  if(pad){
   pad.addEventListener('pointerdown',e=>{e.preventDefault();pad.setPointerCapture(e.pointerId);this.steeringPointerId=e.pointerId;this.analogSteer=normalizeTouchSteer(e.clientX,pad.getBoundingClientRect().left,pad.clientWidth);pad.classList.add('active');});
   pad.addEventListener('pointermove',e=>{if(e.pointerId!==this.steeringPointerId)return;e.preventDefault();this.analogSteer=normalizeTouchSteer(e.clientX,pad.getBoundingClientRect().left,pad.clientWidth);});
   const release=e=>{if(e.pointerId!==this.steeringPointerId)return;this.steeringPointerId=null;this.analogSteer=null;pad.classList.remove('active');};
   pad.addEventListener('pointerup',release);pad.addEventListener('pointercancel',release);pad.addEventListener('lostpointercapture',release);
  }
  window.addEventListener('blur',()=>this.clear());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)this.clear();});
  window.addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('dragstart',e=>e.preventDefault());
  let last=0;document.addEventListener('touchend',e=>{const n=performance.now();if(n-last<300)e.preventDefault();last=n;},{passive:false});
  document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
  document.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
 }
 refresh(){let left=this.keys.has('left'),right=this.keys.has('right'),brake=this.keys.has('brake');for(const pointer of this.pointers.values()){if(pointer.control==='left')left=true;else if(pointer.control==='right')right=true;else if(pointer.control==='brake')brake=true;}this.state.left=left;this.state.right=right;this.state.brake=brake;}
 pollGamepad(){this.gamepadSteer=null;const pads=navigator.getGamepads?.();if(!pads)return;let p=null;for(let i=0;i<pads.length;i++){if(pads[i]){p=pads[i];break;}}if(!p)return;const a=p.axes[0]||0;if(Math.abs(a)>.12)this.gamepadSteer=-a;this.state[mapPhysicalControl('left')]||=a<-.25||!!p.buttons[14]?.pressed;this.state[mapPhysicalControl('right')]||=a>.25||!!p.buttons[15]?.pressed;this.state.brake||=!!p.buttons[6]?.pressed||!!p.buttons[1]?.pressed;}
 update(){this.refresh();this.pollGamepad();this.state.steer=this.analogSteer!==null?this.analogSteer:this.gamepadSteer!==null?this.gamepadSteer:Number(this.state.right)-Number(this.state.left);return this.state;}
 clear(){this.keys.clear();this.pointers.clear();this.analogSteer=null;this.gamepadSteer=null;this.steeringPointerId=null;Object.keys(this.state).forEach(k=>this.state[k]=false);this.state.steer=0;document.querySelectorAll('.active').forEach(e=>e.classList.remove('active'));}
}