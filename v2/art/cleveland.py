"""Run from v2: blender -b -t 8 -P art/cleveland.py -- /path/to/output 1920
Distances in yards. An original closed-roof building with a 34 degree supporters' end.
"""
import bpy as b, math, sys, random, re, os
from math import sin,cos,pi,radians,sqrt,atan2
from mathutils import Vector
from pathlib import Path
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
args=sys.argv[sys.argv.index('--')+1:]
out=Path(args[0]);out.mkdir(exist_ok=True,parents=True)
W=int(args[1]);random.seed(216)
s.render.engine='CYCLES';s.cycles.samples=64 if W>=1800 else 16
s.cycles.use_denoising=True;s.cycles.max_bounces=0;s.cycles.sample_clamp_indirect=.6;s.cycles.use_adaptive_sampling=False
s.render.resolution_percentage=100;s.render.resolution_x=W;s.render.resolution_y=round(W*.515)
s.view_settings.view_transform='AgX';s.view_settings.look='AgX - Medium High Contrast';s.view_settings.exposure=-.32
s.world=b.data.worlds.new('Lake daylight');s.world.color=(0,0,0)
s.render.use_persistent_data=True
s.render.image_settings.file_format='PNG'
s.cycles.use_light_tree=True
def rgb(h):return tuple((int(h[i:i+2],16)/255)**2.2 for i in (0,2,4))
mats=[];cache={}
def mat(h,p=1,grain=0):
 k=(h,p,grain)
 if k in cache:return cache[k]
 m=b.data.materials.new(h+' · '+str(p));m.use_nodes=True;n=m.node_tree.nodes;link=m.node_tree.links.new
 e=n.new('ShaderNodeEmission');e.inputs[0].default_value=(*rgb(h),1);e.inputs[1].default_value=p
 if grain:
  t=n.new('ShaderNodeTexNoise');t.inputs['Scale'].default_value=grain;t.inputs['Detail'].default_value=3
  uv=n.new('ShaderNodeTexCoord');link(uv.outputs['Object'],t.inputs['Vector'])
  ramp=n.new('ShaderNodeValToRGB');ramp.color_ramp.elements[0].position=.19;ramp.color_ramp.elements[1].position=.81
  for el,mult in zip(ramp.color_ramp.elements,[.45,1.45]):el.color=(*(c*mult for c in rgb(h)),1)
  link(t.outputs[0],ramp.inputs[0]);link(ramp.outputs[0],e.inputs[0])
 link(e.outputs[0],n.get('Material Output').inputs[0]);m.diffuse_color=(*rgb(h),1)
 m.cycles.emission_sampling='NONE'
 idx=len(mats);cache[k]=idx;mats.append(m);return idx
coal=mat('10141d');black=mat('070b10');iron=mat('2a3240');steel=mat('536473');alum=mat('95a5b6')
orange=mat('ff510a',1.65);fire=mat('ff4b04',3);brick=mat('9b321e');white=mat('fffaf1',2);ivory=mat('eee6cf');amber=mat('ff9c43',4)
gold=mat('ffcd11',2.1);led=mat('d8edff',34);sky=mat('97bbda',1.85,.041)
V=[];F=[];M=[]
def face(m,*v):
 j=len(V);V.extend(v);F.append(tuple(range(j,j+len(v))));M.append(m)
def flush(name):
 if not F:return
 me=b.data.meshes.new(name);me.from_pydata(V,[],F);me.update()
 obj=b.data.objects.new(name,me);s.collection.objects.link(obj)
 for m in mats:me.materials.append(m)
 me.polygons.foreach_set('material_index',M)
 V.clear();F.clear();M.clear()
def plane(x,y,z,w,d,m):face(m,(x-w/2,y-d/2,z),(x+w/2,y-d/2,z),(x+w/2,y+d/2,z),(x-w/2,y+d/2,z))
def wall(x,y,z,w,h,m):face(m,(x-w/2,y,z),(x+w/2,y,z),(x+w/2,y,z+h),(x-w/2,y,z+h))
def tube(a,c,r,m,N=5):
 a=Vector(a);d=Vector(c)-a;u=d.orthogonal().normalized()*r;v=d.normalized().cross(u)
 p=[a+u*cos(i*2*pi/N)+v*sin(i*2*pi/N) for i in range(N)]
 for i,t in enumerate(p):face(m,t,p[i-1],p[i-1]+d,t+d)
