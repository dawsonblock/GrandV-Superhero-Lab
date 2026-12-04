"""Prepare local BvS variants for GrandV's 24-bit RPF resource size field."""
import struct
import zlib
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED, ZipInfo

ROOT = Path(__file__).resolve().parent
MODELS = ROOT.parent / 'GrandV-Superhero-Models'
OUT = ROOT / 'packages'
OUT.mkdir(exist_ok=True)


def page_size(flags):
    units = sum(((flags >> shift) & mask) * weight for shift, mask, weight in
                [(27,1,1),(26,1,2),(25,1,4),(24,1,8),(17,127,16),
                 (11,63,32),(7,15,64),(5,3,128),(4,1,256)])
    return (512 << (flags & 15)) * units


def compact_ytd(data):
    magic, version, system, graphics = struct.unpack_from('<4s3I', data)
    if (magic, version) != (b'RSC7', 13):
        raise ValueError('Expected a classic YTD')
    raw = bytearray(zlib.decompress(data[16:], -15))
    sys_size = page_size(system)
    if len(raw) != sys_size + page_size(graphics):
        raise ValueError('Unexpected page length')

    def system_ptr(at, size):
        p = struct.unpack_from('<Q', raw, at)[0] - 0x50000000
        if not 0 <= p <= sys_size - size:
            raise ValueError('Invalid texture dictionary')
        return p

    count = struct.unpack_from('<H', raw, 0x38)[0]
    arr = system_ptr(0x30, 8 * count)
    for i in range(count):
        tex = system_ptr(arr + i * 8, 0x78)
        width, height, depth, stride, fmt = struct.unpack_from('<4HI', raw, tex + 0x50)
        levels = raw[tex + 0x5d]
        if max(width, height) <= 1024 or levels < 2:
            continue
        if depth != 1 or fmt not in (21, 0x35545844) or width != height or width & (width - 1):
            raise ValueError('Unexpected texture layout')
        # Retain the existing mip chain starting at level one. Keep the resource
        # pages and allocation address so other entries retain their addresses.
        bpp = 4 if fmt == 21 else 1
        if stride != width * bpp:
            raise ValueError('Unexpected row stride')
        sizes = [max(1, width >> n) ** 2 * bpp if fmt == 21
                 else max(1, ((width >> n) + 3) // 4) ** 2 * 16 for n in range(levels)]
        offset = struct.unpack_from('<Q', raw, tex + 0x70)[0] - 0x60000000 + sys_size
        end = offset + sum(sizes)
        if not sys_size <= offset < end <= len(raw):
            raise ValueError('Texture outside graphics pages')
        raw[offset:end] = raw[offset+sizes[0]:end] + bytes(sizes[0])
        struct.pack_into('<4H', raw, tex + 0x50, width//2, height//2, depth, stride//2)
        raw[tex+0x5d] = levels - 1
    encoder = zlib.compressobj(9, wbits=-15)
    result = data[:16] + encoder.compress(raw) + encoder.flush()
    if len(result) >= 0xffffff:
        raise ValueError(f'YTD still too large: {len(result)}')
    return result


if __name__ == '__main__':
    for hero, archive, stem in [
        ('batman', 'Batman-BVS.zip', 'BAK bvs batman/batman'),
        ('wonderwoman', 'Wonder-Woman-DCEU.zip', 'Wonder Woman (DCEU)/BvS/WW_BvS')
    ]:
        dest = OUT / (hero + '.zip')
        temp = dest.with_suffix('.tmp')
        with ZipFile(MODELS / archive) as source, ZipFile(temp, 'w') as target:
            for ext in ('.ydd', '.yft', '.ymt', '.ytd'):
                name = stem + ext
                payload = source.read(name)
                if ext == '.ytd':
                    before = len(payload)
                    payload = compact_ytd(payload)
                    print(hero, before, '->', len(payload))
                target.writestr(ZipInfo(name), payload, compress_type=ZIP_STORED)
        temp.replace(dest)
