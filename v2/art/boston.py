"""Run from v2 with blender -b -t 6 -P art/boston.py -- /tmp/boston
This builds the base model and reference render. The shipped bos.webp adds
a photographic finish with image generation and is a separate asset.
"""
import bpy as b, math, sys
from math import sin, cos, pi, sqrt
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
b.ops.wm.read_factory_settings(use_empty=True)
scene=b.context.scene
out=sys.argv[sys.argv.index('--')+1]
def paint(name, rgb, metallic=0, rough=.32, coat=0):
    m=b.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metallic
    p.inputs['Coat Weight'].default_value=coat
    m.diffuse_color=(*rgb,1)
    return m
blue=paint('Harbor navy',(.008,.025,.092),.55,.285,.4)
red=paint('Signal red',(.72,.016,.038),.26,.25,.34)
white=paint('Pearl',(.88,.93,1),.18,.26)
metal=paint('Titanium',(.49,.56,.68),.82,.23)
black=paint('Liner',(.009,.012,.021),0,.55)
def mesh(name,vs,fs,m):
    me=b.data.meshes.new(name)
    me.from_pydata(vs,[],fs)
    me.update()
    obj=b.data.objects.new(name,me)
    scene.collection.objects.link(obj)
    obj.data.materials.append(m)
    for p in me.polygons:p.use_smooth=True
    return obj
def pipe(name,pts,r,m,loop=False):
    c=b.data.curves.new(name,'CURVE')
    c.dimensions='3D'
    c.bevel_depth=r
    c.bevel_resolution=5
    c.use_fill_caps=True
    sp=c.splines.new('BEZIER')
    sp.bezier_points.add(len(pts)-1)
    for pt,v in zip(sp.bezier_points,pts):
        pt.co=v
        pt.handle_left_type=pt.handle_right_type='AUTO'
    sp.use_cyclic_u=loop
    o=b.data.objects.new(name,c)
    scene.collection.objects.link(o)
    o.data.materials.append(m)
    return o
def oval(name,loc,scale,m):
    b.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=24,location=loc)
    o=b.context.object
    o.name=name
    o.scale=scale
    o.data.materials.append(m)
    b.ops.object.shade_smooth()
    return o
def grid(name,f,n,k,m):
    return mesh(name,[f(i/n,j/k) for i in range(n+1) for j in range(k+1)],
        [(a,a+k+1,a+k+2,a+1) for i in range(n) for j in range(k) for a in [i*(k+1)+j]],m)
def edge(a):
    t=abs((a+pi)%(2*pi)-pi)
    return 1.29+1.21/(1+math.exp(-42*(t-1.02)))-.40/(1+math.exp(-10*(t-1.90)))
def shell(a,p):
    # A deep, nearly vertical skirt below the temples. The jaw flares
    # forward and the shell wraps down to the base of the skull.
    z=1.24*cos(p)
    drop=max(0,-z)
    r=sin(min(p,pi/2))*(1-.09*drop**2)
    return (1.22*cos(a)*r+.17*drop**2,r*sin(a),z)
h=grid('Composite shell',lambda u,v:shell(2*pi*u,edge(2*pi*u)*v),320,80,blue)
h.data.flip_normals()
h.data.materials.append(black)
s=h.modifiers.new('Padding','SOLIDIFY')
s.thickness=.105
s.material_offset=1
pipe('Gasket',[shell(a,edge(a)) for a in [i*pi/150 for i in range(300)]],.024,black,True)
for y,w,m in [(0,.085,red),(-.115,.014,white),(.115,.014,white)]:
    def stripe(u,v):
        a=-2.10+3.39*u
        j=y+(2*v-1)*w
        r=sqrt(1.005-j*j)
        x,_,z=shell(pi,-a) if a < -pi/2 else (1.22*r*sin(a),j,1.24*r*cos(a))
        return (x*r if a < -pi/2 else x),j,z
    grid('Crown stripe',stripe,120,10,m)
