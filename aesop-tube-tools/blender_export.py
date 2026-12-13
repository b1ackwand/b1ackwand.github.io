# Run inside Blender (Scripting tab or via MCP) with aesop_tube_22.blend open.
# Exports the Tube_main tube animation and static parts for the web viewer.
# Solidify ("Wall Thickness") is switched off only for the export and restored afterwards.
import bpy, numpy as np
OUT = bpy.path.abspath("//web_export")
sc = bpy.context.scene
o = bpy.data.objects['tube_sim']
sol = o.modifiers['Wall Thickness']
orig, was = sc.frame_current, sol.show_viewport
try:
    sol.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    sc.frame_set(1)
    e = o.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles()
    tris = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get('loops', tris)
    tmat = np.empty(len(me.loop_triangles), np.int32); me.loop_triangles.foreach_get('material_index', tmat)
    lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv)
    uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers['UVMap'].data.foreach_get('uv', uv)
    nv = len(me.vertices); e.to_mesh_clear()
    np.savez(OUT + "/tube_topo_v2.npz", tris=tris, tmat=tmat, lv=lv, uv=uv.reshape(-1, 2), nv=nv)
    P = []
    for f in range(sc.frame_start, sc.frame_end + 1):
        sc.frame_set(f)
        e = o.evaluated_get(dg); me = e.to_mesh()
        p = np.empty(nv*3, np.float32); me.vertices.foreach_get('co', p)
        m = np.array(e.matrix_world, np.float32)
        P.append(p.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]); e.to_mesh_clear()
    np.save(OUT + "/tube_frames_v2.npy", np.stack(P).astype(np.float32))
    for n in ('tube_sim_cap', 'tube_nozzle'):
        ob = bpy.data.objects[n]; e = ob.evaluated_get(dg); me = e.to_mesh(); me.calc_loop_triangles()
        t2 = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get('loops', t2)
        l2 = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', l2)
        co = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get('co', co)
        cn = np.empty(len(me.loops)*3, np.float32); me.corner_normals.foreach_get('vector', cn)
        u2 = np.empty(len(me.loops)*2, np.float32); me.uv_layers.active.data.foreach_get('uv', u2)
        np.savez(OUT + f"/{n}_v2.npz", tris=t2, lv=l2, co=co, cn=cn, uv=u2, mw=np.array(e.matrix_world, np.float32))
        e.to_mesh_clear()
finally:
    sol.show_viewport = was
    sc.frame_set(orig)
