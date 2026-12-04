import { access, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const downloads = path.dirname(root);
const out = path.join(root, 'packages');
const game = path.join(downloads, 'GrandV-assets/mirror/playgta5.com');
globalThis.self = globalThis;
const src = await readFile(path.join(game, 'mod_converter_worker.js'));
const converter = await import('data:text/javascript;base64,' + src.toString('base64'));

async function convert(key, name, source, credit, kind) {
  const raw = await readFile(source);
  const zip = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const candidates = converter.inspectClassicAddon(zip).candidates.filter(c => c.kind === kind);
  if (candidates.length !== 1) throw Error('Expected one '+kind+' candidate in ' + source);
  const result = await converter.convertClassicAddon({
    zip, entryPath: candidates[0].entryPath, pedMode:'addon', sourceCredit:credit
  });
  const { adaptedDlc, originalDlc, originalZip, ...fields } = result;
  const expectedKind = kind==='ped'?'ped-addon':'animation';
  if (fields.kind !== expectedKind || fields.models.length !== 1) throw Error('Invalid '+kind+' package');
  if (kind==='ped') fields.manifest.content.peds[0].label = name;
  fields.label = name;
  await writeFile(path.join(out, key + '.json'), JSON.stringify(fields));
  await writeFile(path.join(out, key + '.rpf'), Buffer.from(await adaptedDlc.arrayBuffer()));
  return {key, name, id:fields.manifest.packageIdentity.slice(0,24), model:fields.models[0], bytes:adaptedDlc.size};
}
const kyleClips=()=>convert('kyle_clips','Jacked Kyle combat animations',path.join(out,'kyle_clips.zip'),'GrandV arena','animation');
if(process.argv.includes('--animations-only')) {
  const clips=await kyleClips();
  const file=path.join(out,'roster.json');
  const roster=JSON.parse(await readFile(file,'utf8'));
  const entry=roster.find(hero=>hero.key==='jackedkyle');
  if(entry){
    entry.animationPackage=clips;
    await writeFile(file,JSON.stringify(roster,null,2));
  }
  console.log(clips);
} else if(process.argv.includes('--kyle-only')) {
  const file=path.join(out,'roster.json');
  const roster=JSON.parse(await readFile(file,'utf8'));
  const entry=roster.find(hero=>hero.key==='jackedkyle');
  if(!entry?.animationPackage)throw Error('Missing Kyle animation mount');
  Object.assign(entry,await convert('jackedkyle','Jacked Kyle',path.join(out,'jackedkyle.zip'),'kyle-red-hulk-4k-shirtless.blend','ped'));
  await writeFile(file,JSON.stringify(roster,null,2));
} else {
  const heroes = [
    ['batman', 'Batman', path.join(out, 'batman.zip'), 'fakeplastic, Spud and Barak101'],
    ['superman', 'Superman', path.join(downloads, 'GrandV-Superhero-Models/Superman-New52.zip'), 'fakeplastic'],
    ['wonderwoman', 'Wonder Woman', path.join(out, 'wonderwoman.zip'), 'Spud and Barak101']
  ];
  const catalogue = [];
  for (const hero of heroes) catalogue.push(await convert(...hero,'ped'));
  const modelZip=path.join(out,'jackedkyle.zip');
  const hasModel=await access(modelZip).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});
  if(hasModel){
    const kyle=await convert('jackedkyle','Jacked Kyle',modelZip,'kyle-red-hulk-4k-shirtless.blend','ped');
    kyle.animationPackage=await kyleClips();
    catalogue.push(kyle);
  }
  await writeFile(path.join(out, 'roster.json'), JSON.stringify(catalogue, null, 2));
  console.table(catalogue);
}
