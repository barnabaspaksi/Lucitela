"""Blender UI: properties, operators, panels and File menu entries."""

from __future__ import annotations

import json
import os

import bpy
from bpy.props import (BoolProperty, CollectionProperty, EnumProperty, FloatProperty, FloatVectorProperty,
                       IntProperty, PointerProperty, StringProperty)
from bpy_extras.io_utils import ExportHelper, ImportHelper

from . import build, geometry, schema

_suspend = 0  # > 0 while we write properties ourselves, so updates don't rebuild


# --------------------------------------------------------------------------- properties

def _on_change(self, context):
    if _suspend:
        return
    root = self.id_data
    if isinstance(root, bpy.types.Object) and root.lucitela_design.live_update:
        rebuild(root)


def _prop_for(f: schema.Field):
    label = f.key[0].upper() + "".join(" " + c.lower() if c.isupper() else c for c in f.key[1:])
    desc = f.doc + (f" ({f.unit})" if f.unit else "")
    common = dict(name=label, description=desc, update=_on_change)
    if f.kind == "float":
        kw = dict(default=f.default, min=f.min, max=f.max, precision=4 if f.unit == "m" else 3)
        if f.unit == "m":
            kw["unit"] = "LENGTH"
            kw["subtype"] = "DISTANCE"
        elif f.unit == "" and f.max == 1.0 and f.min == 0.0:
            kw["subtype"] = "FACTOR"
        return FloatProperty(**common, **kw)
    if f.kind == "int":
        return IntProperty(**common, default=f.default, min=int(f.min), max=int(f.max))
    if f.kind == "bool":
        return BoolProperty(**common, default=f.default)
    if f.kind == "color":
        return FloatVectorProperty(**common, subtype="COLOR_GAMMA", size=3, min=0.0, max=1.0,
                                   default=schema.hex_to_srgb(f.default))
    if f.kind == "enum":
        return EnumProperty(**common, default=f.default, items=[(v, v.capitalize(), "") for v in f.items])
    raise ValueError(f.kind)


def _make_group(clsname: str, fields) -> type:
    ann = {f.key: _prop_for(f) for f in fields}
    return type(clsname, (bpy.types.PropertyGroup,), {"__annotations__": ann})


GROUP_CLASSES = {g: _make_group(f"LUCITELA_PG_{g}", [f for f in schema.FIELDS if f.group == g]) for g in schema.GROUPS}
BulbProps = _make_group("LUCITELA_PG_bulb", schema.BULB_FIELDS)

_design_ann = {g: PointerProperty(type=cls) for g, cls in GROUP_CLASSES.items()}
_design_ann.update(
    bulbs=CollectionProperty(type=BulbProps),
    design_name=StringProperty(name="Name", default="Untitled lamp"),
    extras_json=StringProperty(name="Extras", description="Design data this add-on does not edit; kept for round trips", default=""),
    live_update=BoolProperty(name="Live update", default=True,
                             description="Rebuild the lamp whenever a value changes. Turn off before editing the generated meshes by hand"),
    fast_shadows=BoolProperty(name="Fast light through shade", default=True, update=_on_change,
                              description="Let shadow rays pass through translucent walls, as Lucitela's path tracer does. "
                                          "Off = only refracted light reaches the room (exact, much slower to converge)"),
    with_stand=BoolProperty(name="Stand", default=True, update=_on_change),
)
DesignProps = type("LUCITELA_PG_design", (bpy.types.PropertyGroup,), {"__annotations__": _design_ann})


def _f32(v) -> float:
    """Blender stores floats as float32; write the shortest decimal that round-trips (0.3, not 0.30000001)."""
    return float(f"{v:.7g}")


