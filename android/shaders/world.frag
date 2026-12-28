#version 300 es
precision highp float;
precision highp int;
in vec3 p,n,col,info;
out vec4 color;
uniform int pass;
uniform sampler2D feather;
uniform vec3 eye,sun,horizon,light,rider,front;
uniform float clock,night,wet,ocean,brake;
float hash(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float noise(vec2 p){vec2 i=floor(p),w=fract(p);w=w*w*(3.-2.*w);
 return mix(mix(hash(i),hash(i+vec2(1,0)),w.x),mix(hash(i+vec2(0,1)),hash(i+1.),w.x),w.y);}
void main(){
 vec3 N=normalize(n),V=eye-p;
 float d=length(V);V/=max(d,.001);
 float f=clamp(dot(N,sun)*.76+.24,0.,1.);
 vec3 c=col;
 float glow=0.,spec=.018;
 float kind=info.x;
 if(pass==2){
   if(info.y>=0.){
     vec2 m=texture(feather,info.yz).rg;
     if(m.g<.45)discard;
     c*=.43+.69*m.r;
   }
   f=.44+.56*abs(dot(N,sun));c=sqrt(max(vec3(0.),c));
 }else if(pass==1){
   if(!gl_FrontFacing)N=-N;
   spec=.16+info.y*.53;
   c=sqrt(max(vec3(0.),c));glow=info.z*(col.g<.1?.22+brake*.8:.25+night*.5);
 }else if(kind<.5){
   float mask=1.-smoothstep(45.,210.,d);
   c*=.88+.21*noise(p.xz*.065)+(.15*noise(p.xz*.8)+.09*hash(floor(p.xz*19.))-.09)*mask;
 }else if(kind<1.5){
   float x=abs(info.y),s=info.z;
   float w=min(.15,max(.012,fwidth(x)));
   float edging=1.-smoothstep(.024,.024+w,abs(x-.916));
   float dash=(1.-smoothstep(.018,.018+w,x))*(1.-smoothstep(2.9,3.15,mod(s,7.)));
   c+=vec3(.071*(hash(floor(p.xz*64.))-.5)+.018*noise(p.xz*5.));
   c*=1.-.14*(1.-smoothstep(.07,.18,abs(x-.49)));
   c=mix(c,vec3(.95,.93,.84),max(edging,dash)*.88);
   c*=1.-.35*smoothstep(.85,1.03,x);
   spec=.025+.5*wet;
   if(ocean>0.) {
     float wave=abs(sin(s*.81+sin(x*8.+clock*.3))+cos(s*.52-info.y*4.2+clock*.55));
     c+=vec3(.02,.11,.13)*pow(max(0.,1.-wave),5.)*ocean;
     c+=vec3(.24,.18,.1)*pow(x,6.)*(.68+.32*cos(s*.82));
   }
 }else if(kind<2.5){
   float u=sin(p.x*.53+p.z*.67+clock)+sin(p.z*1.44+sin(p.x+clock))+noise(p.xz*3.-clock*.3);
   c=mix(vec3(.024,.455,.514),horizon,.08+.68*pow(1.-abs(V.y),3.))+.046*u;
   N=normalize(vec3(u*.11,1.,sin(u+p.z)*.14));spec=.71;
 }else if(kind<3.5){
   glow=info.y;
 }else if(kind<4.5){
   vec2 uv=info.yz;
   float k=dot(uv,uv);
   if(k>1.)discard;
   color=vec4(.023,.052,.066,.55*(1.-smoothstep(.1,1.,k)));return;
 }else if(kind<5.5){
   float h=clamp(info.y,0.,1.);
   float a=noise(p.xz*.6+clock*.09)+noise(p.xz*2.+clock*.15)*.4;
   c=mix(vec3(.013,.175,.237),vec3(.084,.64,.69),h*h);
   c+=vec3(.1,.23,.23)*a*h;
   c+=vec3(.015,.05,.06)*sin(p.x*.3+p.z*.5+clock*.26);
   glow=.49;
 }else if(kind<6.5){
   c=mix(vec3(.035,.07,.1),vec3(1.,.99,.93),mod(floor(info.y)+floor(info.z),2.));
 }
 vec3 L=vec3(.56,.63,.72)*(1.-.65*night)+(.46-.18*wet)*f*light;
 vec3 C=c*(L+glow);
 float refl=max(0.,dot(reflect(-sun,N),V));
 C+=spec*pow(refl,32.)*(1.-night)*light;
 if(night+wet+ocean>.1){
  vec3 delta=p-rider;
  float r=length(delta);
  float head=smoothstep(.79,.975,dot(normalize(delta-vec3(0,.82,0)),front))*max(0.,1.-r/34.);
  C+=c*vec3(1.,.94,.77)*head*(night+.18*wet+.31*ocean)*1.6;
 }
 if(ocean>0.){
   C=mix(C,C*vec3(.55,1.,1.14)+vec3(.016,.068,.074),.47*ocean);
 }
 float dist=d*mix(.00365+.0027*wet,.018,ocean);
 vec3 fog=mix(horizon,vec3(.047,.34,.424),ocean);
 color=vec4(mix(C,fog,1.-exp(-dist*dist)),1.);
}
