"""Expose the engine's normal script-handle conversion on the two supported arena binaries."""
import hashlib
from functools import lru_cache

# Both binaries have identical CPed pool access, ped type and CreateGuid code.
ENGINE_HASHES = {
    'game.menyoo-mainline.wasm': '87dde365ede0466d44969af3e5842085ffe0a6c25de39d962129c7dea01cf5a1',
    'game.menyoo-mainline-traffic.pool16.wasm': '77cd09eb9f717b5ea6229be3f121207cfd9bf64fefcd129c320bf8d25fddbe82',
}

def varuint(value):
    result = bytearray()
    while value >= 128:
        result.append(128 | (value & 127))
        value >>= 7
    result.append(value)
    return result

def read_uint(data, offset):
    value = 0
    for shift in range(0, 35, 7):
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
    raise ValueError('Invalid WASM section length')

@lru_cache(maxsize=2)
def city_engine(path):
    binary = path.read_bytes()
    if hashlib.sha256(binary).hexdigest() != ENGINE_HASHES[path.name]:
        # Other arena modes can still run if a later build changes the pool layout.
        return binary
    offset = 8
    while offset < len(binary):
        section = binary[offset]
        size, start = read_uint(binary, offset + 1)
        end = start + size
        if section == 7:
            count, entries = read_uint(binary, start)
            name = b'__arena_ped_handle'
            # rage::fwScriptGuid::CreateGuid(rage::fwExtensibleBase&)
            export = varuint(len(name)) + name + bytes([0]) + varuint(8689)
            payload = varuint(count + 1) + binary[entries:end] + export
            return binary[:offset+1] + varuint(len(payload)) + payload + binary[end:]
        offset = end
    raise ValueError('GrandV engine exports are missing')
