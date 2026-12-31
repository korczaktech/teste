export class Corpo3D{
 constructor(THREE,scene){this.T=THREE;this.scene=scene;this.group=new THREE.Group();scene.add(this.group);this.build();this.energy=1;this.hydration=1;this.fatigue=0;this.collisions=0;this.lastCollision=0;this.contact=0;this.velocity={x:0,y:0,z:0};this.motor=new Float32Array(10)}
 build(){const T=this.T;const shell=new T.MeshStandardMaterial({color:0x9b7944,roughness:.55,metalness:.12});const dark=new T.MeshStandardMaterial({color:0x302a25,roughness:.7});const eye=new T.MeshStandardMaterial({color:0xb33f43,roughness:.25,emissive:0x381014});const wing=new T.MeshStandardMaterial({color:0x9bb9c3,transparent:true,opacity:.42,side:T.DoubleSide});this.body=new T.Mesh(new T.SphereGeometry(.16,24,16),shell);this.body.scale.set(1.45,.8,.8);this.group.add(this.body);this.head=new T.Mesh(new T.SphereGeometry(.105,18,14),shell);this.head.position.set(.24,.035,0);this.group.add(this.head);for(const s of [-1,1]){const e=new T.Mesh(new T.SphereGeometry(.085,16,12),eye);e.position.set(.28,.07,s*.105);this.group.add(e);const antenna=new T.Mesh(new T.CylinderGeometry(.006,.012,.2,6),dark);antenna.position.set(.36,.19,s*.045);antenna.rotation.z=-.35;this.group.add(antenna)}
 this.abdomen=new T.Mesh(new T.SphereGeometry(.13,16,12),shell);this.abdomen.scale.set(1.7,.7,.75);this.abdomen.position.set(-.27,-.015,0);this.group.add(this.abdomen);this.wings=[];for(const s of [-1,1]){const w=new T.Mesh(new T.BufferGeometry(),wing);const shape=new T.Shape();shape.moveTo(0,0);shape.quadraticCurveTo(.2,.28,.55,.22);shape.quadraticCurveTo(.44,-.04,0,0);w.geometry=new T.ShapeGeometry(shape);w.position.set(-.03,.08,s*.045);w.rotation.x=s*.35;this.group.add(w);this.wings.push(w)}
 this.legs=[];for(let i=0;i<6;i++){const s=i%2===0?-1:1, row=Math.floor(i/2);const pivot=new T.Group();pivot.position.set(.13-row*.17,-.04,s*.08);const leg=new T.Mesh(new T.CylinderGeometry(.012,.018,.28,7),dark);leg.position.set(-.04,-.13,s*.12);leg.rotation.z=(row-1)*.45;leg.rotation.x=s*.35;pivot.add(leg);const foot=new T.Mesh(new T.SphereGeometry(.025,8,6),shell);foot.position.set(-.08,-.27,s*.22);pivot.add(foot);this.group.add(pivot);this.legs.push(pivot)}}
 attachPhysics(world){const R=window.RAPIER;this.world=world;const bodyDesc=R.RigidBodyDesc.dynamic().setTranslation(0,1,0).setLinearDamping(.45).setAngularDamping(4.5).enabledRotations(true,true,true).setCcdEnabled(true);this.rb=world.createRigidBody(bodyDesc);this.collider=world.createCollider(R.ColliderDesc.ball(.19).setDensity(1.1).setFriction(.7).setRestitution(.12),this.rb)}
 apply(commands,dt,wind){
  const c=Array.from({length:10},(_,i)=>Math.max(-1,Math.min(1,Number(commands[i])||0)));
  this.motor.set(c);
  const left=Math.max(0,c[0]),right=Math.max(0,c[1]);
  const lift=(left+right)*.5;
  const thrust=lift*2.2;
  const q=this.rb.rotation();
  const forwardX=-2*(q.x*q.z+q.w*q.y);
  const forwardZ=-(1-2*(q.x*q.x+q.y*q.y));
  const mass=Math.max(.001,this.rb.mass?.()||1),impulseScale=mass*dt,inertia=mass*.4*.19*.19,torqueScale=inertia*dt;
  this.rb.applyImpulse({
   x:(forwardX*thrust+(wind?.x||0)*.12)*impulseScale,
   y:(lift*19.62)*impulseScale,
   z:(forwardZ*thrust+(wind?.z||0)*.12)*impulseScale
  },true);
  // Only wing asymmetry, wing pitch and abdomen/head steering affect body attitude.
  const roll=(right-left)*.018;
  const pitch=(c[3]-c[2])*.012;
  const yaw=c[4]*.012+c[9]*.004;
  const angular=this.rb.angvel();
  const damping=1.35;
  this.rb.applyTorqueImpulse({
   x:(roll-angular.x*damping)*impulseScale,
   y:(yaw-angular.y*damping)*impulseScale,
   z:(pitch-angular.z*damping)*impulseScale
  },true);
  const after=this.rb.angvel();
  const speed=Math.hypot(after.x,after.y,after.z),maxSpeed=2.2;
  if(speed>maxSpeed){
   const scale=maxSpeed/speed;
   this.rb.setAngvel({x:after.x*scale,y:after.y*scale,z:after.z*scale},true);
  }
  this.fatigue=Math.max(0,Math.min(1,this.fatigue+ c.reduce((a,b)=>a+Math.abs(b),0)*dt*.0015-dt*.001));
 }
 sync(){const p=this.rb.translation(),q=this.rb.rotation(),v=this.rb.linvel();this.group.position.set(p.x,p.y,p.z);this.group.quaternion.set(q.x,q.y,q.z,q.w);this.velocity={x:v.x,y:v.y,z:v.z};this.contact=p.y<=.25;this.wings.forEach((w,i)=>{const phase=performance.now()*.035*(1+Math.max(0,this.motor[i])*2);w.rotation.z=(i===0?1:-1)*(.4+Math.sin(phase)*(.4+Math.abs(this.motor[i])*.5))});this.legs.forEach((l,i)=>{l.rotation.x=Math.sin(performance.now()*.008+i*2)*(.08+Math.abs(this.motor[5+(i%3)])*.3)});this.abdomen.rotation.z=this.motor[4]*.25;this.head.rotation.y=this.motor[9]*.2}
 sensors(rayDistance,threat,odor,water){const p=this.rb.translation(),v=this.rb.linvel(),r=this.rb.rotation();const q=new this.T.Quaternion(r.x,r.y,r.z,r.w);const forward=new this.T.Vector3(0,0,-1).applyQuaternion(q);const right=new this.T.Vector3(1,0,0).applyQuaternion(q);const up=new this.T.Vector3(0,1,0).applyQuaternion(q);const ray=(dir)=>rayDistance(p,dir);const angles=[forward,right.clone().negate(),right,up,up.clone().negate(),forward.clone().add(right).normalize()];const euler=new this.T.Euler().setFromQuaternion(q);const angular=this.rb.angvel();return [odor(-1),odor(1),water(-1),water(1),...angles.map(d=>Math.min(1,ray(d)/4)),threat,Math.max(-1,Math.min(1,euler.x/1.5)),Math.max(-1,Math.min(1,euler.z/1.5)),Math.max(-1,Math.min(1,angular.y/4)),this.contact?1:0,this.energy,this.hydration,this.fatigue,Math.max(-1,Math.min(1,(v.x*forward.x+v.z*forward.z)/4)),Math.max(-1,Math.min(1,(v.x*right.x+v.z*right.z)/4)),Math.max(-1,Math.min(1,v.y/4))]}
}