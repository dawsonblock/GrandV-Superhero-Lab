"""Serve the superhero arena on loopback using the installed GrandV host."""
import http.client, http.server, json, pathlib, urllib.parse
import xml.etree.ElementTree as ET

from city_engine import ENGINE_HASHES, city_engine
from npc_inference import handle_npc, warm_model

ROOT = pathlib.Path(__file__).resolve().parent
GAME = ROOT.parent / 'GrandV-assets/mirror/playgta5.com'
BUILD = '/b/8b0b5899ed/'
PACKAGES = ROOT / 'packages'
roster = json.loads((PACKAGES / 'roster.json').read_text())
ped_sets = ET.parse(GAME / 'data/common/data/ai/ambientpedmodelsets.meta')
def ambient_models(groups, prefixes=('a_m_', 'a_f_')):
    return {entry.text.lower() for group in ped_sets.findall('ModelSets/Item')
            if group.findtext('Name') in groups for entry in group.findall('Models/Item/Name')
            if entry.text and entry.text.lower().startswith(prefixes)}

street_residents = ambient_models({
    'GENERAL_STREET','GENERAL_STREET_OLD','BEV_HILLS_FEMALE','BUSINESSMEN','OFFICE',
    'HARMONY_MALL_FEMALE','HARMONY_MALL_MALE','HIPSTER','TOURIST','SKATERS',
    'FARMER','JOGGERS','MEXICAN_WORKER','INDIAN'
}) - ambient_models({'CANT_WINDOW_SHOP'})
club_dancers = ambient_models({'STRIPPER'}, ('s_f_y_stripper_',))
resident_models = sorted(street_residents | club_dancers)

def insert(source, needle, replacement):
    if source.count(needle) != 1:
        raise ValueError('GrandV runtime differs at ' + needle)
    return source.replace(needle, replacement, 1)

def script(name):
    return (ROOT / name).read_text()

source = (GAME / BUILD.strip('/') / 'menyoo_source_runtime.js').read_text()
native = insert(script('native_adapter.mjs'), "import { createArenaScene, modelHash } from './arena_scene.mjs';", '')
scene = insert(script('arena_scene.mjs'), "import { createGroundMovement, leadPoint } from './arena_movement.mjs';", '')
scene = insert(scene, "import { sweptDistance, breathStrength } from './arena_superman.mjs';", script('arena_superman.mjs'))
scene = insert(scene, "import { createFreeCamera } from './arena_free_camera.mjs';", script('arena_free_camera.mjs'))
scene = insert(scene, "import { createHulkCombat, hulkDictionary } from './arena_hulk.mjs';", '')
scene = insert(scene, "import { createArenaWitnesses } from './arena_witnesses.mjs';", '')
scene = insert(scene, "import { createArenaSquad } from './arena_squad.mjs';", '')
scene = insert(scene, "import { createFaceExchange } from './arena_face_exchange.mjs';", '')
scene = insert(scene, "import { createCivilianRoutines } from './arena_routines.mjs';", '')
scene = '\n'.join([script('arena_routines.mjs'),script('arena_squad.mjs'),script('arena_face_exchange.mjs'),script('arena_witnesses.mjs'),scene])
hulk = script('arena_hulk.mjs').replace('export const hulkDictionary', 'const hulkDictionary')
hulk = script('arena_throw.mjs') + '\n' + insert(hulk, "import { createOfficerThrow } from './arena_throw.mjs';", '')
adapter = (hulk+'\n'+script('arena_movement.mjs')+'\n'+scene+'\n'+native).replace('export function ', 'function ')
manhunt = insert(script('arena_manhunt.mjs'), 'import { modelHash } from "./arena_scene.mjs";', '')
law_import = "import { createOfficerCase, sixStarReserveSize } from './arena_six_star.mjs';"
law = script('arena_six_star.mjs').replace('export const ', 'const ').replace('export function ', 'function ')
controller = '\n'.join([law,insert(script('arena_controller.mjs'),law_import,''),insert(manhunt,law_import,'')]).replace('export class ', 'class ')
arena = script('arena_runtime.js').replace('ARENA_ROSTER', json.dumps(roster)).replace('ARENA_RESIDENT_MODELS',json.dumps(resident_models))
source = insert(source, '  const env={', adapter + '\n' + controller + '\n' + arena + '\n  const env={')
source = insert(source, 'event:safe(()=>{const block=ptr();', 'event:safe(()=>{arenaLabTick();const block=ptr();')
loader = (GAME / BUILD.strip('/') / 'loader.js').read_text()
loader = insert(loader,"const fetchWasm = async () => {","if(m.arenaControl && trainer)engineWasm=engineWasm.replace('/game.menyoo', '/arena-city/game.menyoo');\n\tconst fetchWasm = async () => {")
loader = insert(loader, 'content:importedMod?m.userMod.trainerContent:{}', 'arenaControl:m.arenaControl,content:importedMod?m.userMod.trainerContent:{}')
io_worker = (GAME / BUILD.strip('/') / 'io.importedmods.js').read_text()
read_error = "log('[io] read failed: ' + e.message);"
io_worker = insert(io_worker, read_error, read_error + """
        // An asset can still be readable on loopback after a browser store or range read failed.
        const f = files[id];
        if (f && IMMUTABLE_ASSET.test(f.path) && len > 0 && off + len <= f.size && dst + len <= mem.buffer.byteLength) {
            try {
                const got = await fetchRangeRaw(f, off, off + len - 1, (chunk, at) => {
                    views();
                    HEAPU8.set(chunk, dst + at);
                }, false, false);
                if (got === len) {
                    result = got;
                    log('[arena io] recovered ' + got + ' bytes of ' + f.path);
                }
            } catch (retryError) {
                log('[arena io] direct range retry failed: ' + retryError.message);
            }
        }""")
