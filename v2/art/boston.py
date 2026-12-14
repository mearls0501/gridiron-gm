"""Run from v2 with blender -b -t 6 -P art/boston.py -- /tmp/boston
Then cwebp -q 92 /tmp/boston.png -o public/teams/bos.webp
"""
import bpy as b, math, sys, os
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
blue=paint('Harbor navy',(.009,.034,.126),.42,.27,.48)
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
    return 1.32+1.05/(1+math.exp(-38*(t-1.01)))-.36/(1+math.exp(-10*(t-1.93)))
def shell(a,p):
    return (1.22*cos(a)*sin(p),sin(a)*sin(p),1.24*cos(p))
h=grid('Composite shell',lambda u,v:shell(2*pi*u,edge(2*pi*u)*v),320,80,blue)
h.data.flip_normals()
h.data.materials.append(black)
s=h.modifiers.new('Padding','SOLIDIFY')
s.thickness=.105
s.material_offset=1
pipe('Gasket',[shell(a,edge(a)) for a in [i*pi/150 for i in range(300)]],.024,black,True)
for y,w,m in [(0,.085,red),(-.115,.014,white),(.115,.014,white)]:
    def stripe(u,v):
        a=-2.012+3.336*u
        j=y+(2*v-1)*w
        r=sqrt(1.005-j*j)
        return 1.22*r*sin(a),j,1.24*r*cos(a)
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
            x=(u-54)*.012-.10
            z=(47-v)*.011+.40+x*.12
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
    for x,z,r in [(.06,-.26,.103),(.39,-.14,.046),(-.43,-.30,.036),(.25,-.61,.036)]:
        y=sqrt(1-(x/1.22)**2-(z/1.24)**2)
        oval('Ring',(x,side*y,z),(r,.034,r),metal)
        oval('Inset',(x,side*(y+.027),z),(r*.73,.024,r*.73),black)
    tube([(.98,.37,.32),(1.03,.39,.24),(1.15,.48,.21),(1.22,.48,.20)],.052,white,'Clip')
    tube([(.57,.84,.24),(.51,.90,.13),(.44,.955,-.28),(.54,.91,-.41),(.79,.87,-.46),(1.33,.63,-.67),(1.52,.38,-.84)],.033,red)
    tube([(.48,.945,-.28),(.68,.94,-.245),(1.05,.84,-.22),(1.52,.55,-.22)],.032,red)
    tube([(1.10,.64,.21),(1.23,.73,-.04),(1.39,.68,-.22),(1.46,.58,-.52),(1.46,.47,-.81)],.032,red)
    tube([(.23,.81,-.72),(.54,.86,-.58),(.89,.79,-.69),(1.42,.39,-.99)],.032,red)
    tube([(.88,.81,-.69),(.89,.84,-.5),(.91,.89,-.235)],.028,red)
    tube([(1.70,.18,-.22),(1.72,.18,-.49),(1.60,.18,-.92),(1.48,.18,-1.04)],.027,red)
    tube([(.35,.96,-.30),(.47,.98,-.31),(.56,.94,-.31)],.055,white,'Mount')
    oval('Bolt',(.39,side*1.02,-.30),(.04,.022,.04),metal)
    tube([(-.84,.53,.58),(-.69,.55,.72),(-.44,.51,.958)],.024,black,'Vent')
    tube([(.50,.50,.94),(.67,.47,.837),(.81,.42,.75)],.021,black,'Vent')
for pts in [[(.56,.85,.24),(1.12,.61,.21),(1.37,.32,.2),(1.42,0,.2)],
            [(1.49,.57,-.22),(1.68,.29,-.22),(1.73,0,-.22)],
            [(1.45,.59,-.52),(1.66,.28,-.53),(1.72,0,-.53)],
            [(1.44,.46,-.80),(1.58,.22,-.9),(1.62,0,-.91)],
            [(1.41,.40,-.99),(1.48,.18,-1.04),(1.49,0,-1.05)]]:
    pipe('Crossbar',pts+[(x,-y,z) for x,y,z in pts[-2::-1]],.032,red)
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
b.ops.object.camera_add(location=(4.1,-10,2.35))
scene.camera=cam=b.context.object
cam.data.type='ORTHO'
cam.data.ortho_scale=3.22
aim(cam,(.25,0,.02))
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
