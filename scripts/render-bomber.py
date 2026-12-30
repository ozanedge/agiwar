"""Bake the original strike aircraft for all sixteen approach vectors.

From the project root run
blender -b -t 4 -P scripts/render-bomber.py -- apps/web/public/units/strike.webp
Pass "proof" after the path for a single high-resolution test render.
"""
import bpy
import math
import os
import sys
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
proof = "proof" in args
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 28 if proof else 36
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 4
scene.render.film_transparent = True
scene.render.resolution_percentage = 100
scene.render.resolution_x = scene.render.resolution_y = 920 if proof else 1536
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 92 if proof else 87
scene.render.filepath = os.path.abspath(args[0])
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world = bpy.data.worlds.new("Sky")
scene.world.color = (.32, .435, .62)

def material(label, rgb, metallic=.46, rough=.38, emission=0):
    m = bpy.data.materials.new(label)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Emission Color"].default_value = (*rgb, 1)
    shader.inputs["Emission Strength"].default_value = emission
    return m

skin = material("Blue titanium", (.088,.134,.192))
cap = material("Leading edges", (.425,.535,.626), .64, .25)
alloy = material("Upper skin", (.155,.224,.322))
dark = material("Carbon", (.046,.069,.097), .39)
black = material("Inlet", (.008,.012,.021), .16)
burnt = material("Nozzle", (.14,.102,.088), .71)
glass = material("Polarized canopy", (.014,.128,.198), .65,.14)
glass2 = material("Canopy reflection", (.082,.436,.633), .52,.13)
gold = material("Rescue markings", (1,.334,.028), .22)
white = material("Stencils", (.82,.9,.92), .21)
ice = material("Position lights", (.07,.69,1), .12,.15,3)
model = []

