// Playoff matchup hype films. Loaded after doc2.js and adds its own shots to SHOT; the timeline, camera, cuts and score are the documentary's.
// HYPE films are built by scripts/build_hype.py from postseason.json, weekly.json and league.json. They describe the game; they recommend nothing.
function realmWash(ctx,s,lt){const g=s.realm==='pit'?ctx.createRadialGradient(W/2,H*1.15,60,W/2,H*1.15,H*1.05):ctx.createRadialGradient(W/2,-H*.2,60,W/2,-H*.2,H*1.1);
  if(s.realm==='pit'){g.addColorStop(0,'rgba(255,96,32,.42)');g.addColorStop(.6,'rgba(170,30,10,.14)');g.addColorStop(1,'rgba(0,0,0,0)')}else{g.addColorStop(0,'rgba(255,226,130,.40)');g.addColorStop(.6,'rgba(255,214,90,.10)');g.addColorStop(1,'rgba(0,0,0,0)')}
  ctx.save();ctx.globalCompositeOperation='screen';ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.restore()}
const RC=(s)=>s.realm==='pit'?'#ff8a3c':'#ffd24a';
function seedTag(ctx,x,y,n,col,p){if(p<=0)return;ctx.save();ctx.globalAlpha=p;ctx.fillStyle=col;ctx.beginPath();ctx.roundRect(x-74,y-24,148,48,10);ctx.fill();text(ctx,'SEED '+n,x,y+11,`600 30px ${SANS}`,'#0a1120',5);ctx.restore()}
Object.assign(SHOT,{
 // ---- the card: round and week slam in, the two crests fly in from the wings ----
 h_open(ctx,s,lt){realmWash(ctx,s,lt);const A=s.a,B=s.b,b=DOC2.beat,f=`400 %px ${BOLD}`;
  const k=seg(lt,.1,.45);if(k>0){ctx.save();ctx.globalAlpha=k;text(ctx,s.eyebrow,W/2,192,`600 34px ${SANS}`,RC(s),16);ctx.restore()}
  slam(ctx,s.label,W/2,290,f,fit(ctx,s.label,f,104,1500,8),'#fff',seg(lt,b*.5,b*.5+.4),8);
  const cin=back(seg(lt,b*2,b*2+.6));for(const[tm,sx,dir]of[[A,500,-1],[B,1420,1]]){const x=sx+dir*(1-cin)*1000;if(cin<=0)continue;ctx.save();ctx.globalAlpha=Math.min(1,cin*2);emb(ctx,tm.theme,x,530,270,1,1.3);ctx.shadowColor='#000';ctx.shadowBlur=22;
    text(ctx,tm.name,x,762,f.replace('%',fit(ctx,tm.name,f,100,640,4)),HI(tm.theme),4);text(ctx,tm.team+'   ·   '+tm.rec,x,806,`600 30px ${SANS}`,'#dfe7f3',4);ctx.restore();seedTag(ctx,x,358,tm.seed,RC(s),seg(lt,b*3,b*3+.3))}
  slam(ctx,'VS',W/2,570,f,140,'#fff',seg(lt,b*3,b*3+.35),10);
  const q=seg(lt,b*6,b*6+.5);if(q>0){ctx.save();ctx.globalAlpha=q;plate(ctx,W/2-700,846,1400,72,.8,14);const g=`600 %px ${SANS}`;text(ctx,s.line,W/2,895,g.replace('%',fit(ctx,s.line,g,40,1340,5)),'#fff',5);ctx.restore()}},
 // ---- tale of the tape: one row lands on each beat, the better number lights up ----
 h_tape(ctx,s,lt){realmWash(ctx,s,lt);const A=s.a,B=s.b,b=DOC2.beat,f=`400 %px ${BOLD}`,n=s.rows.length,y0=386,dy=Math.min(96,540/n);
  slam(ctx,'TALE OF THE TAPE',W/2,232,f,78,'#fff',seg(lt,0,.4),12);
  const hq=seg(lt,.3,.7);ctx.save();ctx.globalAlpha=hq;emb(ctx,A.theme,250,226,120,1,.8);emb(ctx,B.theme,1670,226,120,1,.8);text(ctx,A.name,470,318,f.replace('%',fit(ctx,A.name,f,50,420,3)),HI(A.theme),3);text(ctx,B.name,1450,318,f.replace('%',fit(ctx,B.name,f,50,420,3)),HI(B.theme),3);ctx.restore();
  s.rows.forEach((r,i)=>{const t0=b*2+i*b*1.5,p=back(seg(lt,t0,t0+.4));if(p<=0)return;const y=y0+i*dy+(1-p)*40,lit=seg(lt,t0+.35,t0+.7);ctx.save();ctx.globalAlpha=Math.min(1,p*2);plate(ctx,170,y-50,1580,dy-12,.62,12);
    text(ctx,r.k,W/2,y+8,`600 30px ${SANS}`,'#dfe7f3',8);
    for(const[v,x,win,th]of[[r.a,470,r.w==='a',A.theme],[r.b,1450,r.w==='b',B.theme]]){ctx.save();if(win){ctx.shadowColor=HI(th);ctx.shadowBlur=26*lit}text(ctx,String(v),x,y+18,f.replace('%',fit(ctx,String(v),f,win?mix(62,72,lit):62,520,2)),win?'#fff':'#aeb9ca',2);ctx.restore();
      if(win&&lit>0){ctx.fillStyle=HI(th);ctx.globalAlpha=lit;ctx.fillRect(x<W/2?170:1742,y-50,8,dy-12);ctx.globalAlpha=Math.min(1,p*2)}}
    ctx.restore()})},
 // ---- one side's starters: jerseys drop in on the beat with name, league rank and this week's projection ----
 h_stars(ctx,s,lt){realmWash(ctx,s,lt);const b=DOC2.beat,f=`400 %px ${BOLD}`,n=s.players.length,x0=W/2-(n-1)*250;
  const hq=seg(lt,0,.4);ctx.save();ctx.globalAlpha=hq;emb(ctx,s.side.theme,250,226,150,1,1);ctx.restore();slam(ctx,s.head,W/2+60,232,f,fit(ctx,s.head,f,80,1200,5),HI(s.side.theme),seg(lt,.05,.45),5);
  const kq=seg(lt,.4,.8);if(kq>0){ctx.save();ctx.globalAlpha=kq;text(ctx,s.sub,W/2+60,284,`600 30px ${SANS}`,'#dfe7f3',8);ctx.restore()}
  s.players.forEach((pl,i)=>{const t0=b*1.5+i*b,p=back(seg(lt,t0,t0+.45));if(p<=0)return;const x=x0+i*500,y=520-(1-p)*520;ctx.save();ctx.globalAlpha=Math.min(1,p*2.5);ctx.save();ctx.translate(x,y);ctx.scale(.29,.29);jersey(ctx,pl,seg(lt,t0+.4,t0+1.2),true);ctx.restore();
    const q=seg(lt,t0+.3,t0+.6);ctx.globalAlpha=q;ctx.shadowColor='#000';ctx.shadowBlur=18;text(ctx,pl.name,x,748,f.replace('%',fit(ctx,pl.name,f,52,470,2)),'#fff',2);text(ctx,[pl.pos,pl.tm,pl.rank].filter(Boolean).join('  ·  '),x,790,`600 28px ${SANS}`,'#dfe7f3',4);
    if(pl.pts!=null){text(ctx,(pl.pts*eo(seg(lt,t0+.4,t0+1.2))).toFixed(1),x,872,`400 74px ${BOLD}`,RC(s),1);text(ctx,pl.k,x,908,`600 24px ${SANS}`,'#dfe7f3',6)}ctx.restore()})},
 // ---- what the result decides ----
 h_stakes(ctx,s,lt){realmWash(ctx,s,lt);const b=DOC2.beat,f=`400 %px ${BOLD}`;slam(ctx,'WHAT IT DECIDES',W/2,250,f,86,'#fff',seg(lt,0,.4),12);
  [['WIN',s.win,'#57e39a',b*1.5,440],['LOSE',s.lose,'#ff6b6b',b*3.5,690]].forEach(([k,v,col,t0,y])=>{const p=back(seg(lt,t0,t0+.45));if(p<=0)return;const x=(1-p)*-500;ctx.save();ctx.globalAlpha=Math.min(1,p*2);plate(ctx,210+x,y-100,1500,200,.74,18);ctx.fillStyle=col;ctx.fillRect(210+x,y-100,14,200);
    text(ctx,k,410+x,y+34,`400 120px ${BOLD}`,col,6);text(ctx,v,620+x,y+26,f.replace('%',fit(ctx,v,f,84,1050,3)),'#fff',3,'left');ctx.restore()})},
 // ---- the forecast, and the ask ----
 h_close(ctx,s,lt){realmWash(ctx,s,lt);const A=s.a,B=s.b,b=DOC2.beat,f=`400 %px ${BOLD}`;
  const cin=back(seg(lt,0,.5));ctx.save();ctx.globalAlpha=Math.min(1,cin*2);emb(ctx,A.theme,330-(1-cin)*500,310,210,1,1);emb(ctx,B.theme,1590+(1-cin)*500,310,210,1,1);ctx.restore();
  if(s.pa!=null){const q=seg(lt,b,b+.4),cu=eio(seg(lt,b+.2,b+1.6)),pa=mix(.5,s.pa,cu);if(q>0){ctx.save();ctx.globalAlpha=q;text(ctx,s.basis,W/2,228,`600 32px ${SANS}`,'#dfe7f3',10);
    ctx.fillStyle=HI(B.theme);ctx.beginPath();ctx.roundRect(520,258,880,44,22);ctx.fill();ctx.fillStyle=HI(A.theme);ctx.beginPath();ctx.roundRect(520,258,880*pa,44,22);ctx.fill();ctx.fillStyle='#fff';ctx.fillRect(520+880*pa-3,248,6,64);
    text(ctx,Math.round(pa*100)+'%',520,392,`400 90px ${BOLD}`,'#fff',2,'left');text(ctx,Math.round((1-pa)*100)+'%',1400,392,`400 90px ${BOLD}`,'#fff',2,'right');ctx.restore()}}
  slam(ctx,s.big,W/2,620,f,fit(ctx,s.big,f,190,1700,8),'#fff',seg(lt,b*4,b*4+.45),8);
  const q2=seg(lt,b*6,b*6+.4);if(q2>0){ctx.save();ctx.globalAlpha=q2;text(ctx,s.sub,W/2,708,`600 46px ${SANS}`,RC(s),12);text(ctx,s.foot,W/2,762,`600 30px ${SANS}`,'#dfe7f3',8);ctx.restore()}
  logo(ctx,W/2,856,130,seg(lt,b*6.5,b*7.5))},
});