def design_from_props(p) -> dict:
    d = schema.default_design()
    d["name"] = p.design_name
    for f in schema.FIELDS:
        v = getattr(getattr(p, f.group), f.key)
        d[f.group][f.key] = schema.color_to_hex(list(v)) if f.kind == "color" else (
            _f32(v) if f.kind == "float" else v)
    for i, b in enumerate(p.bulbs[: schema.MAX_BULBS]):
        d["light"]["bulbs"][i] = {"on": b.on, "kelvin": _f32(b.kelvin), "lumens": _f32(b.lumens)}
    if p.extras_json:
        try:
            d["extras"] = json.loads(p.extras_json)
        except ValueError:
            pass
    return d


def design_to_props(design: dict, p, fast_shadows: bool | None = None) -> None:
    global _suspend
    _suspend += 1
    try:
        if fast_shadows is not None:
            p.fast_shadows = fast_shadows
        p.design_name = design.get("name", "Untitled lamp")
        for f in schema.FIELDS:
            v = design[f.group][f.key]
            setattr(getattr(p, f.group), f.key, schema.hex_to_srgb(v) if f.kind == "color" else v)
        p.bulbs.clear()
        for b in design["light"]["bulbs"][: schema.MAX_BULBS]:
            item = p.bulbs.add()
            item.on, item.kelvin, item.lumens = b["on"], b["kelvin"], b["lumens"]
        p.extras_json = json.dumps(design["extras"]) if design.get("extras") else ""
    finally:
        _suspend -= 1


def rebuild(root):
    p = root.lucitela_design
    design = design_from_props(p)
    build.build_lamp(design, root, fast_shadows=p.fast_shadows, with_stand=p.with_stand)
    bpy.context.scene.cycles.caustics_refractive = not p.fast_shadows


def create_lamp(context, design: dict, *, room=True, camera=True, fast_shadows=True, samples=256):
    root = build.build_scene(design, room=room, camera=camera, fast_shadows=fast_shadows, samples=samples)
    design_to_props(design, root.lucitela_design, fast_shadows=fast_shadows)
    for o in context.scene.objects:
        if o is not None and o.name in context.view_layer.objects:
            o.select_set(False)
    root.select_set(True)
    context.view_layer.objects.active = root
    return root


def _active_root(context):
    return build.find_lamp_root(context.active_object)


def _design_from_idprop(value):
    if hasattr(value, "to_dict"):
        value = value.to_dict()
    if isinstance(value, str):
        value = json.loads(value)
    return value


# --------------------------------------------------------------------------- operators

class _BuildOptions:
    room: BoolProperty(name="Room", default=True, description="Build the standard room around the lamp")
    camera: BoolProperty(name="Camera", default=True)
    fast_shadows: BoolProperty(name="Fast light through shade", default=True,
                               description="Match Lucitela's path tracer: shadow rays pass through translucent walls")
    samples: IntProperty(name="Render samples", default=256, min=1, max=65536)


class LUCITELA_OT_import_json(bpy.types.Operator, ImportHelper, _BuildOptions):
    """Import a Lucitela design (.json) and rebuild it with Cycles materials"""
    bl_idname = "import_scene.lucitela_json"
    bl_label = "Import Lucitela design"
    bl_options = {"REGISTER", "UNDO", "PRESET"}
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={"HIDDEN"})

    def execute(self, context):
        with open(self.filepath, encoding="utf-8") as fh:
            raw = json.load(fh)
        design, warnings = schema.normalize(raw)
        if design["name"] == "Untitled lamp":
            design["name"] = os.path.splitext(os.path.basename(self.filepath))[0]
        create_lamp(context, design, room=self.room, camera=self.camera,
                    fast_shadows=self.fast_shadows, samples=self.samples)
        for w in warnings:
            self.report({"WARNING"}, w)
        self.report({"INFO"}, f"Imported Lucitela design '{design['name']}'")
        return {"FINISHED"}