def facework(name, verts, faces, mat, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if bevel:
        mod = obj.modifiers.new("Edge highlights","BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.harden_normals = True
        obj.modifiers.new("Weighted normals","WEIGHTED_NORMAL")
    model.append(obj)
    return obj

def panel(mat, *points):
    facework("Panel", points, [list(range(len(points)))], mat)

def plate(mat, points, thickness, bevel=0):
    n = len(points)
    verts = points + [(x,y,z-thickness) for x,y,z in points]
    faces = [list(range(n)), list(reversed(range(n,2*n)))]
    for i in range(n):
        j = (i+1)%n
        faces.append([j,i,i+n,j+n])
    facework("Plate", verts, faces, mat, bevel)

def loft(mat, stations, center=0, sides=12, bevel=.025):
    # X, half beam, center height, half height. Sections have a broad spine.
    p = []
    for x,w,z,h in stations:
        for i in range(sides):
            a = (i+.5)*math.tau/sides
            p.append((x,center+w*math.cos(a),z+h*math.sin(a)))
    f = [list(reversed(range(sides))),list(range(len(p)-sides,len(p)))]
    for i in range(len(stations)-1):
        for j in range(sides):
            a = i*sides+j
            b = i*sides+(j+1)%sides
            f.append([a,b,b+sides,a+sides])
    facework("Hull section",p,f,mat,bevel)

# Sculpted keel and raised cockpit.
loft(skin,[(-11,.32,.3,.16),(-8,1.7,.44,.67),(-4,2.8,.54,1.13),
           (1,3.1,.6,1.52),(6,2.25,.5,1.43),(10,1.45,.46,.92),(14.4,.07,.27,.09)],bevel=.085)
loft(alloy,[(-8,.53,.89,.18),(-2,1.48,1.39,.73),(4,1.55,1.56,.89),
            (8,1.26,1.31,.9),(11,.26,.93,.23)],bevel=.045)
loft(black,[(3,.5,2.3,.2),(5,1.23,2.1,.61),(8,1.19,1.87,.68),(10,.41,1.33,.3)],bevel=.045)
loft(glass,[(3.65,.53,2.42,.14),(5.8,1.14,2.27,.74),(7.9,1.05,2.06,.68),
            (9.85,.37,1.49,.19)],sides=8)
loft(dark,[(6.82,1.16,2.25,.73),(7.02,1.16,2.225,.73)],sides=8)
loft(dark,[(12.1,.845,.36,.556),(14.55,.054,.268,.06)],sides=10)
for side in (-1,1):
    def wing(mat, pts, h=.03, bevel=0):
        plate(mat,[(x,side*y,z) for x,y,z in (pts if side==1 else pts[::-1])],h,bevel)
    def decal(mat,*points):
        panel(mat,*[(x,side*y,z) for x,y,z in points])
    decal(glass2,(7.16,.41,2.86),(7.89,.38,2.73),(9.55,.18,1.86),(8.7,.19,2.36))
    # Cranked wing. The diagonals are raised individually to leave engraved seams.
    def surface(mat, path, lift, h=.035, bevel=.012):
        wing(mat,[(x,y,.78-.032*y+lift) for x,y in path],h,bevel)
    surface(dark,[(11,.6),(5.6,6.7),(-7.9,20.6),(-11.5,20.65),(-7,11.5),
                  (-8.7,9),(-6.5,6.5),(-9.7,4.8),(-10,.6)],0,.43,.08)
    surface(skin,[(10.7,.71),(5.52,6.58),(-7.95,20.49),(-11,20.5),(-6.55,11.36),
                  (-8.28,9),(-6,6.5),(-9.3,4.55),(-9.63,.68)],.12,.16,.042)
    surface(cap,[(5.75,6.15),(-7.93,20.5),(-8.42,20.5),(5.3,5.69)],.18)
    surface(alloy,[(4.6,5.8),(-3.94,15.52),(-5.36,14.2),(-4.62,9.19),(-.19,5.28)],.18)
    surface(skin,[(2.31,8.2),(-2.72,13.23),(-3.63,11.98),(-1.1,7.8)],.22)
    surface(dark,[(-4.18,15.81),(-8.52,20.41),(-10.66,20.44),(-7.5,14.04),(-6.05,13.33)],.2)
    surface(alloy,[(-4.59,16.02),(-7.02,18.58),(-9.37,18.49),(-7.52,14.44)],.25)
    surface(gold,[(-7.16,18.75),(-7.72,19.34),(-10.02,19.32),(-9.73,18.75)],.27)
    surface(white,[(-7.83,19.51),(-8.02,19.67),(-10.2,19.67),(-10.1,19.51)],.275)
    surface(ice,[(-8.58,20.57),(-10.3,20.57),(-10.48,20.81),(-8.7,20.81)],.24)
    surface(dark,[(-3.87,8.2),(-5.52,12.77),(-6.46,11.2),(-8.06,9),(-5,7)],.204)
    surface(alloy,[(-5.29,9.15),(-6.05,11.4),(-7.6,9.13),(-6.22,8.07)],.24)
    surface(dark,[(3.97,6.45),(1.07,10.12),(-.14,10.22),(2.81,6.56)],.246)
    surface(gold,[(1.33,8.92),(.95,9.46),(.17,9.5),(.59,8.95)],.294)
    surface(cap,[(-4.49,11.42),(-5.25,13.13),(-5.61,12.85),(-4.82,11.27)],.237)
    for j in range(4):
        x = -.93-j*.43
        surface(black,[(x,8.13),(x-.2,8.14),(x-1.4,10.78),(x-1.15,10.61)],.28)
    # Paired turbines with stepped, glazed inlet ramps and titanium exhaust rings.
    for j,y in enumerate([3.23,5.37]):
        x = -8.82+j*1.22
        loft(dark,[(x+.3,1.04,1,.82),(-4,1.37,1.12,1.17),(1.91-j,1.26,1.11,1.15),
                   (4.6-j*1.1,1.09,1.02,.76)],side*y,sides=10,bevel=.06)
        loft(skin,[(x+1.4,.91,1.31,.59),(-4,1.19,1.4,1.04),(1-j,1.18,1.39,1.06),
                   (4.24-j*1.1,.99,1.15,.73)],side*y,sides=10,bevel=.07)
        loft(black,[(x-.76,.88,1,.82),(x-.5,.94,1,.92),(x+.72,.92,1,.89)],side*y)
        loft(burnt,[(x-.35,.955,1,.92),(x+.9,.999,1,.947)],side*y)
        for dx in [-.44,.52,.91]:
            loft(cap,[(x+dx,.987,1,.965),(x+dx+.145,1.017,1,.99)],side*y)
        loft(ice,[(x-.82,.664,1,.605),(x-.745,.708,1,.659)],side*y)
        a = 4.68-j*1.1
        wing(black,[(a-1.48,y-.86,2.17),(a,y-.97,1.87),(a,y+.99,1.87),(a-1.5,y+.84,2.17)],.18)
        wing(cap,[(a-.15,y-.99,1.96),(a+.07,y-.97,1.92),(a+.07,y+.99,1.92),(a-.15,y+.99,1.96)],.09)
        wing(gold,[(x+1.88,y-.51,2.12),(x+2.29,y-.47,2.205),
                   (x+2.29,y+.47,2.205),(x+1.88,y+.51,2.12)],.15)
        for k in range(4):
            xx = -.5-j-k*.44
            wing(dark,[(xx,y-.48,2.49),(xx+.25,y-.48,2.49),(xx+.25,y+.48,2.49),(xx,y+.48,2.49)],.13)
    # Canted twin stabilizers with a high-visibility stripe and rudder notch.
    def fin(mat,path,y=0):
        wing(mat,[(x,5.87+z*.59+y,z) for x,z in path],.24,.026)
    fin(skin,[(-9.1,1),(-3.9,1.4),(-8.54,5.51),(-11.36,5.51),(-9.06,2.63)])
    for offset in [-.16,.08]:
        fin(dark,[(-8.74,2.39),(-5.62,2.65),(-7.71,4.48),(-10.31,4.48)],offset)
        fin(gold,[(-10.67,4.79),(-8.07,4.79),(-8.39,5.31),(-10.91,5.31)],offset)
    decal(cap,(5,.41,2.44),(2.1,1.23,2.06),(-5.96,.41,1.85),(3.62,.32,2.39))
    decal(white,(3.7,1.52,1.99),(4.7,1.52,1.96),(4.47,1.67,1.91),(3.7,1.67,1.94))

# A 30 degree orthographic camera matches the 2:1 isometric battlefield.
def look(obj, point):
    obj.rotation_euler = (Vector(point)-obj.location).to_track_quat("-Z","Y").to_euler()

bpy.ops.object.camera_add(location=(0,-173.20508,100))
camera = scene.camera = bpy.context.object
camera.data.type = "ORTHO"
camera.data.ortho_scale = 50 if proof else 200
camera.data.clip_end = 500
look(camera,(0,0,0))
for xyz,power,color in [((-45,-57,75),3.9,(1,.93,.81)),((14,58,32),4.7,(.64,.87,1)),((65,8,24),1.7,(.96,.76,.61))]:
    bpy.ops.object.light_add(type="SUN",location=xyz)
    sun = bpy.context.object
    sun.data.energy = power
    sun.data.color = color
    sun.data.angle = .19
    look(sun,(0,0,0))

# Each atlas cell covers 50 model units. Column order follows the map lanes.
bpy.ops.object.select_all(action="DESELECT")
for obj in model:
    obj.select_set(True)
bpy.context.view_layer.objects.active = model[0]
bpy.ops.object.convert(target="MESH")
bpy.ops.object.join()
aircraft = bpy.context.object
if proof:
    aircraft.rotation_euler.z = -.55
else:
    for i in range(16):
        p = i//8
        dx = [144,378][i%2]-260
        dy = [144,312,486,654][(i%8)//2]-[780,20][p]
        twin = aircraft if i==0 else aircraft.copy()
        if i:
            bpy.context.collection.objects.link(twin)
        twin.rotation_euler.z = math.atan2(-dx-dy, dx-dy)
        twin.location = ((i%4-1.5)*50, (1.5-i//4)*100, 0)
bpy.ops.render.render(write_still=True)
