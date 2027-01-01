"""Build the locomotives and carriages, using the same GLB pipeline as the cars.

blender -b --factory-startup --python-exit-code 1 -P scripts/build-endless-train.py
Optional arguments after --: steam, emu or --missing-only.
Set APEX_BLEND_DIR to retain an editable Blender file for each vehicle.
"""
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = ROOT / 'public' / 'assets' / 'scenery'
sys.path.insert(0, str(HERE / 'models' / 'rail'))
from steam import steam_engine, steam_coach


def build(filename, factory):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    factory().build()
    name = 'endless-' + filename
    if folder := os.getenv('APEX_BLEND_DIR'):
        Path(folder).mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(folder) / (name + '.blend')), compress=True)

    with TemporaryDirectory() as work:
        raw, packed = (Path(work) / (label+'.glb') for label in ('blender', name))
        bpy.ops.export_scene.gltf(filepath=str(raw), export_format='GLB',
                                  export_vertex_color='MATERIAL', export_yup=True)
        subprocess.run(['node', str(HERE/'optimize-assets.mjs'), str(raw), str(packed),
                        '--precise-positions'], cwd=ROOT, check=True)
        target = OUT / packed.name
        temp = target.with_suffix('.glb.tmp')
        shutil.copyfile(packed, temp)
        temp.replace(target)
        print('EXPORTED', target.name, target.stat().st_size)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    OUT.mkdir(parents=True, exist_ok=True)
    models = []
    if 'emu' not in args:
        models.extend([('locomotive', steam_engine), ('coach', steam_coach)])
    if 'steam' not in args:
        from emu import power_car, trailer
        models.extend([('highspeed-cab', power_car), ('highspeed-coach', trailer)])
    for filename, factory in models:
        path = OUT / ('endless-' + filename + '.glb')
        if '--missing-only' in args and path.is_file() and path.stat().st_size > 1000:
            continue
        build(filename, factory)