class LUCITELA_OT_import_gltf(bpy.types.Operator, ImportHelper, _BuildOptions):
    """Import a glTF exported from Lucitela; if it carries the design in its extras, rebuild the lamp parametrically"""
    bl_idname = "import_scene.lucitela_gltf"
    bl_label = "Import Lucitela glTF"
    bl_options = {"REGISTER", "UNDO"}
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb;*.gltf", options={"HIDDEN"})
    keep_imported: BoolProperty(name="Keep imported meshes", default=False,
                                description="Keep the glTF meshes (hidden) next to the rebuilt lamp, for reference")

    def execute(self, context):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=self.filepath, export_import_convert_lighting_mode="SPEC")
        new = [o for o in bpy.data.objects if o not in before]
        found = None
        for o in new:
            if "lucitela" in o.keys():
                found = o
                break
        if found is None:
            self.report({"WARNING"}, "No Lucitela design in this glTF's extras; imported as a plain glTF")
            return {"FINISHED"}
        design, warnings = schema.normalize(_design_from_idprop(found["lucitela"]))
        if self.keep_imported:
            for o in new:
                o.hide_render = True
                o.hide_set(True)
        else:
            for o in new:
                bpy.data.objects.remove(o, do_unlink=True)
        create_lamp(context, design, room=self.room, camera=self.camera,
                    fast_shadows=self.fast_shadows, samples=self.samples)
        for w in warnings:
            self.report({"WARNING"}, w)
        self.report({"INFO"}, f"Rebuilt Lucitela design '{design['name']}' from glTF extras")
        return {"FINISHED"}


class LUCITELA_OT_export_json(bpy.types.Operator, ExportHelper):
    """Export the active Lucitela lamp as a design file Lucitela can import"""
    bl_idname = "export_scene.lucitela_json"
    bl_label = "Export Lucitela design"
    filename_ext = ".json"
    filter_glob: StringProperty(default="*.json", options={"HIDDEN"})

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def execute(self, context):
        design = design_from_props(_active_root(context).lucitela_design)
        with open(self.filepath, "w", encoding="utf-8") as fh:
            json.dump(design, fh, indent=2)
        self.report({"INFO"}, f"Wrote {self.filepath}")
        return {"FINISHED"}


class LUCITELA_OT_export_gltf(bpy.types.Operator, ExportHelper):
    """Export the active Lucitela lamp as glTF, with the design JSON in the root node's extras"""
    bl_idname = "export_scene.lucitela_gltf"
    bl_label = "Export Lucitela glTF"
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb;*.gltf", options={"HIDDEN"})

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def execute(self, context):
        root = _active_root(context)
        export_gltf(context, root, self.filepath)
        self.report({"INFO"}, f"Wrote {self.filepath}")
        return {"FINISHED"}


def export_gltf(context, root, filepath):
    p = root.lucitela_design
    design = design_from_props(p)
    try:
        root["lucitela"] = design
    except (TypeError, ValueError, OverflowError):
        root["lucitela"] = json.dumps(design)
    for o in context.scene.objects:
        if o.name in context.view_layer.objects:
            o.select_set(False)
    for o in [root, *root.children_recursive]:
        if o.name in context.view_layer.objects:
            o.select_set(True)
    fmt = "GLB" if filepath.lower().endswith(".glb") else "GLTF_SEPARATE"
    bpy.ops.export_scene.gltf(filepath=filepath, export_format=fmt, use_selection=True, export_extras=True,
                              export_lights=True, export_apply=True, export_cameras=False,
                              export_import_convert_lighting_mode="SPEC")
    _strip_internal_extras(filepath)


def _strip_internal_extras(filepath):
    """Drop the add-on's own UI state (Object.lucitela_design) from node extras.

    Blender's exporter writes every custom property; the canonical design is
    already in extras.lucitela, so the duplicate only adds noise for other tools.
    """
    import struct

    def clean(doc):
        for node in doc.get("nodes", []):
            ex = node.get("extras")
            if isinstance(ex, dict):
                ex.pop("lucitela_design", None)
                if not ex:
                    node.pop("extras")
        return doc

    if filepath.lower().endswith(".gltf"):
        with open(filepath, encoding="utf-8") as fh:
            doc = clean(json.load(fh))
        with open(filepath, "w", encoding="utf-8") as fh:
            json.dump(doc, fh, indent=2)
        return
    with open(filepath, "rb") as fh:
        blob = fh.read()
    magic, version, _ = struct.unpack_from("<III", blob, 0)
    n, kind = struct.unpack_from("<II", blob, 12)
    if magic != 0x46546C67 or kind != 0x4E4F534A:
        return
    doc = clean(json.loads(blob[20:20 + n]))
    js = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    rest = blob[20 + n:]
    out = struct.pack("<III", magic, version, 12 + 8 + len(js) + len(rest)) + struct.pack("<II", len(js), kind) + js + rest
    with open(filepath, "wb") as fh:
        fh.write(out)