font=b.data.fonts.load('/System/Library/Fonts/Supplemental/Impact.ttf')
def text(txt,loc,width,height,m,rot=(pi/2,0,0)):
 f=b.data.curves.new(txt,'FONT');f.body=txt;f.font=font;f.align_x='CENTER';f.align_y='CENTER';f.space_character=1.08
 ob=b.data.objects.new(txt,f);s.collection.objects.link(ob);ob.location=loc;f.materials.append(mats[m])
 # Local dimensions before rotation
 ob.scale=(width/max(0.1,sum(.28 if t==' ' else .48 if t in 'I1L' else .55 for t in txt)),height/.8,1)
 ob.rotation_euler=rot
def mark(x,y,z,sz,flat=False,side=1):
 # Stack the three filled polygons of the Cleveland helmet decal.
 data=Path('public/teams/cle.svg').read_text()
 for k,(path,m) in enumerate(zip(re.findall(' d="([^"]+)"',data)[1:],[ivory,orange,coal])):
  for section in path.split('Z'):
   pts=[]
   for coord in re.findall(r'H[0-9]+|[0-9]+ [0-9]+',section):
    if coord.startswith('H'):pts.append((int(coord[1:])-50,pts[-1][1]))
    else:
     a,b=map(int,coord.split());pts.append((a-50,50-b))
   if len(pts)>2:face(m,*[(x+a*sz/100*side,y+b*sz/100*side,z+.004*k) if flat else (x+a*sz/100*side,y-.01*k*side,z+b*sz/100) for a,b in pts])
# Broad skylight through the translucent membrane and stadium fill.
def lit(m,color,ambient):
 n=m.node_tree.nodes;link=m.node_tree.links.new
 e=n.get('Emission');e.inputs[1].default_value=ambient
 diffuse=n.new('ShaderNodeBsdfDiffuse');link(color,diffuse.inputs['Color'])
 add=n.new('ShaderNodeAddShader')
 link(e.outputs[0],add.inputs[0]);link(diffuse.outputs[0],add.inputs[1])
 link(add.outputs[0],n.get('Material Output').inputs[0])
 return diffuse

def sunlight(name,origin,energy,color,angle):
 light=b.data.lights.new(name,'SUN');light.energy=energy;light.angle=radians(angle)
 light.color=color;obj=b.data.objects.new(name,light);s.collection.objects.link(obj)
 obj.location=origin;obj.rotation_euler=(-Vector(origin)).to_track_quat('-Z','Y').to_euler()
sunlight('Afternoon through ETFE',(-53,-29,100),3.85,(1,.91,.77),1.65)
sunlight('Cool floodlight spill',(42,12,65),1.36,(.67,.81,1),19)
def turf(h):
 idx=mat(h,1.03,54);m=mats[idx];m.name='Cut pile • '+h
 n=m.node_tree.nodes;link=m.node_tree.links.new
 tex=n.get('Texture Coordinate').outputs['Object']
 blades=n.get('Noise Texture');blades.inputs['Detail'].default_value=2
 ramp=n.get('Color Ramp')
 for e,mult in zip(ramp.color_ramp.elements,[.16,1.73]):e.color=(*(c*mult for c in rgb(h)),1)
 # Overlap infill, wear and lengthwise brushed fibres, including painted areas.
 color=ramp.outputs[0]
 for scale,stretch,low,high in [(.53,1.5,.43,1.30),(4.6,7,.56,1.45)]:
  vec=n.new('ShaderNodeVectorMath');vec.operation='MULTIPLY'
  link(tex,vec.inputs[0]);vec.inputs[1].default_value=(stretch,1,1)
  noise=n.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=scale;noise.inputs['Detail'].default_value=3
  link(vec.outputs[0],noise.inputs['Vector'])
  value=n.new('ShaderNodeMapRange');link(noise.outputs[0],value.inputs[0])
  value.inputs[3].default_value=low;value.inputs[4].default_value=high
  mix=n.new('ShaderNodeVectorMath');mix.operation='SCALE'
  link(color,mix.inputs[0]);link(value.outputs[0],mix.inputs['Scale']);color=mix.outputs[0]
 link(color,n.get('Emission').inputs[0])
 diffuse=lit(m,color,.31)
 bump=n.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.41;bump.inputs['Distance'].default_value=.016
 link(blades.outputs[0],bump.inputs['Height']);link(bump.outputs[0],diffuse.inputs['Normal'])
 return idx

