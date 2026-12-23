# GrandV Superhero Lab

Stage a superhero fight on a Los Santos street, take the camera anywhere, and interview the neighbors who saw it. This mod runs in the browser-based GrandV Sandbox. The arena controls the fighters, tracks knockouts and keeps the camera on the scene until you end the round.

[Set up the game](#set-up-the-game) · [Choose a matchup](#choose-a-matchup) · [Camera controls](#camera-controls) · [Run the tests](#run-the-tests)

![Free camera overlooking a barricaded Heroes Showdown arena while Superman makes a superspeed pass](docs/images/heroes-showdown.jpg)

## Choose a matchup

| Mode | What happens |
| --- | --- |
| **Heroes Showdown** | Batman, Superman, Wonder Woman and Jacked Kyle start in four corners of a barricaded street arena. They switch opponents during the fight. The last hero standing wins. Opens in free camera. |
| **Duels and free-for-alls** | Pick a pair, the original three-way battle, or a four-way fight with Kyle installed. Each fighter gets one life per round. |
| **Heroes vs Police** | The heroes share a team against six officers. With Kyle installed, the menu also offers all four heroes against police. |
| **Jacked Kyle vs Five Stars** | Watch Kyle fight patrol and tactical officers. He can grab and throw an officer, target a cruiser roof during a leap, and land with a ground punch. |
| **Free roam · Manhunt** | Play your usual character. Pick zero to five starting stars. Six confirmed officer deaths during one pursuit trigger the sixth star, a reserve squad and a citywide alert. Loaded officers respond, and additional patrols join as they stream in. |
| **Daily life** | Follow residents to work, the fruit stand or a meeting. Talk to them about what they are doing, who warned them or what they saw. |

Use **Stop fight** to end a round early. After a victory, **Stop watching** releases the camera and clears the arena. Select a new matchup and press **Rematch**. Defeated fighters stay out until the next round.

## Set up the game

**To run the tests**, clone the repository and skip to [Run the tests](#run-the-tests). Testing the gameplay rules requires only Node.js and Python.

**To play**, the macOS launcher expects an Apple Silicon GrandV host, its local asset mirror for build `8b0b5899ed`, Google Chrome, Python 3 and Node.js. The repository supplies the arena code and conversion tools. The game runtime, original character downloads, and Kyle’s private model and animation archives are separate local inputs.

### 1. Arrange the folders

Clone into the same parent directory as your existing GrandV installation.

```sh
git clone https://github.com/dawsonblock/GrandV-Superhero-Lab.git
cd GrandV-Superhero-Lab
```

```text
parent/
├── GrandV-Superhero-Lab/                ← this checkout
├── GrandV-assets/
│   └── mirror/playgta5.com/
│       ├── mod_converter_worker.js
│       └── b/8b0b5899ed/
├── GrandV-Launcher-apple-silicon/
│   └── $GrandV back-end host.app
└── GrandV-Superhero-Models/
    ├── Batman-BVS.zip
    ├── Superman-New52.zip
    └── Wonder-Woman-DCEU.zip
```

### 2. Prepare the fighters

Download the following packs from their creators and save them under the filenames above. Keep the internal directories intact. The converter uses the BvS costume in the Wonder Woman archive.

| Local filename | Creator and download |
| --- | --- |
| `Batman-BVS.zip` | fakeplastic, Spud and Barak101 · [BAK BVS Batman](https://www.gta5-mods.com/player/bak-bvs-batman-add-on-ped-fakeplastic) |
| `Superman-New52.zip` | fakeplastic · [Superman New 52](https://www.gta5-mods.com/player/superman-new-52-add-on-ped) |
| `Wonder-Woman-DCEU.zip` | Spud and Barak101 · [Wonder Woman Pack (DCEU)](https://www.gta5-mods.com/player/wonder-woman-pack-dceu-add-on-ped-spud-barak101) |

For **Heroes Showdown** and the other Kyle matchups, also place your prepared `jackedkyle.zip` and `kyle_clips.zip` in the checkout’s `packages/` directory. Create the directory if needed. If you already play the four-hero build, those are the two ZIPs to copy from its `packages/` folder. The three original heroes can play duels, the three-way battle and Heroes vs Police on their own.

From the checkout, run the following commands in order.

```sh
python3 prepare_textures.py
node prepare_models.mjs
```

The first command prepares smaller texture mipmaps for Batman and Wonder Woman. The second uses the converter from the installed GrandV mirror to write the roster, package manifests and adapted RPF files into `packages/`. Run it again after adding Kyle’s two archives.

### 3. Start the local host

```sh
./"Start Superhero Arena.command"
```

You can also double-click the same file in Finder. Keep its Terminal window open while playing. The launcher opens Chrome. On first use, the arena verifies the package hashes and installs the models into that browser profile. Allow the city to finish loading.

| Once the host is running | Local entry point |
| --- | --- |
| Arena menu and default three-way fight | [Open the arena](http://localhost:8003/arena) |
| Four-hero showdown with free camera | [Start Heroes Showdown](http://localhost:8003/arena?activity=showdown) |
| Kyle against five stars | [Start Kyle vs Five Stars](http://localhost:8003/arena?fighter=jackedkyle&wanted=5) |
| Player manhunt, starting at three stars | [Start Manhunt](http://localhost:8003/arena?activity=manhunt&wanted=3) |
| Peaceful neighborhood and interviews | [Open Daily life](http://localhost:8003/arena?activity=daily) |

## Fighters and powers

| Fighter | How they fight |
| --- | --- |
| **Batman** | Rolls and sidesteps under pressure, uses the grapnel to close a gap, and attacks with explosive Batarangs and smoke bombs. |
| **Superman** | Flies continuously, tracks moving targets through a superspeed blitz, blows opponents back with directional super breath, fires heat vision and dives into a meteor punch. He is invulnerable and resists knockdown. |
| **Wonder Woman** | Closes distance in sprint bursts, changes direction around obstacles, and uses the Lasso of Truth, a bracelet shockwave and a leaping slam. |
| **Jacked Kyle** | A 13-foot fighter with a custom body and animation dictionary. His moves include a heavy hook, thunderclap, seismic stomp, cruiser-targeting leap, three-hit combo and officer throw. Requires both Kyle packs. |

Kyle checks his arc for bridges and other obstacles, lowers his jump when space is tight, tracks a cruiser during his leap and checks his animated fist against the roof before it takes damage. On landing, the controller restores standing clearance before physics takes over. A missed or interrupted punch can end without a shockwave.

Powers interact with bystanders and nearby physics objects. The scoreboard tracks staged civilian casualties, wrecked vehicles, displaced props and collapsed crate stacks. The set dressing varies by matchup. Buildings keep their original geometry.

## Camera controls

Choose **Free camera** and click inside the game view. Your position holds when you release the controls, including after the last knockout.

| Control | Action |
| --- | --- |
| **W A S D** | Move forward, left, back or right |
| **Q / E** | Descend / climb |
| **Shift** | Move faster |
| **Drag** or **arrow keys** | Look around |
| **Z / X** | Roll left / right |
| **Scroll wheel** or **+ / −** | Zoom |
| **R** or **Recenter** | Frame the arena again |

To watch through Superman’s eyes, choose **Superman** under **Camera**, then **First person** under **Camera distance**. **Wide** follows from about 12 m and **Far** from about 20 m when space allows. **Auto** rotates between surviving heroes. You can change views mid-fight.

Under **Graphics**, choose 720p, 900p or 1080p. Changing the resolution restarts the arena and restores your matchup and camera selection. **Natural afternoon** changes the lighting during play.

## Neighborhood AI and interviews

Residents walk to destinations, warn each other face to face and remember events they witnessed or heard about. Officers can radio nearby squadmates. In **Talk to a witness**, select a survivor and try *What happened?*, *Who warned you?* or *Where are you headed?* **Face-to-face view** brings the camera down to eye level.

The optional dialogue backend uses Ollama on the same machine. To enable it, install Ollama, run `ollama pull qwen2.5:0.5b`, then launch the arena. The launcher starts the local service when available. With the model offline, residents still follow schedules, react to danger and answer from their recorded observations.

<details>
<summary>See a resident interview in the running game</summary>

![A resident describes his delivery shift in the face-to-face witness view](docs/images/witness-interview.jpg)

</details>

## How the mod fits together

| Component | Responsibility |
| --- | --- |
| [Local proxy](lab_proxy.py) | Serves the arena on loopback port 8003, forwards game assets to the GrandV host on port 8001, and integrates the arena with the supported runtime in memory. |
| [Browser entry](arena.html) and [HUD](arena_hud.js) | Verify and mount packages, select modes, display health and results, and relay spectator input. |
| [Round controller](arena_controller.mjs) | Streams fighters, assigns targets, tracks eliminations and cleans up owned entities. |
| [Arena scene](arena_scene.mjs) and [native adapter](native_adapter.mjs) | Place the fight, drive the game camera, play animations and apply in-game movement, forces and damage. |
| [Superman](arena_superman.mjs), [Kyle](arena_hulk.mjs) and [free camera](arena_free_camera.mjs) | Implement hit geometry, Kyle’s combat sequences and manual camera movement. |
| [Pursuit](arena_manhunt.mjs) and [six-star response](arena_six_star.mjs) | Track the wanted case, officer deaths, reserve dispatch and newly streamed patrols. |
| [Witnesses](arena_witnesses.mjs) and [local inference](npc_inference.py) | Maintain individual memories, choose reactions and answer interviews. |
| [Model](tools/kyle_model) and [animation tools](tools/kyle_clips) | Provide the Blender, Python and .NET authoring steps used for Kyle’s custom assets. Only rebuilding the model or clips needs these tools. |

## Run the tests

Run these commands from the checkout. The suites exercise round rules, targeting, flight geometry, camera ownership, police dispatch, resident routines and offline interviews. They use local test fixtures and run independently of GrandV and Ollama.

```sh
node --test ./*.test.mjs
python3 -m unittest -v
```

The four-hero configuration was also played in GrandV on Apple Silicon. In one complete Showdown, Superman reached 80.2 m/s, hit two opponents with one breath, and won with all 600 HP. The free camera stayed active after the victory. These figures describe that round. Opponent movement, fight length and the street selected vary between runs.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The game host or mirror cannot be found | Compare the sibling folders against the layout above. Confirm the mirror contains build `8b0b5899ed` and the launcher folder contains the macOS host app. |
| Texture preparation reports a missing archive member | Preserve the creator’s directories inside the ZIP. The script expects `BAK bvs batman/batman.*` and `Wonder Woman (DCEU)/BvS/WW_BvS.*`. |
| The roster is missing or a package fails verification | Run both preparation commands to completion, restart the arena proxy and reload the local arena page. Keep the original Superman ZIP in the models folder while playing. |
| The four-hero matchup is unavailable | Add both Kyle archives, rerun `node prepare_models.mjs`, restart the proxy, and reopen the arena so the browser mounts the new roster. |
| The camera keys do nothing | Select **Free camera** and click the game view. If the game captured the pointer, press **Esc** before selecting a camera control. |
| The proxy reports “GrandV runtime differs” | Check the exact mirror build. The proxy inserts the arena at specific points in that version’s scripts. |

## Architecture and verification boundary

```mermaid
flowchart LR
 A["Arena menu and input"] --> B["Controller and match state"]
 B --> C["Arena scene and simulated actors"]
 C --> D["Camera and witness interfaces"]
 D --> E["Local event and result display"]
```

The controller, movement and witness routines run separately from the installed game engine and externally obtained model packs. Treat mocked tests, screenshots, and real runtime playtests as different evidence. Tests for the JavaScript modules cover component behavior; a successful mock test does not establish every animation or runtime behavior. The native Windows SuperheroArena project is separate from this browser lab. This update changes documentation only and does not add game assets or third-party models.