class LUCITELA_OT_add_lamp(bpy.types.Operator, _BuildOptions):
    """Add a new Lucitela lamp with the default design"""
    bl_idname = "lucitela.add_lamp"
    bl_label = "Lucitela lamp"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        create_lamp(context, schema.default_design(), room=self.room, camera=self.camera,
                    fast_shadows=self.fast_shadows, samples=self.samples)
        return {"FINISHED"}


class LUCITELA_OT_rebuild(bpy.types.Operator):
    """Rebuild the lamp from its Lucitela properties"""
    bl_idname = "lucitela.rebuild"
    bl_label = "Rebuild lamp"
    bl_options = {"REGISTER", "UNDO"}

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def execute(self, context):
        rebuild(_active_root(context))
        return {"FINISHED"}


class LUCITELA_OT_apply_preset(bpy.types.Operator):
    """Set the form to one of Lucitela's profile presets"""
    bl_idname = "lucitela.apply_preset"
    bl_label = "Apply form preset"
    bl_options = {"REGISTER", "UNDO"}
    preset: EnumProperty(items=[(k, k.capitalize(), "") for k in geometry.PRESETS])

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def execute(self, context):
        global _suspend
        root = _active_root(context)
        form = root.lucitela_design.form
        _suspend += 1
        try:
            for k, v in geometry.PRESETS[self.preset].items():
                setattr(form, k, v)
            form.preset = self.preset
        finally:
            _suspend -= 1
        rebuild(root)
        return {"FINISHED"}


class LUCITELA_OT_build_room(bpy.types.Operator):
    """(Re)build the standard Lucitela room and camera from the active lamp's room settings"""
    bl_idname = "lucitela.build_room"
    bl_label = "Build room"
    bl_options = {"REGISTER", "UNDO"}

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def execute(self, context):
        design = design_from_props(_active_root(context).lucitela_design)
        build.build_room(design)
        build.add_camera(design)
        build.configure_render(design, samples=context.scene.cycles.samples,
                               fast_shadows=_active_root(context).lucitela_design.fast_shadows)
        return {"FINISHED"}


# --------------------------------------------------------------------------- UI

class LUCITELA_PT_lamp(bpy.types.Panel):
    bl_label = "Lucitela"
    bl_idname = "LUCITELA_PT_lamp"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Lucitela"

    def draw(self, context):
        layout = self.layout
        root = _active_root(context)
        if root is None:
            layout.operator(LUCITELA_OT_add_lamp.bl_idname, icon="LIGHT_POINT", text="Add Lucitela lamp")
            layout.operator(LUCITELA_OT_import_json.bl_idname, icon="IMPORT", text="Import design (.json)")
            layout.operator(LUCITELA_OT_import_gltf.bl_idname, icon="IMPORT", text="Import glTF")
            layout.label(text="Select a Lucitela lamp to edit it.")
            return
        p = root.lucitela_design
        col = layout.column(align=True)
        col.prop(p, "design_name")
        row = col.row(align=True)
        row.prop(p, "live_update")
        row.operator(LUCITELA_OT_rebuild.bl_idname, text="", icon="FILE_REFRESH")
        col.prop(p, "fast_shadows")
        col.prop(p, "with_stand")
        row = layout.row(align=True)
        row.operator(LUCITELA_OT_export_json.bl_idname, text="Save .json", icon="EXPORT")
        row.operator(LUCITELA_OT_export_gltf.bl_idname, text="glTF", icon="EXPORT")


