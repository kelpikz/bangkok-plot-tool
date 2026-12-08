"""Write one set of triangles as glTF and layered CAD meshes."""

import json
import struct
import sys
from array import array

import ezdxf
from ezdxf import units


PALETTE = {
    "base": (137, 130, 114), "terrain": (228, 221, 198), "green": (159, 179, 135),
    "water": (95, 168, 177), "roads": (193, 158, 119), "rail": (120, 110, 99),
    "bridges": (151, 117, 94), "tagged_height": (38, 110, 107),
    "from_levels": (97, 144, 159), "estimated": (207, 177, 142),
}
VECTOR_CREDIT = "© OpenStreetMap contributors (ODbL). Overture Maps Foundation and its contributors (ODbL)."
DEM_CREDIT = ("Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH "
              "2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.")
ATTRIBUTION = f"{VECTOR_CREDIT} {DEM_CREDIT}"


def compact(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=True, allow_nan=False)


def linear_channel(value):
    srgb = value / 255
    return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4


def write_glb(path, layers, stats):
    model = {"asset": {"version": "2.0", "generator": "Chennai Central POC", "copyright": ATTRIBUTION},
             "scene": 0, "scenes": [{"nodes": [], "extras": stats}], "nodes": [], "meshes": [],
             "materials": [], "bufferViews": [], "accessors": [], "buffers": []}
    binary = bytearray()
    for name, faces in layers.items():
        if not faces:
            continue
        vertices = [(east, up, -north) for face in faces for east, north, up in face]
        values = array("f", (axis for vertex in vertices for axis in vertex))
        minimum = [min(values[axis::3]) for axis in range(3)]
        maximum = [max(values[axis::3]) for axis in range(3)]
        if sys.byteorder != "little":
            values.byteswap()
        payload = values.tobytes()
        index = len(model["nodes"])
        model["scenes"][0]["nodes"].append(index)
        model["nodes"].append({"name": name, "mesh": index})
        model["meshes"].append({"name": name, "primitives": [
            {"attributes": {"POSITION": index}, "material": index}]})
        model["materials"].append({"name": name, "pbrMetallicRoughness": {
            "baseColorFactor": [*(linear_channel(value) for value in PALETTE[name]), 1],
            "metallicFactor": 0, "roughnessFactor": 0.9}})
        model["bufferViews"].append({"buffer": 0, "byteOffset": len(binary), "byteLength": len(payload), "target": 34962})
        model["accessors"].append({"bufferView": index, "componentType": 5126, "count": len(vertices), "type": "VEC3",
                                   "min": minimum, "max": maximum})
        binary.extend(payload)
    model["buffers"].append({"byteLength": len(binary)})
    metadata = compact(model).encode("utf-8")
    metadata += b" " * (-len(metadata) % 4)
    with path.open("wb") as file:
        file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(metadata) + len(binary)))
        file.write(struct.pack("<I4s", len(metadata), b"JSON"))
        file.write(metadata)
        file.write(struct.pack("<I4s", len(binary), b"BIN\x00"))
        file.write(binary)


def write_dxf(path, layers, stats):
    document = ezdxf.new("R2010", units=units.M)
    document.ezdxf_metadata()["VECTOR_ATTRIBUTION"] = VECTOR_CREDIT
    document.ezdxf_metadata()["TERRAIN_ATTRIBUTION"] = DEM_CREDIT
    document.ezdxf_metadata()["COORDINATE_REFERENCE"] = compact({key: stats[key] for key in (
        "crs", "origin_en", "elevation_zero_m")})
    modelspace = document.modelspace()
    for key, triangles in layers.items():
        if not triangles:
            continue
        name = key.upper()
        document.layers.new(name).rgb = PALETTE[key]
        vertices = {}
        faces = []
        for triangle in triangles:
            face = [vertices.setdefault(tuple(round(n, 5) for n in point), len(vertices)) for point in triangle]
            if len(set(face)) == 3:
                faces.append(face)
        mesh = modelspace.add_mesh(dxfattribs={"layer": name})
        with mesh.edit_data() as data:
            data.vertices = list(vertices)
            data.faces = faces
    document.set_modelspace_vport(2200, center=(0, 0))
    document.saveas(path)


def write_exports(root, layers, features, ranges, stats):
    write_glb(root / "chennai-central.glb", layers, stats)
    write_dxf(root / "chennai-central.dxf", layers, stats)
    geojson = {"type": "FeatureCollection", "name": "Chennai Central building footprints",
               "attribution": ATTRIBUTION, "model": stats, "features": features}
    (root / "chennai-buildings.geojson").write_text(compact(geojson), encoding="utf-8")
    (root / "data" / "viewer.json").write_text(compact({
        "stats": stats, "ranges": ranges, "buildings": [feature["properties"] for feature in features],
        "palette": PALETTE, "dem_credit": DEM_CREDIT,
    }), encoding="utf-8")
