"""Quantize the Blender-built mesh and embed browser-ready texture maps."""

import argparse
from io import BytesIO
import json
from pathlib import Path
import struct

from PIL import Image

GLB = b"glTF"
JSON = b"JSON"
BIN = b"BIN\0"


def read_glb(path):
    with path.open("rb") as stream:
        magic, version, _ = struct.unpack("<4sII", stream.read(12))
        assert (magic, version) == (GLB, 2)
        length, kind = struct.unpack("<I4s", stream.read(8))
        assert kind == JSON
        document = json.loads(stream.read(length))
        length, kind = struct.unpack("<I4s", stream.read(8))
        assert kind == BIN
        return document, stream.read(length)


def view_bytes(document, data, index):
    view = document["bufferViews"][index]
    start = view.get("byteOffset", 0)
    return data[start:start + view["byteLength"]]


def values(document, data, index):
    accessor = document["accessors"][index]
    view = document["bufferViews"][accessor["bufferView"]]
    dimensions = {"SCALAR": 1, "VEC2": 2, "VEC3": 3}[accessor["type"]]
    component = {5123: "H", 5125: "I", 5126: "f"}[accessor["componentType"]]
    layout = struct.Struct(f"<{dimensions}{component}")
    start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
    stride = view.get("byteStride", layout.size)
    for offset in range(start, start + stride * accessor["count"], stride):
        yield layout.unpack_from(data, offset)


def texture(source, data, texture_index):
    image_index = source["textures"][texture_index]["source"]
    view = source["images"][image_index]["bufferView"]
    return Image.open(BytesIO(view_bytes(source, data, view))).convert("RGB")


def quantize(value, factor, minimum, maximum):
    return max(minimum, min(maximum, round(value * factor)))


def padded(data, byte=b"\0"):
    return data + byte * (-len(data) % 4)


def pack(source_path, work, output, color_size, color_quality, normal_size, normal_quality):
    source, source_data = read_glb(source_path)
    mesh, mesh_data = read_glb(work / "mesh.glb")
    material, = source["materials"]
    primitive, = mesh["meshes"][0]["primitives"]
    node, = mesh["nodes"]
    attrs = primitive["attributes"]
    output_doc = {
        "asset": {"version": "2.0", "generator": "Blender + Finance Mosasaurus packer"},
        "extensionsUsed": ["KHR_mesh_quantization", "EXT_texture_avif"],
        "extensionsRequired": ["KHR_mesh_quantization", "EXT_texture_avif"],
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [node],
        "meshes": [{"primitives": [{"attributes": {}, "material": 0}]}],
        "materials": [material], "images": [], "textures": [], "accessors": [], "bufferViews": [],
    }

    blob = bytearray()

    def store(data, **options):
        offset = len(blob)
        blob.extend(padded(data))
        output_doc["bufferViews"].append(
            {"buffer": 0, "byteOffset": offset, "byteLength": len(data), **options},
        )
        return len(output_doc["bufferViews"]) - 1

    pbr = material["pbrMetallicRoughness"]
    tex_assets = [
        ("Color", texture(source, source_data, pbr["baseColorTexture"]["index"]), color_size, color_quality),
        ("Roughness and metalness", texture(source, source_data, pbr["metallicRoughnessTexture"]["index"]), 384, 62),
        ("Baked decimation normal", Image.open(work / "baked-normal.png").convert("RGB"), normal_size, normal_quality),
    ]
    for name, image, size, quality in tex_assets:
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        encoded = BytesIO()
        image.save(encoded, "AVIF", quality=quality, subsampling="4:4:4", speed=6, max_threads=4)
        data = encoded.getvalue()
        print(f"{name}: {image.width} px, {len(data):,} bytes")
        index = len(output_doc["images"])
        output_doc["images"].append(
            {"name": name, "bufferView": store(data), "mimeType": "image/avif"},
        )
        output_doc["textures"].append({"extensions": {"EXT_texture_avif": {"source": index}}})
    pbr["baseColorTexture"]["index"] = 0
    pbr["metallicRoughnessTexture"]["index"] = 1
    material["normalTexture"]["index"] = 2

    output_primitive = output_doc["meshes"][0]["primitives"][0]

    def add_attribute(key, code, fmt, factor, minimum, maximum, stride):
        original = mesh["accessors"][attrs[key]]
        layout = struct.Struct(fmt)
        raw = bytearray()
        bounds = None
        for vector in values(mesh, mesh_data, attrs[key]):
            packed_vector = tuple(quantize(n, factor, minimum, maximum) for n in vector)
            raw.extend(layout.pack(*packed_vector))
            if bounds is None:
                bounds = [list(packed_vector), list(packed_vector)]
            for axis, value in enumerate(packed_vector):
                bounds[0][axis] = min(bounds[0][axis], value)
                bounds[1][axis] = max(bounds[1][axis], value)
        view = store(raw, byteStride=stride, target=34962)
        accessor = {
            "bufferView": view, "componentType": code, "count": original["count"],
            "type": original["type"], "normalized": True,
        }
        if key == "POSITION":
            accessor.update(min=bounds[0], max=bounds[1])
        output_primitive["attributes"][key] = len(output_doc["accessors"])
        output_doc["accessors"].append(accessor)

    add_attribute("POSITION", 5122, "<hhhxx", 32767, -32767, 32767, 8)
    add_attribute("NORMAL", 5120, "<bbbx", 127, -127, 127, 4)
    add_attribute("TEXCOORD_0", 5123, "<HH", 65535, 0, 65535, 4)
    indices = [index for (index,) in values(mesh, mesh_data, primitive["indices"])]
    code, fmt = (5123, "H") if max(indices) <= 65535 else (5125, "I")
    view = store(struct.pack(f"<{len(indices)}{fmt}", *indices), target=34963)
    output_primitive["indices"] = len(output_doc["accessors"])
    output_doc["accessors"].append(
        {"bufferView": view, "componentType": code, "count": len(indices), "type": "SCALAR"},
    )
    output_doc["buffers"] = [{"byteLength": len(blob)}]
    header = padded(json.dumps(output_doc, separators=(",", ":")).encode(), b" ")
    size = 28 + len(header) + len(blob)
    print(f"{len(indices) // 3:,} triangles, {size:,} bytes")
    output.write_bytes(
        struct.pack("<4sIII4s", GLB, 2, size, len(header), JSON)
        + header + struct.pack("<I4s", len(blob), BIN) + blob,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("work", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--color-size", type=int, default=2048)
    parser.add_argument("--color-quality", type=int, default=51)
    parser.add_argument("--normal-size", type=int, default=1280)
    parser.add_argument("--normal-quality", type=int, default=53)
    args = parser.parse_args()
    pack(args.source, args.work, args.output, args.color_size, args.color_quality,
         args.normal_size, args.normal_quality)
