import {useEffect, useRef} from 'react';

// The coordinates and timing are from the three owner-approved HTML previews.
// Only decoration is ported; the previews' fake app data and controls stay out.
const TWIGS={
  right:{
    stems:[[-7,86,33,75],[33,75,68,58],[68,58,96,37],[96,37,132,25],[33,75,49,48],[49,48,53,26],[68,58,94,65],[94,65,110,56],[96,37,104,13]],
    buds:[[52,28,17],[103,15,18],[109,57,57]],
    leaves:[[40,62,-105],[67,58,-51],[95,37,-40],[130,26,-48]],
  },
  left:{
    stems:[[-7,92,26,76],[26,76,57,56],[57,56,88,34],[88,34,120,26],[26,76,34,47],[34,47,45,28],[57,56,84,60],[88,34,92,12]],
    buds:[[44,30,30],[91,14,14],[83,61,93]],
    leaves:[[34,49,-93],[58,55,-65],[89,34,-42],[120,26,-37]],
  },
};

function SpringTwig({side}) {
  const {stems,buds,leaves}=TWIGS[side];
  return <div className={`early-twig early-twig-${side}`}>
    {stems.map(([left,top,endX,endY],index)=>{
      const x=endX-left,y=endY-top;
      return <i className="early-stem" key={index} style={{left,top,width:Math.hypot(x,y)+.5,'--angle':Math.atan2(y,x)+'rad'}}/>;
    })}
    {buds.map(([left,top,angle])=><i className="early-bud" key={left} style={{left,top,'--angle':angle+'deg'}}/>)}
    {leaves.map(([left,top,angle],index)=><i className="early-leaf" key={left} style={{left,top,'--angle':angle+'deg','--delay':-(index*5+2)+'s'}}/>)}
  </div>;
}

function SpringSunlight() {
  return <>
    <div className="early-atmosphere" aria-hidden="true">
      <i className="early-light"/><i className="early-light-specks"/>
      <SpringTwig side="right"/><SpringTwig side="left"/>
    </div>
    <div className="early-sunlight" aria-hidden="true">
      <i className="early-sunlight-sweep"/><i className="early-sunlight-dapple"/>
    </div>
  </>;
}

const GRASS_PALETTES=[
  ['#254923','#5f872e','#bae078'],['#294124','#6c8634','#d2db79'],['#1e3b21','#537537','#a8cf71'],
  ['#2b4421','#859e43','#e7db8f'],['#345626','#6f953a','#bbdc67'],
];
const GRASS_LAYERS=[
  {density:.33,root:.67,spread:.15,short:.12,range:.22,thickness:1.5,alpha:.58},
  {density:.39,root:.82,spread:.13,short:.19,range:.43,thickness:2.3,alpha:.86},
  {density:.27,root:.96,spread:.13,short:.25,range:.55,thickness:3.2,alpha:.96},
];

function seededRandom(seed) {
  return ()=>((seed=1664525*seed+1013904223>>>0)/4294967296);
}

function meadowLayer(context,width,height,layer,random) {
  const count=Math.ceil(width*layer.density);
  return Array.from({length:count},(_,index)=>{
    const x=(index+random())/count*(width+54)-27;
    const length=height*(layer.short+random()*layer.range);
    const y=height*(layer.root+random()*layer.spread);
    const curve=(random()-.48)*length*.82;
    const radius=(layer.thickness+random()*layer.thickness)*.52;
    const palette=GRASS_PALETTES[Math.floor(random()*GRASS_PALETTES.length)];
    const paint=context.createLinearGradient(0,y,0,y-length);
    palette.forEach((color,stop)=>paint.addColorStop(stop/2,color));
    return {x,y,length,curve,radius,paint,phase:random()*1.6,alpha:layer.alpha};
  });
}