paint=turf("e6e6d7")
# Playing surface with a full field of yard ticks, hashes and paired numbers.
plane(0,0,-.09,104,154,mat('232e34',1,3));plane(0,0,-.04,65,130,turf('24442f'))
plane(0,0,-.02,56,122,paint)
for i in range(20):plane(0,-47.5+i*5,0,160/3,5,turf(['365f3c','407046'][i%2]))
for sign in [-1,1]:
 plane(0,55*sign,0,160/3,10,turf('be400f'));plane(0,59.1*sign,.01,53.33,.27,coal)
 plane(0,50.9*sign,.01,53.33,.27,coal)
 text('B U L L D O G S' if sign==1 else 'C L E V E L A N D',(0,55*sign,.004),52,7.1,paint,(0,0,0 if sign==1 else pi))
 for x in [-26.67,26.67]:
  for y in [50,60]:tube((x,sign*y,0),(x,sign*y,.67),.084,fire)
 for x in [-3.0833,3.0833]:tube((x,sign*60,3.333),(x,sign*60,15),.086,gold,10)
 tube((-3.1,sign*60,3.333),(3.1,sign*60,3.333),.11,gold,10)
 tube((0,sign*62,2.4),(0,sign*60,3.35),.18,gold)
 tube((0,sign*62,0),(0,sign*62,2.5),.34,coal,12)
 for i in range(-49,50):
  if i%5==0:continue
  for x in [3.4,26.18]:plane(sign*x,i,.02,.67,.067,paint)
 for i in range(-40,41,10):
  rot=pi/2*sign
  if i:
   y=i+math.copysign(2.04,i);x=sign*16.4
   face(paint,(x-.32,y,.004),(x+.32,y,.004),(x,y+math.copysign(.52,i),.004))
  text(str(50-abs(i)),(sign*16.4,i,.004),3,2.15,paint,(0,0,rot))
 for y in range(-45,46,5):plane(sign*29.6,y,.01,.12,2.3,paint)
for i in range(-50,51,5):plane(0,i,.016,53.33,.13,paint)
mark(0,0,.05,15,True)
flush('Field • 100 yards + end zones')
# Visible pile in front of the field cameras. Keep the painted marks clear.
pile=random.Random(216)
fibres=[mat(c,k) for c,k in [('6c9352',.9),('33532b',.8),('21452e',.7),('638953',1.1)]]
for cx,cy in [(-9,21),(-25,4),(0,-4)]:
 for blade in range(105000):
  x=cx+pile.uniform(-16,16);y=cy+pile.uniform(2,17)
  if abs(x)>26.62 or abs(y-5*round(y/5))<.09 or (abs(x)<7 and abs(y)<7):continue
  if abs(y-round(y))<.06 and (abs(abs(x)-3.4)<.38 or abs(x)>25.79):continue
  if abs(abs(x)-16.4)<1.45 and abs(y-10*round(y/10))<2.6:continue
  h=pile.uniform(.009,.024)
  face(pile.choice(fibres),(x-.003,y,0),(x+.003,y,0),(x+pile.uniform(-.009,.009),y+.009,h))
 flush('Turf • brushed fibres')