# One set of vector outlines for both the app crest and curved helmet decals.
mark=[('red',[(0,18),(49,18),(44,27),(11,27)]),
      ('red',[(12,33),(42,33),(38,42),(24,42)]),
      ('red',[(25,48),(36,48),(32,55)]),
      ('white',[(25,6),(91,6),(99,14),(93,32),(82,38),(89,45),(81,66),(69,73),(13,73),(29,61),(49,17)]),
      ('blue',[(62,19),(80,19),(76,31),(57,31)]),
      ('blue',[(52,44),(71,44),(66,58),(46,58)]),
      ('red',[(15,78),(70,78),(4,86)])]
with open('public/teams/bos.svg','w') as file:
    file.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 90">\n')
    for color,pts in mark:
        ink={'red':'#ff3849','white':'#f5f9ff','blue':'#0b2265'}[color]
        file.write(f'  <polygon fill="{ink}" points="'+' '.join(f'{x},{y}' for x,y in pts)+'"/>\n')
    file.write('</svg>\n')
for side in [-1,1]:
    for c,pts in mark:
        def decal(u,v):
            x=(u-54)*.012-.16
            z=(47-v)*.011+.34+x*.08
            return x,side*(sqrt(1-(x/1.22)**2-(z/1.24)**2)+(.009 if c=='blue' else .004)),z
        vs=[];fs=[]
        for tri in tessellate_polygon([[Vector((x,y,0)) for x,y in pts]]):
            a,d,e=[Vector(pts[i]) for i in tri]
            n=24
            for i in range(n+1):
                for j in range(n+1-i):
                    v=a+(d-a)*i/n+(e-a)*j/n
                    k=len(vs)
                    vs.append(decal(*v))
                    if i+j<n: fs.append((k,k+1,k+n+1-i))
                    if i+j<n-1: fs.append((k+1,k+n+2-i,k+n+1-i))
        mesh('Winged B',vs,fs,{'white':white,'blue':blue,'red':red}[c])
    def tube(pts,r,m,name='Guard'):
        pipe(name,[(x,y*side,z) for x,y,z in pts],r,m)
    # Recessed ear surround, shell clips, jaw pads and a four-point chin strap.
    oval('Ear bezel',(-.045,side*1.001,-.33),(.153,.038,.153),blue)
    oval('Ear port',(-.045,side*1.032,-.33),(.112,.019,.112),black)
    oval('Cheek bolster',(.48,side*.67,-.62),(.25,.158,.36),black)
    oval('Interior pad',(.03,side*.63,.30),(.59,.145,.415),black)
    def strap(pts,width):
        def strip(u,v):
            t=u*(len(pts)-1)
            i=min(int(t),len(pts)-2)
            x,y,z=Vector(pts[i]).lerp(Vector(pts[i+1]),t-i)
            return x,y*side,z+width*(v-.5)
        ribbon=grid('Woven strap',strip,len(pts)-1,2,white)
        ribbon.modifiers.new('Webbing','SOLIDIFY').thickness=.02
    strap([(-.56,.90,-.54),(-.26,1.01,-.64),(.08,1.04,-.73),(.45,.98,-.82),(.77,.85,-.96),(1.09,.42,-1.09)],.105)
    strap([(.24,.995,.01),(.48,.965,-.39),(.69,.83,-.69),(1.04,.48,-.99)],.122)
    for x,y,z in [(-.55,.91,-.54),(.24,1.005,.008),(.36,.99,-.36),(-.48,.936,-.22)]:
        oval('Stud',(x,side*y,z),(.055,.033,.055),metal)
        oval('Stud cap',(x,side*(y+.028),z),(.027,.012,.027),black)
    tube([(.47,.88,.30),(.50,.94,.08),(.47,.99,-.36),(.53,.98,-.48),(1.08,.83,-.62),(1.45,.60,-.79),(1.61,.31,-.93)],.045,red)
    tube([(.46,1.01,-.32),(.82,.964,-.30),(1.24,.81,-.305),(1.59,.57,-.33)],.046,red)
    tube([(1.23,.62,.28),(1.36,.72,.02),(1.45,.697,-.32),(1.51,.59,-.62),(1.50,.51,-.83)],.041,red)
    tube([(.47,.97,-.48),(.58,.945,-.69),(1.02,.775,-.845),(1.46,.40,-1.105)],.043,red)
    tube([(.96,.90,-.30),(.97,.873,-.59),(1.02,.775,-.845)],.038,red)
    tube([(1.84,.215,-.35),(1.82,.215,-.66),(1.65,.215,-.96),(1.56,.215,-1.14)],.04,red)
    tube([(.33,1.02,-.36),(.45,1.04,-.36),(.55,1.00,-.36)],.072,white,'Mount')
    oval('Bolt',(.36,side*1.085,-.36),(.046,.024,.046),metal)
    tube([(.98,.57,.41),(1.08,.59,.31),(1.21,.61,.27),(1.27,.60,.30)],.067,white,'Brow clip')
    oval('Ear pad',(.52,side*.73,-.26),(.13,.08,.29),black)