page = (GAME / 'game.html').read_text()
page = insert(page, '<script src="/graphics_settings.js', '<script src="/arena-graphics.js"></script><script src="/graphics_settings.js')
page = insert(page, 'worker.onmessage = (ev) => {', script('arena_witness_hud.js') + '\n' + script('arena_camera_input.js') + '\n' + script('arena_hud.js') + '\nconst arenaControl = mountHeroArena(worker,fpsWorldReady,'+json.dumps(roster)+');\nworker.onmessage = (ev) => {')
page = insert(page, 'sandboxLocations:userdataScope', 'arenaControl, sandboxLocations:userdataScope')
static = {
    '/arena-graphics.js': ('text/javascript', (ROOT/'arena_graphics.js').read_bytes()),
    '/arena': ('text/html; charset=utf-8', (ROOT/'arena.html').read_bytes()),
    '/game.html': ('text/html; charset=utf-8', page.encode()),
    BUILD+'menyoo_source_runtime.js': ('text/javascript', source.encode()),
    BUILD+'loader.js': ('text/javascript', loader.encode()),
    BUILD+'io.importedmods.js': ('text/javascript', io_worker.encode()),
}
# Kyle is optional in a fresh installation. Standalone clips may also be mounted.
mounts = list(roster)
clips_file = PACKAGES / 'kyle_clips.json'
if clips_file.is_file():
    clips = json.loads(clips_file.read_text())
    mounts.append(dict(key='kyle_clips', name=clips['label'], model=clips['models'][0],
                       id=clips['manifest']['packageIdentity'][:24], bytes=clips['sizes']['adaptedDlc']))
elif any(hero['key'] == 'jackedkyle' for hero in roster):
    raise ValueError('Kyle needs both packages/jackedkyle.zip and packages/kyle_clips.zip. Run node prepare_models.mjs again.')
static['/arena-files/mounts.json'] = ('application/json', json.dumps(mounts).encode())
files = {'/arena-files/roster.json':PACKAGES/'roster.json'}
for package in mounts:
    key = package['key']
    for ext in ['json', 'rpf', 'zip']:
        files['/arena-files/'+key+'.'+ext] = PACKAGES/(key+'.'+ext)
