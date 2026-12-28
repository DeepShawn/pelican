#version 300 es
out vec2 ndc;
void main(){
 vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
 ndc=p;gl_Position=vec4(p,1.,1.);
}