for pts in [[(.47,.88,.30),(.96,.795,.28),(1.275,.60,.27),(1.40,.32,.27),(1.44,0,.27)],
            [(1.55,.61,-.33),(1.81,.29,-.35),(1.89,0,-.35)],
            [(1.49,.63,-.62),(1.78,.28,-.66),(1.85,0,-.66)],
            [(1.48,.56,-.81),(1.64,.24,-.96),(1.68,0,-.985)],
            [(1.43,.435,-1.095),(1.56,.215,-1.14),(1.59,0,-1.15)]]:
    pipe('Crossbar',pts+[(x,-y,z) for x,y,z in pts[-2::-1]],.043,red)
oval('Chin foam',(1.025,0,-.93),(.25,.53,.21),black)
oval('Chin cup',(1.08,0,-.995),(.264,.53,.205),white)
oval('Brow bumper',(1.17,0,.405),(.078,.397,.102),white)
oval('Crown liner',(.24,0,.56),(.59,.60,.31),black)
for y in [-.23,.23]:
    pipe('Mount',[(1.16,y,.41),(1.27,y,.31),(1.417,y,.27),(1.415,y,.21)],.054,white)
b.ops.object.text_add(location=(1.251,0,.405),rotation=(pi/2,0,pi/2))
label=b.context.object
label.data.body="BOSTON"
label.data.align_x="CENTER"
label.data.align_y="CENTER"
label.data.size=.103
label.data.extrude=.003
label.data.materials.append(blue)
def aim(o,target=(0,0,0)):
    o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
for loc,power,size,width,color in [((2,-4,5),450,4,.7,(1,1,1)),((-3,2,3),850,3,2,(.5,.72,1)),((4,2,1),450,3,1,(1,.8,.7)),((-3,-4,.3),180,3,.5,(.5,.7,1)),((0,-1,-4),80,3,2,(.6,.7,1))]:
    b.ops.object.light_add(type='AREA',location=loc)
    l=b.context.object
    l.data.energy=power
    l.data.shape='RECTANGLE'
    l.data.size=size
    l.data.size_y=width
    l.data.color=color
    aim(l)
b.ops.object.camera_add(location=(7.7,-10,1.87))
scene.camera=cam=b.context.object
cam.data.type='ORTHO'
cam.data.ortho_scale=3.36
aim(cam,(.31,0,-.05))
scene.render.engine='CYCLES'
scene.cycles.samples=18
scene.cycles.use_denoising=True
scene.render.film_transparent=True
scene.render.resolution_x=1024
scene.render.resolution_y=872
scene.render.filepath=out+'.png'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
b.ops.wm.save_as_mainfile(filepath=out+'.blend')
b.ops.render.render(write_still=True)
