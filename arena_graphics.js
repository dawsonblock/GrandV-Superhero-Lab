// The local GrandV launcher translates these settings to native engine arguments.
const arenaGraphics = (() => {
  const detail = {
    low:'0',texturequality:'1',anisotropic:'8',fxaa:'1',shadows:'1',softshadows:'1',
    reflectionquality:'1',particlequality:'1',waterquality:'1',grassquality:'0',postfx:'1',
    motionblur:'0',dof:'0',pedlod:'0.5',vehiclelod:'0.5',density:'0',pedvariety:'0',vehiclevariety:'0'
  };
  const profiles = {
    balanced:{label:'Balanced · 900p',settings:{...detail,res:'1600x900',shadowquality:'0',ssao:'0',lodscale:'0.25'}},
    quality:{label:'Quality · 1080p',settings:{...detail,res:'1920x1080',shadowquality:'1',ssao:'1',lodscale:'0.5'}},
    performance:{label:'Performance · 720p',settings:{res:'1280x720',low:'1'}}
  };
  function get(name){return Object.hasOwn(profiles,name)?profiles[name]:profiles.balanced;}
  return {profiles,get};
})();