# Horseshoe corners transition to a single uninterrupted north rake.
def sector(i,t,d,z):
 r=10+d;xx=24;yy=55.4
 if i==0:return (xx*(1-2*t),yy+r,z)
 if i==2:return (-xx-r,yy*(1-2*t),z)
 if i==4:return (xx*(2*t-1),-yy-r,z)
 if i==6:return (xx+r,yy*(2*t-1),z)
 a=pi/2*(1+(i-1)/2+t);return ((-xx if i in (1,3) else xx)+r*cos(a),(-yy if i in (3,5) else yy)+r*sin(a),z)
def strip(i,d,z,d2,z2,m,n=32):
 for j in range(n):face(m,sector(i,j/n,d,z),sector(i,(j+1)/n,d,z),sector(i,(j+1)/n,d2,z2),sector(i,j/n,d2,z2))
def band(i,d,z,h,m):strip(i,d,z,d,z+h,m)
# Build a library of posed figures in seat-local coordinates. Reuse topology
# and transform whole groups at once, keeping the editable scene manageable.
import numpy as np
from collections import defaultdict
kits=['ff550c','ef4609','de3e0b','f7802e','f05009','b83212','392322','121725','532e21','fff8ea','794532','393942','211b21','88939b','f0dfc7','291813']
skin=['e5a475','9e5938','f3c4a1','753e29','cd8459','593124']
hair=['322421','221e1d','604034','c89860','888077']
step=mat('737985',.66,5);aisle=mat('b5b6ad',.78,2);glass=mat('537182',.6,1)
groups=defaultdict(list)
def fan(i,t,d,z,dt,fanwall):
 x,y,_=sector(i,t,d,z)
 u,v,_=sector(i,t+dt,d,z)
 phi=atan2(v-y,u-x)+random.uniform(-.32,.32)
 # Section colour runs and visible shade beneath the suite overhangs.
 shade=random.uniform(.72,1.24)*(.46 if z>46 or (not fanwall and (16<z<24 or 30<z<40)) else 1)
 home=fanwall and random.random()<.48+.18*sin(x*.32+z*.13)
 shade*=.76-.24*min(1,z/56)+.14*sin(.137*x-.083*y+.14*z)
 kit=random.randrange(6 if home else len(kits))
 pose=random.randrange(48)
 if (pose%8)<3 and random.random()>(.62 if fanwall else .32):pose+=3
 groups[pose].append((x,y,z,phi,random.uniform(.87,1.10),random.uniform(.9,1.08),
  kit,random.randrange(len(skin)),random.randrange(len(hair)),shade))

