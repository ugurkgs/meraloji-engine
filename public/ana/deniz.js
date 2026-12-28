// Ana sayfanın denizi: WebGL ile hesaplanan su, gökyüzü ve su altı.
// Kütüphane yok. WebGL açılmazsa false döner; sayfa CSS geçişleriyle çalışır.
(function () {
    var ORTAK = `precision highp float;
uniform vec2 R; uniform float T, UFUK, AYRIM, D; uniform vec4 A[2]; uniform vec3 Z[2], M[2], H[2], S[2], L[2];
vec4 a; vec3 z, m, h, s, l;
void sec(bool k){ if(k){a=A[1];z=Z[1];m=M[1];h=H[1];s=S[1];l=L[1];} else {a=A[0];z=Z[0];m=M[0];h=H[0];s=S[0];l=L[0];} }
float hs(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y); }
float fb(vec2 p){ float v=0.,g=.5; for(int i=0;i<5;i++){ v+=g*ns(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; g*=.5; } return v; }
// gökyüzü; yans=1 ise yansıma için ucuz sürüm
vec3 gok(vec3 d, float yans){
  float t=max(d.y,0.); vec3 c=mix(h,m,smoothstep(0.,.2,t)); c=mix(c,z,smoothstep(.12,.62,t));
  float sd=max(dot(d,l),0.);
  c+=s*(pow(sd,5.)*.16+pow(sd,40.)*.34+pow(sd,400.)*.6);
  if(yans<.5){
    vec2 p=d.xz/(d.y+.16); float n=fb(p*1.1+vec2(T*.012,T*.004)), n2=fb(p*2.7-vec2(T*.02,0.));
    n=n*.75+n2*.25; float k=1.-a.y; float bl=smoothstep(k*.72,k*.72+.36,n)*smoothstep(.0,.1,t);
    vec3 golge=mix(m,z,.35)*.82, isik=mix(h,vec3(1.),.12)+s*(pow(sd,3.)*.55);
    c=mix(c,mix(isik,golge,smoothstep(.25,.95,bl*n*1.5)),bl*mix(.72,.95,a.z));
    float st=hs(floor(d.xy*vec2(420.)/max(.35,abs(d.z)))); c+=vec3(.8,.9,1.)*step(.9972,st)*a.w*(1.-bl)*(.5+.5*sin(T*2.+st*9000.))*smoothstep(.02,.2,t);
    c+=s*smoothstep(.99955,.99985,sd)*2.2*(1.-bl);
    float az=d.x/max(.2,-d.z), r1=.030*pow(ns(vec2(az*1.7+3.,1.)),1.6)+.010*ns(vec2(az*7.,4.))-.004, r2=.020*ns(vec2(az*2.6+9.,2.))+.006*ns(vec2(az*13.,5.))-.009;
    vec3 dag=mix(h,z,.42)*.92; c=mix(c,dag,smoothstep(.0009,-.0009,d.y-r1)*.85); c=mix(c,mix(dag,z,.45)*.8,smoothstep(.0009,-.0009,d.y-r2)*.95);
  }
  return c;
}
float dal(vec2 p, int n){ float i=0.,f=1.,g=1.,hz=1.6,v=0.,w=0.; for(int q=0;q<22;q++){ if(q>=n)break; vec2 d=vec2(sin(i),cos(i)); float x=dot(d,p)*f+T*hz, e=exp(sin(x)-1.); p-=d*e*cos(x)*g*.3; v+=e*g; w+=g; g=mix(g,0.,.2); f*=1.19; hz*=1.07; i+=1232.4; } return v/w; }
vec3 deniz(vec3 o, vec3 d){
  float A0=a.x, t=(o.y)/-d.y, t1=(o.y+A0)/-d.y; vec3 p=o+d*t; float y;
  for(int i=0;i<26;i++){ y=dal(p.xz*.42,9)*A0-A0; if(p.y<y+.004*t||t>t1)break; t+=max(p.y-y,.01)*(.75/max(.12,-d.y+.1)); t=min(t,t1+.01); p=o+d*t; }
  float e=.012+t*.0012; vec2 q=p.xz; float h0=dal(q*.42,22)*A0, hx=dal((q+vec2(e,0))*.42,22)*A0, hy=dal((q+vec2(0,e))*.42,22)*A0;
  vec3 n=normalize(vec3(h0-hx,e,h0-hy)); n=normalize(mix(n,vec3(0,1,0),.86*min(1.,sqrt(t*.012))));
  float fr=.03+.97*pow(1.-max(dot(n,-d),0.),5.); vec3 r=reflect(d,n); r.y=abs(r.y)+.01; r=normalize(r);
  vec3 g=gok(r,1.); float par=pow(max(dot(r,l),0.),380.)*2.6+pow(max(dot(r,l),0.),40.)*.25;
  float isik=dot(m,vec3(.33)); vec3 dip=mix(vec3(.004,.05,.085),vec3(.012,.16,.2),clamp(isik*1.7,0.,1.));
  vec3 c=dip*(.55+1.5*h0/A0*isik*2.)+g*fr+s*par;
  float kp=smoothstep(.62,.95,h0/A0+a.z*.12)*a.z; c=mix(c,h*1.1,kp*fb(q*3.)*1.1);
  return mix(c,mix(h,m,.25),smoothstep(35.,420.,t)*.75);
}
vec3 son(vec3 c){ c=max(c,0.); c=1.-exp(-c*1.32); c=mix(c,c*c*(3.-2.*c),.35); return c+(hs(gl_FragCoord.xy+fract(T))-.5)*.012; }
`;
    var YUZEY = ORTAK + `void main(){
  vec2 f=gl_FragCoord.xy/R; sec(f.x>AYRIM); vec2 u=vec2((f.x-.5)*R.x/R.y,f.y-UFUK);
  if(R.x<R.y) u*=.8; vec3 o=vec3(0.,1.5+a.x*.5,0.), d=normalize(vec3(u*1.15,-1.)); o.x+=T*.05;
  vec3 c=d.y>=-.0015?gok(d,0.):deniz(o,d); if(abs(d.y)<.004)c=mix(c,gok(vec3(d.x,.001,d.z),0.),.4);
  if(a.z>.3){ vec2 q=vec2(u.x*46.+u.y*7.,u.y*3.4+T*5.2); float y=hs(vec2(floor(q.x),floor(q.y+hs(vec2(floor(q.x),3.))*9.))); float w=smoothstep(.42,.0,abs(fract(q.x)-.5)*3.); c+=vec3(.55,.65,.72)*step(.8,y)*w*.10*a.z; c=mix(c,h*.9,.10*a.z); }
  gl_FragColor=vec4(son(c),1.); }`;
    // D: 0 yörünge · 1 hava · 2 yüzey · 3 iskele ayakları · 4 plankton · 5 dip
    var INIS = ORTAK + `
vec3 uzay(vec2 u){ float k=smoothstep(0.,1.,D); vec2 c=vec2(.25,-2.86+k*2.1); float r=length(u-c)-2.82-k*.0; 
  vec3 v=vec3(.006,.012,.028); float st=hs(floor(u*330.)); v+=step(.9965,st)*(.35+.65*hs(floor(u*330.)+3.))*.8;
  float g=exp(-max(r,0.)*16.); vec3 at=mix(vec3(.05,.32,.75),vec3(.55,.85,1.),exp(-max(r,0.)*70.)); v=mix(v,at,g*.95);
  if(r<0.){ vec2 q=(u-c)*1.9; float ic=-r; float b=fb(q*3.+vec2(T*.006,0.)), b2=fb(q*8.); vec3 su=mix(vec3(.02,.16,.32),vec3(.03,.30,.45),fb(q*2.)); su+=vec3(1.,.85,.6)*exp(-length(u-vec2(.42,-.42+k))*4.2)*.55; float bl=smoothstep(.46,.78,b*.72+b2*.32); su=mix(su,vec3(.88,.93,.97),bl*.85); v=mix(at,su,smoothstep(0.,.16,ic)); }
  return v; }
float izgara(vec2 u,float b,float hiz,float az){ vec2 q=u*b+vec2(sin(T*.13+b)*.6,-T*hiz); vec2 i=floor(q),f=fract(q)-.5; float n=hs(i+b); vec2 o=vec2(hs(i+1.7),hs(i+4.1))*.7-.35; return step(1.-az,n)*smoothstep(.10*n,.0,length(f-o))*(.6+.4*sin(T*1.5+n*80.)); }
float kos(vec2 v){ float t=T*.5+23.; vec2 p=mod(v,6.28318)-250., q=p; float c=1.; for(int n=0;n<4;n++){ float g=t*(1.-3.5/float(n+1)); q=p+vec2(cos(g-q.x)+sin(g+q.y),sin(g-q.y)+cos(g+q.x)); c+=1./length(vec2(p.x/(sin(q.x+g)/.005),p.y/(cos(q.y+g)/.005))); } c=1.17-pow(c/4.,1.4); return pow(abs(c),8.); }
vec3 alti(vec2 u, float dy){ // dy: kameranın derinliği 0..1
  vec3 us=mix(vec3(.10,.52,.62),vec3(.012,.115,.20),smoothstep(0.,.75,dy)), al=mix(vec3(.01,.16,.27),vec3(.004,.03,.065),smoothstep(0.,.7,dy));
  vec3 c=mix(al,us,smoothstep(-.6,.62,u.y)); vec2 k=u-vec2(.22,1.15+dy*.5); float an=atan(k.x,-k.y);
  float is=(.6*ns(vec2(an*9.+T*.10,1.))+.4*ns(vec2(an*23.-T*.16,4.))); is=pow(is,2.2)*smoothstep(-.75,.65,u.y); c+=vec3(.35,.85,.95)*is*mix(.85,.16,dy);
  float yy=.60+dy*1.1; if(u.y>yy-.35){ float ds=(yy+.1-u.y); vec2 q=vec2(u.x,1.)/max(ds,.04); float w=kos(q*.9); c+=vec3(.7,1.,1.)*w*.30*smoothstep(.35,.0,ds)*step(0.,ds); }
  // iskele ayakları
  float ay=smoothstep(2.35,2.9,D)*(1.-smoothstep(3.3,3.95,D)); if(ay>.0){ for(int i=0;i<5;i++){ float fi=float(i), der=1.+fi*.55, px=(.62-fi*.21)+(.06*fi*fi)*.35, w=.052/der*(R.x<R.y?.95:1.6); px+=R.x<R.y?-.36:0.; float e=smoothstep(w,w-.004,abs(u.x-px+sin(u.y*2.+fi)*.004)); float yv=(u.x-px)/w; vec3 pc=mix(vec3(.004,.022,.035),us*.55,clamp(.18+.42*yv,0.,1.)); pc*=.7+.5*fb(vec2(yv*2.+fi*7.,(u.y+D*1.2)*14.)); pc=mix(pc,c,clamp(.14*fi+.05,0.,.8)); c=mix(c,pc,e*ay); } }
  // askıda parçacıklar ve plankton
  float p=izgara(u,9.,.05,.12)*.5+izgara(u+3.,17.,.04,.14)*.4+izgara(u+9.,31.,.03,.12)*.25; c+=vec3(.6,.9,.95)*p*.35;
  float pl=smoothstep(3.2,3.9,D)*(1.-smoothstep(4.35,4.95,D)); if(pl>0.){ float bu=smoothstep(.25,.8,fb(u*2.2+vec2(T*.03,3.)))*smoothstep(.95,.1,length((u-vec2(R.x<R.y?.05:.30,.04))*vec2(1.,1.25))); c+=vec3(.03,.42,.30)*bu*pl*.8; float g=izgara(u+T*.004,22.,.02,.6)+izgara(u+5.,38.,.015,.6)*.8+izgara(u+8.,60.,.01,.55)*.6; c+=vec3(.35,1.,.72)*g*bu*pl*2.4; }
  // dip
  float db=smoothstep(4.15,5.,D); if(db>0.){ float ufk=mix(-1.1,R.x<R.y?.10:-.02,db)+.035*fb(vec2(u.x*2.2,3.))-.0175; float ds=ufk-u.y; if(ds>0.){ float t=.42/ds; vec2 q=vec2(u.x*t,t); float yk=fb(q*1.3), kum=fb(q*vec2(3.,9.)+yk*3.); float k1=kos(q*2.3+yk*.7); vec3 zc=mix(vec3(.05,.17,.20),vec3(.17,.36,.36),kum)*(.9+1.1*yk); zc+=vec3(.45,.95,.9)*k1*.55; float ka=smoothstep(.60,.66,fb(q*.9+11.)); zc=mix(zc,zc*vec3(.18,.30,.34),ka*.85); c=mix(mix(al,us,.42),zc,exp(-t*.15)); } }
  return c; }
void main(){
  sec(false); vec2 f=gl_FragCoord.xy/R, u=(gl_FragCoord.xy-.5*R)/R.y; if(R.x<R.y)u*=.9; vec3 c;
  float su=mix(-.75,.85,smoothstep(2.05,2.85,D)); su+=.018*sin(u.x*5.+T*1.4)+.01*sin(u.x*11.-T*1.9);
  if(D<2.95&&u.y>su-.02){ // suyun üstü
    float b=smoothstep(.0,1.,D), hz=mix(-.27,.10,smoothstep(1.05,2.,D)); vec3 o=vec3(T*.05,mix(mix(14.,5.,b),1.1,smoothstep(1.,2.1,D)),0.), d=normalize(vec3(u.x,u.y-hz+mix(.0,0.,b),-1.));
    float ge=smoothstep(.45,.95,D); vec3 y=vec3(0.); if(ge>0.) y=son(d.y>=-.0015?gok(d,0.):deniz(o,d)); vec3 z0=ge<1.?son(uzay(u)):vec3(0.); c=mix(z0,y,ge);
  }
  if(D>2.&&u.y<su+.02){ vec3 q=son(alti(u,clamp((D-2.4)/2.6,0.,1.))*1.25); float e=smoothstep(su+.006,su-.006,u.y); c=mix(c,q,e); c+=vec3(.7,.95,1.)*exp(-abs(u.y-su)*140.)*.55*(1.-smoothstep(2.8,2.95,D)); }
  gl_FragColor=vec4(c,1.); }`;

    function kur(el, inis) {
        var g = el.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
        if (!g || !g.getShaderPrecisionFormat(g.FRAGMENT_SHADER, g.HIGH_FLOAT).precision) return false;
        function sh(t, k) { var o = g.createShader(t); g.shaderSource(o, k); g.compileShader(o); if (!g.getShaderParameter(o, g.COMPILE_STATUS)) { console.error(g.getShaderInfoLog(o)); return null; } return o; }
        var v = sh(g.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'), f = sh(g.FRAGMENT_SHADER, inis ? INIS : YUZEY);
        if (!v || !f) return false;
        var P = g.createProgram(); g.attachShader(P, v); g.attachShader(P, f); g.linkProgram(P); if (!g.getProgramParameter(P, g.LINK_STATUS)) return false;
        g.useProgram(P); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.bindAttribLocation(P, 0, 'p'); g.vertexAttribPointer(g.getAttribLocation(P, 'p'), 2, g.FLOAT, false, 0, 0);
        var U = {}, u = function (n) { return U[n] !== undefined ? U[n] : (U[n] = g.getUniformLocation(P, n)); };
        // çözünürlük ölçeği kendini cihaza göre ayarlar
        var olcek = innerWidth < 860 ? .8 : .7, son = 0, yavas = 0, kayip = false, agir = false;
        el.addEventListener('webglcontextlost', function () { kayip = true; el.style.opacity = 0; });
        return function (t, o, tek) {
            if (kayip) return agir;
            var w = Math.round(el.clientWidth * olcek), hh = Math.round(el.clientHeight * olcek); if (!w) return;
            if (el.width !== w || el.height !== hh) { el.width = w; el.height = hh; }
            g.viewport(0, 0, w, hh); g.uniform2f(u('R'), w, hh); g.uniform1f(u('T'), t); g.uniform1f(u('UFUK'), o.ufuk || .4); g.uniform1f(u('AYRIM'), o.ayrim === undefined ? 2 : o.ayrim); g.uniform1f(u('D'), o.d || 0);
            var k = [o.a, o.b || o.a], T = function (n, q) { g.uniform3fv(u(n), [].concat(k[0][q], k[1][q])); };
            g.uniform4fv(u('A'), [].concat(k[0].a, k[1].a)); T('Z', 'z'); T('M', 'm'); T('H', 'h'); T('S', 's'); T('L', 'l');
            g.drawArrays(g.TRIANGLES, 0, 3);
            if (tek) return agir;
            var n = performance.now(), ge = n - son; son = n;
            if (ge < 400 && ge > 52) { if (++yavas > 10) { if (olcek > .34) olcek *= .8; else agir = true; yavas = 0; } } else if (ge <= 52) yavas = Math.max(0, yavas - .5);
            return agir; // en düşük çözünürlükte bile yavaşsa sayfa yalnız değişimde çizer
        };
    }
    // Saat → ışık. Güneş 07:49'da doğar, 18:09'da batar (Karaburun, 8 Kasım).
    var PAL = [
        [0, [.012,.028,.066], [.026,.07,.14], [.06,.15,.24], [0,0,0], 1],
        [5.6, [.014,.034,.08], [.035,.09,.17], [.09,.20,.30], [0,0,0], 1],
        [6.8, [.03,.09,.20], [.14,.24,.36], [.78,.42,.26], [.8,.38,.18], .15],
        [7.8, [.07,.20,.38], [.34,.44,.54], [1.05,.66,.38], [1.2,.70,.36], 0],
        [9.3, [.07,.25,.50], [.26,.50,.70], [.66,.80,.86], [1.0,.86,.62], 0],
        [15.5, [.07,.24,.48], [.27,.49,.68], [.70,.80,.82], [1.0,.84,.58], 0],
        [17.3, [.07,.17,.34], [.38,.40,.46], [1.05,.62,.32], [1.25,.66,.28], 0],
        [18.2, [.04,.08,.20], [.26,.20,.32], [.92,.36,.20], [.95,.34,.14], .1],
        [19.3, [.010,.025,.065], [.04,.07,.14], [.14,.17,.25], [.03,.02,.02], .85],
        [24, [.012,.028,.066], [.026,.07,.14], [.06,.15,.24], [0,0,0], 1]
    ];
    function hava(saat, dalga, bulut, yagmur, x) {
        var i = 0; while (i < PAL.length - 2 && saat > PAL[i + 1][0]) i++;
        var p = PAL[i], q = PAL[i + 1], f = Math.max(0, Math.min(1, (saat - p[0]) / (q[0] - p[0])));
        var K = [1, 2, 3, 4].map(function (k) { return p[k].map(function (v, j) { return v + (q[k][j] - v) * f; }); });
        if (yagmur) K = K.map(function (c, k) { var o = (c[0] + c[1] + c[2]) / 3; return c.map(function (v, j) { return k === 3 ? v * .06 : (v * .22 + o * [.62, .72, .80][j] * .78) * .62; }); });
        var g = (saat - 7.82) / 10.33, y = Math.sin(g * Math.PI) * .34, az = x === undefined ? .62 - g * .5 : x;
        if (g < 0 || g > 1) y = -Math.min(Math.abs(g < 0 ? g : g - 1) * 1.1, .3);
        var n = Math.hypot(az, y, 1);
        return { a: [dalga, bulut, yagmur, p[5] + (q[5] - p[5]) * f], z: K[0], m: K[1], h: K[2], s: K[3], l: [az / n, y / n, -1 / n] };
    }
    window.DENIZ = { kur: kur, hava: hava };
})();
