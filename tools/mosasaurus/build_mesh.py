"""Blender stage for the browser Mosasaurus asset."""

import argparse
from pathlib import Path
import sys

import bpy


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("work", type=Path)
    parser.add_argument("--triangles", type=int, default=74000)
    parser.add_argument("--bake-size", type=int, default=2048)
    options = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    options.work.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Merge coincident seam vertices while retaining per-corner texture coordinates.
    bpy.ops.import_scene.gltf(filepath=str(options.source), merge_vertices=True)
    high, = (obj for obj in bpy.context.scene.objects if obj.type == "MESH")
    low = high.copy()
    low.data = high.data.copy()
    bpy.context.collection.objects.link(low)

    bpy.ops.object.select_all(action="DESELECT")
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    modifier = low.modifiers.new("Web silhouette", "DECIMATE")
    modifier.ratio = options.triangles / len(high.data.polygons)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    print(f"Decimated to {len(low.data.polygons):,} triangles", flush=True)
    bpy.ops.export_scene.gltf(
        filepath=str(options.work / "mesh.glb"), export_format="GLB",
        use_selection=True, export_materials="NONE", export_normals=True,
    )

    target = bpy.data.images.new(
        "Decimated normal", width=options.bake_size, height=options.bake_size,
        alpha=False,
    )
    target.colorspace_settings.name = "Non-Color"
    material = low.active_material.copy()
    low.active_material = material
    node = material.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = target
    material.node_tree.nodes.active = node

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    high.select_set(True)
    bpy.ops.object.bake(
        type="NORMAL", normal_space="TANGENT", use_selected_to_active=True,
        cage_extrusion=.008, max_ray_distance=.025, margin=8,
    )
    target.filepath_raw = str(options.work / "baked-normal.png")
    target.file_format = "PNG"
    target.save()


if __name__ == "__main__":
    main()
