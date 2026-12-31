export class Corpo3D{
 constructor(THREE,scene){this.T=THREE;this.scene=scene;this.group=new THREE.Group();scene.add(this.group);this.build();this.energy=1;this.hydration=1;this.fatigue=0;this.health=1;this.collisions=0;this.lastCollision=0;this.contact=0;this.boundaryContact=0;this.appliedLift=0;this.velocity={x:0,y:0,z:0};this.motor=new Float32Array(10);this.cpgPhase=0;this.cpgFrequency=24;this.evolutionGenome=null}
 build(){const T=this.T;const shell=new T.MeshStandardMaterial({color:0x9b7944,roughness:.55,metalness:.12});const dark=new T.MeshStandardMaterial({color:0x302a25,roughness:.7});const eye=new T.MeshStandardMaterial({color:0xb33f43,roughness:.25,emissive:0x381014});const wing=new T.MeshStandardMaterial({color:0x9bb9c3,transparent:true,opacity:.42,side:T.DoubleSide});this.body=new T.Mesh(new T.SphereGeometry(.16,24,16),shell);this.body.scale.set(1.45,.8,.8);this.group.add(this.body);this.head=new T.Mesh(new T.SphereGeometry(.105,18,14),shell);this.head.position.set(.24,.035,0);this.group.add(this.head);for(const s of [-1,1]){const e=new T.Mesh(new T.SphereGeometry(.085,16,12),eye);e.position.set(.28,.07,s*.105);this.group.add(e);const antenna=new T.Mesh(new T.CylinderGeometry(.006,.012,.2,6),dark);antenna.position.set(.36,.19,s*.045);antenna.rotation.z=-.35;this.group.add(antenna)}
 this.abdomen=new T.Mesh(new T.SphereGeometry(.13,16,12),shell);this.abdomen.scale.set(1.7,.7,.75);this.abdomen.position.set(-.27,-.015,0);this.group.add(this.abdomen);this.wings=[];for(const s of [-1,1]){const w=new T.Mesh(new T.BufferGeometry(),wing);const shape=new T.Shape();shape.moveTo(0,0);shape.quadraticCurveTo(.2,.28,.55,.22);shape.quadraticCurveTo(.44,-.04,0,0);w.geometry=new T.ShapeGeometry(shape);w.position.set(-.03,.08,s*.045);w.rotation.x=s*.35;this.group.add(w);this.wings.push(w)}
 this.legs=[];for(let i=0;i<6;i++){const s=i%2===0?-1:1,row=Math.floor(i/2),pivot=new T.Group();pivot.position.set(.13-row*.17,-.04,s*.08);const leg=new T.Mesh(new T.CylinderGeometry(.012,.018,.28,7),dark);leg.position.set(-.04,-.13,s*.12);leg.rotation.z=(row-1)*.45;leg.rotation.x=s*.35;pivot.add(leg);const foot=new T.Mesh(new T.SphereGeometry(.025,8,6),shell);foot.position.set(-.08,-.27,s*.22);pivot.add(foot);this.group.add(pivot);this.legs.push(pivot)}}
 attachPhysics(world){const R=window.RAPIER;this.world=world;const bodyDesc=R.RigidBodyDesc.dynamic().setTranslation(0,1,0).setLinearDamping(.45).setAngularDamping(4.5).enabledRotations(true,true,true).setCcdEnabled(true);this.rb=world.createRigidBody(bodyDesc);this.collider=world.createCollider(R.ColliderDesc.ball(.19).setDensity(1.1).setFriction(.7).setRestitution(.12),this.rb)}
 applyEvolutionGenome(data){
  if(!data||data.format!=="drosophila-survival-genome-v2"||!data.genes)throw new Error("Genoma evolutivo inválido.");
  const keys=["wingPower","wingBalance","wingFrequency","pitchStability","rollStability","yawControl","forwardThrust","fatigueResistance","energyEfficiency","landingControl","foodSensitivity","waterSensitivity","feedingDrive","drinkingDrive","restThreshold","exploration","obstacleAvoidance","navigation"],genes={};
  for(const key of keys){const value=Number(data.genes[key]);if(!Number.isFinite(value))throw new Error("Gene inválido: "+key);genes[key]=Math.max(0,Math.min(1,value))}
  this.evolutionGenome=genes;this.cpgFrequency=18+14*genes.wingFrequency;return {...genes};
 }
 clearEvolutionGenome(){this.evolutionGenome=null;this.cpgFrequency=24}
 apply(commands,dt,wind,sensors=[]){
  const c=Array.from({length:10},(_,i)=>Math.max(-1,Math.min(1,Number(commands[i])||0))),g=this.evolutionGenome;
  if(g){
   const p=this.rb.translation(),v=this.rb.linvel(),heightError=1.25-p.y;
   let wing=Math.max(.5,Math.min(1,(.5+(g.wingPower-.5)*.18+heightError*.22-v.y*.12)));
   if(p.y<.58&&v.y<-.1)wing=Math.max(.5,wing-g.landingControl*.12);
   const imbalance=(g.wingBalance-.5)*.08;
   c[0]=Math.max(c[0],Math.min(1,wing+imbalance));c[1]=Math.max(c[1],Math.min(1,wing-imbalance));
  }
  if(g&&sensors.length>=18){
   const foodSignal=Math.max(0,sensors[0])+Math.max(0,sensors[1]),waterSignal=Math.max(0,sensors[2])+Math.max(0,sensors[3]);
   const energy=Math.max(0,Math.min(1,sensors[15])),hydration=Math.max(0,Math.min(1,sensors[16])),fatigue=Math.max(0,Math.min(1,sensors[17]));
   const threat=Math.max(0,Math.min(1,sensors[10])),obstacle=Math.max(0,Math.min(1,sensors[14]));
   const grounded=this.rb.translation().y<.42,seekFood=energy<.88&&foodSignal>.025,seekWater=hydration<.9&&waterSignal>.025,seek=seekFood||seekWater;
   if(seek){
    const left=(seekFood?Math.max(0,sensors[0])*g.foodSensitivity:0)+(seekWater?Math.max(0,sensors[2])*g.waterSensitivity:0);
    const right=(seekFood?Math.max(0,sensors[1])*g.foodSensitivity:0)+(seekWater?Math.max(0,sensors[3])*g.waterSensitivity:0);
    c[4]=Math.max(-1,Math.min(1,(right-left)*5*g.navigation));
    if(!grounded){c[0]=Math.min(c[0],.12);c[1]=Math.min(c[1],.12)}
    else{const p=this.rb.translation(),q=this.rb.rotation(),fx=-2*(q.x*q.z+q.w*q.y),fz=-(1-2*(q.x*q.x+q.y*q.y)),drive=Math.min(1,(foodSignal+waterSignal)*g.exploration*2);this.rb.applyImpulse({x:fx*drive*.018,y:0,z:fz*drive*.018},true)}
    c[8]=Math.max(c[8],grounded?Math.max(seekFood?g.feedingDrive:0,seekWater?g.drinkingDrive:0):0);
   }else if(fatigue>g.restThreshold){c[0]=Math.min(c[0],.12);c[1]=Math.min(c[1],.12)}
   if(threat>.15||obstacle>.2)c[4]=Math.max(-1,Math.min(1,c[4]+Math.max(threat,obstacle)*g.obstacleAvoidance*(sensors[1]-sensors[0])));
  }
  this.motor.set(c);
  this.cpgPhase=(this.cpgPhase||0)+dt*2*Math.PI*(this.cpgFrequency||24);
  const stroke=.5+.5*Math.sin(this.cpgPhase),verticalCommand=Math.max(0,Math.min(1,(c[0]+c[1])*.5));
  const fatigueLimit=Math.max(0,1-this.fatigue*(g?1-.85*g.fatigueResistance:1)),cpgEnvelope=.92+.08*stroke;
  const left=Math.max(0,c[0])*cpgEnvelope*fatigueLimit,right=Math.max(0,c[1])*cpgEnvelope*fatigueLimit;
  const lift=verticalCommand*cpgEnvelope*fatigueLimit;
  this.appliedLift=lift;
  const thrust=lift*2.2*(g ? .5+g.forwardThrust : 1),q=this.rb.rotation(),forwardX=-2*(q.x*q.z+q.w*q.y),forwardZ=-(1-2*(q.x*q.x+q.y*q.y));
  const mass=Math.max(.001,this.rb.mass?.()||1),impulseScale=mass*dt,inertia=mass*.4*.19*.19,torqueScale=inertia*dt;
  this.rb.applyImpulse({x:(forwardX*thrust+(wind?.x||0)*.12)*impulseScale,y:lift*19.62*impulseScale,z:(forwardZ*thrust+(wind?.z||0)*.12)*impulseScale},true);
  let roll=(right-left)*3,pitch=(c[3]-c[2])*2,yaw=c[4]*2+c[9]*.5;
  if(g){const euler=new this.T.Euler().setFromQuaternion(new this.T.Quaternion(q.x,q.y,q.z,q.w));roll+=-euler.z*g.rollStability*2.4;yaw-=this.rb.angvel().y*g.yawControl*.45;pitch+=-euler.x*g.pitchStability*2.4;}
  const angular=this.rb.angvel(),damping=1.35;if(g){roll-=angular.x*g.rollStability*.75;pitch-=angular.z*g.pitchStability*.75;}
  this.rb.applyTorqueImpulse({x:(roll-angular.x*damping)*torqueScale,y:(yaw-angular.y*damping)*torqueScale,z:(pitch-angular.z*damping)*torqueScale},true);
  const after=this.rb.angvel(),speed=Math.hypot(after.x,after.y,after.z),maxSpeed=2.2;
  if(speed>maxSpeed){const scale=maxSpeed/speed;this.rb.setAngvel({x:after.x*scale,y:after.y*scale,z:after.z*scale},true)}
 }
 sync(){const p=this.rb.translation(),q=this.rb.rotation(),v=this.rb.linvel();this.group.position.set(p.x,p.y,p.z);this.group.quaternion.set(q.x,q.y,q.z,q.w);this.velocity={x:v.x,y:v.y,z:v.z};this.contact=p.y<=.25;this.wings.forEach((w,i)=>{const phase=(this.cpgPhase||0)+(i===0?0:Math.PI);w.rotation.z=(i===0?1:-1)*(.4+Math.sin(phase)*(.4+Math.abs(this.motor[i])*.5))});this.legs.forEach((l,i)=>{l.rotation.x=Math.sin((this.cpgPhase||0)*.12+i*2)*(.08+Math.abs(this.motor[5+(i%3)])*.3)});this.abdomen.rotation.z=this.motor[4]*.25;this.head.rotation.y=this.motor[9]*.2}
 sensors(rayDistance,threat,odor,water){const p=this.rb.translation(),v=this.rb.linvel(),r=this.rb.rotation(),q=new this.T.Quaternion(r.x,r.y,r.z,r.w),forward=new this.T.Vector3(0,0,-1).applyQuaternion(q),right=new this.T.Vector3(1,0,0).applyQuaternion(q),up=new this.T.Vector3(0,1,0).applyQuaternion(q),ray=dir=>rayDistance(p,dir),distances=[forward,right.clone().negate(),right,up,up.clone().negate(),forward.clone().add(right).normalize()].map(d=>Math.min(1,ray(d)/4)),euler=new this.T.Euler().setFromQuaternion(q),angular=this.rb.angvel();const wall=Math.max(0,Math.min(1,(Math.max(Math.abs(p.x),Math.abs(p.z))-4.15)/.85)),ceiling=Math.max(0,Math.min(1,(p.y-2.25)/.6)),rayProximity=Math.max(0,...distances.slice(0,4).map(distance=>(.3-distance)/.3));this.boundaryContact=Math.max(wall,ceiling,rayProximity*.35);return [odor(-1),odor(1),water(-1),water(1),...distances,threat,Math.max(-1,Math.min(1,euler.x/1.5)),Math.max(-1,Math.min(1,euler.z/1.5)),Math.max(-1,Math.min(1,angular.y/4)),Math.max(this.contact?1:0,this.boundaryContact),this.energy,this.hydration,this.fatigue,Math.max(-1,Math.min(1,(v.x*forward.x+v.z*forward.z)/4)),Math.max(-1,Math.min(1,(v.x*right.x+v.z*right.z)/4)),Math.max(-1,Math.min(1,v.y/4))]}
 metabolize(dt,{grounded=false,food=false,water=false,impact=0,threat=0}={}){const lift=this.appliedLift||0,airborne=!grounded&&lift>.04,energyCost=airborne?dt*(.003+lift*.009*(this.evolutionGenome?1-.5*this.evolutionGenome.energyEfficiency:1)):dt*.00004,waterCost=dt*(1/120+(airborne?lift*.004:0));const efficiency=this.evolutionGenome?.energyEfficiency||0;this.energy=Math.max(0,this.energy-energyCost*(1-.22*efficiency));this.hydration=Math.max(0,this.hydration-waterCost);if(airborne)this.fatigue=Math.min(1,this.fatigue+dt*(.025+lift*.045*(this.evolutionGenome?1-.85*this.evolutionGenome.fatigueResistance:1)));else if(grounded)this.fatigue=Math.max(0,this.fatigue-dt*(this.evolutionGenome?.restThreshold?(.04+.08*this.evolutionGenome.restThreshold):.04));if(this.energy<.3||this.hydration<.3)this.fatigue=Math.min(1,this.fatigue+dt*.035);if(this.energy<=0||this.hydration<=0)this.health=Math.max(0,this.health-dt*.35);let reward=0,dopamine=0;if(food){this.energy=Math.min(1,this.energy+.38);reward=2.5;dopamine=.35}else if(water){this.hydration=Math.min(1,this.hydration+.45);reward=2.2;dopamine=.35}if(impact>1.1)this.health=Math.max(0,this.health-Math.min(.3,(impact-1)*.035));if(threat>.82)this.health=Math.max(0,this.health-dt*.12);return {reward,dopamine,energyCost,waterCost,dead:this.health<=0}}
 takeDamage(amount){this.health=Math.max(0,this.health-Math.max(0,Number(amount)||0));return this.health}
 resetMetabolism(){this.energy=1;this.hydration=1;this.fatigue=0;this.health=1;this.contact=0;this.boundaryContact=0;this.appliedLift=0;this.motor.fill(0)}
}