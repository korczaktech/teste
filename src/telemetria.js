export class Telemetria{
 constructor(){this.samples=[];this.reward=0;this.last=0}
 record(r){this.last=r;this.reward+=r;this.samples.push(r);if(this.samples.length>120)this.samples.shift()}
 draw(canvas){const c=canvas.getContext("2d"),w=canvas.width,h=canvas.height;c.clearRect(0,0,w,h);c.strokeStyle="#243746";c.lineWidth=1;c.beginPath();for(let y=20;y<h;y+=30){c.moveTo(0,y);c.lineTo(w,y)}c.stroke();if(this.samples.length<2)return;const max=Math.max(1,...this.samples.map(Math.abs));c.strokeStyle="#61d5d0";c.lineWidth=2;c.beginPath();this.samples.forEach((v,i)=>{const x=i/(this.samples.length-1)*w,y=h/2-v/max*(h*.42);if(i)c.lineTo(x,y);else c.moveTo(x,y)});c.stroke();c.strokeStyle="#435666";c.beginPath();c.moveTo(0,h/2);c.lineTo(w,h/2);c.stroke()}
}