def supporters():
 idx=mat('ececee',.43)
 m=mats[idx];m.name='Supporters • fabric, hair and skin'
 n=m.node_tree.nodes;link=m.node_tree.links.new
 c=n.new('ShaderNodeVertexColor');c.layer_name='Fabric'
 link(c.outputs[0],n.get('Emission').inputs[0])
 lit(m,c.outputs[0],.235)
 for pose,rows in groups.items():
  verts=[];faces=[];parts=[]
  def ring(x,y,z,w,r,N=6):
   j=len(verts)
   verts.extend((x+w*cos(2*pi*k/N),y+r*sin(2*pi*k/N),z) for k in range(N))
   return list(range(j,j+N))
  def join(a,b,part):
   for k in range(len(a)):
    faces.append((a[k-1],a[k],b[k],b[k-1]));parts.append(part)
  def limb(a,b,r,R,part):
   u=Vector(b)-Vector(a);v=u.orthogonal().normalized();w=u.normalized().cross(v)
   j=len(verts)
   for p,siz in [(a,r),(b,R)]:
    verts.extend(tuple(Vector(p)+siz*q) for q in [v,w,-v,-w])
   join(list(range(j,j+4)),list(range(j+4,j+8)),part)
   faces.append(tuple(range(j+4,j+8)));parts.append(part)
  def patch(x,y,z,w,h,part):
   j=len(verts)
   verts.extend([(x-w,y,z),(x+w,y,z),(x+w,y,z+h),(x-w,y,z+h)])
   faces.append((j,j+1,j+2,j+3));parts.append(part)
  # Local +Y faces the play. Standing, seated, clapping, fists and scarves.
  lift=.44 if pose%8 in (0,1,2,7) else 0
  h=1.06+lift
  for a in [-1,1]:
   limb((a*.135,.15,.04),(a*.116,.06,.52+lift),.095,.138,4)
  waist=ring(0,0,.38+lift,.215,.163)
  chest=ring(0,.027,h-.12,.292,.19)
  neck=ring(0,.035,h,.127,.112)
  join(waist,chest,0);join(chest,neck,0)
  jaw=ring(0,.065,h-.02,.095,.105)
  brow=ring(0,.06,h+.185,.132,.143)
  top=ring(0,.04,h+.275,.059,.075)
  join(jaw,brow,1);join(brow,top,2)
  join(top,ring(0,.035,h+.293,.003,.003),2)
  # Side hair and small facial details on the closest rows.
  for a in [-1,1]:
   patch(a*.05,.187,h+.104,.016,.016,2)
   patch(a*.105,.119,h+.112,.015,.073,2)
  patch(0,.181,h+.042,.029,.01,2)
  if pose%3==0:
   join(ring(0,.06,h+.145,.14,.15),ring(0,.05,h+.275,.084,.09),0)
   limb((0,.13,h+.16),(0,.256,h+.15),.092,.054,0)
  if pose%4!=1:
   # The observer faces local +Y from the field, so positive X reads left.
   number=str(1+(17*pose+23)%99)
   for k,digit in enumerate(number):
    x=(k-(len(number)-1)/2)*.11
    for segment in ('abcdef','bc','abdeg','abcdg','bcfg','acdfg','acdefg','abc','abcdefg','abcdfg')[int(digit)]:
     left,bottom,width,height={
      'a':(0,.149,.045,.027),'g':(0,.075,.045,.027),'d':(0,0,.045,.027),
      'b':(.032,.085,.013,.08),'c':(.032,.01,.013,.08),
      'e':(-.032,.01,.013,.08),'f':(-.032,.085,.013,.08)
     }[segment]
     patch(-x-left,.202,h-.415+bottom,width,height,3)
  for a in [-1,1]:
   raised=pose%8 in (0,1) or (pose%8==2 and a==1)
   elbow=(a*.354,.095,h+(.14 if raised else -.34))
   hand=(a*(.41 if pose%8==1 else .32),.15,h+.49) if raised else (
    (a*.045,.405,h-.14) if pose%8 in (3,4) else (a*.22,.29,h-.52))
   limb((a*.185,.038,h-.095),elbow,.155,.103,0)
   limb(elbow,hand,.10,.069,0 if pose%3 else 1)
   limb(hand,(hand[0],hand[1]+.035,hand[2]+.101),.088,.067,1)
  if pose%8==1 and pose<24:
   patch(0,.162,h+.51,.51,.137,0)
   patch(0,.168,h+.54,.49,.038,3)
  x,y,z,phi,w,H,kit,tone,locks,shade=np.array(rows).T
  vx,vy,vz=np.array(verts).T;co=np.cos(phi)[:,None];si=np.sin(phi)[:,None]
  points=np.stack((x[:,None]+w[:,None]*(vx*co-vy*si),
                   y[:,None]+w[:,None]*(vx*si+vy*co),z[:,None]+H[:,None]*vz),axis=-1)
  quads=np.array(faces)[None,:,:]+len(verts)*np.arange(len(rows))[:,None,None]
  def colors(palette,which):return np.array([rgb(c) for c in palette])[which.astype(int)]
  jerseys=colors(kits,kit)
  trim=np.where((kit==9)[:,None],rgb('301a12'),rgb('d8c4a8'))
  palette=np.stack([jerseys,colors(skin,tone),colors(hair,locks),trim,
                    np.tile(rgb('232432'),(len(rows),1))],axis=1)
  rgba=np.ones((len(rows),len(parts),4),dtype='f')
  rgba[:,:,:3]=palette[:,parts,:]*shade[:,None,None]
  me=b.data.meshes.new('Terraces %02d'%pose)
  me.vertices.add(points.size//3);me.vertices.foreach_set('co',points.astype('f').ravel())
  me.loops.add(quads.size);me.loops.foreach_set('vertex_index',quads.astype('i').ravel())
  me.polygons.add(quads.size//4);me.polygons.foreach_set('loop_start',np.arange(0,quads.size,4,dtype='i'))
  me.update()
  col=me.color_attributes.new(name='Fabric',type='BYTE_COLOR',domain='CORNER')
  col.data.foreach_set('color',np.repeat(rgba.reshape(-1,4),4,axis=0).ravel())
  me.materials.append(m)
  obj=b.data.objects.new(me.name,me);s.collection.objects.link(obj)
fans=0
for i in range(8):
 wallend=i in (0,1,7)
 blocks=[(0,2.55,93,.89,math.tan(radians(34)))] if wallend else [(0,2.55,36,.92,.515),(27,24,17,.91,.66),(37,39.7,36,.88,.735)]
 band(i,0,-.1,2.7,coal);band(i,-.03,2.13,.16,orange);band(i,0,0,.16,steel)
 for deck,(start,z0,rows,run,slope) in enumerate(blocks):
  if deck:
   band(i,start, z0-4,4,iron);band(i,start-.08,z0-3.3,2.4,glass)
   for j in range(61):
    a=sector(i,j/60,start-.14,z0-3.5);tube(a,(*a[:2],z0-.4),.12,coal)
    if j%2:tube(sector(i,(j-.85)/60,start-.1,z0-1.28),sector(i,(j-.2)/60,start-.1,z0-1.28),.05,amber)
   band(i,start-.2,z0-1,2,coal);band(i,start-.24,z0-.78,1.34,orange)
   band(i,start-.26,z0-.8,.12,white)
   for j in range(60):
    if j%3:continue
    for x in range(3):
     a=(j+x*.25)/60;c=a+.002
     face(ivory,sector(i,a,start-.3,z0-.62),sector(i,c,start-.3,z0-.62),sector(i,c+.002,start-.3,z0+.45),sector(i,a+.002,start-.3,z0+.45))
  for row in range(rows):
   d=start+row*run;z=z0+row*run*slope
   length=48 if i in (0,4) else 110.8 if i in (2,6) else pi/2*(10+d)
   count=round(length/.65)
   sections=4 if i in (0,4) else 7 if i in (2,6) else 1+int((10+start+rows*run/2)/14)
   strip(i,d,z,d+run,z+run*slope,iron if row%2 else coal,16)
   for seat in range(count):
    t=(seat+.5)/count;dist=abs((t*sections)%1-.5)*length/sections
    tunnel=any(q<=row<q+6 for q in ([11,41,72] if wallend else [8,27]))
    if dist<(.68 if not tunnel else 1.7):
     tile=black if tunnel else aisle if row%2 else step
     face(tile,sector(i,t-.5/count,d-.02,z+.02),sector(i,t+.5/count,d-.02,z+.02),sector(i,t+.5/count,d+run,z+run*slope+.02),sector(i,t-.5/count,d+run,z+run*slope+.02))
     if tunnel and dist>1.18:
      face(orange,sector(i,t-.5/count,d,z+.04),sector(i,t+.5/count,d,z+.04),sector(i,t+.5/count,d,z+.35),sector(i,t-.5/count,d,z+.35))
     continue
    if random.random()<.025:continue
    fan(i,t,d+.09,z+.05,1/count,wallend);fans+=1
   if len(F)>42000:flush('Supporters %s / %s / %s'%(i,deck,row))
  # Segmented rails follow the grade. Portal headers break up the crowd.
  for j in range(sections):
   t=(j+.5)/sections
   for row in range(0,rows-3,4):
    d=start+row*run;z=z0+row*run*slope
    a=sector(i,t,d,z+.90);b2=sector(i,t,d+run*3.1,z+run*3.1*slope+.9)
    tube(a,b2,.041,alum);tube(a,(*a[:2],z),.041,steel)
    tube(b2,(*b2[:2],b2[2]-.9),.041,steel)
   for row in ([11,41,72] if wallend else [8,27]):
    if row+6>=rows:continue
    d=start+row*run;z=z0+row*run*slope
    L=48 if i in (0,4) else 110.8 if i in (2,6) else pi/2*(10+d)
    for dh,H,m in [(0,3.0,black),(2.85,.5,orange),(3.35,.15,steel)]:
     face(m,sector(i,t-1.63/L,d,z+dh),sector(i,t+1.63/L,d,z+dh),sector(i,t+1.63/L,d,z+dh+H),sector(i,t-1.63/L,d,z+dh+H))
  d=start+rows*run;z=z0+rows*run*slope
  band(i,d,z,1.8,coal);band(i,d-.02,z+.3,.28,fire)
  if deck==len(blocks)-1:
   band(i,d+.1,z+1.8,25,iron)
   for j in range(19):
    t=j/18
    tube(sector(i,t,d,z),sector(i,t,d,80),.48,coal)
    tube(sector(i,t,d,z+3),sector(i,t+.05,d,78),.23,steel)
   for q in [2.2,3.1,9]:band(i,d-.1,z+q,.4,steel)
 flush('Stands • '+str(i))
print('Occupied places',fans,flush=True)
supporters()
# North LED crown above the fan wall. Scaled for a field-level sight line.
for sign in [1,-1]:
 Y=sign*(143 if sign==1 else 128)
 def board(z,w,h,m,p=0):wall(0,Y-sign*p,z,w,h,m)
 board(57,106,20,black);board(57.3,105,19.4,steel,.04);board(57.6,104.5,18.8,coal,.08)
 board(58.4,102,17,mat('321716',1,1.2),.14)
 board(58.5,102,1,fire,.2);board(74.7,102,.5,orange,.2)
 for a in (-1,1):
  wall(a*41,Y-sign*.24,59.5,20,15.1,orange)
  mark(a*41,Y-sign*.32,67,15.4,False,sign)
  for j in range(4):
   x=a*(52+j*3)
   face(fire,(x,Y,59),(x+1.4*a,Y,59),(x+6*a,Y,74),(x+4.6*a,Y,74))
 text('CLEVELAND' if sign==1 else 'BULLDOGS',(0,Y-sign*.4,67.7),73,12.9,white,(pi/2,0,0 if sign==1 else pi))
 for j in range(-8,9):
  tube((j*6,Y,76),(j*6,Y,85),.28,coal)
# Curved, diffuse ETFE roof panels with linked lenticular trusses.
def arch(x,y):return 91-20*(x/125)**2-4*(y/171)**2
flush('Video boards')
for i in range(-20,20):
 for j in range(-19,19):
  x=i*6.3;y=j*9
  face(sky if abs(i)<13 else mat('29384c',.97,1),*[(a,c,arch(a,c)) for a,c in [(x,y),(x+6.3,y),(x+6.3,y+9),(x,y+9)]])
flush('Daylight membrane')
b.data.objects['Daylight membrane'].visible_shadow=False
for i in range(-20,20):
 for j in range(-19,19):
  x=i*6.3;y=j*9
  tube((x,y,arch(x,y)-.16),(x,y+9,arch(x,y+9)-.16),.18,iron)
  tube((x,y,arch(x,y)-.16),(x+6.3,y,arch(x+6.3,y)-.16),.18,steel)
for j in range(-18,19,2):
 y=j*9
 for i in range(-20,20):
  x=6.3*i;z=arch(x,y);z2=arch(x+6.3,y)
  a=(x,y,z-1);b1=(x+6.3,y,z2-1);c=(x+3.15,y,(z+z2)/2-6.5)
  tube(a,b1,.48,coal);tube(a,c,.23,iron);tube(c,b1,.23,iron)
  tube((x,y,z-6.5),(x+6.3,y,z2-6.5),.41,coal)
  if i%3==0:tube(c,(x+3.15,y+18,arch(x+3.15,y+18)-6.5),.22,iron)
flush('Barrel vault • translucent daylight roof')
# Lighting bridges, service catwalks and banks of individual floodlights
for i in range(8):
 d=56 if i in (0,1,7) else 45;z=68 if i in (0,1,7) else 63
 for q,m,w in [(0,coal,.52),(.55,steel,.09),(1.2,iron,.19),(2.5,coal,.29)]:
  band(i,d,z+q,w,m)
 n=6 if i in (0,4) else 13
 for j in range(n):
  t=j/n
  a=sector(i,t,d,z);tube(a,(*a[:2],arch(*a[:2])-.1),.12,iron)
  for k in range(9):
   t=(j+.19+k*.07)/n
   for h in [0,.68]:
    tube(sector(i,t,d-.35,z+h),sector(i,t+.056/n,d-.35,z+h),.24,led,4)
  tube(sector(i,j/n,d,z+2.5),sector(i,(j+.5)/n,d,z+.3),.12,iron)
  tube(sector(i,(j+.5)/n,d,z+.3),sector(i,(j+1)/n,d,z+2.5),.12,iron)
# Second row of lights running inward from the catwalk.
for i in range(8):
 d=33; z=70
 band(i,d,z-.5,2.6,coal)
 band(i,d-.2,z+1.4,.12,alum)
 for a in range(50):
  t=a/50
  if a%2==0:
   v=sector(i,t,d,z+2)
   tube(v,(*v[:2],arch(*v[:2])),.14,iron)
  if a%5==0:continue
  tube(sector(i,t,d-.3,z+.55),sector(i,t+.016,d-.3,z+.55),.29,led,5)
flush('Light bridges')
for sign in [-1,1]:
 for j in [-1,1]:
  x=j*17
  wall(x,65.22*sign,.16,10,1.87,brick)
  text('BULLDOGS',(x,65.15*sign,1.11),7.2,1.35,white,(pi/2,0,0 if sign==1 else pi))
 for x in [-8,8]:mark(x,65.14*sign,1.26,2.12,False,sign)
# Large black banners at the sides of the north stand.
for side in (-1,1):
 for j in range(3):
  x=side*(62+j*11);y=114-j*11
  wall(x,y,45+j*2,8,19,coal)
  wall(x,y-.02,45+j*2,8,.65,orange)
  mark(x,y-.05,57+j*2,7.3)
  text(('216')[j],(x,y-.1,50+j*2),3.3,5.6,ivory)
  for dx in [-4,4]:tube((x+dx,y,64+j*2),(x+dx,y,arch(x+dx,y)),.085,iron)
flush('Banners and field padding')
s.use_nodes=True
g=b.data.node_groups.new('Floodlight bloom','CompositorNodeTree')
s.compositing_node_group=g
g.interface.new_socket(name='Image',in_out='OUTPUT',socket_type='NodeSocketColor')
rl=g.nodes.new('CompositorNodeRLayers');gl=g.nodes.new('CompositorNodeGlare');gl.inputs['Type'].default_value='Fog Glow';gl.inputs['Quality'].default_value='High'
gl.inputs['Threshold'].default_value=2.6;gl.inputs['Size'].default_value=.64;gl.inputs['Strength'].default_value=1.2
o=g.nodes.new('NodeGroupOutput');g.links.new(rl.outputs[0],gl.inputs[0]);g.links.new(gl.outputs[0],o.inputs[0])
for name,eye,target,lens in [('wall',(-9,21,1.85),(0,92,21.7),16),('bowl',(-19,-31,17),(7,22,20),15),('hero',(0,-4,5),(0,93,23),18),('corner',(-25,4,3),(-3,68,21),14)]:
 cam=b.data.cameras.new(name);ob=b.data.objects.new(name,cam);s.collection.objects.link(ob)
 ob.location=eye;ob.rotation_euler=(Vector(target)-Vector(eye)).to_track_quat('-Z','Y').to_euler();cam.lens=lens;cam.clip_end=800
 s.camera=ob;s.render.filepath=str(out/(name+'.png'))
 if name=='wall' and W>=1800:
  b.ops.file.pack_all()
 if len(args)==2 or name in args[2:]:b.ops.render.render(write_still=True)

if W>=1800:
 s.camera=b.data.objects['wall'];s.render.filepath='//wall.png';b.ops.wm.save_as_mainfile(filepath=str(out/'Foundry Field.blend'),compress=True)