def _group_panel(group: str, label: str, extra=None):
    def draw(self, context):
        root = _active_root(context)
        p = root.lucitela_design
        grp = getattr(p, group)
        col = self.layout.column()
        if extra:
            extra(self.layout, root)
        for f in schema.FIELDS:
            if f.group == group:
                col.prop(grp, f.key)

    return type(f"LUCITELA_PT_{group}", (bpy.types.Panel,), dict(
        bl_label=label, bl_idname=f"LUCITELA_PT_{group}", bl_space_type="VIEW_3D", bl_region_type="UI",
        bl_category="Lucitela", bl_parent_id="LUCITELA_PT_lamp", bl_options={"DEFAULT_CLOSED"} if group in ("room", "render") else set(),
        poll=classmethod(lambda cls, ctx: _active_root(ctx) is not None), draw=draw))


def _form_extra(layout, root):
    layout.operator_menu_enum(LUCITELA_OT_apply_preset.bl_idname, "preset", text="Apply preset", icon="PRESET")


def _light_extra(layout, root):
    pass


class LUCITELA_PT_bulbs(bpy.types.Panel):
    bl_label = "Bulbs"
    bl_idname = "LUCITELA_PT_bulbs"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Lucitela"
    bl_parent_id = "LUCITELA_PT_lamp"

    @classmethod
    def poll(cls, context):
        return _active_root(context) is not None

    def draw(self, context):
        p = _active_root(context).lucitela_design
        for i, b in enumerate(p.bulbs[: p.light.count]):
            row = self.layout.row(align=True)
            row.prop(b, "on", text=f"{i + 1}")
            row.prop(b, "kelvin", text="K")
            row.prop(b, "lumens", text="lm")


PANELS = [
    LUCITELA_PT_lamp,
    _group_panel("form", "Form", _form_extra),
    _group_panel("material", "Material"),
    _group_panel("lining", "Lining"),
    _group_panel("perforation", "Perforation"),
    _group_panel("light", "Light sources", _light_extra),
    LUCITELA_PT_bulbs,
    _group_panel("room", "Room"),
    _group_panel("render", "Render"),
]

OPERATORS = [LUCITELA_OT_import_json, LUCITELA_OT_import_gltf, LUCITELA_OT_export_json, LUCITELA_OT_export_gltf,
             LUCITELA_OT_add_lamp, LUCITELA_OT_rebuild, LUCITELA_OT_apply_preset, LUCITELA_OT_build_room]


def _menu_import(self, context):
    self.layout.operator(LUCITELA_OT_import_json.bl_idname, text="Lucitela design (.json)")
    self.layout.operator(LUCITELA_OT_import_gltf.bl_idname, text="Lucitela glTF (.glb/.gltf)")


def _menu_export(self, context):
    self.layout.operator(LUCITELA_OT_export_json.bl_idname, text="Lucitela design (.json)")
    self.layout.operator(LUCITELA_OT_export_gltf.bl_idname, text="Lucitela glTF (.glb/.gltf)")


def _menu_add(self, context):
    self.layout.operator(LUCITELA_OT_add_lamp.bl_idname, icon="LIGHT_POINT")


CLASSES = [*GROUP_CLASSES.values(), BulbProps, DesignProps, *OPERATORS, *PANELS]


def register():
    for c in CLASSES:
        bpy.utils.register_class(c)
    bpy.types.Object.lucitela_design = PointerProperty(type=DesignProps)
    bpy.types.TOPBAR_MT_file_import.append(_menu_import)
    bpy.types.TOPBAR_MT_file_export.append(_menu_export)
    bpy.types.VIEW3D_MT_add.append(_menu_add)


def unregister():
    bpy.types.VIEW3D_MT_add.remove(_menu_add)
    bpy.types.TOPBAR_MT_file_export.remove(_menu_export)
    bpy.types.TOPBAR_MT_file_import.remove(_menu_import)
    del bpy.types.Object.lucitela_design
    for c in reversed(CLASSES):
        bpy.utils.unregister_class(c)
