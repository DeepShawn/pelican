#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 pos;
layout(location=1) in vec3 norm;
layout(location=2) in vec3 tint;
layout(location=3) in vec3 prop;
layout(location=4) in vec4 ids;
layout(location=5) in vec4 weights;
uniform mat4 vp,model,rig[48];
uniform int pass;
uniform vec3 paints[2],plumage[16];
uniform float wheel;
out vec3 p,n,col,info;
void main(){
 vec3 local=pos;
 n=norm;col=tint;info=prop;
 if(pass==2){
   mat4 b=rig[int(ids.x)]*weights.x+rig[int(ids.y)]*weights.y+rig[int(ids.z)]*weights.z+rig[int(ids.w)]*weights.w;
   local=(b*vec4(pos,1.)).xyz;
   n=mat3(b)*norm;
   if(prop.x>=0.)col=mix(plumage[int(tint.x)],plumage[int(tint.y)],tint.z)*prop.x;
 }else if(pass==1){
   if(prop.x>.5)col=paints[int(prop.x-.5)];
   if(wheel!=0.){
     vec2 center=vec2(.30,pos.z<0.?-.50:.40);
     float a=cos(wheel),b=sin(wheel);mat2 r=mat2(a,-b,b,a);
     local.yz=r*(local.yz-center)+center;
     n.yz=r*n.yz;
   }
 }
 if(pass!=0)n=mat3(model)*n;
 p=(model*vec4(local,1.)).xyz;
 gl_Position=vp*vec4(p,1.);
}
