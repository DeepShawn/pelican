#version 300 es
precision highp float;
in vec2 ndc;
uniform vec3 up, rightDir, ahead, horizon, zenith, sun;
uniform float clock, night, wet, ocean;
out vec4 color;
float hash(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),w=fract(p);w=w*w*(3.-2.*w);
 return mix(mix(hash(i),hash(i+vec2(1,0)),w.x),mix(hash(i+vec2(0,1)),hash(i+1.),w.x),w.y);}
void main(){
 vec3 ray=normalize(ahead+ndc.x*rightDir+ndc.y*up);
 float h=max(0.,ray.y);
 vec3 c=mix(horizon,zenith,sqrt(min(1.,h*1.8)));
 float d=clamp(dot(sun,ray),0.,1.);
 vec2 p=ray.xz*2.8/(h+.07)+vec2(clock*.009,0.);
 float a=noise(p)*.5+noise(p*2.1)*.28+noise(p*4.3)*.14+noise(p*8.7)*.08;
 c=mix(c,mix(vec3(1.,.974,.924),horizon,.27+wet*.54),smoothstep(.44,.71,a)*smoothstep(.0,.17,h)*(.92-night*.56));
 c+=vec3(1.,.78,.48)*(pow(d,12.)*.22+pow(d,160.)*.32)*(1.-night)*(1.-wet);
 c=mix(c,vec3(1.,.99,.89),smoothstep(.99935,.99956,d)*(1.-wet));
 if(night>.5)c+=vec3(.8,.88,1.)*smoothstep(.998,.999,hash(floor(ray.xz*360.)))*min(1.,h*2.);
 if(ocean>.0)c=mix(c,mix(vec3(.012,.25,.32),vec3(.16,.72,.77),h),ocean);
 color=vec4(c,1.);
}
