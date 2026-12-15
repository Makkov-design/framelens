#version 330
in vec3 P,N;
in vec4 data;
out vec3 p,n,view;
out vec4 attrs;
uniform vec4 cam,move;
uniform vec2 detail;
void main(){
    float rot=(data.y==1||P.z>=.32&&P.z<=.68?detail.x:data.y==3||P.z<-.699&&P.z>=-.901?detail.y:0.);
    mat2 M=mat2(cos(rot),sin(rot),-sin(rot),cos(rot));
    p=vec3(M*P.xy,P.z);
    n=vec3(M*N.xy,N.z);
    attrs=data;
    vec3 C=vec3(sin(cam.x),0,cos(cam.x));
    vec3 R=vec3(C.z,0,-C.x);
    vec3 U=vec3(0,1,0);
    view=C*cam.w-p;
    vec2 pos=mat2(cos(cam.y),sin(cam.y),-sin(cam.y),cos(cam.y))*vec2(dot(p,R),dot(p,U));
    float z=dot(view,C);
    gl_Position=vec4((pos*cam.z*1.35+z*move.xy)*vec2(.5625,1.),z-2.,z);
}