files['/arena-files/superman.zip'] = ROOT.parent/'GrandV-Superhero-Models/Superman-New52.zip'

class Handler(http.server.BaseHTTPRequestHandler):
 protocol_version='HTTP/1.1'
 def do_GET(self): self.forward()
 def do_HEAD(self): self.forward()
 def do_POST(self): self.forward()
 def reply(self,mime,data):
  self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)))
  self.send_header('Cross-Origin-Opener-Policy','same-origin');self.send_header('Cross-Origin-Embedder-Policy','require-corp');self.send_header('Cross-Origin-Resource-Policy','same-origin');self.send_header('Cache-Control','no-store');self.end_headers()
  if self.command!='HEAD': self.wfile.write(data)
 def forward(self):
  path=urllib.parse.urlsplit(self.path).path
  if self.headers.get('Host','').lower() not in {'localhost:8003','127.0.0.1:8003'}:
   return self.send_error(403)
  if path=='/__arena_npc':
   if self.command!='POST': return self.send_error(405)
   if self.headers.get('Origin') not in {'http://localhost:8003','http://127.0.0.1:8003'}: return self.send_error(403)
   if self.headers.get_content_type()!='application/json': return self.send_error(415)
   try:
    size=int(self.headers.get('Content-Length','0'))
    if not 0<size<=12288: raise ValueError()
    result=handle_npc(json.loads(self.rfile.read(size)))
   except (ValueError,TypeError): return self.send_error(400)
   try: return self.reply('application/json', json.dumps(result).encode())
   except (BrokenPipeError,ConnectionResetError): return
  if path=='/__arena_event':
   size=int(self.headers.get('Content-Length','0'))
   if self.command!='POST' or not 0<size<=2048: return self.send_error(400)
   try: event=json.loads(self.rfile.read(size))
   except ValueError: return self.send_error(400)
   print('Arena: '+json.dumps(event),flush=True)
   self.send_response(204);self.send_header('Content-Length','0');self.end_headers();return
  if path=='/arena' and self.command=='GET': warm_model()
  if path.startswith(BUILD+'arena-city/'):
   name=path.removeprefix(BUILD+'arena-city/')
   if name not in ENGINE_HASHES:return self.send_error(404)
   return self.reply('application/wasm',city_engine(GAME / BUILD.strip('/') / name))
  if path in static: return self.reply(*static[path])
  if path in files:
   mime='application/json' if path.endswith('.json') else 'application/octet-stream'
   return self.reply(mime,files[path].read_bytes())
  conn=http.client.HTTPConnection('127.0.0.1',8001,timeout=30)
  headers={k:v for k,v in self.headers.items() if k.lower() not in {'host','connection','accept-encoding'}};headers['Accept-Encoding']='identity'
  try:
   size=int(self.headers.get('Content-Length','0')); body=self.rfile.read(size) if self.command=='POST' else None
   conn.request(self.command,self.path,body=body,headers=headers);res=conn.getresponse();self.send_response(res.status)
   if res.status>=400 and '/batchc/' not in self.path: print('upstream error',self.command,urllib.parse.urlsplit(self.path).path,res.status,flush=True)
   for k,v in res.getheaders():
    if k.lower() not in {'connection','transfer-encoding','date','server'}:self.send_header(k,v)
   self.send_header('Connection','close');self.end_headers();self.close_connection=True
   if self.command!='HEAD':
    while chunk:=res.read(262144):self.wfile.write(chunk)
  except (BrokenPipeError,ConnectionResetError):pass
  except Exception as e:print('proxy error',type(e).__name__,str(e),flush=True)
  finally:conn.close()
 def log_message(self,*_):pass
class Server(http.server.ThreadingHTTPServer): daemon_threads=True
if __name__=='__main__':
 server=Server(('127.0.0.1',8003),Handler);print('Arena Lab listening on 127.0.0.1:8003',flush=True);server.serve_forever()
