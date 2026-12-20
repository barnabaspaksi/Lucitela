"""Lucitela for Blender: import, edit, render and export Lucitela lamp designs.

The pure-Python modules (schema, photometry, geometry, perforation) import
without Blender so they can be tested and reused; Blender-only code is loaded
in register().
"""

bl_info = {  # legacy add-on metadata (Blender < 4.2); 4.2+ reads blender_manifest.toml
    "name": "Lucitela",
    "author": "Lucitela contributors",
    "version": (0, 1, 0),
    "blender": (4, 2, 0),
    "location": "File > Import/Export > Lucitela, View3D > Sidebar > Lucitela",
    "description": "Import, edit, render and export Lucitela lamp designs with physically based Cycles materials",
    "category": "Import-Export",
}


def register():
    from . import addon

    addon.register()


def unregister():
    from . import addon

    addon.unregister()
