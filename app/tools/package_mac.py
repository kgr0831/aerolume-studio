"""Assemble an unsigned macOS .app zip on any OS (electron-builder refuses to build macOS targets off macOS).

The app payload (app.asar) is pure JS, so the one electron-builder produced for Windows is platform independent.
We stream the official Electron darwin runtime zip entry-by-entry, keeping each entry's unix mode bits
(executables, framework symlinks), rename Electron.app, patch Info.plist + icon, and drop in app.asar.

usage: python tools/package_mac.py <electron-darwin-<arch>.zip> <resources dir with app.asar> <icon.icns> <out.zip>
ponytail: unsigned + not notarized. First launch on macOS: `xattr -cr "/Applications/Aerolume Studio.app"`.
Proper path: run `npm run build:mac` on a macOS runner (.github/workflows/desktop-build.yml) with a Developer ID.
"""
import os
import plistlib
import sys
import zipfile

SRC, RES, ICNS, OUT = sys.argv[1:5]
APP = 'Aerolume Studio.app/'
NAME, BUNDLE_ID, VERSION = 'Aerolume Studio', 'studio.aerolume.app', '2.0.0'


def add_file(z: zipfile.ZipFile, arcname: str, data: bytes, mode: int = 0o100644) -> None:
    info = zipfile.ZipInfo(arcname, date_time=(2026, 12, 1, 0, 0, 0))
    info.create_system = 3  # unix, so external_attr carries the mode
    info.external_attr = mode << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    z.writestr(info, data)


with zipfile.ZipFile(SRC) as src, zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, allowZip64=True) as out:
    for info in src.infolist():
        if not info.filename.startswith('Electron.app/'):
            continue  # LICENSE etc. outside the bundle
        rel = info.filename[len('Electron.app/'):]
        if rel in ('Contents/Resources/default_app.asar', 'Contents/Resources/electron.icns'):
            continue
        data = src.read(info)
        if rel == 'Contents/Info.plist':
            pl = plistlib.loads(data)
            pl.update(CFBundleName=NAME, CFBundleDisplayName=NAME, CFBundleIdentifier=BUNDLE_ID,
                      CFBundleShortVersionString=VERSION, CFBundleVersion=VERSION,
                      LSApplicationCategoryType='public.app-category.graphics-design',
                      NSCameraUsageDescription='카메라 입력으로 실시간 형상을 캡처할 때 사용합니다.')
            data = plistlib.dumps(pl)
        new = zipfile.ZipInfo(APP + rel, date_time=info.date_time)
        new.create_system, new.external_attr = info.create_system, info.external_attr  # keeps +x and symlinks
        new.compress_type = zipfile.ZIP_STORED if info.is_dir() else zipfile.ZIP_DEFLATED
        out.writestr(new, data)

    add_file(out, APP + 'Contents/Resources/electron.icns', open(ICNS, 'rb').read())
    add_file(out, APP + 'Contents/Resources/app.asar', open(os.path.join(RES, 'app.asar'), 'rb').read())
    unpacked = os.path.join(RES, 'app.asar.unpacked')
    for root, _, files in os.walk(unpacked):
        for f in files:
            p = os.path.join(root, f)
            rel = os.path.relpath(p, RES).replace(os.sep, '/')
            add_file(out, APP + 'Contents/Resources/' + rel, open(p, 'rb').read())

print('written', OUT, os.path.getsize(OUT) // (1 << 20), 'MB')