function drawBlade(context,blade,time) {
  const {x,y,length,curve,radius,paint,phase,alpha}=blade;
  const wave=.5+.5*Math.sin(x/82-time*1.9);
  const wind=Math.sin(time*2.2-x/43+phase)*.055+wave*wave*.42-.1;
  const bend=curve+length*wind;
  const tipY=y-length*(1-Math.min(.25,Math.abs(bend/length)*.2));
  context.beginPath();
  context.moveTo(x-radius,y);
  context.quadraticCurveTo(x+bend*.15-radius,y-length*.58,x+bend,tipY);
  context.quadraticCurveTo(x+bend*.17+radius*.57,y-length*.46,x+radius,y);
  context.closePath();
  context.globalAlpha=alpha;
  context.fillStyle=paint;
  context.fill();
}

function SummerMeadow() {
  const canvasRef=useRef(null);
  useEffect(()=>{
    const canvas=canvasRef.current,context=canvas.getContext('2d');
    if(!context)return;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let width=0,height=0,blades=[],frame=0,lastPaint=-Infinity;
    function draw(time){
      context.clearRect(0,0,width,height);
      for(const blade of blades)drawBlade(context,blade,time);
      context.globalAlpha=1;
    }
    function tick(time){
      if(time-lastPaint>=31){draw(time/1000);lastPaint=time;}
      frame=requestAnimationFrame(tick);
    }
    function updateMotion(){
      cancelAnimationFrame(frame);
      // A still meadow remains visible with reduced motion.
      if(motion.matches||document.hidden)draw(0);
      else frame=requestAnimationFrame(tick);
    }
    function resize(){
      ({width,height}=canvas.getBoundingClientRect());
      const ratio=Math.min(1.75,window.devicePixelRatio||1);
      canvas.width=Math.round(width*ratio);
      canvas.height=Math.round(height*ratio);
      context.setTransform(ratio,0,0,ratio,0,0);
      if(!width||!height){blades=[];return;}
      const random=seededRandom(20270715);
      blades=GRASS_LAYERS.flatMap(layer=>meadowLayer(context,width,height,layer,random));
      draw(0);
    }
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
    observer?.observe(canvas);
    if(!observer)window.addEventListener('resize',resize);
    resize();
    updateMotion();
    document.addEventListener('visibilitychange',updateMotion);
    if(motion.addEventListener)motion.addEventListener('change',updateMotion);
    else motion.addListener(updateMotion);
    return ()=>{
      cancelAnimationFrame(frame);
      observer?.disconnect();
      if(!observer)window.removeEventListener('resize',resize);
      document.removeEventListener('visibilitychange',updateMotion);
      if(motion.removeEventListener)motion.removeEventListener('change',updateMotion);
      else motion.removeListener(updateMotion);
    };
  },[]);
  return <div className="summer-meadow" aria-hidden="true">
    <i className="summer-meadow-light"/>
    <canvas className="summer-meadow-grass" ref={canvasRef}/>
  </div>;
}

const GUSTS=[
  [27,-.8,78,45,68,325,-3],[17,-.55,72,36,55,-290,13],[21,.05,88,58,74,398,-12],
  [30,.52,81,53,70,-260,11],[13,.83,75,39,52,385,-17],[23,6.55,86,49,64,275,8],
  [16,6.87,79,44,63,-330,-8],[28,7.24,89,57,71,365,14],
];

function AutumnWind() {
  return <>
    <div className="autumn-floor" aria-hidden="true"/>
    <div className="autumn-gust" aria-hidden="true">
      {GUSTS.map(([size,phase,from,rise,settle,turn,hue])=><i className="autumn-gust-leaf" key={phase} style={{
        '--size':size+'px','--phase':phase+'s','--from':from+'vh','--rise':rise+'vh',
        '--settle':settle+'vh','--turn':turn+'deg','--hue':hue+'deg',
      }}><i/></i>)}
    </div>
  </>;
}

export default function SeasonalAtmosphere({season}) {
  if(season==='spring')return <SpringSunlight/>;
  if(season==='summer')return <SummerMeadow/>;
  if(season==='autumn')return <AutumnWind/>;
  return null; // Existing winter snowfall remains entirely CSS-controlled.
}
