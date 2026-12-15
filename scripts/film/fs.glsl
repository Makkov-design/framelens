#version 330
in vec3 p,n,view;
in vec4 attrs;
uniform sampler2D ink;
uniform vec4 move,cam;
uniform vec2 detail;
out vec4 col;
#define PI 3.14159265359
float sat(float v){return clamp(v,0.,1.);}
float sq(float v){return v*v;}
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
float edge(float d,float b){return smoothstep(-b,b,-d);}
float panel(vec3 r,vec3 aim,vec2 scale,float angle,float fuzz){
    aim=normalize(aim);
    vec3 x=normalize(cross(aim,vec3(0,1,0)));
    vec3 y=cross(aim,x);
    vec2 q=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*vec2(dot(x,r),dot(y,r));
    vec2 d=abs(q)-scale;
    return edge(max(d.x,d.y),fuzz)*smoothstep(.0,.40,dot(r,aim));
}
// Project the iris behind six surfaces of varying curvature and coating colour.
vec3 glass(vec3 v){
    vec2 q=p.xy;
    float radius=length(q);
    float t=move.z;
    vec2 tilt=v.xy/v.z;
    vec2 s=q+.155*tilt;
    float r=length(s);
    vec3 c=vec3(.00005,.00013,.0003);
    float a=atan(s.y,s.x)+move.w;
    float ax=PI/9.;
    float sector=mod(a+ax,2.*ax)-ax;
    float open=move.w*.72;
    float polygon=r*cos(sector*.85)-open;
    float blade=r*cos(sector+1.)-.36*open;
    float irisLine=1.-smoothstep(.0,.004,abs(blade));
    float foil=.0004+.009*pow(abs(sin(a-sector+1.)),2.)+.002*(.5+.5*cos(sector*4.));
    vec3 blades=vec3(.58,.68,.77)*(foil+.011*irisLine)*(1.-smoothstep(.27,.56,r));
    c+=mix(vec3(.00005,.00008,.00012),blades,smoothstep(-.002,.002,polygon));
    c+=vec3(.005,.017,.024)*exp(-abs(r-.492)*130.);
    c+=vec3(.002,.006,.008)*exp(-abs(r-.514)*390.);
    c+=vec3(.021,.008,.001)*exp(-abs(r-.45)*340.);
    vec3 cyan=vec3(.002,.235,1.);
    vec3 blue=vec3(.17,.24,1.);
    vec3 gold=vec3(1.,.184,.005);
    for(int i=0;i<6;i++){
      float k=float(i);
      vec2 uv=q+tilt*(.09+.025*k);
      float rr=length(uv);
      float mul=1./(1.34-.145*k);
      float signC=(i==1||i==4)?-1.:1.;
      vec2 xy=uv*mul*signC;
      vec3 norm=normalize(vec3(xy,sqrt(max(.03,1.-dot(xy,xy)))));
      vec3 R=reflect(-v,norm);
      vec3 lamp=normalize(vec3(-.84+1.32*t,1.12,.95));
      float fres=pow(1.-sat(dot(norm,v)),3.);
      vec3 coat=i==0?vec3(.012,.62,1.):(i==1||i==3?gold:i==4?blue:cyan);
      float light=panel(R,lamp,vec2(.72,.12),-.48,.02+.005*k);
      float strip=panel(R,vec3(.22-.7*t,-.93,1.),vec2(.58,.034),.67,.016);
      float thin=panel(R,vec3(.62,-.54,1.),vec2(.54,.022),-.24,.017);
      float grad=pow(sat(dot(R,lamp)),6.);
      float rim=exp(-abs(rr-(.677-.057*k))*132.);
      float visible=1.-smoothstep(.65-.06*k,.745-.06*k,rr);
      c+=visible*coat*((.004+.15*fres)/(1.+k*.15))*(grad+10.*light+4.*strip+2.1*thin+.7*rim);
      c+=coat*rim*(.004+.037*grad);
      c+=visible*vec3(.51,.32,.66)*.00042*pow(sat(dot(R,normalize(vec3(-.96,-.24,.8)))),13.);
    }
    vec3 n0=normalize(vec3(q,1.78));
    vec3 refl=reflect(-v,n0);
    c+=.34*vec3(.48,.75,.93)*panel(refl,vec3(-1.+t,1.,.15),vec2(.71,.09),-.35,.015);
    float mask=1.-smoothstep(.725,.74,radius);
    c*=mix(.12,1.,mask);
    float phi=atan(q.y,q.x);
    float arc=exp(-4.4*(1.-cos(phi-1.08-.9*t)));
    float arc2=exp(-7.14*(1.-cos(phi+1.97+.54*t)));
    float rr0=length(q+tilt*.020);
    c+=vec3(.44,.67,.95)*(1.56*arc+.12)*exp(-abs(radius-.734)*374.);
    c+=vec3(.082,.42,.9)*(.39*arc)*exp(-abs(rr0-.721)*53.);
    c+=vec3(.30,.70,1.)*(.29*arc)*exp(-abs(rr0-.717)*148.);
    c+=vec3(.92,.56,.27)*(1.15*arc2)*exp(-abs(radius-.735)*460.);
    c+=vec3(.84,.24,.084)*(.26*arc2)*exp(-abs(radius-.696)*64.);
    c+=vec3(.83,.23,.012)*(.31*arc2)*exp(-abs(radius-.702)*330.);
    vec2 g=q+.14*tilt;
    float gg=length(g);
    float glo=max(0.,dot(normalize(g),normalize(vec2(.8-t,.55))));
    float ir=max(0.,dot(normalize(g),normalize(vec2(-.76+t*.6,-.49))));
    c+=vec3(.001,.06,.93)*pow(glo,4.)*(.24*exp(-abs(gg-.536)*13.)+.24*exp(-abs(gg-.543)*160.));
    c+=vec3(.89,.14,.008)*pow(ir,8.)*(.24*exp(-abs(gg-.462)*17.)+.36*exp(-abs(gg-.472)*160.));
    return c;
}
void main(){
    vec3 V=normalize(view),N=normalize(n);
    float m=attrs.x;
    float a=atan(p.y,p.x);
    float light=move.z;
    float r=length(p.xy);
    vec3 c=vec3(0.);
    if(m==4.){
      c=glass(V);
    }else{
      float rough=m==1.?.049:(m==2.?.14:m==5.?.22:.205);
      if(attrs.w!=0.)rough=.10;
      vec3 R=reflect(-V,N);
      float fres=pow(1.-sat(dot(N,V)),3.);
      vec3 key=normalize(vec3(.32+light,1.2,.37));
      vec3 fill=normalize(vec3(1.,-.16,.36));
      vec3 rim=normalize(vec3(-.36,-.62,-.65));
      float top=panel(R,key,vec2(.77,.084),1.24,rough)*1.23;
      float bounce=panel(R,vec3(-.2-light,-1.,-.25),vec2(.80,.058),-.92,rough)*.39;
      float line=panel(R,vec3(-.35,.8,-.4),vec2(.82,.056),1.17,rough)*.92;
      float face=panel(R,vec3(-.95+light,.83,.94),vec2(.20,.45),.43,rough)*.33;
      float side=panel(R,vec3(.94,-.65,-.95),vec2(.42,.035),-.82,rough)*.49;
      float air=.37*pow(sat(dot(R,key)),5.)+.18*pow(sat(dot(R,rim)),9.)+.092*pow(sat(dot(R,fill)),9.);
      vec3 refl=vec3(.90,.964,1.0)*(top+air+face)+vec3(.50,.75,1.)*(line+bounce)+vec3(1.,.62,.37)*side;
      vec3 base=vec3(.56,.62,.68);
      float ao=1.;
      if(m==5.)ao=.23;
      if(attrs.w!=0.)ao=.33+.67*smoothstep(.992,1.023,r);
      if(length(p.xy)<.86&&p.z>.79)ao*=.33;
      float grain=hash(vec2(a*129.,p.z*180.));
      float brush=.90+.11*grain+.033*sin((p.z+.22*r)*2240.);
      float spec=(m==1.?.47:m==2.?.108:.134);
      c=base*(.00085+.004*sat(dot(key,N))+.0015*sat(dot(N,fill)))*ao;
      c+=brush*refl*(spec+.43*fres)*.42*ao;
      c+=vec3(.024,.037,.048)*fres*ao;
      // The strip boxes graze the machined barrel as the lens turns.
      float h=a+.08*p.z-.66*light;
      float h1=exp(-sq((h-.72)/.115))+.52*exp(-sq((h-.50)/.26));
      float h2=exp(-sq((h+.85)/.09))+.46*exp(-sq((h+.95)/.22));
      float h3=exp(-sq((h-.98)/.018));
      float hk=(.31+.69*exp(-sq((p.z+.28)*1.25)))*(.11+abs(N.x)*.89);
      c+=ao*brush*((vec3(.79,.91,1.)*h1+.7*vec3(.58,.68,.94)*h2+vec3(.81,.75,.67)*h3)*hk)*spec*1.94;
      c+=vec3(.77,.86,1.)*exp(-sq((a-1.11+.42*light)*2.1))*(m==1.?3.7:.025)*ao;
      c+=vec3(1.,.61,.39)*exp(-sq((a+1.25+.15*light)*4.))*(m==1.?.59:.017)*ao;
      if(m==3.){
        c=vec3(1.,.049,.003)*(.38+1.23*sat(dot(N,key))+.46*sat(dot(N,fill))+h2*.62)+.27*c;
      }
      if(attrs.y>=0.){
        float turn=attrs.y==1.?detail.x:attrs.y==3.?detail.y:0.;
        vec2 st=vec2(.5-(a-turn)/(2.*PI),(attrs.y+attrs.z)*.2);
        float mark=texture(ink,st).r;
        vec3 lettering=vec3(.95,.97,1.)*(.74+.78*sat(dot(N,key))+.26*sat(dot(N,fill)));
        if(attrs.y==2.&&attrs.z<.41)lettering=vec3(1.,.072,.004);
        c=mix(c,lettering,mark);
      }
    }
    vec3 res=max(c,vec3(0.));
    res=pow(res/(.75+res),vec3(.51));
    res+=.012*(hash(gl_FragCoord.xy)-.5);
    col=vec4(res,1.);
}
